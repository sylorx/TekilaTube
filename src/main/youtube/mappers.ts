// ============================================================================
// TekilaTube — converters from youtubei.js parser nodes to the plain DTOs of
// src/shared/types.ts. YouTube mixes legacy renderers (Video, CompactVideo,
// GridVideo, PlaylistVideo, Shelf, RichShelf, ...) with the newer view models
// (LockupView, ShortsLockupView, GridShelfView, ...) — both are handled here.
// Nothing in this file throws on unknown nodes: they are skipped.
// ============================================================================

import { YTNodes, Misc, Helpers } from 'youtubei.js'
import type {
  Thumbnail,
  Badge,
  VideoSummary,
  ChannelSummary,
  PlaylistSummary,
  ShelfItem,
  FeedItem,
  Comment,
  CommunityPost
} from '../../shared/types'

type YTNode = Helpers.YTNode
type NavigationEndpoint = YTNodes.NavigationEndpoint
type Loose = Record<string, unknown>

// ---------------------------------------------------------------------------
// Generic helpers
// ---------------------------------------------------------------------------

export function isNode(x: unknown): x is YTNode {
  return !!x && typeof x === 'object' && typeof (x as { type?: unknown }).type === 'string' && typeof (x as { is?: unknown }).is === 'function'
}

export function loose(x: unknown): Loose | undefined {
  return x && typeof x === 'object' ? (x as Loose) : undefined
}

function arr(x: unknown): unknown[] {
  return Array.isArray(x) ? x : []
}

/** Plain text of a youtubei Text / string / number / {text} value. Never "N/A". */
export function txt(x: unknown): string {
  if (x === undefined || x === null) return ''
  if (typeof x === 'string') return x === 'N/A' ? '' : x
  if (typeof x === 'number') return String(x)
  if (x instanceof Misc.Text) {
    if (typeof x.text === 'string') return x.text === 'N/A' ? '' : x.text
    if (x.runs?.length) return x.runs.map((r) => r.text).join('')
    return ''
  }
  const l = loose(x)
  if (l) {
    if (typeof l.text === 'string') return l.text
    if (typeof l.content === 'string') return l.content
    if (Array.isArray(l.runs)) return l.runs.map((r) => txt(loose(r)?.text)).join('')
    if (typeof l.simpleText === 'string') return l.simpleText
  }
  return ''
}

function nonEmpty(s: string | undefined | null): string | undefined {
  const v = (s ?? '').trim()
  return v && v !== 'N/A' ? v : undefined
}

export function fixUrl(url: string | undefined): string | undefined {
  if (!url) return undefined
  if (url.startsWith('//')) return 'https:' + url
  return url
}

export function mapThumbs(list: unknown): Thumbnail[] {
  const out: Thumbnail[] = []
  const seen = new Set<string>()
  for (const t of arr(list)) {
    const l = loose(t)
    if (!l) continue
    const url = fixUrl(typeof l.url === 'string' ? l.url : undefined)
    if (!url || seen.has(url)) continue
    seen.add(url)
    const width = typeof l.width === 'number' && l.width > 0 ? l.width : undefined
    const height = typeof l.height === 'number' && l.height > 0 ? l.height : undefined
    out.push({ url, width, height })
  }
  out.sort((a, b) => (b.width ?? 0) - (a.width ?? 0))
  return out
}

export function bestThumbUrl(list: unknown): string | undefined {
  return mapThumbs(list)[0]?.url
}

