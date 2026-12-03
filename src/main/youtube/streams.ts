// ============================================================================
// TekilaTube — stream (format / DASH / HLS) generation for the local backend.
//
// Client rotation by attempt number (the renderer retries with attempt+1 on a
// playback error):
//   attempt 0 → IOS   : every adaptive format has a direct URL → inline DASH
//   attempt 1 → ANDROID, MWEB : usually only the muxed itag 18 has a URL
//   attempt 2 → WEB
// Each attempt also falls through to the later clients before giving up.
//
// Host fallback: the user's ISP googlevideo cache node may time out while the
// alternates listed in the URL's `mn` param work. When
// settings.streamHostFallback is on every stream URL is rewritten to the first
// healthy host among [original, rr{fvip}---{mn alt}.googlevideo.com].
// ============================================================================

import type { Innertube } from 'youtubei.js'
import type { StreamData, StreamFormat } from '../../shared/types'
import { getSettings } from '../store'
import { getApiSession } from './client'

type InnerTubeClient = 'IOS' | 'ANDROID' | 'MWEB' | 'WEB'
type VideoInfo = Awaited<ReturnType<Innertube['getBasicInfo']>>
type Format = NonNullable<VideoInfo['streaming_data']>['adaptive_formats'][number]

export const STREAM_SCHEME = 'tubes-stream'

/** tubes-stream proxy URL for an upstream (googlevideo / HLS) URL. */
export function toProxyUrl(url: string): string {
  return `${STREAM_SCHEME}://proxy/?u=${encodeURIComponent(url)}`
}

// ---------------------------------------------------------------------------
// Host health / fallback
// ---------------------------------------------------------------------------

const HEALTH_TTL = 10 * 60 * 1000
const PROBE_TIMEOUT = 3000

interface HostHealth {
  ok: boolean
  at: number
}

const health = new Map<string, HostHealth>()
const probing = new Map<string, Promise<boolean>>()

function isGoogleVideoHost(host: string): boolean {
  return /(^|\.)googlevideo\.com$/i.test(host)
}

/** Probes https://HOST/generate_204 (any HTTP answer = reachable). Cached 10 min, single flight. */
export function probeHost(host: string): Promise<boolean> {
  const cached = health.get(host)
  if (cached && Date.now() - cached.at < HEALTH_TTL) return Promise.resolve(cached.ok)
  const pending = probing.get(host)
  if (pending) return pending
  const p = (async (): Promise<boolean> => {
    const ac = new AbortController()
    const timer = setTimeout(() => ac.abort(), PROBE_TIMEOUT)
    let ok = false
    try {
      const res = await getApiSession().fetch(`https://${host}/generate_204`, {
        method: 'GET',
        signal: ac.signal,
        credentials: 'omit',
        cache: 'no-store'
      } as RequestInit)
      ok = res.status > 0
      try {
        await res.body?.cancel()
      } catch {
        /* ignore */
      }
    } catch {
      ok = false
    } finally {
      clearTimeout(timer)
    }
    health.set(host, { ok, at: Date.now() })
    probing.delete(host)
    return ok
  })()
  probing.set(host, p)
  return p
}

/** Marks a host as unhealthy (e.g. after a failed proxied request). */
export function markHostUnhealthy(host: string): void {
  health.set(host, { ok: false, at: Date.now() })
}

/** Candidate hosts for a googlevideo URL: original first, then the `mn` alternates. */
export function candidateHosts(url: URL): string[] {
  const out = [url.host]
  // Only cache nodes (rrN---sn-xxx.googlevideo.com) have alternates; never
  // rewrite manifest.googlevideo.com & co.
  if (!isGoogleVideoHost(url.host) || !/^rr\d+---/i.test(url.host)) return out
  // HLS segment / manifest URLs carry their params path-style (/mn/a%2Cb/fvip/3/…)
  const pathParam = (name: string): string | null => {
    const m = url.pathname.match(new RegExp(`/${name}/([^/]+)`))
    if (!m) return null
    try {
      return decodeURIComponent(m[1])
    } catch {
      return m[1]
    }
  }
  const mn = (url.searchParams.get('mn') || pathParam('mn') || '').split(',').map((s) => s.trim()).filter(Boolean)
  const fvip = url.searchParams.get('fvip') || pathParam('fvip') || (url.host.match(/^rr(\d+)---/)?.[1] ?? '1')
  for (const node of mn) {
    const host = `rr${fvip}---${node}.googlevideo.com`
    if (!out.includes(host)) out.push(host)
  }
  return out
}

