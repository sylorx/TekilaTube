// ============================================================================
// TekilaTube — Invidious backend.
// Implements YoutubeBackend over the Invidious REST API
// (https://docs.invidious.io/api/). Used either as the primary backend
// (settings.backend === 'invidious') or as a fallback for the local
// youtubei.js backend.
//
// Notes:
//  - Every request goes through Electron's `net.fetch` (Chromium network stack,
//    respects the configured proxy). Node's fetch is NOT used.
//  - Instances differ a lot (versions, companion setups, disabled endpoints),
//    so every field is read defensively.
//  - Continuations are opaque tokens ("inv1." + base64url(JSON)) that encode
//    page numbers / Invidious continuation strings plus enough context to
//    repeat the request.
// ============================================================================

import { net } from 'electron'
import { getSettings } from '../store'
import { DEFAULT_SETTINGS, type Settings } from '../../shared/settings'
import type {
  Badge,
  CaptionTrack,
  ChannelDetails,
  ChannelSummary,
  ChannelTab,
  ChannelTabContent,
  ChannelVideoSort,
  Chapter,
  Comment,
  CommentSort,
  CommentsPage,
  CommunityPost,
  FeedItem,
  Paged,
  PlaylistDetails,
  PlaylistSummary,
  SearchFilters,
  SearchResult,
  ShelfItem,
  StoryboardInfo,
  StreamData,
  StreamFormat,
  Thumbnail,
  TrendingTab,
  UrlResolution,
  VideoDetails,
  VideoSummary
} from '../../shared/types'
import type { YoutubeBackend } from './backend'

// ---------------------------------------------------------------------------
// Generic JSON helpers (strict, no `any`)
// ---------------------------------------------------------------------------

type Json = string | number | boolean | null | Json[] | { [key: string]: Json }
type Obj = { [key: string]: Json }

const REQUEST_TIMEOUT_MS = 15_000
const VIDEO_CACHE_TTL_MS = 90_000
const VIDEO_CACHE_MAX = 30

function isObj(v: unknown): v is Obj {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function obj(v: unknown): Obj {
  return isObj(v) ? v : {}
}

function arr(v: unknown): Json[] {
  return Array.isArray(v) ? (v as Json[]) : []
}

function objs(v: unknown): Obj[] {
  return arr(v).filter(isObj)
}

function str(v: unknown): string | undefined {
  if (typeof v === 'string') return v
  if (typeof v === 'number' && Number.isFinite(v)) return String(v)
  return undefined
}

function num(v: unknown): number | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v)
    if (Number.isFinite(n)) return n
  }
  return undefined
}

function bool(v: unknown): boolean {
  return v === true || v === 'true' || v === 1
}

function strings(v: unknown): string[] {
  return arr(v)
    .map((x) => str(x))
    .filter((x): x is string => typeof x === 'string' && x.length > 0)
}

// ---------------------------------------------------------------------------
// Settings access (store may not be ready in edge cases)
// ---------------------------------------------------------------------------

function settings(): Settings {
  try {
    return getSettings()
  } catch {
    return DEFAULT_SETTINGS
  }
}

function lang(): string {
  return settings().language === 'en' ? 'en' : 'tr'
}

// ---------------------------------------------------------------------------
// Formatting helpers
// ---------------------------------------------------------------------------

function compact(n: number | undefined): string | undefined {
  if (n === undefined || !Number.isFinite(n) || n < 0) return undefined
  try {
    return new Intl.NumberFormat(lang(), { notation: 'compact', maximumFractionDigits: 1 }).format(n)
  } catch {
    return String(n)
  }
}

function grouped(n: number | undefined): string | undefined {
  if (n === undefined || !Number.isFinite(n) || n < 0) return undefined
  try {
    return new Intl.NumberFormat(lang()).format(n)
  } catch {
    return String(n)
  }
}

function formatDateMs(ms: number | undefined): string | undefined {
  if (!ms || !Number.isFinite(ms) || ms <= 0) return undefined
  try {
    return new Date(ms).toLocaleDateString(lang() === 'tr' ? 'tr-TR' : 'en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    })
  } catch {
    return new Date(ms).toISOString().slice(0, 10)
  }
}

/** Invidious uses epoch seconds for most `published` fields and ISO strings for some. */
function toEpochMs(v: unknown): number | undefined {
  const n = num(v)
  if (n !== undefined) {
    if (n <= 0) return undefined
    return n > 1e12 ? n : n * 1000
  }
  const s = str(v)
  if (s) {
    const t = Date.parse(s)
    if (Number.isFinite(t) && t > 0) return t
  }
  return undefined
}

function parseTimestampText(text: string): number | null {
  const parts = text.trim().split(':').map((p) => Number(p))
  if (parts.length < 2 || parts.length > 3 || parts.some((p) => !Number.isFinite(p) || p < 0)) return null
  let total = 0
  for (const p of parts) total = total * 60 + p
  return total
}

/** "1h2m3s", "90", "90s", "1:30" -> seconds */
function parseTimeParam(v: string | null | undefined): number | undefined {
  if (!v) return undefined
  const s = v.trim()
  if (/^\d+$/.test(s)) return Number(s)
  if (/^\d+(?::\d{1,2}){1,2}$/.test(s)) return parseTimestampText(s) ?? undefined
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/i.exec(s)
  if (m && (m[1] || m[2] || m[3])) {
    return Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0)
  }
  return undefined
}

// ---------------------------------------------------------------------------
// HTML -> plain text (descriptions, comments, posts)
// ---------------------------------------------------------------------------

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  '#39': "'"
}

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, code: string) => {
    const lower = code.toLowerCase()
    if (lower.startsWith('#x')) {
      const cp = parseInt(lower.slice(2), 16)
      return Number.isFinite(cp) ? safeFromCodePoint(cp, m) : m
    }
    if (lower.startsWith('#')) {
      const cp = parseInt(lower.slice(1), 10)
      return Number.isFinite(cp) ? safeFromCodePoint(cp, m) : m
    }
    return NAMED_ENTITIES[lower] ?? m
  })
}

function safeFromCodePoint(cp: number, fallback: string): string {
  try {
    return String.fromCodePoint(cp)
  } catch {
    return fallback
  }
}

function stripTags(s: string): string {
  return s.replace(/<[^>]*>/g, '')
}

function looksLikeUrl(text: string): boolean {
  return !/\s/.test(text) && /^(https?:\/\/)?[\w-]+(\.[\w-]+)+(\/\S*)?…?$/i.test(text)
}

function anchorToText(attrs: string, inner: string): string {
  const text = decodeEntities(stripTags(inner)).trim()
  const hrefMatch = /href\s*=\s*"([^"]*)"/i.exec(attrs) ?? /href\s*=\s*'([^']*)'/i.exec(attrs)
  let href = hrefMatch ? decodeEntities(hrefMatch[1]).trim() : ''
  if (!href) return text
  // timestamps, hashtags and @mentions keep their visible text
  if (/^(\d{1,2}:)?\d{1,2}:\d{2}$/.test(text) || text.startsWith('#') || text.startsWith('@')) return text
  // unwrap redirect links
  try {
    const u = new URL(href, 'https://www.youtube.com')
    if (u.pathname === '/redirect' || u.pathname === '/attribution_link') {
      const target = u.searchParams.get('q') ?? u.searchParams.get('u')
      if (target) href = target.startsWith('/') ? `https://www.youtube.com${target}` : target
    } else if (href.startsWith('/')) {
      href = `https://www.youtube.com${href}`
    }
  } catch {
    /* keep raw href */
  }
  if (!text) return href
  if (looksLikeUrl(text)) return href
  return text
}

function htmlToText(html: string | undefined): string {
  if (!html) return ''
  let s = html.replace(/\r/g, '')
  s = s.replace(/<br\s*\/?>/gi, '\n')
  s = s.replace(/<\/p>\s*<p[^>]*>/gi, '\n\n')
  s = s.replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (_m, attrs: string, inner: string) => anchorToText(attrs, inner))
  s = stripTags(s)
  s = decodeEntities(s)
  return s.replace(/\n{3,}/g, '\n\n').trim()
}

function richText(html: unknown, plain: unknown): string {
  const h = str(html)
  if (h && h.trim()) return htmlToText(h)
  return decodeEntities(str(plain) ?? '').trim()
}

// ---------------------------------------------------------------------------
// Chapters / hashtags from description text
// ---------------------------------------------------------------------------

const TS_RE = /(?:^|[\s([{])((?:\d{1,2}:)?\d{1,2}:\d{2})(?=$|[\s)\]},\-–—:|])/

