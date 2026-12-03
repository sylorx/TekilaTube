import shaka from 'shaka-player/dist/shaka-player.compiled'
import muxjs from 'mux.js'
import type { StreamData, StreamFormat, VideoDetails } from '@shared/types'
import type { Settings } from '@shared/settings'
import { baseMime, proxied } from './utils'

// ============================================================================
// shaka-player glue: one-time setup, configuration from settings, source choice.
// ============================================================================

export type ShakaPlayer = shaka.Player
export type ShakaVideoTrack = shaka.extern.VideoTrack
export type ShakaAudioTrack = shaka.extern.AudioTrack
export type ShakaStats = shaka.extern.Stats

export const SHAKA_VERSION: string = (shaka as unknown as { Player: { version?: string } }).Player.version ?? '5'

let installed = false

export function ensureShaka(): void {
  if (installed) return
  installed = true
  ;(window as unknown as { muxjs: unknown }).muxjs = muxjs
  shaka.polyfill.installAll()
  // HLS playlists/segments rewritten by main use the privileged `tubes-stream:` scheme.
  try {
    shaka.net.NetworkingEngine.registerScheme('tubes-stream', shaka.net.HttpFetchPlugin.parse, undefined, true)
  } catch {
    /* already registered */
  }
}

export function createShakaPlayer(): shaka.Player {
  ensureShaka()
  return new shaka.Player()
}

export interface ShakaErrorLike {
  code?: number
  category?: number
  severity?: number
  message?: string
  data?: unknown[]
}

export const SHAKA_SEVERITY_CRITICAL = 2
export const SHAKA_LOAD_INTERRUPTED = 7000

export function describeShakaError(err: unknown): string {
  if (!err) return ''
  const e = err as ShakaErrorLike
  if (typeof e.code === 'number') {
    const extra = Array.isArray(e.data) ? e.data.find((d) => typeof d === 'string' && d.length < 200) : undefined
    return `Shaka ${e.code}${extra ? ` · ${String(extra)}` : ''}`
  }
  return e.message ?? String(err)
}

export function isInterrupted(err: unknown): boolean {
  return (err as ShakaErrorLike | undefined)?.code === SHAKA_LOAD_INTERRUPTED
}

export type SourceKind = 'dash' | 'hls' | 'legacy' | 'audio'

export interface ResolvedSource {
  kind: SourceKind
  uri: string
  mime: string
  /** blob URL that must be revoked when replaced */
  blobUrl?: string
  /** true when only audio will play */
  audioOnly: boolean
  /** progressive format used (legacy/audio file), for quality switching */
  format?: StreamFormat
}

export function bestMuxed(formats: StreamFormat[], maxHeight?: number): StreamFormat | undefined {
  const muxed = formats.filter((f) => f.type === 'muxed' && f.url)
  if (muxed.length === 0) return undefined
  const sorted = [...muxed].sort((a, b) => (b.height ?? 0) - (a.height ?? 0) || (b.bitrate ?? 0) - (a.bitrate ?? 0))
  if (maxHeight) return sorted.find((f) => (f.height ?? 0) <= maxHeight) ?? sorted[sorted.length - 1]
  return sorted[0]
}

export function bestAudio(formats: StreamFormat[], preferredLanguage: string): StreamFormat | undefined {
  const audio = formats.filter((f) => f.type === 'audio' && f.url)
  if (audio.length === 0) return undefined
  const lang = preferredLanguage.toLowerCase()
  const byLang = lang
    ? audio.filter((f) => (f.audioTrackId ?? '').toLowerCase().startsWith(lang) || (f.audioTrackName ?? '').toLowerCase().includes(lang))
    : []
  const defaults = audio.filter((f) => f.isDefaultAudio)
  const pool = byLang.length ? byLang : defaults.length ? defaults : audio
  // Prefer mp4a (widest support for plain <audio src>), then highest bitrate.
  return [...pool].sort((a, b) => {
    const am = a.mimeType.includes('mp4') ? 1 : 0
    const bm = b.mimeType.includes('mp4') ? 1 : 0
    return bm - am || (b.bitrate ?? 0) - (a.bitrate ?? 0)
  })[0]
}