/** Picks the first healthy host for this URL (probing all candidates in parallel). */
export async function pickHost(url: URL): Promise<string> {
  const candidates = candidateHosts(url)
  if (candidates.length <= 1) return url.host
  const results = await Promise.all(candidates.map((h) => probeHost(h)))
  const idx = results.findIndex(Boolean)
  return idx >= 0 ? candidates[idx] : url.host
}

export function hostFallbackEnabled(): boolean {
  try {
    return getSettings().streamHostFallback !== false
  } catch {
    return true
  }
}

/** Rewrites one URL to a healthy host (no-op when the setting is off / not googlevideo). */
export async function applyHostFallback(rawUrl: string): Promise<string> {
  if (!hostFallbackEnabled()) return rawUrl
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    return rawUrl
  }
  if (!isGoogleVideoHost(url.host)) return rawUrl
  const host = await pickHost(url)
  if (host === url.host) return rawUrl
  url.host = host
  return url.toString()
}

/** Builds a synchronous host rewrite map for a set of URLs (one probe round per unique host). */
async function buildHostMap(urls: string[]): Promise<Map<string, string>> {
  const map = new Map<string, string>()
  if (!hostFallbackEnabled()) return map
  const byHost = new Map<string, URL>()
  for (const raw of urls) {
    try {
      const u = new URL(raw)
      if (isGoogleVideoHost(u.host) && !byHost.has(u.host)) byHost.set(u.host, u)
    } catch {
      /* ignore */
    }
  }
  await Promise.all(
    [...byHost.entries()].map(async ([host, sample]) => {
      const best = await pickHost(sample)
      if (best !== host) map.set(host, best)
    })
  )
  return map
}

function rewriteWith(map: Map<string, string>, raw: string): string {
  if (!map.size) return raw
  try {
    const u = new URL(raw)
    const to = map.get(u.host)
    if (!to) return raw
    u.host = to
    return u.toString()
  } catch {
    return raw
  }
}

// ---------------------------------------------------------------------------
// Format mapping
// ---------------------------------------------------------------------------

function codecsOf(mime: string): string | undefined {
  const m = mime.match(/codecs="([^"]+)"/)
  return m ? m[1] : undefined
}

function isHdr(f: Format): boolean {
  const tc = f.color_info?.transfer_characteristics ?? ''
  return /SMPTEST2084|ARIB_STD_B67|HLG|PQ/i.test(tc) || /HDR/i.test(f.quality_label ?? '')
}

function hasDirectUrl(f: Format): boolean {
  return !!(f.url || f.signature_cipher || f.cipher)
}

async function decipherUrl(yt: Innertube, f: Format): Promise<string | undefined> {
  try {
    const url = await f.decipher(yt.session.player)
    return url || undefined
  } catch {
    return f.url || undefined
  }
}

function langMatches(f: Format, pref: string): boolean {
  if (!pref) return false
  const p = pref.toLowerCase()
  const id = (f.audio_track?.id ?? f.language ?? '').toLowerCase()
  const base = id.split(/[.-]/)[0]
  return base === p.split(/[.-]/)[0]
}

function toStreamFormat(f: Format, url: string): StreamFormat {
  const type: StreamFormat['type'] = f.has_video && f.has_audio ? 'muxed' : f.has_video ? 'video' : 'audio'
  const out: StreamFormat = {
    itag: f.itag,
    url,
    mimeType: f.mime_type,
    type,
    bitrate: f.bitrate || f.average_bitrate || undefined,
    width: f.width || undefined,
    height: f.height || undefined,
    fps: f.fps || undefined,
    qualityLabel: f.quality_label || undefined,
    audioQuality: f.audio_quality || undefined,
    audioTrackName: f.audio_track?.display_name || undefined,
    audioTrackId: f.audio_track?.id || undefined,
    isDefaultAudio: f.has_audio ? (f.audio_track ? !!f.audio_track.audio_is_default : true) : undefined,
    contentLength: f.content_length || undefined,
    codecs: codecsOf(f.mime_type),
    hdr: f.has_video ? isHdr(f) || undefined : undefined
  }
  for (const k of Object.keys(out) as Array<keyof StreamFormat>) if (out[k] === undefined) delete out[k]
  return out
}