/** youtube video thumbnails (always exist), used when a node has none. */
export function defaultVideoThumbs(id: string): Thumbnail[] {
  return [
    { url: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, width: 480, height: 360 },
    { url: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`, width: 320, height: 180 }
  ]
}

export function payloadOf(ep: unknown): Loose {
  const l = loose(ep)
  return (l && loose(l.payload)) || {}
}

function browseIdOf(ep: unknown): string | undefined {
  const id = payloadOf(ep).browseId
  return typeof id === 'string' ? id : undefined
}

function channelIdFromEndpoint(ep: unknown): string | undefined {
  const id = browseIdOf(ep)
  return id && id.startsWith('UC') ? id : undefined
}

function handleFromEndpoint(ep: unknown): string | undefined {
  const base = payloadOf(ep).canonicalBaseUrl
  if (typeof base === 'string' && base.startsWith('/@')) return decodeURIComponent(base.slice(1))
  return undefined
}

export function parseDuration(text: string | undefined): number {
  if (!text) return 0
  const m = text.trim().match(/^(\d+)(?::(\d{1,2}))?(?::(\d{1,2}))?$/)
  if (!m) return 0
  const parts = text.trim().split(':').map((p) => parseInt(p, 10))
  if (parts.some((p) => Number.isNaN(p))) return 0
  return parts.reduce((acc, p) => acc * 60 + p, 0)
}

// --- localized compact number parsing ----------------------------------------

interface NumberLocale {
  decimal: ',' | '.'
  units: Array<[RegExp, number]>
}

const EN_UNITS: Array<[RegExp, number]> = [
  [/^b(n|illion)?\b/i, 1e9],
  [/^m(n|illion)?\b/i, 1e6],
  [/^k\b|^thousand/i, 1e3]
]

const LOCALES: Record<string, NumberLocale> = {
  en: { decimal: '.', units: EN_UNITS },
  tr: {
    decimal: ',',
    units: [
      [/^mr\b|^milyar/i, 1e9],
      [/^mn\b|^milyon/i, 1e6],
      [/^b\b|^bin\b/i, 1e3]
    ]
  },
  de: {
    decimal: ',',
    units: [
      [/^mrd\.?|^milliarde/i, 1e9],
      [/^mio\.?|^million/i, 1e6],
      [/^tsd\.?|^tausend/i, 1e3]
    ]
  },
  fr: {
    decimal: ',',
    units: [
      [/^md\b|^milliard/i, 1e9],
      [/^m\b|^million/i, 1e6],
      [/^k\b|^mille/i, 1e3]
    ]
  },
  es: {
    decimal: ',',
    units: [
      [/^mil\s*m/i, 1e9],
      [/^m\b|^mill/i, 1e6],
      [/^k\b|^mil\b/i, 1e3]
    ]
  },
  pt: {
    decimal: ',',
    units: [
      [/^bi\b|^bilh/i, 1e9],
      [/^mi\b|^milh/i, 1e6],
      [/^mil\b/i, 1e3]
    ]
  },
  it: {
    decimal: ',',
    units: [
      [/^mrd\b|^miliard/i, 1e9],
      [/^mln\b|^milion/i, 1e6],
      [/^k\b|^mila/i, 1e3]
    ]
  },
  ru: {
    decimal: ',',
    units: [
      [/^млрд/i, 1e9],
      [/^млн/i, 1e6],
      [/^тыс/i, 1e3]
    ]
  }
}

/**
 * Parses YouTube count strings such as "1,8 Mr görüntüleme", "450.014.286 görüntüleme",
 * "2.4M views", "1 B izleyici" for the given content language.
 */
export function parseCount(text: string | undefined, lang = 'en'): number | undefined {
  if (!text) return undefined
  const t = text.replace(/ | /g, ' ').trim()
  const m = t.match(/(\d[\d.,\s']*)\s*([^\d\s]*)/)
  if (!m) return undefined
  const locale = LOCALES[lang.slice(0, 2).toLowerCase()] ?? LOCALES.en
  const rawNum = m[1].trim()
  const rest = t.slice((m.index ?? 0) + m[1].length).trim()
  let multiplier = 1
  for (const [re, mult] of locale.units) {
    if (re.test(rest)) {
      multiplier = mult
      break
    }
  }
  if (multiplier === 1) {
    // no unit: thousands separators only
    const digits = rawNum.replace(/[^\d]/g, '')
    if (!digits) return undefined
    const n = parseInt(digits, 10)
    return Number.isFinite(n) ? n : undefined
  }
  let num = rawNum.replace(/[\s']/g, '')
  if (locale.decimal === ',') num = num.replace(/\./g, '').replace(',', '.')
  else num = num.replace(/,/g, '')
  const f = parseFloat(num)
  if (!Number.isFinite(f)) return undefined
  return Math.round(f * multiplier)
}

function firstInt(text: string | undefined): number | undefined {
  if (!text) return undefined
  const m = text.replace(/[.,\s](?=\d{3}\b)/g, '').match(/\d+/)
  return m ? parseInt(m[0], 10) : undefined
}

// ---------------------------------------------------------------------------
// Overlay / badge inspection
// ---------------------------------------------------------------------------

interface OverlayBadge {
  text: string
  style: string
  icon: string
}

function collectOverlayBadges(overlays: unknown): OverlayBadge[] {
  const out: OverlayBadge[] = []
  for (const o of arr(overlays)) {
    const lo = loose(o)
    if (!lo) continue
    // ThumbnailOverlayBadgeView / ThumbnailBottomOverlayView -> badges: ThumbnailBadgeView[]
    for (const b of arr(lo.badges)) {
      const lb = loose(b)
      if (!lb) continue
      out.push({ text: txt(lb.text), style: String(lb.badge_style ?? lb.style ?? ''), icon: String(lb.icon_name ?? '') })
    }
    // ThumbnailOverlayTimeStatus (legacy)
    if (isNode(o) && o.is(YTNodes.ThumbnailOverlayTimeStatus)) {
      out.push({ text: txt(o.text), style: String(o.style ?? ''), icon: String(o.icon_type ?? '') })
    }
  }
  return out
}

function badgesFromMetadataBadges(list: unknown): Badge[] {
  const out: Badge[] = []
  for (const b of arr(list)) {
    const lb = loose(b)
    if (!lb) continue
    const label = nonEmpty(txt(lb.label) || txt(lb.text) || txt(lb.tooltip))
    if (!label) continue
    out.push({ label, style: typeof lb.style === 'string' ? lb.style : undefined })
  }
  return out
}

function hasLiveFlag(badges: Array<{ style?: string; icon?: string }>): boolean {
  return badges.some((b) => /LIVE/i.test(b.style ?? '') || /^LIVE$/i.test(b.icon ?? ''))
}

function hasUpcomingFlag(badges: Array<{ style?: string; icon?: string }>): boolean {
  return badges.some((b) => /UPCOMING/i.test(b.style ?? '') || /UPCOMING/i.test(b.icon ?? ''))
}

function isVerifiedBadges(list: unknown): boolean {
  return arr(list).some((b) => /VERIFIED/i.test(String(loose(b)?.style ?? '')))
}

// ---------------------------------------------------------------------------
// Author helpers
// ---------------------------------------------------------------------------

interface AuthorInfo {
  channelId?: string
  channelName?: string
  channelAvatar?: string
  channelVerified?: boolean
}

function fromAuthor(a: unknown): AuthorInfo {
  const l = loose(a)
  if (!l) return {}
  const id = typeof l.id === 'string' && l.id.startsWith('UC') ? l.id : channelIdFromEndpoint(l.endpoint)
  const name = nonEmpty(txt(l.name))
  return {
    channelId: id,
    channelName: name,
    channelAvatar: bestThumbUrl(l.thumbnails) ?? fixUrl(typeof l.avatar_thumbnail_url === 'string' ? l.avatar_thumbnail_url : undefined),
    channelVerified: !!(l.is_verified || l.is_verified_artist) || isVerifiedBadges(l.badges) || undefined
  }
}

// ---------------------------------------------------------------------------
// Item mapping
// ---------------------------------------------------------------------------

function videoBase(id: string, title: string, thumbs: Thumbnail[]): VideoSummary {
  return { kind: 'video', id, title, thumbnails: thumbs.length ? thumbs : defaultVideoThumbs(id) }
}

function clean<T extends object>(o: T): T {
  for (const k of Object.keys(o) as Array<keyof T>) {
    if (o[k] === undefined) delete o[k]
  }
  return o
}

function finishVideo(v: VideoSummary, lang: string): VideoSummary {
  if (v.viewCountText && v.viewCount === undefined) v.viewCount = parseCount(v.viewCountText, lang)
  if (v.durationText && !v.duration) v.duration = parseDuration(v.durationText)
  if (!v.durationText && v.duration) v.durationText = formatSeconds(v.duration)
  return clean(v)
}

export function formatSeconds(total: number): string {
  const s = Math.max(0, Math.floor(total))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  const mm = h ? String(m).padStart(2, '0') : String(m)
  return (h ? `${h}:` : '') + `${mm}:${String(sec).padStart(2, '0')}`
}

interface Part {
  text: string
  endpoint?: NavigationEndpoint
}

function lockupRows(l: YTNodes.LockupView): { rows: Part[][]; badges: Badge[] } {
  const rows: Part[][] = []
  const badges: Badge[] = []
  const md = l.metadata?.metadata
  for (const row of md?.metadata_rows ?? []) {
    const parts: Part[] = []
    for (const p of row.metadata_parts ?? []) {
      const t = nonEmpty(txt(p.text))
      if (t) parts.push({ text: t, endpoint: p.text?.endpoint })
    }
    if (parts.length) rows.push(parts)
    for (const b of row.badges ?? []) {
      const label = nonEmpty(txt(loose(b)?.text))
      if (label) badges.push({ label, style: String(loose(b)?.style ?? '') || undefined })
    }
  }
  return { rows, badges }
}

function lockupThumbs(l: YTNodes.LockupView): { thumbs: Thumbnail[]; overlays: unknown } {
  const ci = l.content_image
  const lci = loose(ci)
  if (!ci || !lci) return { thumbs: [], overlays: [] }
  if (ci.is(YTNodes.CollectionThumbnailView)) {
    return { thumbs: mapThumbs(ci.primary_thumbnail?.image), overlays: ci.primary_thumbnail?.overlays ?? [] }
  }
  if (ci.is(YTNodes.ThumbnailView)) return { thumbs: mapThumbs(ci.image), overlays: ci.overlays }
  // DecoratedAvatarView or unknown
  const avatar = loose(lci.avatar)
  if (avatar) return { thumbs: mapThumbs(avatar.image), overlays: [] }
  return { thumbs: mapThumbs(lci.image), overlays: lci.overlays ?? [] }
}

function lockupAvatar(l: YTNodes.LockupView): { avatar?: string; channelId?: string } {
  const img = l.metadata?.image
  if (!img) return {}
  if (img.is(YTNodes.DecoratedAvatarView)) {
    return {
      avatar: bestThumbUrl(img.avatar?.image),
      channelId: channelIdFromEndpoint(img.renderer_context?.command_context?.on_tap)
    }
  }
  const li = loose(img)
  const first = arr(li?.avatars)[0]
  return { avatar: bestThumbUrl(loose(first)?.image) }
}

function tapEndpoint(l: YTNodes.LockupView): NavigationEndpoint | undefined {
  return l.renderer_context?.command_context?.on_tap
}

/** Generic lockup labels ("Playlist", "Updated today", "View full playlist"…) that are not channel names. */
const GENERIC_LOCKUP_LABEL_RE =
  /playlist|oynatma listesi|podcast|course|kurs|mix|album|albüm|updated|güncellendi|view full|tümünü|görüntüle|episodes|bölüm|\d/i

function plainChannelText(text: string | undefined): string | undefined {
  if (!text || GENERIC_LOCKUP_LABEL_RE.test(text)) return undefined
  return text
}

export function mapLockup(l: YTNodes.LockupView, lang: string): VideoSummary | PlaylistSummary | ChannelSummary | null {
  const id = l.content_id
  if (!id) return null
  const title = txt(l.metadata?.title)
  const { rows, badges } = lockupRows(l)
  const { thumbs, overlays } = lockupThumbs(l)
  const ob = collectOverlayBadges(overlays)
  const tap = tapEndpoint(l)
  const type = l.content_type

  if (type === 'CHANNEL') {
    const all = rows.flat()
    const handle = all.find((p) => p.text.startsWith('@'))?.text
    const subs = all.find((p) => p !== undefined && !p.text.startsWith('@') && /\d/.test(p.text))?.text
    return clean<ChannelSummary>({
      kind: 'channel',
      id,
      name: title,
      handle,
      avatar: thumbs[0]?.url,
      subscriberCountText: subs
    })
  }

  if (type === 'PLAYLIST' || type === 'ALBUM' || type === 'PODCAST' || type === 'SHOW' || type === 'COURSE') {
    const all = rows.flat()
    const chanPart = all.find((p) => channelIdFromEndpoint(p.endpoint))
    const countBadge = ob.find((b) => /\d/.test(b.text))
    const isMix = id.startsWith('RD') || ob.some((b) => /MIX/i.test(b.icon))
    const firstVideoId = payloadOf(tap).videoId
    const playlistId = id.startsWith('VL') ? id.slice(2) : id
    return clean<PlaylistSummary>({
      kind: 'playlist',
      id: playlistId,
      title,
      thumbnails: thumbs,
      videoCountText: countBadge?.text,
      videoCount: firstInt(countBadge?.text),
      channelId: chanPart ? channelIdFromEndpoint(chanPart.endpoint) : undefined,
      channelName: chanPart?.text ?? (isMix ? undefined : plainChannelText(rows[0]?.[0]?.text)),
      isMix: isMix || undefined,
      firstVideoId: typeof firstVideoId === 'string' ? firstVideoId : undefined
    })
  }

  if (type !== 'VIDEO' && type !== 'SHORT' && type !== 'MOVIE' && type !== 'CLIP' && type !== 'UNSPECIFIED') return null
  if (type === 'UNSPECIFIED' && !/^[\w-]{11}$/.test(id)) return null

  const avatar = lockupAvatar(l)
  // channel part: any part linking to a channel, else first row when the lockup has several rows
  let channelPart: Part | undefined
  for (const row of rows) {
    channelPart = row.find((p) => channelIdFromEndpoint(p.endpoint))
    if (channelPart) break
  }
  if (!channelPart && rows.length >= 2) channelPart = rows[0][0]
  const restRows = rows.map((r) => r.filter((p) => p !== channelPart)).filter((r) => r.length)
  const infoRow = restRows[0] ?? []
  const allBadges = [...ob, ...badges.map((b) => ({ style: b.style, icon: '' }))]
  const isLive = hasLiveFlag(allBadges)
  const isUpcoming = hasUpcomingFlag(allBadges)
  const tapName = loose(tap)?.name
  const isShort = type === 'SHORT' || tapName === 'reelWatchEndpoint'
  const viewPart = infoRow.find((p) => /\d/.test(p.text))
  const pubPart = infoRow.find((p) => p !== viewPart)
  const dur = l.duration
  const v = videoBase(id, title, thumbs)
  v.duration = dur?.seconds || undefined
  v.durationText = nonEmpty(dur?.text)
  v.viewCountText = isUpcoming && viewPart && !pubPart ? undefined : viewPart?.text
  v.publishedText = isUpcoming && viewPart && !pubPart ? viewPart.text : pubPart?.text
  v.channelId = channelIdFromEndpoint(channelPart?.endpoint) ?? avatar.channelId
  v.channelName = channelPart?.text
  v.channelAvatar = avatar.avatar
  v.isLive = isLive || undefined
  v.isUpcoming = isUpcoming || undefined
  v.isShort = isShort || undefined
  const extraBadges = badges.filter((b) => !/LIVE/i.test(b.style ?? ''))
  v.badges = extraBadges.length ? extraBadges : undefined
  return finishVideo(v, lang)
}

function mapShortsLockup(s: YTNodes.ShortsLockupView, lang: string): VideoSummary | null {
  const payload = payloadOf(s.on_tap_endpoint)
  let id = typeof payload.videoId === 'string' ? payload.videoId : undefined
  if (!id && s.entity_id) {
    const m = s.entity_id.match(/([\w-]{11})$/)
    if (m) id = m[1]
  }
  if (!id) return null
  const title = txt(s.overlay_metadata?.primary_text) || s.accessibility_text?.split(',')[0] || ''
  const thumbs = mapThumbs(s.thumbnail_view_model?.image?.length ? s.thumbnail_view_model.image : s.thumbnail)
  const v = videoBase(id, title, thumbs)
  // secondary text is "415 B görüntüleme" or "415 B görüntüleme · 2 gün önce"
  const secondary = nonEmpty(txt(s.overlay_metadata?.secondary_text))
  if (secondary) {
    const [views, published] = secondary.split(/\s+[•·]\s+/)
    v.viewCountText = nonEmpty(views)
    v.publishedText = nonEmpty(published)
  }
  v.isShort = true
  return finishVideo(v, lang)
}

function mapLegacyVideo(node: YTNode, lang: string): VideoSummary | null {
  if (node.is(YTNodes.Video)) {
    const id = node.video_id
    if (!id) return null
    const v = videoBase(id, txt(node.title), mapThumbs(node.thumbnails))
    Object.assign(v, fromAuthor(node.author))
    const dur = node.duration
    v.duration = dur.seconds || undefined
    v.durationText = nonEmpty(dur.text)
    v.viewCountText = nonEmpty(txt(node.view_count)) ?? nonEmpty(txt(node.short_view_count))
    v.publishedText = nonEmpty(txt(node.published))
    v.description = nonEmpty(node.description) ?? nonEmpty(txt(node.description_snippet))
    v.isLive = node.is_live || undefined
    v.isUpcoming = node.is_upcoming || undefined
    if (node.upcoming instanceof Date && !Number.isNaN(node.upcoming.getTime())) v.premiereTimestamp = node.upcoming.getTime()
    const tapName = loose(node.endpoint)?.name
    if (tapName === 'reelWatchEndpoint') v.isShort = true
    const b = badgesFromMetadataBadges(node.badges).filter((x) => !/LIVE/i.test(x.style ?? ''))
    v.badges = b.length ? b : undefined
    return finishVideo(v, lang)
  }
  if (node.is(YTNodes.CompactVideo)) {
    const id = node.video_id
    if (!id) return null
    const v = videoBase(id, txt(node.title), mapThumbs(node.thumbnails))
    Object.assign(v, fromAuthor(node.author))
    const dur = node.duration
    v.duration = dur.seconds || undefined
    v.durationText = nonEmpty(dur.text)
    v.viewCountText = nonEmpty(txt(node.view_count)) ?? nonEmpty(txt(node.short_view_count))
    v.publishedText = nonEmpty(txt(node.published))
    v.isLive = node.is_live || undefined
    return finishVideo(v, lang)
  }
  if (node.is(YTNodes.GridVideo)) {
    const id = node.video_id
    if (!id) return null
    const v = videoBase(id, txt(node.title), mapThumbs(node.thumbnails))
    Object.assign(v, fromAuthor(node.author))
    const ob = collectOverlayBadges(node.thumbnail_overlays)
    v.durationText = nonEmpty(txt(node.duration)) ?? ob.find((b) => /^\d+(:\d+)+$/.test(b.text))?.text
    v.viewCountText = nonEmpty(txt(node.views)) ?? nonEmpty(txt(node.short_view_count))
    v.publishedText = nonEmpty(txt(node.published))
    v.isLive = hasLiveFlag(ob) || undefined
    v.isUpcoming = node.is_upcoming || undefined
    if (node.upcoming instanceof Date && !Number.isNaN(node.upcoming.getTime())) v.premiereTimestamp = node.upcoming.getTime()
    return finishVideo(v, lang)
  }
  if (node.is(YTNodes.PlaylistVideo)) {
    const id = node.id
    if (!id) return null
    const v = videoBase(id, txt(node.title), mapThumbs(node.thumbnails))
    Object.assign(v, fromAuthor(node.author))
    v.duration = node.duration?.seconds || undefined
    v.durationText = nonEmpty(node.duration?.text)
    const info = txt(node.video_info)
    if (info) {
      const parts = info.split(/\s+[•·]\s+/)
      v.viewCountText = parts[0]
      v.publishedText = parts[1]
    }
    const idx = firstInt(txt(node.index))
    v.index = idx !== undefined ? idx - 1 : undefined
    v.isLive = node.is_live || undefined
    v.isUpcoming = node.is_upcoming || undefined
    if (node.upcoming instanceof Date && !Number.isNaN(node.upcoming.getTime())) v.premiereTimestamp = node.upcoming.getTime()
    return finishVideo(v, lang)
  }
  if (node.is(YTNodes.PlaylistPanelVideo)) {
    const id = node.video_id
    if (!id) return null
    const v = videoBase(id, txt(node.title), mapThumbs(node.thumbnail))
    v.channelName = nonEmpty(node.author) ?? node.artists?.map((a) => a.name).join(', ')
    v.channelId = node.artists?.find((a) => a.channel_id)?.channel_id
    v.duration = node.duration?.seconds || undefined
    v.durationText = nonEmpty(node.duration?.text)
    return finishVideo(v, lang)
  }
  if (node.is(YTNodes.ReelItem)) {
    const id = node.id
    if (!id) return null
    const v = videoBase(id, txt(node.title), mapThumbs(node.thumbnails))
    v.viewCountText = nonEmpty(txt(node.views))
    v.isShort = true
    return finishVideo(v, lang)
  }
  if (node.is(YTNodes.Movie) || node.is(YTNodes.CompactMovie)) {
    const id = node.id
    if (!id) return null
    const v = videoBase(id, txt(node.title), mapThumbs(node.thumbnails))
    Object.assign(v, fromAuthor(node.author))
    v.duration = node.duration?.seconds || undefined
    v.durationText = nonEmpty(node.duration?.text)
    v.publishedText = nonEmpty(txt(node.top_metadata_items))
    const b = badgesFromMetadataBadges(node.badges)
    v.badges = b.length ? b : undefined
    return finishVideo(v, lang)
  }
  if (node.is(YTNodes.EndScreenVideo)) {
    const id = node.id
    if (!id) return null
    const v = videoBase(id, txt(node.title), mapThumbs(node.thumbnails))
    Object.assign(v, fromAuthor(node.author))
    v.duration = node.duration?.seconds || undefined
    v.durationText = nonEmpty(node.duration?.text)
    v.viewCountText = nonEmpty(txt(node.short_view_count))
    return finishVideo(v, lang)
  }
  if (node.is(YTNodes.WatchCardCompactVideo)) {
    const p = payloadOf(loose(node)?.endpoint)
    const id = typeof p.videoId === 'string' ? p.videoId : undefined
    if (!id) return null
    const v = videoBase(id, txt(node.title), [])
    v.duration = node.duration?.seconds || undefined
    v.durationText = nonEmpty(node.duration?.text)
    const sub = txt(node.subtitle).split(/\s+[•·]\s+/)
    if (sub.length > 1) {
      v.viewCountText = sub[sub.length - 2]
      v.publishedText = sub[sub.length - 1]
    }
    return finishVideo(v, lang)
  }
  if (node.is(YTNodes.ChannelVideoPlayer)) {
    const id = node.id
    if (!id) return null
    const v = videoBase(id, txt(node.title), [])
    v.viewCountText = nonEmpty(txt(node.view_count))
    v.publishedText = nonEmpty(txt(node.published_time))
    v.description = nonEmpty(txt(node.description))
    return finishVideo(v, lang)
  }
  return null
}

function mapLegacyChannel(node: YTNode): ChannelSummary | null {
  if (node.is(YTNodes.Channel)) {
    const a = fromAuthor(node.author)
    const id = node.id || a.channelId
    if (!id) return null
    // YouTube now puts the handle into subscriber_count and the subscriber count into video_count.
    const subsText = txt(node.subscriber_count)
    const videosText = txt(node.video_count)
    let handle = handleFromEndpoint(node.endpoint)
    let subscriberCountText: string | undefined = subsText
    let videoCountText: string | undefined = videosText
    if (subsText.startsWith('@')) {
      handle = handle ?? subsText
      subscriberCountText = videosText
      videoCountText = undefined
    }
    return clean<ChannelSummary>({
      kind: 'channel',
      id,
      name: a.channelName ?? '',
      handle,
      avatar: a.channelAvatar,
      subscriberCountText: nonEmpty(subscriberCountText),
      videoCountText: nonEmpty(videoCountText),
      description: nonEmpty(txt(node.description_snippet)),
      verified: a.channelVerified
    })
  }
  if (node.is(YTNodes.GridChannel)) {
    const a = fromAuthor(node.author)
    const id = node.id || a.channelId
    if (!id) return null
    return clean<ChannelSummary>({
      kind: 'channel',
      id,
      name: a.channelName ?? '',
      avatar: a.channelAvatar,
      handle: handleFromEndpoint(node.endpoint),
      subscriberCountText: nonEmpty(txt(node.subscribers)),
      videoCountText: nonEmpty(txt(node.video_count)),
      verified: a.channelVerified
    })
  }
  return null
}

function mapLegacyPlaylist(node: YTNode): PlaylistSummary | null {
  if (node.is(YTNodes.Playlist) || node.is(YTNodes.GridPlaylist)) {
    const raw = node.id
    if (!raw) return null
    const id = raw.startsWith('VL') ? raw.slice(2) : raw
    const author = loose(node.author)
    const a = author && author.name !== undefined ? fromAuthor(author) : { channelName: nonEmpty(txt(node.author)) }
    const countText = nonEmpty(txt(node.video_count)) ?? nonEmpty(txt(node.video_count_short))
    let thumbs = mapThumbs(node.thumbnails)
    if (!thumbs.length) {
      const tr = loose(node.thumbnail_renderer)
      thumbs = mapThumbs(tr?.thumbnail ?? tr?.thumbnails)
    }
    const firstVideoId = payloadOf(node.endpoint).videoId
    return clean<PlaylistSummary>({
      kind: 'playlist',
      id,
      title: txt(node.title),
      thumbnails: thumbs,
      videoCountText: countText,
      videoCount: firstInt(countText),
      channelId: 'channelId' in a ? a.channelId : undefined,
      channelName: a.channelName,
      isMix: id.startsWith('RD') || undefined,
      firstVideoId: typeof firstVideoId === 'string' ? firstVideoId : undefined
    })
  }
  if (node.is(YTNodes.CompactStation)) {
    const p = payloadOf(node.endpoint)
    const id = typeof p.playlistId === 'string' ? p.playlistId : undefined
    if (!id) return null
    return clean<PlaylistSummary>({
      kind: 'playlist',
      id,
      title: txt(node.title),
      thumbnails: mapThumbs(node.thumbnail),
      videoCountText: nonEmpty(txt(node.video_count)),
      videoCount: firstInt(txt(node.video_count)),
      isMix: id.startsWith('RD') || undefined,
      firstVideoId: typeof p.videoId === 'string' ? p.videoId : undefined
    })
  }
  if (node.is(YTNodes.GridShow)) {
    const bid = browseIdOf(node.endpoint)
    if (!bid) return null
    const id = bid.startsWith('VL') ? bid.slice(2) : bid
    const tr = loose(node.thumbnail_renderer)
    return clean<PlaylistSummary>({
      kind: 'playlist',
      id,
      title: txt(node.title),
      thumbnails: mapThumbs(tr?.thumbnail ?? tr?.thumbnails),
      videoCountText: nonEmpty(txt(node.long_byline_text)),
      channelName: fromAuthor(node.author).channelName
    })
  }
  return null
}

function mapMusicItem(node: YTNode, lang: string): VideoSummary | PlaylistSummary | null {
  if (node.is(YTNodes.MusicResponsiveListItem)) {
    const t = node.item_type
    if ((t === 'video' || t === 'song' || t === 'non_music_track') && node.id) {
      const v = videoBase(node.id, node.title ?? '', mapThumbs(node.thumbnails))
      const people = node.artists ?? node.authors
      v.channelName = people?.map((p) => p.name).join(', ') || node.author?.name
      v.channelId = people?.find((p) => p.channel_id)?.channel_id ?? node.author?.channel_id
      v.duration = node.duration?.seconds || undefined
      v.durationText = nonEmpty(node.duration?.text)
      v.viewCountText = nonEmpty(node.views)
      return finishVideo(v, lang)
    }
    if (t === 'playlist' && node.id) {
      const id = node.id.startsWith('VL') ? node.id.slice(2) : node.id
      return clean<PlaylistSummary>({
        kind: 'playlist',
        id,
        title: node.title ?? '',
        thumbnails: mapThumbs(node.thumbnails),
        videoCountText: nonEmpty(node.item_count),
        videoCount: firstInt(node.item_count),
        channelName: node.author?.name
      })
    }
    return null
  }
  if (node.is(YTNodes.MusicTwoRowItem)) {
    const t = node.item_type
    if ((t === 'video' || t === 'song') && node.id) {
      const v = videoBase(node.id, txt(node.title), mapThumbs(node.thumbnail))
      v.channelName = node.artists?.map((a) => a.name).join(', ') || node.author?.name
      v.channelId = node.artists?.find((a) => a.channel_id)?.channel_id ?? node.author?.channel_id
      v.viewCountText = nonEmpty(node.views)
      return finishVideo(v, lang)
    }
    if (t === 'playlist' && node.id) {
      const id = node.id.startsWith('VL') ? node.id.slice(2) : node.id
      return clean<PlaylistSummary>({
        kind: 'playlist',
        id,
        title: txt(node.title),
        thumbnails: mapThumbs(node.thumbnail),
        videoCountText: nonEmpty(node.item_count ?? undefined),
        videoCount: firstInt(node.item_count ?? undefined),
        channelName: node.author?.name
      })
    }
  }
  return null
}

/** Maps a single list item node; returns null for anything that is not a video/channel/playlist. */
export function mapItem(node: unknown, lang = 'en'): VideoSummary | ChannelSummary | PlaylistSummary | null {
  if (!isNode(node)) return null
  try {
    if (node.is(YTNodes.LockupView)) return mapLockup(node, lang)
    if (node.is(YTNodes.ShortsLockupView)) return mapShortsLockup(node, lang)
    return mapLegacyVideo(node, lang) ?? mapLegacyChannel(node) ?? mapLegacyPlaylist(node) ?? mapMusicItem(node, lang)
  } catch (err) {
    console.warn('[yt] failed to map node', node.type, err)
    return null
  }
}

export function mapVideoItem(node: unknown, lang = 'en'): VideoSummary | null {
  const m = mapItem(node, lang)
  return m && m.kind === 'video' ? m : null
}

// ---------------------------------------------------------------------------
// Generic feed extraction (shelves, sections, grids, continuations)
// ---------------------------------------------------------------------------

const CONTAINER_KEYS = ['contents', 'content', 'items', 'videos', 'cards', 'sections', 'primary_contents', 'tabs', 'sub_threads']

const SKIP_TYPES = new Set([
  'ContinuationItem',
  'ContinuationItemView',
  'FeedFilterChipBar',
  'ChipCloud',
  'ChipBarView',
  'SortFilterSubMenu',
  'Menu',
  'BackgroundPromo',
  'FeedNudge',
  'Message',
  'ChannelSubMenu',
  'SearchRefinementCard',
  'ShowingResultsFor',
  'DidYouMean',
  'BackstagePostThread',
  'BackstagePost',
  'Post',
  'SharedPost',
  'CommentThread',
  'CommentView',
  'GameCard',
  'VideoAttributeView',
  'MacroMarkersListItem'
])

export interface Extracted {
  items: FeedItem[]
  continuation?: NavigationEndpoint
}

export interface ExtractOptions {
  /** 'keep' (default): titled groups become ShelfItems; 'flatten': all items in one list */
  shelves?: 'keep' | 'flatten'
  lang?: string
}

function shelfInfo(node: YTNode): { title: string; children: unknown[] } | null {
  if (node.is(YTNodes.Shelf)) return { title: txt(node.title), children: [node.content] }
  if (node.is(YTNodes.RichShelf)) return { title: txt(node.title), children: [node.contents] }
  if (node.is(YTNodes.ReelShelf)) return { title: txt(node.title), children: [node.items] }
  if (node.is(YTNodes.GridShelfView)) {
    const h = loose(node.header)
    return { title: txt(h?.headline ?? h?.title), children: [node.contents] }
  }
  if (node.is(YTNodes.HorizontalCardList)) {
    const h = loose(node.header)
    return { title: txt(h?.title), children: [node.cards] }
  }
  if (node.is(YTNodes.MusicCarouselShelf)) {
    return { title: txt(node.header?.title), children: [node.contents] }
  }
  const l = loose(node)
  if (!l) return null
  if (node.type === 'HorizontalShelfView') {
    return { title: txt(loose(l.header)?.title), children: [l.items] }
  }
  if (node.type === 'OfficialCardView') {
    const header = loose(l.header)
    const title = txt(loose(header?.title)?.text) || txt(header?.title)
    return { title, children: [l.contents] }
  }
  if (node.type === 'UniversalWatchCard') {
    const header = loose(l.header)
    return { title: txt(header?.title), children: [l.sections] }
  }
  return null
}

export function extractFeed(roots: unknown[], opts: ExtractOptions = {}): Extracted {
  const lang = opts.lang ?? 'en'
  const flatten = opts.shelves === 'flatten'
  const out: FeedItem[] = []
  let continuation: NavigationEndpoint | undefined
  const seen = new WeakSet<object>()

  const walk = (node: unknown, sink: FeedItem[], inShelf: boolean, depth: number): void => {
    if (depth > 14 || node === null || node === undefined) return
    if (Array.isArray(node)) {
      for (const n of node) walk(n, sink, inShelf, depth + 1)
      return
    }
    if (!isNode(node)) return
    if (seen.has(node)) return
    seen.add(node)

    if (node.is(YTNodes.ContinuationItem)) {
      if (!inShelf) continuation = node.button?.endpoint && Object.keys(payloadOf(node.button.endpoint)).length ? node.button.endpoint : node.endpoint
      return
    }
    if (node.is(YTNodes.ContinuationItemView)) {
      if (!inShelf) continuation = node.endpoint
      return
    }
    const mapped = mapItem(node, lang)
    if (mapped) {
      sink.push(mapped)
      return
    }
    if (SKIP_TYPES.has(node.type)) return

    const shelf = shelfInfo(node)
    if (shelf) {
      const inner: FeedItem[] = []
      walk(shelf.children, inner, true, depth + 1)
      const items: Array<VideoSummary | ChannelSummary | PlaylistSummary> = []
      for (const it of inner) {
        if (it.kind === 'shelf') items.push(...it.items)
        else items.push(it)
      }
      if (!items.length) return
      const title = nonEmpty(shelf.title)
      if (flatten || !title || inShelf) sink.push(...items)
      else sink.push({ kind: 'shelf', title, items } satisfies ShelfItem)
      return
    }

    const l = loose(node)
    if (!l) return
    for (const key of CONTAINER_KEYS) {
      if (key in l) walk(l[key], sink, inShelf, depth + 1)
    }
  }

  walk(roots, out, false, 0)
  return { items: dedupeFeed(out), continuation }
}

function itemKey(i: FeedItem): string {
  return i.kind === 'shelf' ? `shelf:${i.title}` : `${i.kind}:${i.id}`
}

export function dedupeFeed(items: FeedItem[]): FeedItem[] {
  const seen = new Set<string>()
  const out: FeedItem[] = []
  for (const i of items) {
    if (i.kind === 'shelf') {
      out.push(i)
      continue
    }
    const k = itemKey(i)
    if (seen.has(k)) continue
    seen.add(k)
    out.push(i)
  }
  return out
}

/** Flattens shelves into plain items (deduplicated). */
export function flattenFeed(items: FeedItem[]): Array<VideoSummary | ChannelSummary | PlaylistSummary> {
  const out: Array<VideoSummary | ChannelSummary | PlaylistSummary> = []
  const seen = new Set<string>()
  for (const i of items) {
    const list = i.kind === 'shelf' ? i.items : [i]
    for (const x of list) {
      const k = `${x.kind}:${x.id}`
      if (seen.has(k)) continue
      seen.add(k)
      out.push(x)
    }
  }
  return out
}

/** Root nodes of a continuation (or "reload") response. */
export function continuationRoots(resp: unknown): unknown[] {
  const r = loose(resp)
  if (!r) return []
  const roots: unknown[] = []
  for (const key of ['on_response_received_actions', 'on_response_received_endpoints', 'on_response_received_commands']) {
    for (const action of arr(r[key])) {
      const la = loose(action)
      if (la && 'contents' in la) roots.push(la.contents)
      else roots.push(action)
    }
  }
  if (r.continuation_contents) roots.push(r.continuation_contents)
  return roots
}

// ---------------------------------------------------------------------------
// Comments
// ---------------------------------------------------------------------------

const EDITED_RE = /\((edited|düzenlendi|bearbeitet|modifié|editado|modificato|изменено|bewerkt|redigerad|edytowano)\)/i

export function mapCommentView(c: YTNodes.CommentView, lang: string, repliesContinuation?: string): Comment {
  const a = loose(c.author)
  const published = nonEmpty(c.published_time)
  const replyCount = c.reply_count ? parseCount(c.reply_count, lang) : undefined
  return clean<Comment>({
    id: c.comment_id,
    authorName: nonEmpty(txt(a?.name)) ?? '',
    authorId: typeof a?.id === 'string' && a.id ? a.id : undefined,
    authorAvatar: bestThumbUrl(a?.thumbnails),
    authorIsChannelOwner: c.author_is_channel_owner || undefined,
    authorVerified: !!(a?.is_verified || a?.is_verified_artist) || undefined,
    content: txt(c.content),
    publishedText: published ? published.replace(EDITED_RE, '').trim() : undefined,
    likeCountText: nonEmpty(c.like_count),
    replyCount: replyCount || undefined,
    isPinned: c.is_pinned || undefined,
    isHearted: c.is_hearted || undefined,
    isEdited: (published ? EDITED_RE.test(published) : false) || undefined,
    repliesContinuation
  })
}

// ---------------------------------------------------------------------------
// Community posts
// ---------------------------------------------------------------------------

function postImages(att: unknown): string[] {
  if (!isNode(att)) return []
  if (att.is(YTNodes.BackstageImage)) {
    const u = bestThumbUrl(att.image)
    return u ? [u] : []
  }
  if (att.is(YTNodes.PostMultiImage)) {
    return att.images.map((i) => bestThumbUrl(i.image)).filter((u): u is string => !!u)
  }
  return []
}

export function mapPost(node: unknown, lang: string): CommunityPost | null {
  if (!isNode(node)) return null
  if (node.is(YTNodes.BackstagePostThread)) return mapPost(node.post, lang)
  if (node.is(YTNodes.SharedPost)) {
    const a = fromAuthor(node.author)
    const original = node.original_post ? mapPost(node.original_post, lang) : null
    const content = [txt(node.content), original ? `\n\n${original.authorName}: ${original.content}` : ''].join('').trim()
    return clean<CommunityPost>({
      id: node.id,
      authorName: a.channelName ?? '',
      authorAvatar: a.channelAvatar,
      content,
      publishedText: nonEmpty(txt(node.published)),
      images: original?.images ?? [],
      video: original?.video,
      poll: original?.poll
    })
  }
  if (node.is(YTNodes.BackstagePost) || node.is(YTNodes.Post)) {
    const a = fromAuthor(node.author)
    const att = node.attachment
    let video: VideoSummary | undefined
    let poll: CommunityPost['poll']
    if (isNode(att)) {
      if (att.is(YTNodes.Poll)) {
        poll = {
          choices: att.choices.map((c) => ({
            text: txt(c.text),
            percent: nonEmpty(txt(c.vote_percentage_if_not_selected)) ?? nonEmpty(txt(c.vote_percentage_if_selected))
          })),
          totalVotes: nonEmpty(txt(att.total_votes))
        }
      } else {
        video = mapVideoItem(att, lang) ?? undefined
      }
    }
    const replyBtn = node.action_buttons?.reply_button
    return clean<CommunityPost>({
      id: node.id,
      authorName: a.channelName ?? '',
      authorAvatar: a.channelAvatar,
      content: txt(node.content),
      publishedText: nonEmpty(txt(node.published)),
      likeCountText: nonEmpty(txt(node.vote_count)),
      commentCountText: replyBtn ? nonEmpty(txt(loose(replyBtn)?.text)) : undefined,
      images: postImages(att),
      video,
      poll
    })
  }
  return null
}

/** Finds all posts below the given roots, in document order. */
export function extractPosts(roots: unknown[], lang: string): { items: CommunityPost[]; continuation?: NavigationEndpoint } {
  const items: CommunityPost[] = []
  let continuation: NavigationEndpoint | undefined
  const seen = new Set<string>()
  const walk = (node: unknown, depth: number): void => {
    if (depth > 12 || !node) return
    if (Array.isArray(node)) {
      for (const n of node) walk(n, depth + 1)
      return
    }
    if (!isNode(node)) return
    if (node.is(YTNodes.ContinuationItem)) {
      continuation = node.button?.endpoint && Object.keys(payloadOf(node.button.endpoint)).length ? node.button.endpoint : node.endpoint
      return
    }
    if (node.is(YTNodes.ContinuationItemView)) {
      continuation = node.endpoint
      return
    }
    if (node.is(YTNodes.BackstagePostThread) || node.is(YTNodes.BackstagePost) || node.is(YTNodes.Post) || node.is(YTNodes.SharedPost)) {
      const p = mapPost(node, lang)
      if (p && !seen.has(p.id)) {
        seen.add(p.id)
        items.push(p)
      }
      return
    }
    const l = loose(node)
    if (!l) return
    for (const key of ['contents', 'content', 'items']) if (key in l) walk(l[key], depth + 1)
  }
  walk(roots, 0)
  return { items, continuation }
}