/**
 * Choose what to feed shaka for this attempt.
 * attempt ≥ 2 flips the HLS proxy usage so a broken proxy / host can be bypassed.
 */
export function resolveSource(
  details: VideoDetails,
  streams: StreamData,
  settings: Settings,
  attempt: number,
  legacyItag?: number
): ResolvedSource | null {
  const live = details.isLive || details.isPostLiveDvr === true
  const wantAudio = settings.playerFormat === 'audio'
  const useProxy = settings.streamHostFallback ? attempt < 2 : attempt >= 2
  const hls = (url: string): string => (useProxy ? proxied(url) : url)

  const dashFromManifest = (): ResolvedSource | null => {
    if (streams.dashManifest) {
      const blobUrl = URL.createObjectURL(new Blob([streams.dashManifest], { type: 'application/dash+xml' }))
      return { kind: wantAudio ? 'audio' : 'dash', uri: blobUrl, blobUrl, mime: 'application/dash+xml', audioOnly: wantAudio }
    }
    if (streams.dashUrl) return { kind: wantAudio ? 'audio' : 'dash', uri: streams.dashUrl, mime: 'application/dash+xml', audioOnly: wantAudio }
    return null
  }
  const fromHls = (): ResolvedSource | null =>
    streams.hlsUrl ? { kind: wantAudio ? 'audio' : 'hls', uri: hls(streams.hlsUrl), mime: 'application/x-mpegurl', audioOnly: wantAudio } : null
  const legacy = (): ResolvedSource | null => {
    const f = legacyItag ? streams.formats.find((x) => x.itag === legacyItag && x.url) : bestMuxed(streams.formats)
    return f ? { kind: 'legacy', uri: f.url, mime: baseMime(f.mimeType, 'video/mp4'), audioOnly: false, format: f } : null
  }
  const audioFile = (): ResolvedSource | null => {
    const f = bestAudio(streams.formats, settings.preferredAudioLanguage)
    return f ? { kind: 'audio', uri: f.url, mime: baseMime(f.mimeType, 'audio/mp4'), audioOnly: true, format: f } : null
  }

  if (live) return fromHls() ?? dashFromManifest() ?? legacy()
  if (wantAudio) return dashFromManifest() ?? audioFile() ?? fromHls() ?? legacy()
  if (settings.playerFormat === 'legacy') return legacy() ?? dashFromManifest() ?? fromHls()
  // A failing DASH manifest on the last retry falls back to the muxed format.
  if (attempt >= 3) return legacy() ?? dashFromManifest() ?? fromHls()
  return dashFromManifest() ?? fromHls() ?? legacy()
}

export function qualityCap(settings: Settings, sessionCap: number | null): number {
  if (sessionCap) return sessionCap
  if (settings.defaultQuality === 'auto') return Infinity
  return Number(settings.defaultQuality) || Infinity
}

export function buildConfig(settings: Settings, opts: { audioOnly: boolean; cap: number; live: boolean }): object {
  const codecs: string[] = []
  if (settings.preferAv1) codecs.push('av01')
  if (settings.preferVp9) codecs.push('vp09', 'vp9')
  codecs.push('avc1')
  if (!settings.preferAv1) codecs.push('av01')
  if (!settings.preferVp9) codecs.push('vp09')
  const hdrLevel = settings.preferHdr ? 'PQ' : 'SDR'
  return {
    preferredVideo: codecs.map((codec) => ({ codec, hdrLevel })),
    preferredAudio: settings.preferredAudioLanguage ? [{ language: settings.preferredAudioLanguage }] : [],
    abr: {
      enabled: true,
      defaultBandwidthEstimate: 8_000_000,
      switchInterval: 6,
      restrictions: { maxHeight: opts.cap }
    },
    manifest: {
      disableVideo: opts.audioOnly,
      disableText: true,
      disableThumbnails: true,
      dash: { ignoreMinBufferTime: true }
    },
    streaming: {
      bufferingGoal: opts.live ? 30 : 60,
      rebufferingGoal: 1,
      bufferBehind: 30,
      stallEnabled: true,
      lowLatencyMode: false,
      retryParameters: { maxAttempts: 4, baseDelay: 600, backoffFactor: 2, fuzzFactor: 0.5, timeout: 20000 }
    }
  }
}