/** Sorts: muxed, video (height/bitrate desc), audio (preferred language / default first, bitrate desc). */
function sortFormats(list: StreamFormat[], prefLang: string, raw: Map<StreamFormat, Format>): StreamFormat[] {
  const rank = (s: StreamFormat): number => (s.type === 'muxed' ? 0 : s.type === 'video' ? 1 : 2)
  return list.sort((a, b) => {
    const r = rank(a) - rank(b)
    if (r) return r
    if (a.type === 'audio') {
      const fa = raw.get(a)
      const fb = raw.get(b)
      const pa = fa && langMatches(fa, prefLang) ? 0 : 1
      const pb = fb && langMatches(fb, prefLang) ? 0 : 1
      if (pa !== pb) return pa - pb
      const da = a.isDefaultAudio ? 0 : 1
      const db = b.isDefaultAudio ? 0 : 1
      if (da !== db) return da - db
      // non-DRC (original loudness) first
      const dra = fa?.is_drc ? 1 : 0
      const drb = fb?.is_drc ? 1 : 0
      if (dra !== drb) return dra - drb
      return (b.bitrate ?? 0) - (a.bitrate ?? 0)
    }
    return (b.height ?? 0) - (a.height ?? 0) || (b.bitrate ?? 0) - (a.bitrate ?? 0)
  })
}

/**
 * When the preferred audio language exists among multiple audio tracks, mark it
 * as the default audio track (so players/downloads pick it first).
 */
function applyPreferredAudio(list: StreamFormat[], raw: Map<StreamFormat, Format>, prefLang: string): void {
  if (!prefLang) return
  const audio = list.filter((s) => s.type === 'audio' && s.audioTrackId)
  if (!audio.length) return
  const ids = new Set(audio.map((a) => a.audioTrackId))
  if (ids.size < 2) return
  const match = audio.find((a) => {
    const f = raw.get(a)
    return f ? langMatches(f, prefLang) : false
  })
  if (!match) return
  for (const a of audio) a.isDefaultAudio = a.audioTrackId === match.audioTrackId
}

function expiresAtOf(info: VideoInfo): number | undefined {
  const exp = info.streaming_data?.expires
  if (exp instanceof Date && !Number.isNaN(exp.getTime())) return exp.getTime()
  for (const f of info.streaming_data?.adaptive_formats ?? []) {
    const raw = f.url
    if (!raw) continue
    try {
      const e = Number(new URL(raw).searchParams.get('expire'))
      if (e > 0) return e * 1000
    } catch {
      /* ignore */
    }
  }
  return Date.now() + 5 * 60 * 60 * 1000
}

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export class PlayabilityError extends Error {
  readonly status: string
  constructor(status: string, reason: string) {
    super(reason || status)
    this.name = 'PlayabilityError'
    this.status = status
  }
}

function playabilityReason(info: VideoInfo): string | undefined {
  const ps = info.playability_status
  if (!ps || ps.status === 'OK') return undefined
  const err = ps.error_screen as unknown as Record<string, unknown> | null | undefined
  const fromScreen = err ? String((err.reason as { toString?: () => string } | undefined)?.toString?.() ?? '') : ''
  return ps.reason || fromScreen || ps.status
}

// ---------------------------------------------------------------------------
// Per-client stream building
// ---------------------------------------------------------------------------

const ROTATION: InnerTubeClient[][] = [['IOS'], ['ANDROID', 'MWEB'], ['WEB']]