function parseChapters(description: string, duration: number): Chapter[] {
  const out: Chapter[] = []
  for (const rawLine of description.split('\n')) {
    const line = rawLine.trim()
    if (!line || line.length > 200) continue
    const m = TS_RE.exec(line)
    if (!m) continue
    const start = parseTimestampText(m[1])
    if (start === null) continue
    const idx = line.indexOf(m[1], m.index)
    let title = (line.slice(0, idx) + ' ' + line.slice(idx + m[1].length)).trim()
    title = title
      .replace(/^[\s\-–—:|.,)\]([•·>]+/, '')
      .replace(/[\s\-–—:|,(\[•·<]+$/, '')
      .replace(/\(\s*\)|\[\s*\]/g, '')
      .trim()
    if (!title) title = m[1]
    out.push({ title, start })
  }
  if (out.length < 2) return []
  // must start at 0 (YouTube rule) and be strictly increasing
  if (out[0].start !== 0) return []
  const result: Chapter[] = []
  let last = -1
  for (const c of out) {
    if (c.start <= last) continue
    if (duration > 0 && c.start >= duration) break
    result.push(c)
    last = c.start
  }
  return result.length >= 2 ? result : []
}

function extractHashtags(description: string, title: string): string[] {
  const seen = new Set<string>()
  const lowerTitle = title.toLowerCase()
  const re = /(?:^|\s)(#[\p{L}\p{N}_]+)/gu
  let m: RegExpExecArray | null
  while ((m = re.exec(description)) && seen.size < 3) {
    const tag = m[1]
    if (lowerTitle.includes(tag.toLowerCase())) continue
    seen.add(tag)
  }
  return [...seen]
}

// ---------------------------------------------------------------------------
// Opaque continuation tokens
// ---------------------------------------------------------------------------

const TOKEN_PREFIX = 'inv1.'

type Token =
  | { k: 'search'; q: string; f: SearchFilters; p: number }
  | { k: 'comments'; v: string; s: 'top' | 'new'; c: string }
  | { k: 'channel'; id: string; tab: ChannelTab; s?: ChannelVideoSort; c: string }
  | { k: 'playlist'; id: string; p: number; last: number; total: number }
  | { k: 'hashtag'; t: string; p: number }

function encodeToken(t: Token): string {
  return TOKEN_PREFIX + Buffer.from(JSON.stringify(t), 'utf8').toString('base64url')
}

function decodeToken<K extends Token['k']>(token: string, kind: K): Extract<Token, { k: K }> {
  if (typeof token !== 'string' || !token.startsWith(TOKEN_PREFIX)) {
    throw new Error('Invidious: invalid continuation token (it was not created by the Invidious backend)')
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(Buffer.from(token.slice(TOKEN_PREFIX.length), 'base64url').toString('utf8'))
  } catch {
    throw new Error('Invidious: corrupted continuation token')
  }
  if (!isObj(parsed) || parsed.k !== kind) {
    throw new Error(`Invidious: continuation token is not a "${kind}" token`)
  }
  return parsed as unknown as Extract<Token, { k: K }>
}

// ---------------------------------------------------------------------------
// The backend
// ---------------------------------------------------------------------------

export function createInvidiousBackend(getInstance: () => string): YoutubeBackend {
  // ---- instance / URL helpers ----------------------------------------------

  function base(): string {
    let raw = (getInstance() || '').trim()
    if (!raw) throw new Error('Invidious: no instance configured (Settings → General → Invidious instance)')
    if (!/^https?:\/\//i.test(raw)) raw = `https://${raw}`
    raw = raw.replace(/\/+$/, '')
    try {
      const u = new URL(raw)
      return `${u.protocol}//${u.host}${u.pathname.replace(/\/+$/, '')}`
    } catch {
      throw new Error(`Invidious: invalid instance URL "${raw}"`)
    }
  }

  function hostOf(b: string): string {
    try {
      return new URL(b).host
    } catch {
      return b
    }
  }

  function abs(url: string | undefined): string | undefined {
    if (!url) return undefined
    const u = url.trim()
    if (!u) return undefined
    if (/^https?:\/\//i.test(u)) return u
    if (u.startsWith('//')) return `https:${u}`
    const b = base()
    if (u.startsWith('/')) return `${b}${u}`
    if (/^[a-z][a-z0-9+.-]*:/i.test(u)) return u
    return `${b}/${u}`
  }

  // ---- HTTP -----------------------------------------------------------------

  type Params = Record<string, string | number | boolean | undefined | null>

  function buildUrl(path: string, params: Params = {}, withLocale = true): string {
    const b = base()
    const url = new URL(`${b}${path.startsWith('/') ? path : `/${path}`}`)
    const s = settings()
    if (withLocale && s.contentLanguage && !('hl' in params)) url.searchParams.set('hl', s.contentLanguage)
    for (const [k, v] of Object.entries(params)) {
      if (v === undefined || v === null || v === '') continue
      url.searchParams.set(k, String(v))
    }
    return url.toString()
  }

  interface TextResponse {
    status: number
    ok: boolean
    statusText: string
    text: string
    contentType: string
  }

  class NetworkError extends Error {}

  /** GET with timeout; transient connection failures are retried once. */
  async function fetchText(url: string, accept: string): Promise<TextResponse> {
    try {
      return await fetchTextOnce(url, accept)
    } catch (err) {
      if (!(err instanceof NetworkError)) throw err
      await new Promise((r) => setTimeout(r, 400))
      return fetchTextOnce(url, accept)
    }
  }

  async function fetchTextOnce(url: string, accept: string): Promise<TextResponse> {
    const host = hostOf(url)
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
    try {
      const res = await net.fetch(url, {
        signal: controller.signal,
        headers: { Accept: accept },
        redirect: 'follow'
      })
      const text = await res.text()
      return {
        status: res.status,
        ok: res.ok,
        statusText: res.statusText,
        text,
        contentType: res.headers.get('content-type') ?? ''
      }
    } catch (err) {
      if (controller.signal.aborted) {
        throw new Error(`Invidious (${host}): request timed out after ${REQUEST_TIMEOUT_MS / 1000}s`)
      }
      const msg = err instanceof Error ? err.message : String(err)
      throw new NetworkError(`Invidious (${host}): network error — ${msg}`)
    } finally {
      clearTimeout(timer)
    }
  }

  async function getJson(path: string, params: Params = {}): Promise<Json> {
    const url = buildUrl(path, params)
    const host = hostOf(url)
    const res = await fetchText(url, 'application/json')
    let data: Json | undefined
    try {
      data = JSON.parse(res.text) as Json
    } catch {
      data = undefined
    }
    if (!res.ok) {
      const errMsg = isObj(data) ? str(data.error) : undefined
      if (errMsg) throw new Error(`Invidious (${host}): ${errMsg.split('\n')[0]} (HTTP ${res.status})`)
      if (res.status === 403 || res.status === 429) {
        throw new Error(
          `Invidious (${host}): access denied / rate limited (HTTP ${res.status}). The instance may block API access — try another instance.`
        )
      }
      throw new Error(`Invidious (${host}): HTTP ${res.status}${res.statusText ? ` ${res.statusText}` : ''}`)
    }
    if (data === undefined) {
      throw new Error(
        `Invidious (${host}): unexpected non-JSON response — the instance may be down or behind bot protection. Try another instance.`
      )
    }
    if (isObj(data) && typeof data.error === 'string') {
      throw new Error(`Invidious (${host}): ${data.error.split('\n')[0]}`)
    }
    return data
  }

  // ---- thumbnails -----------------------------------------------------------

  function mapThumbs(v: unknown, skipStoryboardFrames = true): Thumbnail[] {
    const out: Thumbnail[] = []
    const seen = new Set<string>()
    for (const t of objs(v)) {
      const quality = str(t.quality)
      if (skipStoryboardFrames && (quality === 'start' || quality === 'middle' || quality === 'end')) continue
      const url = abs(str(t.url))
      if (!url || seen.has(url)) continue
      seen.add(url)
      const th: Thumbnail = { url }
      const w = num(t.width)
      const h = num(t.height)
      if (w) th.width = w
      if (h) th.height = h
      out.push(th)
    }
    return out.sort((a, b) => (b.width ?? 0) - (a.width ?? 0))
  }

  function defaultVideoThumbs(id: string): Thumbnail[] {
    const b = base()
    return [
      { url: `${b}/vi/${id}/maxresdefault.jpg`, width: 1280, height: 720 },
      { url: `${b}/vi/${id}/hqdefault.jpg`, width: 480, height: 360 },
      { url: `${b}/vi/${id}/mqdefault.jpg`, width: 320, height: 180 }
    ]
  }

  /** pick a reasonably sized avatar (~88-176px) */
  function avatar(v: unknown, single?: unknown): string | undefined {
    const thumbs = mapThumbs(v, false)
    if (thumbs.length) {
      const sorted = [...thumbs].sort((a, b) => (a.width ?? 0) - (b.width ?? 0))
      const good = sorted.find((t) => (t.width ?? 0) >= 88) ?? sorted[sorted.length - 1]
      return good.url
    }
    return abs(str(single))
  }

  function bestUrl(v: unknown): string | undefined {
    const thumbs = mapThumbs(v, false)
    return thumbs[0]?.url
  }

  // ---- item mappers ---------------------------------------------------------

  function handleFromUrl(u: unknown): string | undefined {
    const s = str(u)
    if (!s) return undefined
    const m = /\/(@[^/?#]+)/.exec(s)
    return m ? decodeURIComponent(m[1]) : undefined
  }

  function mapVideo(o: Obj, extra?: Partial<VideoSummary>): VideoSummary | null {
    const id = str(o.videoId)
    if (!id) return null
    const type = str(o.type)
    const publishedMs = toEpochMs(o.published)
    const length = num(o.lengthSeconds)
    const premiere = toEpochMs(o.premiereTimestamp)
    const isLive = bool(o.liveNow)
    const isUpcoming = bool(o.isUpcoming) || (premiere !== undefined && premiere > Date.now())
    const thumbs = mapThumbs(o.videoThumbnails)
    const badges: Badge[] = []
    if (bool(o.is8k)) badges.push({ label: '8K' })
    else if (bool(o.is4k)) badges.push({ label: '4K' })
    if (bool(o.isVr180)) badges.push({ label: 'VR180' })
    if (bool(o.isVr360)) badges.push({ label: '360°' })
    if (bool(o.is3d)) badges.push({ label: '3D' })
    if (bool(o.hasCaptions)) badges.push({ label: 'CC' })
    if (bool(o.isNew)) badges.push({ label: 'New' })
    if (bool(o.premium)) badges.push({ label: 'Premium' })

    const description = richText(o.descriptionHtml, o.description)
    const v: VideoSummary = {
      kind: 'video',
      id,
      title: decodeEntities(str(o.title) ?? ''),
      thumbnails: thumbs.length ? thumbs : defaultVideoThumbs(id)
    }
    if (length && length > 0) v.duration = length
    const viewCount = num(o.viewCount)
    if (viewCount !== undefined && !(viewCount === 0 && isLive)) v.viewCount = viewCount
    const viewCountText = str(o.viewCountText)
    if (viewCountText) v.viewCountText = viewCountText
    if (publishedMs) {
      v.published = publishedMs
      const pt = str(o.publishedText)
      if (pt) v.publishedText = pt
    } else if (o.published === undefined || typeof o.published === 'string') {
      // published missing but text present (some endpoints)
      const pt = str(o.publishedText)
      if (pt) v.publishedText = pt
    }
    const channelId = str(o.authorId)
    if (channelId) v.channelId = channelId
    const channelName = str(o.author)
    if (channelName) v.channelName = decodeEntities(channelName)
    const chAvatar = avatar(o.authorThumbnails)
    if (chAvatar) v.channelAvatar = chAvatar
    if (bool(o.authorVerified)) v.channelVerified = true
    if (description) v.description = description
    if (isLive) v.isLive = true
    if (isUpcoming) v.isUpcoming = true
    if (premiere) v.premiereTimestamp = premiere
    if (type === 'shortVideo' || type === 'short') v.isShort = true
    if (badges.length) v.badges = badges
    const index = num(o.index)
    if (index !== undefined) v.index = index
    return { ...v, ...extra }
  }

  function mapChannel(o: Obj): ChannelSummary | null {
    const id = str(o.authorId)
    if (!id) return null
    const c: ChannelSummary = {
      kind: 'channel',
      id,
      name: decodeEntities(str(o.author) ?? '')
    }
    const handle = str(o.channelHandle) ?? handleFromUrl(o.authorUrl)
    if (handle) c.handle = handle
    const av = avatar(o.authorThumbnails)
    if (av) c.avatar = av
    const subs = num(o.subCount)
    if (subs !== undefined && subs > 0) c.subscriberCountText = compact(subs)
    const videos = num(o.videoCount)
    if (videos !== undefined && videos > 0) c.videoCountText = grouped(videos)
    const desc = richText(o.descriptionHtml, o.description)
    if (desc) c.description = desc
    if (bool(o.authorVerified)) c.verified = true
    return c
  }

  function mapPlaylist(o: Obj): PlaylistSummary | null {
    const id = str(o.playlistId) ?? str(o.mixId)
    if (!id) return null
    const videos = objs(o.videos)
    const firstVideoId = str(videos[0]?.videoId)
    let thumbs: Thumbnail[] = []
    const pt = abs(str(o.playlistThumbnail))
    if (pt) thumbs = [{ url: pt }]
    if (!thumbs.length && videos[0]) thumbs = mapThumbs(videos[0].videoThumbnails)
    if (!thumbs.length && firstVideoId) thumbs = defaultVideoThumbs(firstVideoId)
    const p: PlaylistSummary = {
      kind: 'playlist',
      id,
      title: decodeEntities(str(o.title) ?? ''),
      thumbnails: thumbs
    }
    const count = num(o.videoCount)
    if (count !== undefined && count >= 0) {
      p.videoCount = count
      p.videoCountText = grouped(count)
    }
    const channelId = str(o.authorId)
    if (channelId) p.channelId = channelId
    const channelName = str(o.author)
    if (channelName) p.channelName = decodeEntities(channelName)
    if (id.startsWith('RD')) p.isMix = true
    if (firstVideoId) p.firstVideoId = firstVideoId
    return p
  }

  function mapItem(raw: Json): FeedItem | null {
    if (!isObj(raw)) return null
    const type = str(raw.type)
    switch (type) {
      case 'video':
      case 'shortVideo':
      case 'short':
        return mapVideo(raw)
      case 'channel':
        return mapChannel(raw)
      case 'playlist':
        return mapPlaylist(raw)
      case 'category': {
        const items = arr(raw.contents)
          .map(mapItem)
          .filter((x): x is VideoSummary | ChannelSummary | PlaylistSummary => !!x && x.kind !== 'shelf')
        if (!items.length) return null
        const shelf: ShelfItem = { kind: 'shelf', title: decodeEntities(str(raw.title) ?? ''), items }
        return shelf
      }
      case 'hashtag':
        return null
      default:
        // untyped entries (e.g. recommendedVideos, playlist videos)
        if (str(raw.videoId)) return mapVideo(raw)
        if (str(raw.playlistId)) return mapPlaylist(raw)
        if (str(raw.authorId) && raw.subCount !== undefined) return mapChannel(raw)
        return null
    }
  }

  function mapItems(list: unknown): FeedItem[] {
    const out: FeedItem[] = []
    const seen = new Set<string>()
    for (const raw of arr(list)) {
      const item = mapItem(raw)
      if (!item) continue
      if (item.kind !== 'shelf') {
        const key = `${item.kind}:${item.id}`
        if (seen.has(key)) continue
        seen.add(key)
      }
      out.push(item)
    }
    return out
  }

  function mapVideos(list: unknown, extra?: Partial<VideoSummary>): VideoSummary[] {
    const out: VideoSummary[] = []
    const seen = new Set<string>()
    for (const o of objs(list)) {
      const v = mapVideo(o, extra)
      if (!v || seen.has(v.id)) continue
      seen.add(v.id)
      out.push(v)
    }
    return out
  }

  function mapPlaylists(list: unknown): PlaylistSummary[] {
    const out: PlaylistSummary[] = []
    const seen = new Set<string>()
    for (const o of objs(list)) {
      const p = mapPlaylist(o)
      if (!p || seen.has(p.id)) continue
      seen.add(p.id)
      out.push(p)
    }
    return out
  }

  // ---- video JSON cache (video() + streams() share one request) -------------

  const videoCache = new Map<string, { at: number; data: Obj }>()

  async function fetchVideoJson(id: string, local: boolean, fresh = false): Promise<Obj> {
    const key = `${base()}|${id}|${local ? 1 : 0}`
    const cached = videoCache.get(key)
    if (!fresh && cached && Date.now() - cached.at < VIDEO_CACHE_TTL_MS) return cached.data
    const data = obj(
      await getJson(`/api/v1/videos/${encodeURIComponent(id)}`, {
        local: local ? 'true' : undefined,
        region: settings().region || undefined
      })
    )
    if (!str(data.videoId) && !str(data.title)) {
      throw new Error(`Invidious (${hostOf(base())}): empty response for video ${id}`)
    }
    videoCache.set(key, { at: Date.now(), data })
    if (videoCache.size > VIDEO_CACHE_MAX) {
      const oldest = [...videoCache.entries()].sort((a, b) => a[1].at - b[1].at)[0]
      if (oldest) videoCache.delete(oldest[0])
    }
    return data
  }

  // ---- streams --------------------------------------------------------------

  function parseMime(type: string | undefined): { mime: string; codecs?: string } {
    if (!type) return { mime: '' }
    const [mime, ...rest] = type.split(';')
    const codecsMatch = /codecs\s*=\s*"?([^";]+)"?/i.exec(rest.join(';'))
    return { mime: mime.trim(), codecs: codecsMatch ? codecsMatch[1].trim() : undefined }
  }

  function parseSize(v: unknown): { width?: number; height?: number } {
    const s = str(v)
    if (!s) return {}
    const m = /^(\d+)x(\d+)$/.exec(s)
    return m ? { width: Number(m[1]), height: Number(m[2]) } : {}
  }

  function isHdrFormat(o: Obj): boolean {
    const color = obj(o.colorInfo)
    const transfer = str(color.transferCharacteristics) ?? ''
    if (/SMPTEST2084|ARIB_STD_B67|HLG|PQ/i.test(transfer)) return true
    return /HDR/i.test(str(o.qualityLabel) ?? '')
  }

  /** make sure a stream url is absolute and, in proxy mode, points to the instance */
  function streamUrl(raw: string | undefined, local: boolean): string | undefined {
    const u = abs(raw)
    if (!u) return undefined
    if (!local) return u
    try {
      const parsed = new URL(u)
      if (/\.googlevideo\.com$/i.test(parsed.hostname)) {
        const b = base()
        const prox = new URL(`${b}${parsed.pathname}${parsed.search}`)
        prox.searchParams.set('host', parsed.hostname)
        return prox.toString()
      }
    } catch {
      /* keep as is */
    }
    return u
  }

  interface RawFormat {
    fmt: StreamFormat
    init?: string
    index?: string
    audioSampleRate?: number
    audioChannels?: number
    audioLang?: string
    colorInfo: Obj
  }

  function mapFormats(v: Obj, local: boolean): RawFormat[] {
    const out: RawFormat[] = []
    for (const o of objs(v.adaptiveFormats)) {
      const url = streamUrl(str(o.url), local)
      const itag = num(o.itag)
      if (!url || itag === undefined) continue
      const { mime, codecs } = parseMime(str(o.type))
      const kind: StreamFormat['type'] = mime.startsWith('audio/') ? 'audio' : 'video'
      const size = parseSize(o.size)
      const fmt: StreamFormat = { itag, url, mimeType: str(o.type) ?? mime, type: kind }
      const bitrate = num(o.bitrate)
      if (bitrate) fmt.bitrate = bitrate
      if (kind === 'video') {
        if (size.width) fmt.width = size.width
        if (size.height) fmt.height = size.height
        const fps = num(o.fps)
        if (fps) fmt.fps = fps
        const ql = str(o.qualityLabel) ?? str(o.resolution)
        if (ql) fmt.qualityLabel = ql
        if (isHdrFormat(o)) fmt.hdr = true
      } else {
        const aq = str(o.audioQuality)
        if (aq) fmt.audioQuality = aq
      }
      const track = obj(o.audioTrack)
      const trackId = str(track.id)
      if (trackId) fmt.audioTrackId = trackId
      const trackName = str(track.displayName)
      if (trackName) fmt.audioTrackName = trackName
      if (track.isDefault !== undefined) fmt.isDefaultAudio = bool(track.isDefault)
      const clen = num(o.clen)
      if (clen) fmt.contentLength = clen
      if (codecs) fmt.codecs = codecs
      out.push({
        fmt,
        init: str(o.init),
        index: str(o.index),
        audioSampleRate: num(o.audioSampleRate),
        audioChannels: num(o.audioChannels),
        audioLang: trackId ? trackId.split('.')[0] : undefined,
        colorInfo: obj(o.colorInfo)
      })
    }
    for (const o of objs(v.formatStreams)) {
      const url = streamUrl(str(o.url), local)
      const itag = num(o.itag)
      if (!url || itag === undefined) continue
      const { mime, codecs } = parseMime(str(o.type))
      const size = parseSize(o.size)
      const fmt: StreamFormat = { itag, url, mimeType: str(o.type) ?? mime, type: 'muxed' }
      if (size.width) fmt.width = size.width
      if (size.height) fmt.height = size.height
      const fps = num(o.fps)
      if (fps) fmt.fps = fps
      const ql = str(o.qualityLabel) ?? str(o.quality)
      if (ql) fmt.qualityLabel = ql
      const bitrate = num(o.bitrate)
      if (bitrate) fmt.bitrate = bitrate
      const clen = num(o.clen)
      if (clen) fmt.contentLength = clen
      if (codecs) fmt.codecs = codecs
      out.push({ fmt, colorInfo: {} })
    }
    return out
  }

  function xmlEscape(s: string): string {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')
  }

  const TRANSFER_CICP: Record<string, number> = {
    COLOR_TRANSFER_CHARACTERISTICS_BT709: 1,
    COLOR_TRANSFER_CHARACTERISTICS_SMPTEST2084: 16,
    COLOR_TRANSFER_CHARACTERISTICS_ARIB_STD_B67: 18
  }
  const PRIMARIES_CICP: Record<string, number> = {
    COLOR_PRIMARIES_BT709: 1,
    COLOR_PRIMARIES_BT2020: 9
  }
  const MATRIX_CICP: Record<string, number> = {
    COLOR_MATRIX_COEFFICIENTS_BT709: 1,
    COLOR_MATRIX_COEFFICIENTS_BT2020_NCL: 9
  }

  /** Build a static DASH manifest (SegmentBase / byte ranges) from Invidious adaptive formats. */
  function buildDashManifest(formats: RawFormat[], duration: number): string | undefined {
    const usable = formats.filter(
      (f) => f.fmt.type !== 'muxed' && f.init && f.index && /^\d+-\d+$/.test(f.init) && /^\d+-\d+$/.test(f.index)
    )
    if (!usable.some((f) => f.fmt.type === 'video') || !usable.some((f) => f.fmt.type === 'audio')) return undefined

    const groups = new Map<string, RawFormat[]>()
    for (const f of usable) {
      const { mime } = parseMime(f.fmt.mimeType)
      const family = (f.fmt.codecs ?? '').split('.')[0] || 'unknown'
      const key =
        f.fmt.type === 'audio'
          ? `audio|${mime}|${family}|${f.fmt.audioTrackId ?? ''}`
          : `video|${mime}|${family}|${f.fmt.hdr ? 'hdr' : 'sdr'}`
      const list = groups.get(key) ?? []
      list.push(f)
      groups.set(key, list)
    }

    const sets: string[] = []
    let setId = 0
    for (const [key, list] of groups) {
      const [kind, mime] = key.split('|')
      const first = list[0]
      const attrs: string[] = [`id="${setId++}"`, `mimeType="${xmlEscape(mime)}"`, 'subsegmentAlignment="true"', 'subsegmentStartsWithSAP="1"']
      const children: string[] = []
      if (kind === 'audio') {
        if (first.audioLang) attrs.push(`lang="${xmlEscape(first.audioLang)}"`)
        const isDefault = first.fmt.isDefaultAudio ?? true
        children.push(`<Role schemeIdUri="urn:mpeg:dash:role:2011" value="${isDefault ? 'main' : 'alternate'}"/>`)
        if (first.fmt.audioTrackName) children.push(`<Label>${xmlEscape(first.fmt.audioTrackName)}</Label>`)
      } else {
        attrs.push('contentType="video"')
        const ci = first.colorInfo
        const prim = PRIMARIES_CICP[str(ci.primaries) ?? '']
        const trans = TRANSFER_CICP[str(ci.transferCharacteristics) ?? '']
        const matrix = MATRIX_CICP[str(ci.matrixCoefficients) ?? '']
        // Only describe HDR sets, and as SupplementalProperty: players skip
        // adaptation sets carrying an EssentialProperty they don't understand.
        if (trans === 16 || trans === 18) {
          if (prim) children.push(`<SupplementalProperty schemeIdUri="urn:mpeg:mpegB:cicp:ColourPrimaries" value="${prim}"/>`)
          children.push(`<SupplementalProperty schemeIdUri="urn:mpeg:mpegB:cicp:TransferCharacteristics" value="${trans}"/>`)
          if (matrix) children.push(`<SupplementalProperty schemeIdUri="urn:mpeg:mpegB:cicp:MatrixCoefficients" value="${matrix}"/>`)
        }
      }
      const reps = list
        .sort((a, b) => (a.fmt.bitrate ?? 0) - (b.fmt.bitrate ?? 0))
        .map((f) => {
          const r: string[] = [`id="${f.fmt.itag}"`, `bandwidth="${Math.max(1, Math.round(f.fmt.bitrate ?? 1))}"`]
          if (f.fmt.codecs) r.push(`codecs="${xmlEscape(f.fmt.codecs)}"`)
          const inner: string[] = []
          if (f.fmt.type === 'video') {
            if (f.fmt.width) r.push(`width="${f.fmt.width}"`)
            if (f.fmt.height) r.push(`height="${f.fmt.height}"`)
            if (f.fmt.fps) r.push(`frameRate="${f.fmt.fps}"`)
            r.push('sar="1:1"')
          } else {
            if (f.audioSampleRate) r.push(`audioSamplingRate="${f.audioSampleRate}"`)
            inner.push(
              `<AudioChannelConfiguration schemeIdUri="urn:mpeg:dash:23003:3:audio_channel_configuration:2011" value="${f.audioChannels ?? 2}"/>`
            )
          }
          inner.push(`<BaseURL>${xmlEscape(f.fmt.url)}</BaseURL>`)
          inner.push(`<SegmentBase indexRange="${f.index}"><Initialization range="${f.init}"/></SegmentBase>`)
          return `<Representation ${r.join(' ')}>${inner.join('')}</Representation>`
        })
      sets.push(`<AdaptationSet ${attrs.join(' ')}>${children.join('')}${reps.join('')}</AdaptationSet>`)
    }

    return (
      '<?xml version="1.0" encoding="UTF-8"?>' +
      `<MPD xmlns="urn:mpeg:dash:schema:mpd:2011" profiles="urn:mpeg:dash:profile:full:2011" minBufferTime="PT1.5S" type="static" mediaPresentationDuration="PT${duration}S">` +
      `<Period id="0" start="PT0S" duration="PT${duration}S">${sets.join('')}</Period></MPD>`
    )
  }

  function expiryFrom(formats: StreamFormat[]): number {
    for (const f of formats) {
      try {
        const exp = Number(new URL(f.url).searchParams.get('expire'))
        if (Number.isFinite(exp) && exp > 0) return exp * 1000
      } catch {
        /* ignore */
      }
    }
    return Date.now() + 5 * 3600 * 1000
  }

  function buildStreams(v: Obj, id: string, local: boolean): StreamData {
    const raw = mapFormats(v, local)
    const formats = raw.map((r) => r.fmt)
    const isLive = bool(v.liveNow)
    const duration = num(v.lengthSeconds) ?? 0
    const b = base()
    const data: StreamData = {
      formats,
      source: 'invidious',
      dashUrl: `${b}/api/manifest/dash/id/${encodeURIComponent(id)}${local ? '?local=true' : ''}`,
      expiresAt: expiryFrom(formats)
    }
    if (!isLive && duration > 0) {
      const mpd = buildDashManifest(raw, duration)
      if (mpd) data.dashManifest = mpd
    }
    const hls = abs(str(v.hlsUrl))
    if (hls && (isLive || bool(v.isPostLiveDvr) || (!data.dashManifest && !formats.some((f) => f.type === 'muxed')))) {
      data.hlsUrl = local && !hls.includes('local=') ? `${hls}${hls.includes('?') ? '&' : '?'}local=true` : hls
    }
    if (!formats.length && !data.hlsUrl && !data.dashManifest) {
      throw new Error(`Invidious (${hostOf(b)}): no playable streams returned for ${id}`)
    }
    return data
  }

  // ---- video details --------------------------------------------------------

  function pickStoryboard(list: unknown): StoryboardInfo | undefined {
    const candidates = objs(list)
      .map((s) => {
        const templateUrl = abs(str(s.templateUrl))
        const width = num(s.width)
        const height = num(s.height)
        const columns = num(s.storyboardWidth)
        const rows = num(s.storyboardHeight)
        const count = num(s.count)
        const interval = num(s.interval)
        const sheets = num(s.storyboardCount)
        if (!templateUrl || !width || !height || !columns || !rows || !count || !interval || !sheets) return null
        const info: StoryboardInfo = {
          templateUrl,
          thumbnailWidth: width,
          thumbnailHeight: height,
          columns,
          rows,
          count,
          interval,
          storyboardCount: sheets
        }
        return info
      })
      .filter((x): x is StoryboardInfo => x !== null)
    if (!candidates.length) return undefined
    // largest thumbnails, but must be a sheet template when more than one sheet
    candidates.sort((a, b) => b.thumbnailWidth - a.thumbnailWidth)
    return candidates.find((c) => c.storyboardCount <= 1 || c.templateUrl.includes('$M')) ?? candidates[0]
  }

  function mapCaptions(list: unknown): CaptionTrack[] {
    return objs(list)
      .map((c) => {
        const url = abs(str(c.url))
        const label = str(c.label) ?? str(c.languageCode) ?? ''
        const languageCode = str(c.language_code) ?? str(c.languageCode) ?? ''
        if (!url) return null
        const track: CaptionTrack = {
          url,
          label,
          languageCode,
          isAutoGenerated: /auto-?generated|otomatik|\(auto\)/i.test(label)
        }
        return track
      })
      .filter((x): x is CaptionTrack => x !== null)
  }

  function mapRelated(list: unknown): Array<VideoSummary | PlaylistSummary> {
    const out: Array<VideoSummary | PlaylistSummary> = []
    const seen = new Set<string>()
    for (const o of objs(list)) {
      const item = str(o.videoId) ? mapVideo(o) : str(o.playlistId) ? mapPlaylist(o) : null
      if (!item || seen.has(item.id)) continue
      seen.add(item.id)
      out.push(item)
    }
    return out
  }

  function mapInvidiousChapters(list: unknown): Chapter[] {
    const out: Chapter[] = []
    for (const c of objs(list)) {
      const title = str(c.title)
      const startMs = num(c.startMs) ?? num(c.start_ms)
      const start = startMs !== undefined ? startMs / 1000 : num(c.start) ?? num(c.startTime)
      if (!title || start === undefined) continue
      const ch: Chapter = { title: decodeEntities(title), start }
      const thumb = bestUrl(c.thumbnails)
      if (thumb) ch.thumbnail = thumb
      out.push(ch)
    }
    return out.sort((a, b) => a.start - b.start)
  }

  async function video(id: string): Promise<VideoDetails> {
    const tr = lang() === 'tr'
    const preferLocal = settings().proxyVideosThroughInvidious
    const v = await fetchVideoJson(id, preferLocal)
    const vid = str(v.videoId) ?? id
    const title = decodeEntities(str(v.title) ?? '')
    const description = richText(v.descriptionHtml, v.description)
    const duration = num(v.lengthSeconds) ?? 0
    const publishedMs = toEpochMs(v.published)
    const premiere = toEpochMs(v.premiereTimestamp)
    const isLive = bool(v.liveNow)
    const isUpcoming = bool(v.isUpcoming)

    let streams: StreamData
    let playabilityError: string | undefined
    try {
      streams = buildStreams(v, vid, preferLocal)
    } catch (err) {
      streams = { formats: [], source: 'invidious' }
      playabilityError = isUpcoming
        ? undefined
        : err instanceof Error
          ? err.message
          : String(err)
    }

    let storyboard = pickStoryboard(v.storyboards)
    if (!storyboard && !isLive && duration > 0) {
      try {
        const sb = obj(await getJson(`/api/v1/storyboards/${encodeURIComponent(vid)}`))
        storyboard = pickStoryboard(sb.storyboards)
      } catch {
        storyboard = undefined
      }
    }

    const chaptersFromApi = mapInvidiousChapters(v.chapters)
    const chapters = chaptersFromApi.length ? chaptersFromApi : parseChapters(description, duration)

    const extraInfo: Array<{ title: string; value: string }> = []
    const genre = str(v.genre)
    if (genre) extraInfo.push({ title: tr ? 'Kategori' : 'Category', value: genre })
    const allowed = strings(v.allowedRegions)
    if (bool(v.paid)) extraInfo.push({ title: tr ? 'Ücretli' : 'Paid', value: tr ? 'Evet' : 'Yes' })
    if (bool(v.premium)) extraInfo.push({ title: 'Premium', value: tr ? 'Evet' : 'Yes' })

    const details: VideoDetails = {
      id: vid,
      title,
      description,
      thumbnails: (() => {
        const t = mapThumbs(v.videoThumbnails)
        return t.length ? t : defaultVideoThumbs(vid)
      })(),
      duration,
      channelId: str(v.authorId) ?? '',
      channelName: decodeEntities(str(v.author) ?? ''),
      keywords: strings(v.keywords),
      isLive,
      isUpcoming,
      chapters,
      captions: mapCaptions(v.captions),
      related: mapRelated(v.recommendedVideos),
      streams
    }
    const viewCount = num(v.viewCount)
    if (viewCount !== undefined) {
      details.viewCount = viewCount
      details.viewCountText = grouped(viewCount)
    }
    const likeCount = num(v.likeCount)
    if (likeCount !== undefined && likeCount > 0) {
      details.likeCount = likeCount
      details.likeCountText = compact(likeCount)
    }
    const dislikes = num(v.dislikeCount)
    if (dislikes !== undefined && dislikes > 0) details.dislikeCount = dislikes
    if (publishedMs) {
      const pt = str(v.publishedText)
      if (pt) details.publishedText = pt
      details.publishDate = formatDateMs(publishedMs)
    }
    const chAvatar = avatar(v.authorThumbnails)
    if (chAvatar) details.channelAvatar = chAvatar
    const handle = handleFromUrl(v.authorUrl)
    if (handle) details.channelHandle = handle
    if (bool(v.authorVerified)) details.channelVerified = true
    const subs = str(v.subCountText)
    if (subs) details.subscriberCountText = subs
    if (genre) details.category = genre
    if (bool(v.isPostLiveDvr)) details.isPostLiveDvr = true
    if (premiere) details.premiereTimestamp = premiere
    if (v.isFamilyFriendly !== undefined) details.isFamilySafe = bool(v.isFamilyFriendly)
    if (v.isListed !== undefined && !bool(v.isListed)) details.isUnlisted = true
    if (storyboard) details.storyboard = storyboard
    if (extraInfo.length) details.extraInfo = extraInfo
    const hashtags = extractHashtags(description, title)
    if (hashtags.length) details.hashtags = hashtags
    if (playabilityError) details.playabilityError = playabilityError
    else if (isUpcoming && !streams.formats.length && !streams.hlsUrl) {
      details.playabilityError = premiere
        ? `${tr ? 'Prömiyer' : 'Premieres'} ${new Date(premiere).toLocaleString(tr ? 'tr-TR' : 'en-US')}`
        : tr ? 'Yakında yayınlanacak' : 'Upcoming'
    }
    if (allowed.length && settings().region && !allowed.includes(settings().region.toUpperCase()) && !streams.formats.length) {
      details.playabilityError = details.playabilityError ?? (tr ? 'Bu video bölgenizde kullanılamıyor' : 'This video is not available in your region')
    }
    return details
  }

  async function streams(id: string, attempt = 0): Promise<StreamData> {
    const preferLocal = settings().proxyVideosThroughInvidious
    // even attempts: preferred mode; odd attempts: the other mode (direct <-> proxied)
    const local = attempt % 2 === 0 ? preferLocal : !preferLocal
    const v = await fetchVideoJson(id, local, attempt > 0)
    return buildStreams(v, str(v.videoId) ?? id, local)
  }

  // ---- search ---------------------------------------------------------------

  function searchParams(q: string, f: SearchFilters, page: number): Params {
    const p: Params = { q, page, region: settings().region || undefined }
    if (f.sort && f.sort !== 'relevance') p.sort_by = f.sort
    if (f.date && f.date !== 'any') p.date = f.date
    let type = f.type && f.type !== 'all' ? f.type : undefined
    let duration = f.duration && f.duration !== 'any' ? f.duration : undefined
    if (type === 'shorts') {
      // Invidious has no shorts filter: approximate with short videos
      type = 'video'
      duration = duration ?? 'short'
    }
    if (type) p.type = type
    if (duration) p.duration = duration
    if (f.features && f.features.length) p.features = f.features.join(',')
    return p
  }

  async function doSearch(q: string, f: SearchFilters, page: number): Promise<SearchResult> {
    const data = await getJson('/api/v1/search', searchParams(q, f, page))
    let items = mapItems(data)
    if (f.type === 'shorts') {
      items = items.map((i) => (i.kind === 'video' ? { ...i, isShort: true } : i))
    }
    const result: SearchResult = { items }
    if (arr(data).length > 0) result.continuation = encodeToken({ k: 'search', q, f, p: page + 1 })
    return result
  }

  // ---- comments -------------------------------------------------------------

  function mapComment(o: Obj, videoId: string, sort: 'top' | 'new'): Comment | null {
    const id = str(o.commentId)
    if (!id) return null
    const c: Comment = {
      id,
      authorName: decodeEntities(str(o.author) ?? ''),
      content: richText(o.contentHtml, o.content)
    }
    const authorId = str(o.authorId)
    if (authorId) c.authorId = authorId
    const av = avatar(o.authorThumbnails, o.authorThumbnail)
    if (av) c.authorAvatar = av
    if (bool(o.authorIsChannelOwner)) c.authorIsChannelOwner = true
    if (bool(o.verified) || bool(o.authorVerified)) c.authorVerified = true
    const pt = str(o.publishedText)
    if (pt) c.publishedText = pt
    const likes = num(o.likeCount)
    if (likes !== undefined && likes > 0) c.likeCountText = compact(likes)
    if (bool(o.isPinned)) c.isPinned = true
    if (isObj(o.creatorHeart)) c.isHearted = true
    if (bool(o.isEdited)) c.isEdited = true
    const replies = obj(o.replies)
    const replyCount = num(replies.replyCount) ?? num(o.replyCount)
    if (replyCount !== undefined && replyCount > 0) c.replyCount = replyCount
    const cont = str(replies.continuation)
    if (cont) c.repliesContinuation = encodeToken({ k: 'comments', v: videoId, s: sort, c: cont })
    return c
  }

  async function fetchComments(videoId: string, sort: 'top' | 'new', continuation?: string): Promise<CommentsPage> {
    const data = obj(
      await getJson(`/api/v1/comments/${encodeURIComponent(videoId)}`, {
        sort_by: sort,
        continuation
      })
    )
    const items = objs(data.comments)
      .map((o) => mapComment(o, videoId, sort))
      .filter((x): x is Comment => x !== null)
    const page: CommentsPage = { items }
    const total = num(data.commentCount)
    if (total !== undefined && total > 0) page.totalCountText = grouped(total)
    const next = str(data.continuation)
    if (next && next !== continuation) page.continuation = encodeToken({ k: 'comments', v: videoId, s: sort, c: next })
    return page
  }

  // ---- channels -------------------------------------------------------------

  const TAB_MAP: Record<string, ChannelTab> = {
    home: 'home',
    videos: 'videos',
    shorts: 'shorts',
    streams: 'live',
    live: 'live',
    playlists: 'playlists',
    community: 'community',
    posts: 'community',
    releases: 'releases',
    podcasts: 'podcasts',
    about: 'about'
  }

  const TAB_ORDER: ChannelTab[] = ['home', 'videos', 'shorts', 'live', 'releases', 'podcasts', 'playlists', 'community', 'about']

  function sortParam(sort?: ChannelVideoSort): string | undefined {
    if (!sort) return undefined
    if (sort === 'latest') return 'newest'
    return sort
  }

  function tabEndpoint(tab: ChannelTab): string {
    switch (tab) {
      case 'home':
      case 'videos':
        return 'videos'
      case 'shorts':
        return 'shorts'
      case 'live':
        return 'streams'
      case 'playlists':
        return 'playlists'
      case 'community':
        return 'community'
      case 'releases':
        return 'releases'
      case 'podcasts':
        return 'podcasts'
      case 'about':
        throw new Error('Invidious: the "about" tab has no list content — use channel() details instead')
    }
  }

  function mapCommunityPost(o: Obj): CommunityPost | null {
    const id = str(o.commentId) ?? str(o.postId)
    if (!id) return null
    const post: CommunityPost = {
      id,
      authorName: decodeEntities(str(o.author) ?? ''),
      content: richText(o.contentHtml, o.content),
      images: []
    }
    const av = avatar(o.authorThumbnails, o.authorThumbnail)
    if (av) post.authorAvatar = av
    const pt = str(o.publishedText)
    if (pt) post.publishedText = pt
    const likes = num(o.likeCount)
    if (likes !== undefined && likes > 0) post.likeCountText = compact(likes)
    const replies = num(o.replyCount)
    if (replies !== undefined && replies > 0) post.commentCountText = compact(replies)
    const att = obj(o.attachment)
    switch (str(att.type)) {
      case 'image': {
        const u = bestUrl(att.imageThumbnails)
        if (u) post.images.push(u)
        break
      }
      case 'multiImage': {
        for (const img of arr(att.images)) {
          const u = bestUrl(img)
          if (u) post.images.push(u)
        }
        break
      }
      case 'video': {
        const v = mapVideo(att)
        if (v) post.video = v
        break
      }
      case 'poll': {
        const choices = objs(att.choices).map((c) => ({ text: decodeEntities(str(c.text) ?? '') }))
        const totalVotes = num(att.totalVotes)
        post.poll = { choices, totalVotes: totalVotes !== undefined ? grouped(totalVotes) : str(att.totalVotes) }
        break
      }
      case 'playlist': {
        const title = str(att.title)
        const pid = str(att.playlistId)
        if (pid) {
          const line = `${title ? `${decodeEntities(title)}: ` : ''}https://www.youtube.com/playlist?list=${pid}`
          post.content = post.content ? `${post.content}\n\n${line}` : line
        }
        const u = bestUrl(att.playlistThumbnails) ?? abs(str(att.playlistThumbnail))
        if (u) post.images.push(u)
        break
      }
      default:
        break
    }
    return post
  }

  async function fetchChannelTab(id: string, tab: ChannelTab, sort?: ChannelVideoSort, continuation?: string): Promise<ChannelTabContent> {
    const endpoint = tabEndpoint(tab)
    const supportsSort = endpoint === 'videos' || endpoint === 'shorts' || endpoint === 'streams'
    const data = await getJson(`/api/v1/channels/${encodeURIComponent(id)}/${endpoint}`, {
      sort_by: supportsSort ? sortParam(sort) : undefined,
      continuation
    })
    const o = obj(data)
    const next = str(o.continuation)
    const continuationToken =
      next && next !== continuation ? encodeToken({ k: 'channel', id, tab, s: sort, c: next }) : undefined

    if (tab === 'community') {
      const items = objs(o.comments)
        .map(mapCommunityPost)
        .filter((x): x is CommunityPost => x !== null)
      return { tab: 'community', items, continuation: continuationToken }
    }
    if (tab === 'playlists') {
      const items = mapPlaylists(Array.isArray(data) ? data : o.playlists)
      return { tab: 'playlists', items, continuation: continuationToken }
    }
    if (tab === 'releases' || tab === 'podcasts') {
      const list = Array.isArray(data) ? data : (o.playlists ?? o.videos)
      const items: FeedItem[] = mapItems(list)
      return { tab, items, continuation: continuationToken }
    }
    const list = Array.isArray(data) ? data : o.videos
    const items: FeedItem[] = mapVideos(list, tab === 'shorts' ? { isShort: true } : undefined)
    const contentTab: 'videos' | 'shorts' | 'live' | 'home' =
      tab === 'shorts' || tab === 'live' || tab === 'home' ? tab : 'videos'
    return { tab: contentTab, items, continuation: continuationToken }
  }

  // ---- RSS (subscriptions) --------------------------------------------------

  function xmlTag(block: string, tag: string): string | undefined {
    const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'i')
    const m = re.exec(block)
    return m ? decodeEntities(m[1].replace(/^<!\[CDATA\[|\]\]>$/g, '')).trim() : undefined
  }

  function xmlAttr(block: string, tag: string, attr: string): string | undefined {
    const re = new RegExp(`<${tag}\\s[^>]*${attr}\\s*=\\s*"([^"]*)"`, 'i')
    const m = re.exec(block)
    return m ? decodeEntities(m[1]) : undefined
  }

  async function channelRss(id: string): Promise<VideoSummary[]> {
    const url = buildUrl(`/feed/channel/${encodeURIComponent(id)}`, {}, false)
    const host = hostOf(url)
    const res = await fetchText(url, 'application/atom+xml, application/xml, text/xml')
    if (!res.ok) throw new Error(`Invidious (${host}): RSS HTTP ${res.status}`)
    if (!/<feed[\s>]/i.test(res.text)) throw new Error(`Invidious (${host}): RSS feed unavailable (non-XML response)`)
    const channelName = xmlTag(res.text.split('<entry')[0], 'name') ?? xmlTag(res.text.split('<entry')[0], 'title')
    const entries = res.text.split(/<entry[\s>]/i).slice(1)
    const out: VideoSummary[] = []
    for (const e of entries) {
      const vid = xmlTag(e, 'yt:videoId') ?? (/[?&]v=([\w-]{11})/.exec(xmlAttr(e, 'link', 'href') ?? '') ?? [])[1]
      if (!vid) continue
      const title = xmlTag(e, 'title') ?? ''
      const published = toEpochMs(xmlTag(e, 'published'))
      const thumb = xmlAttr(e, 'media:thumbnail', 'url')
      const views = num(xmlAttr(e, 'media:statistics', 'views'))
      const description = xmlTag(e, 'media:description') ?? xmlTag(e, 'content')
      const v: VideoSummary = {
        kind: 'video',
        id: vid,
        title,
        thumbnails: thumb ? [{ url: abs(thumb) ?? thumb }, ...defaultVideoThumbs(vid)] : defaultVideoThumbs(vid),
        channelId: id
      }
      const name = xmlTag(e, 'name') ?? channelName
      if (name) v.channelName = name
      if (published) v.published = published
      if (views !== undefined) v.viewCount = views
      if (description) v.description = htmlToText(description)
      out.push(v)
    }
    return out
  }

  // ---- playlists --------------------------------------------------------------

  async function fetchMix(id: string): Promise<PlaylistDetails> {
    const data = obj(await getJson(`/api/v1/mixes/${encodeURIComponent(id)}`))
    const videos = mapVideos(data.videos).map((v, i) => ({ ...v, index: v.index ?? i }))
    const first = videos[0]
    return {
      id,
      title: decodeEntities(str(data.title) ?? 'Mix'),
      thumbnails: first ? first.thumbnails : [],
      videoCount: videos.length,
      videoCountText: grouped(videos.length),
      videos
    }
  }

  function playlistContinuationToken(id: string, page: number, videos: VideoSummary[], total: number, prevLast: number): string | undefined {
    const last = videos.reduce((m, v) => Math.max(m, v.index ?? -1), prevLast)
    if (!videos.length || last <= prevLast) return undefined
    if (total > 0 && last >= total - 1) return undefined
    return encodeToken({ k: 'playlist', id, p: page + 1, last, total })
  }

  /**
   * Last-resort mix: many instances fail on /api/v1/mixes. A video mix id is
   * "RD" + seed video id, so build the queue from the seed video and its
   * recommendations instead.
   */
  async function synthesizeMix(id: string): Promise<PlaylistDetails> {
    const seedId = id.slice(-11)
    if (!/^[\w-]{11}$/.test(seedId)) throw new Error(`Invidious: cannot build mix ${id}`)
    const v = await fetchVideoJson(seedId, settings().proxyVideosThroughInvidious)
    const seed = mapVideo({ ...v, type: 'video' })
    const related = mapRelated(v.recommendedVideos).filter((x): x is VideoSummary => x.kind === 'video')
    const videos = (seed ? [seed, ...related.filter((r) => r.id !== seed.id)] : related).map((x, i) => ({ ...x, index: i }))
    if (!videos.length) throw new Error(`Invidious: cannot build mix ${id}`)
    const title = seed ? `Mix – ${seed.title}` : 'Mix'
    return {
      id,
      title,
      thumbnails: videos[0].thumbnails,
      channelName: 'YouTube',
      videoCount: videos.length,
      videoCountText: grouped(videos.length),
      videos
    }
  }

  async function playlist(id: string): Promise<PlaylistDetails> {
    if (id.startsWith('RD')) {
      try {
        return await fetchMix(id)
      } catch (mixErr) {
        try {
          const p = await fetchPlaylist(id)
          if (!p.videos.length) throw new Error('empty mix')
          return p
        } catch {
          try {
            return await synthesizeMix(id)
          } catch {
            throw mixErr
          }
        }
      }
    }
    return fetchPlaylist(id)
  }

  async function fetchPlaylist(id: string): Promise<PlaylistDetails> {
    const data = obj(await getJson(`/api/v1/playlists/${encodeURIComponent(id)}`, { page: 1 }))
    const videos = mapVideos(data.videos)
    const total = num(data.videoCount) ?? 0
    let thumbs: Thumbnail[] = []
    const pt = abs(str(data.playlistThumbnail))
    if (pt) thumbs = [{ url: pt }]
    if (!thumbs.length && videos[0]) thumbs = videos[0].thumbnails
    const details: PlaylistDetails = {
      id: str(data.playlistId) ?? id,
      title: decodeEntities(str(data.title) ?? ''),
      thumbnails: thumbs,
      videos
    }
    const desc = richText(data.descriptionHtml, data.description)
    if (desc) details.description = desc
    const channelId = str(data.authorId)
    if (channelId) details.channelId = channelId
    const channelName = str(data.author)
    if (channelName) details.channelName = decodeEntities(channelName)
    const chAvatar = avatar(data.authorThumbnails)
    if (chAvatar) details.channelAvatar = chAvatar
    if (total > 0) {
      details.videoCount = total
      details.videoCountText = grouped(total)
    }
    const views = num(data.viewCount)
    if (views !== undefined && views > 0) details.viewCountText = grouped(views)
    const updated = toEpochMs(data.updated)
    if (updated) details.lastUpdatedText = formatDateMs(updated)
    details.continuation = playlistContinuationToken(details.id, 1, videos, total, -1)
    return details
  }

  async function playlistContinuation(id: string, token: string): Promise<Paged<VideoSummary>> {
    const t = decodeToken(token, 'playlist')
    let page = t.p
    // Invidious page windows overlap and vary between versions: skip already
    // returned indexes and try a few pages forward before giving up.
    for (let tries = 0; tries < 4; tries++) {
      const data = obj(await getJson(`/api/v1/playlists/${encodeURIComponent(t.id || id)}`, { page }))
      const all = mapVideos(data.videos)
      if (!all.length) return { items: [] }
      const fresh = all.filter((v) => (v.index ?? Number.MAX_SAFE_INTEGER) > t.last)
      if (fresh.length) {
        const total = num(data.videoCount) ?? t.total
        return { items: fresh, continuation: playlistContinuationToken(t.id || id, page, fresh, total, t.last) }
      }
      page++
    }
    return { items: [] }
  }

  // ---- hashtags / trending / popular --------------------------------------------

  async function hashtagPage(tag: string, page: number): Promise<Paged<FeedItem>> {
    const clean = tag.replace(/^#/, '')
    const data = obj(await getJson(`/api/v1/hashtag/${encodeURIComponent(clean)}`, { page }))
    const raw = arr(data.results)
    const items = mapItems(raw)
    return { items, continuation: raw.length ? encodeToken({ k: 'hashtag', t: clean, p: page + 1 }) : undefined }
  }

  // ---- url resolution ---------------------------------------------------------

  const YT_HOSTS = /(^|\.)(youtube\.com|youtube-nocookie\.com|youtu\.be|youtube\.googleapis\.com)$/i

  function resolveLocally(u: URL, instanceHost: string): UrlResolution | 'remote' | null {
    const host = u.hostname.toLowerCase()
    const isYt = YT_HOSTS.test(host)
    const isInstance = host === instanceHost.toLowerCase().split(':')[0]
    if (!isYt && !isInstance) return null
    const parts = u.pathname.split('/').filter(Boolean)
    const time = parseTimeParam(u.searchParams.get('t') ?? u.searchParams.get('start') ?? u.hash.replace(/^#t=/, ''))
    const list = u.searchParams.get('list') ?? undefined

    if (host === 'youtu.be' || host.endsWith('.youtu.be')) {
      const id = parts[0]
      if (id && /^[\w-]{11}$/.test(id)) return { type: 'video', id, time, playlistId: list }
      return { type: 'unknown' }
    }
    const first = (parts[0] ?? '').toLowerCase()
    if (first === 'watch' || (u.searchParams.get('v') && parts.length === 0)) {
      const id = u.searchParams.get('v')
      if (id && /^[\w-]{11}$/.test(id)) return { type: 'video', id, time, playlistId: list }
      if (list) return { type: 'playlist', id: list }
      return { type: 'unknown' }
    }
    if (['shorts', 'live', 'embed', 'v', 'e'].includes(first) && parts[1] && /^[\w-]{11}$/.test(parts[1])) {
      return { type: 'video', id: parts[1], time, playlistId: list }
    }
    if (first === 'playlist' && list) return { type: 'playlist', id: list }
    if (first === 'channel' && parts[1]) return { type: 'channel', id: parts[1] }
    if (first === 'hashtag' && parts[1]) return { type: 'hashtag', id: decodeURIComponent(parts[1]) }
    if (first === 'results' || first === 'search') {
      const q = u.searchParams.get('search_query') ?? u.searchParams.get('q')
      if (q) return { type: 'search', query: q }
      return { type: 'unknown' }
    }
    if (parts.length === 0) return { type: 'unknown' }
    return 'remote'
  }

  async function resolveUrl(input: string): Promise<UrlResolution> {
    const raw = (input ?? '').trim()
    if (!raw) return { type: 'unknown' }
    if (/^[\w-]{11}$/.test(raw) && !/^UC[\w-]{22}$/.test(raw)) return { type: 'video', id: raw }
    if (/^UC[\w-]{22}$/.test(raw)) return { type: 'channel', id: raw }
    if (/^(PL|OLAK5uy_|UU|FL|LL|RD)[\w-]{10,}$/.test(raw)) return { type: 'playlist', id: raw }
    if (raw.startsWith('#') && !/\s/.test(raw)) return { type: 'hashtag', id: raw.slice(1) }

    let url: URL | null = null
    let candidate = raw
    if (raw.startsWith('@')) candidate = `https://www.youtube.com/${raw}`
    else if (!/^https?:\/\//i.test(raw) && /^([\w-]+\.)+[a-z]{2,}(\/|$)/i.test(raw)) candidate = `https://${raw}`
    try {
      url = new URL(candidate)
    } catch {
      url = null
    }
    if (!url || !/^https?:$/.test(url.protocol)) {
      return /\s/.test(raw) || !raw.includes('/') ? { type: 'search', query: raw } : { type: 'unknown' }
    }

    const local = resolveLocally(url, hostOf(base()))
    if (local === null) return { type: 'unknown' }
    if (local !== 'remote') return local

    const ytUrl = `https://www.youtube.com${url.pathname}${url.search}`
    try {
      const data = obj(await getJson('/api/v1/resolveurl', { url: ytUrl }))
      const pageType = str(data.pageType) ?? ''
      const ucid = str(data.ucid) ?? str(data.browseId)
      const videoId = str(data.videoId)
      const playlistId = str(data.playlistId)
      if (pageType.includes('CHANNEL') && ucid) return { type: 'channel', id: ucid }
      if (pageType.includes('WATCH') && videoId) {
        const res: UrlResolution = { type: 'video', id: videoId }
        const start = num(data.startTimeSeconds)
        if (start) res.time = start
        if (playlistId) res.playlistId = playlistId
        return res
      }
      if (pageType.includes('PLAYLIST') && playlistId) return { type: 'playlist', id: playlistId }
      if (ucid && ucid.startsWith('UC')) return { type: 'channel', id: ucid }
      if (videoId) return { type: 'video', id: videoId }
      if (playlistId) return { type: 'playlist', id: playlistId }
      return { type: 'unknown' }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      if (/not found|404|unknown|could not/i.test(msg)) return { type: 'unknown' }
      throw err
    }
  }

  // ---- captions -----------------------------------------------------------------

  function vttTime(sec: number): string {
    const ms = Math.max(0, Math.round(sec * 1000))
    const h = Math.floor(ms / 3600000)
    const m = Math.floor((ms % 3600000) / 60000)
    const s = Math.floor((ms % 60000) / 1000)
    const r = ms % 1000
    const pad = (n: number, l = 2): string => String(n).padStart(l, '0')
    return `${pad(h)}:${pad(m)}:${pad(s)}.${pad(r, 3)}`
  }

  function cuesToVtt(cues: Array<{ start: number; end: number; text: string }>): string {
    const lines = ['WEBVTT', '']
    for (const c of cues) {
      const text = c.text.replace(/\n{2,}/g, '\n').trim()
      if (!text || c.end <= c.start) continue
      lines.push(`${vttTime(c.start)} --> ${vttTime(c.end)}`, text.replace(/-->/g, '→'), '')
    }
    return lines.join('\n')
  }

  function xmlCaptionsToVtt(xml: string): string {
    const cues: Array<{ start: number; end: number; text: string }> = []
    // srv3 / format 3: <p t="ms" d="ms">...</p>
    const pRe = /<p\b([^>]*)>([\s\S]*?)<\/p>/gi
    let m: RegExpExecArray | null
    while ((m = pRe.exec(xml))) {
      const t = /\bt="(\d+)"/.exec(m[1])
      const d = /\bd="(\d+)"/.exec(m[1])
      if (!t) continue
      const start = Number(t[1]) / 1000
      const end = start + (d ? Number(d[1]) / 1000 : 2)
      const text = decodeEntities(stripTags(m[2].replace(/<br\s*\/?>/gi, '\n')))
      cues.push({ start, end, text })
    }
    if (!cues.length) {
      // legacy timedtext: <text start="s" dur="s">...</text>
      const tRe = /<text\b([^>]*)>([\s\S]*?)<\/text>/gi
      while ((m = tRe.exec(xml))) {
        const s = /\bstart="([\d.]+)"/.exec(m[1])
        const d = /\bdur="([\d.]+)"/.exec(m[1])
        if (!s) continue
        const start = Number(s[1])
        const end = start + (d ? Number(d[1]) : 2)
        cues.push({ start, end, text: decodeEntities(decodeEntities(stripTags(m[2]))) })
      }
    }
    return cuesToVtt(cues)
  }

  function json3ToVtt(json: Json): string {
    const cues: Array<{ start: number; end: number; text: string }> = []
    for (const ev of objs(obj(json).events)) {
      const start = num(ev.tStartMs)
      if (start === undefined) continue
      const dur = num(ev.dDurationMs) ?? 2000
      const text = objs(ev.segs)
        .map((s) => str(s.utf8) ?? '')
        .join('')
      if (!text.trim()) continue
      cues.push({ start: start / 1000, end: (start + dur) / 1000, text })
    }
    return cuesToVtt(cues)
  }

  async function captionVtt(url: string): Promise<string> {
    let target = abs(url)
    if (!target || !/^https?:\/\//i.test(target)) throw new Error('Invidious: invalid caption URL')
    try {
      const u = new URL(target)
      if (/(^|\.)youtube\.com$/i.test(u.hostname) && u.pathname.includes('timedtext') && !u.searchParams.has('fmt')) {
        u.searchParams.set('fmt', 'vtt')
        target = u.toString()
      }
    } catch {
      /* keep target */
    }
    const host = hostOf(target)
    const res = await fetchText(target, 'text/vtt, application/xml, application/json, */*')
    if (!res.ok) throw new Error(`Invidious (${host}): captions HTTP ${res.status}`)
    const text = res.text.replace(/^﻿/, '')
    const trimmed = text.trimStart()
    if (trimmed.startsWith('WEBVTT')) return text
    if (trimmed.startsWith('<')) {
      if (/<html[\s>]/i.test(trimmed.slice(0, 500))) {
        throw new Error(`Invidious (${host}): captions unavailable (HTML response)`)
      }
      return xmlCaptionsToVtt(trimmed)
    }
    if (trimmed.startsWith('{')) {
      try {
        return json3ToVtt(JSON.parse(trimmed) as Json)
      } catch {
        throw new Error(`Invidious (${host}): unreadable caption data`)
      }
    }
    if (!trimmed) throw new Error(`Invidious (${host}): empty caption track`)
    throw new Error(`Invidious (${host}): unsupported caption format`)
  }

  // ---- backend object -----------------------------------------------------------

  const backend: YoutubeBackend = {
    async search(query, filters) {
      const q = (query ?? '').trim()
      if (!q) return { items: [] }
      return doSearch(q, filters ?? {}, 1)
    },

    async searchContinuation(token) {
      const t = decodeToken(token, 'search')
      return doSearch(t.q, t.f ?? {}, t.p)
    },

    async suggestions(query) {
      const q = (query ?? '').trim()
      if (!q) return []
      const data = obj(await getJson('/api/v1/search/suggestions', { q }))
      return strings(data.suggestions).map((s) => decodeEntities(s))
    },

    video,

    streams,

    async relatedContinuation() {
      // Invidious returns all recommended videos with the video itself.
      return { items: [] }
    },

    async comments(videoId, sort?: CommentSort) {
      const s = (sort ?? settings().defaultCommentSort) === 'newest' ? 'new' : 'top'
      return fetchComments(videoId, s)
    },

    async commentsContinuation(token) {
      const t = decodeToken(token, 'comments')
      return fetchComments(t.v, t.s, t.c)
    },

    async commentReplies(token) {
      const t = decodeToken(token, 'comments')
      return fetchComments(t.v, t.s, t.c)
    },

    async channel(id) {
      const data = obj(await getJson(`/api/v1/channels/${encodeURIComponent(id)}`))
      const tabs = new Set<ChannelTab>()
      for (const t of strings(data.tabs)) {
        const mapped = TAB_MAP[t.toLowerCase()]
        if (mapped) tabs.add(mapped)
      }
      if (!tabs.size) ['videos', 'shorts', 'live', 'playlists', 'community'].forEach((t) => tabs.add(t as ChannelTab))
      if (bool(data.autoGenerated)) tabs.delete('community')
      tabs.add('about')
      const banners = mapThumbs(data.authorBanners, false)
      const details: ChannelDetails = {
        id: str(data.authorId) ?? id,
        name: decodeEntities(str(data.author) ?? ''),
        description: richText(data.descriptionHtml, data.description),
        links: [],
        tags: strings(data.tags),
        tabs: TAB_ORDER.filter((t) => tabs.has(t))
      }
      const handle = str(data.channelHandle) ?? handleFromUrl(data.authorUrl)
      if (handle) details.handle = handle
      const av = avatar(data.authorThumbnails)
      if (av) details.avatar = av
      if (banners[0]) details.banner = banners[0].url
      const subs = num(data.subCount)
      if (subs !== undefined && subs > 0) details.subscriberCountText = compact(subs)
      const views = num(data.totalViews)
      if (views !== undefined && views > 0) details.viewCountText = grouped(views)
      const joined = toEpochMs(data.joined)
      if (joined) details.joinedDate = formatDateMs(joined)
      if (bool(data.authorVerified)) details.verified = true
      for (const l of objs(data.links)) {
        const url = str(l.url)
        if (url) details.links.push({ title: str(l.title) ?? url, url })
      }
      return details
    },

    async channelTab(id, tab, sort) {
      return fetchChannelTab(id, tab, sort ?? (tab === 'videos' || tab === 'shorts' || tab === 'live' ? settings().defaultChannelSort : undefined))
    },

    async channelTabContinuation(id, tab, token) {
      const t = decodeToken(token, 'channel')
      return fetchChannelTab(t.id || id, t.tab || tab, t.s, t.c)
    },

    async channelSearch(id, query) {
      const q = (query ?? '').trim()
      if (!q) return { items: [] }
      const data = await getJson(`/api/v1/channels/${encodeURIComponent(id)}/search`, { q, page: 1 })
      return { items: mapItems(data) }
    },

    async channelLatest(id, useRss) {
      if (useRss) {
        try {
          const items = await channelRss(id)
          if (items.length) return items
        } catch {
          /* fall back to the API below */
        }
      }
      const data = await getJson(`/api/v1/channels/${encodeURIComponent(id)}/videos`, { sort_by: 'newest' })
      const list = Array.isArray(data) ? data : obj(data).videos
      return mapVideos(list)
    },

    playlist,

    playlistContinuation,

    async trending(tab: TrendingTab) {
      const type = tab === 'music' ? 'music' : tab === 'gaming' ? 'gaming' : tab === 'movies' ? 'movies' : undefined
      const data = await getJson('/api/v1/trending', { type, region: settings().region || undefined })
      return mapItems(data)
    },

    async popular() {
      const data = await getJson('/api/v1/popular')
      return { items: mapItems(data) }
    },

    async popularContinuation() {
      // /api/v1/popular is a single page
      return { items: [] }
    },

    async hashtag(tag) {
      return hashtagPage(tag, 1)
    },

    async hashtagContinuation(token) {
      const t = decodeToken(token, 'hashtag')
      return hashtagPage(t.t, t.p)
    },

    resolveUrl,

    captionVtt
  }

  return backend
}