async function buildFromInfo(yt: Innertube, info: VideoInfo, client: InnerTubeClient): Promise<StreamData | null> {
  const sd = info.streaming_data
  const reason = playabilityReason(info)
  if (reason && !sd) throw new PlayabilityError(info.playability_status?.status ?? 'ERROR', reason)
  if (!sd) return null

  const settings = getSettings()
  const prefLang = (settings.preferredAudioLanguage || '').trim()
  const isLive = !!info.basic_info.is_live
  const isPostLive = !!info.basic_info.is_post_live_dvr

  const candidates = [...(sd.formats ?? []), ...(sd.adaptive_formats ?? [])].filter(
    (f) => hasDirectUrl(f) && !(f.drm_families && f.drm_families.length)
  )

  // decipher all usable formats
  const deciphered = await Promise.all(candidates.map(async (f) => ({ f, url: await decipherUrl(yt, f) })))
  const usable = deciphered.filter((d): d is { f: Format; url: string } => !!d.url)

  const hostMap = await buildHostMap(usable.map((u) => u.url))

  const raw = new Map<StreamFormat, Format>()
  const formats: StreamFormat[] = []
  for (const { f, url } of usable) {
    const sf = toStreamFormat(f, rewriteWith(hostMap, url))
    raw.set(sf, f)
    formats.push(sf)
  }
  applyPreferredAudio(formats, raw, prefLang)
  sortFormats(formats, prefLang, raw)

  const data: StreamData = { formats, source: `local:${client}`, expiresAt: expiresAtOf(info) }

  if (sd.hls_manifest_url) {
    data.hlsUrl = hostFallbackEnabled() ? toProxyUrl(sd.hls_manifest_url) : sd.hls_manifest_url
  }
  if (sd.dash_manifest_url && (isLive || isPostLive)) data.dashUrl = sd.dash_manifest_url

  // Inline DASH for VOD (and post-live DVR) when adaptive formats have URLs.
  const adaptiveUsable = usable.filter((u) => !u.f.has_text && (sd.adaptive_formats ?? []).includes(u.f))
  const hasVideo = adaptiveUsable.some((u) => u.f.has_video)
  const hasAudio = adaptiveUsable.some((u) => u.f.has_audio)
  if (!isLive && hasVideo && hasAudio) {
    try {
      const usableSet = new Set(adaptiveUsable.map((u) => u.f))
      data.dashManifest = await info.toDash({
        url_transformer: (u: URL) => {
          const to = hostMap.get(u.host)
          if (to) u.host = to
          return u
        },
        // format_filter returns true to EXCLUDE a format
        format_filter: (f: Format) => !usableSet.has(f)
      })
    } catch (err) {
      console.warn(`[yt] DASH generation failed for ${client}:`, err instanceof Error ? err.message : err)
    }
  }

  // Live streams are only playable through a manifest: the per-format URLs some
  // clients (e.g. IOS) return for live streams are segment endpoints, not files.
  if (isLive && !isPostLive) {
    if (!data.hlsUrl && !data.dashUrl) {
      if (reason) throw new PlayabilityError(info.playability_status?.status ?? 'ERROR', reason)
      return null
    }
    data.formats = formats.filter((f) => f.type === 'muxed')
    return data
  }

  const playable = !!data.dashManifest || !!data.hlsUrl || formats.some((f) => f.type === 'muxed') || (hasVideo && hasAudio)
  if (!playable) {
    if (reason) throw new PlayabilityError(info.playability_status?.status ?? 'ERROR', reason)
    return null
  }
  return data
}

/**
 * Fetches streams for a video, starting at the client chosen by `attempt`.
 * Throws a PlayabilityError (YouTube's own reason) or a plain Error when no
 * client produced playable streams.
 */
export async function fetchStreams(yt: Innertube, videoId: string, attempt = 0): Promise<StreamData> {
  const start = Math.max(0, Math.floor(attempt))
  if (start >= ROTATION.length) {
    throw new Error('NO_MORE_CLIENTS')
  }
  const clients = ROTATION.slice(start).flat()
  let lastPlayability: PlayabilityError | null = null
  let lastError: unknown = null
  for (const client of clients) {
    try {
      const info = await yt.getBasicInfo(videoId, { client })
      const data = await buildFromInfo(yt, info, client)
      if (data) return data
    } catch (err) {
      if (err instanceof PlayabilityError) lastPlayability = err
      else lastError = err
      console.warn(`[yt] streams via ${client} failed:`, err instanceof Error ? err.message : err)
    }
  }
  if (lastPlayability) throw lastPlayability
  if (lastError instanceof Error) throw new Error(`NO_STREAMS: ${lastError.message}`)
  throw new Error('NO_STREAMS')
}
