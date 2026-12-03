// ============================================================================
// TekilaTube — local YouTube backend (youtubei.js / Innertube). Default backend.
//
// Continuations: server-side continuation endpoints are kept in an in-memory
// LRU map keyed by a random token ("lt:<uuid>") which is what the renderer
// receives. Every continuation is executed generically
// (NavigationEndpoint.call → parse → extract), which works for search, feeds,
// channel tabs, playlists, related videos and comments alike.
// ============================================================================

import { randomUUID } from 'crypto'
import { YTNodes, YT } from 'youtubei.js'
import type { Innertube } from 'youtubei.js'
import type {
  SearchFilters,
  SearchResult,
  VideoDetails,
  StreamData,
  CommentsPage,
  CommentSort,
  Comment,
  ChannelDetails,
  ChannelTab,
  ChannelTabContent,
  ChannelVideoSort,
  PlaylistDetails,
  Paged,
  VideoSummary,
  PlaylistSummary,
  ChannelSummary,
  FeedItem,
  ShelfItem,
  TrendingTab,
  UrlResolution,
  Chapter,
  CaptionTrack,
  StoryboardInfo,
  CommunityPost
} from '../../shared/types'
import type { YoutubeBackend } from './backend'
import { getInnertube, currentLang, apiFetch } from './client'
import { getSettings } from '../store'
import { fetchStreams, PlayabilityError } from './streams'
import {
  txt,
  loose,
  isNode,
  mapThumbs,
  bestThumbUrl,
  defaultVideoThumbs,
  payloadOf,
  parseCount,
  extractFeed,
  flattenFeed,
  continuationRoots,
  mapCommentView,
  extractPosts,
  mapItem,
  type Extracted
} from './mappers'

type NavigationEndpoint = YTNodes.NavigationEndpoint
type ChannelFeed = Awaited<ReturnType<Innertube['getChannel']>>
type Loose = Record<string, unknown>
type WatchInfo = Awaited<ReturnType<Innertube['getInfo']>>
type PlaylistFeed = Awaited<ReturnType<Innertube['getPlaylist']>>

// ---------------------------------------------------------------------------
// Continuation token store (LRU)
// ---------------------------------------------------------------------------

const TOKEN_PREFIX = 'lt:'
const TOKEN_CAP = 200

type TokenEntry =
  | { kind: 'endpoint'; ep: NavigationEndpoint }
  | { kind: 'nodes'; nodes: unknown[]; next?: NavigationEndpoint }
  | { kind: 'watchNext'; info: WatchInfo; result?: Promise<Paged<VideoSummary | PlaylistSummary>> }
  | { kind: 'playlist'; playlist: PlaylistFeed; offset: number; result?: Promise<Paged<VideoSummary>> }

const tokens = new Map<string, TokenEntry>()

function putToken(entry: TokenEntry): string {
  const token = TOKEN_PREFIX + randomUUID()
  tokens.set(token, entry)
  while (tokens.size > TOKEN_CAP) {
    const oldest = tokens.keys().next().value
    if (oldest === undefined) break
    tokens.delete(oldest)
  }
  return token
}

function tokenFor(ep: NavigationEndpoint | undefined): string | undefined {
  if (!ep) return undefined
  if (!ep.payload || !Object.keys(ep.payload).length) return undefined
  return putToken({ kind: 'endpoint', ep })
}

function takeToken(token: string): TokenEntry {
  const entry = tokens.get(token)
  if (!entry) throw new Error('CONTINUATION_EXPIRED')
  // refresh LRU position
  tokens.delete(token)
  tokens.set(token, entry)
  return entry
}

/** True when the token was issued by the local backend. */
export function isLocalToken(token: unknown): boolean {
  return typeof token === 'string' && token.startsWith(TOKEN_PREFIX)
}

async function runEndpoint(ep: NavigationEndpoint): Promise<unknown[]> {
  const yt = await getInnertube()
  const resp = await ep.call(yt.actions, { parse: true })
  return continuationRoots(resp)
}

async function continueFeed(token: string, flatten: boolean): Promise<Extracted> {
  const entry = takeToken(token)
  if (entry.kind !== 'endpoint') throw new Error('CONTINUATION_EXPIRED')
  const roots = await runEndpoint(entry.ep)
  return extractFeed(roots, { lang: currentLang(), shelves: flatten ? 'flatten' : 'keep' })
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function appLang(): 'tr' | 'en' {
  try {
    return getSettings().language === 'en' ? 'en' : 'tr'
  } catch {
    return 'tr'
  }
}

function L(tr: string, en: string): string {
  return appLang() === 'en' ? en : tr
}

function nonEmpty(s: string | undefined | null): string | undefined {
  const v = (s ?? '').trim()
  return v && v !== 'N/A' ? v : undefined
}

function cleanObj<T extends object>(o: T): T {
  for (const k of Object.keys(o) as Array<keyof T>) if (o[k] === undefined) delete o[k]
  return o
}

function onlyVideos(items: FeedItem[]): VideoSummary[] {
  return flattenFeed(items).filter((i): i is VideoSummary => i.kind === 'video')
}

function onlyPlaylists(items: FeedItem[]): PlaylistSummary[] {
  return flattenFeed(items).filter((i): i is PlaylistSummary => i.kind === 'playlist')
}

function relatedOnly(items: FeedItem[]): Array<VideoSummary | PlaylistSummary> {
  return flattenFeed(items).filter((i): i is VideoSummary | PlaylistSummary => i.kind === 'video' || i.kind === 'playlist')
}

function isChannelId(id: string): boolean {
  return /^UC[\w-]{22}$/.test(id)
}

/** Simple TTL cache. */
class TtlCache<V> {
  private map = new Map<string, { v: V; at: number }>()
  constructor(
    private ttl: number,
    private cap = 50
  ) {}
  get(key: string): V | undefined {
    const e = this.map.get(key)
    if (!e) return undefined
    if (Date.now() - e.at > this.ttl) {
      this.map.delete(key)
      return undefined
    }
    return e.v
  }
  set(key: string, v: V): void {
    this.map.set(key, { v, at: Date.now() })
    while (this.map.size > this.cap) {
      const k = this.map.keys().next().value
      if (k === undefined) break
      this.map.delete(k)
    }
  }
  clear(): void {
    this.map.clear()
  }
}

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

function varint(n: number): number[] {
  const out: number[] = []
  let v = n >>> 0
  while (v > 127) {
    out.push((v & 127) | 128)
    v >>>= 7
  }
  out.push(v)
  return out
}

function pbVarint(field: number, value: number): number[] {
  return [...varint(field << 3), ...varint(value)]
}

function pbMessage(field: number, bytes: number[]): number[] {
  return [...varint((field << 3) | 2), ...varint(bytes.length), ...bytes]
}

const FEATURE_FIELDS: Record<string, number> = {
  hd: 4,
  subtitles: 5,
  creative_commons: 6,
  '3d': 7,
  live: 8,
  '4k': 14,
  '360': 15,
  location: 23,
  hdr: 25,
  vr180: 26
}

/**
 * Encodes YouTube's search "sp" params (SearchFilter protobuf). youtubei.js'
 * built-in filters lack the sort orders (rating / upload date) and "last
 * hour", so the message is encoded here (verified live).
 */
export function encodeSearchParams(f: SearchFilters | undefined): string | undefined {
  if (!f) return undefined
  const sort = { relevance: 0, rating: 1, upload_date: 2, view_count: 3 }[f.sort ?? 'relevance'] ?? 0
  const date = { any: 0, hour: 1, today: 2, week: 3, month: 4, year: 5 }[f.date ?? 'any'] ?? 0
  const type = { all: 0, video: 1, channel: 2, playlist: 3, movie: 4, shorts: 9 }[f.type ?? 'all'] ?? 0
  const duration = { any: 0, short: 4, long: 2, medium: 5 }[f.duration ?? 'any'] ?? 0
  const filters: number[] = []
  if (date) filters.push(...pbVarint(1, date))
  if (type) filters.push(...pbVarint(2, type))
  if (duration) filters.push(...pbVarint(3, duration))
  const feats = [...new Set(f.features ?? [])]
    .map((x) => FEATURE_FIELDS[x])
    .filter((n): n is number => !!n)
    .sort((a, b) => a - b)
  for (const field of feats) filters.push(...pbVarint(field, 1))
  const bytes: number[] = []
  if (sort) bytes.push(...pbVarint(1, sort))
  if (filters.length) bytes.push(...pbMessage(2, filters))
  if (!bytes.length) return undefined
  return Buffer.from(bytes).toString('base64')
}

function searchExtras(roots: unknown[]): { corrected?: string } {
  let corrected: string | undefined
  const walk = (n: unknown, depth: number): void => {
    if (corrected || depth > 6 || !n) return
    if (Array.isArray(n)) {
      for (const x of n) walk(x, depth + 1)
      return
    }
    if (!isNode(n)) return
    if (n.is(YTNodes.DidYouMean) || n.is(YTNodes.ShowingResultsFor)) {
      corrected = nonEmpty(txt(n.corrected_query))
      return
    }
    const l = loose(n)
    if (l) for (const k of ['contents', 'content']) if (k in l) walk(l[k], depth + 1)
  }
  walk(roots, 0)
  return { corrected }
}

async function search(query: string, filters?: SearchFilters): Promise<SearchResult> {
  const q = query.trim()
  if (!q) return { items: [] }
  const yt = await getInnertube()
  const params = encodeSearchParams(filters)
  const payload: Record<string, string> = { query: q }
  if (params) payload.params = params
  const ep = new YTNodes.NavigationEndpoint({ searchEndpoint: payload })
  const raw = await ep.call(yt.actions)
  const s = new YT.Search(yt.actions, raw)
  const sectionList = s.page.contents_memo?.getType(YTNodes.SectionList)?.[0]
  const roots: unknown[] = sectionList ? [sectionList.contents] : [s.results]
  const ex = extractFeed(roots, { lang: currentLang(), shelves: filters?.type === 'shorts' ? 'flatten' : 'keep' })
  const extras = searchExtras(roots)
  return cleanObj<SearchResult>({
    items: ex.items,
    continuation: tokenFor(ex.continuation),
    correctedQuery: extras.corrected,
    estimatedResults: s.estimated_results || undefined,
    refinements: s.refinements?.length ? s.refinements.slice(0, 20) : undefined
  })
}

async function searchContinuation(token: string): Promise<SearchResult> {
  const ex = await continueFeed(token, false)
  return cleanObj<SearchResult>({ items: ex.items, continuation: tokenFor(ex.continuation) })
}

async function suggestions(query: string): Promise<string[]> {
  const q = query.trim()
  if (!q) return []
  let hl = 'en'
  let gl = 'US'
  try {
    const s = getSettings()
    hl = s.contentLanguage || hl
    gl = (s.region || gl).toUpperCase()
  } catch {
    /* defaults */
  }
  // youtubei.js' getSearchSuggestions decodes the (ISO-8859-x) answer as UTF-8,
  // which garbles Turkish characters; request UTF-8 explicitly instead.
  const url = new URL('https://suggestqueries-clients6.youtube.com/complete/search')
  url.searchParams.set('client', 'youtube')
  url.searchParams.set('ds', 'yt')
  url.searchParams.set('hl', hl)
  url.searchParams.set('gl', gl)
  url.searchParams.set('ie', 'utf-8')
  url.searchParams.set('oe', 'utf-8')
  url.searchParams.set('q', q)
  try {
    const res = await apiFetch(url.toString())
    if (!res.ok) throw new Error(`status code ${res.status}`)
    const text = await res.text()
    const start = text.indexOf('(')
    const end = text.lastIndexOf(')')
    const json = start >= 0 && end > start ? text.slice(start + 1, end) : text
    const data = JSON.parse(json) as [string, Array<[string, ...unknown[]]>]
    return (data[1] ?? [])
      .map((x) => (Array.isArray(x) ? String(x[0] ?? '') : String(x)))
      .filter((x) => x.trim())
      .slice(0, 12)
  } catch (err) {
    console.warn('[yt] suggestions failed:', err instanceof Error ? err.message : err)
    return []
  }
}

// ---------------------------------------------------------------------------
// Video
// ---------------------------------------------------------------------------

type VideoInfo = Awaited<ReturnType<Innertube['getInfo']>>

function chaptersFromMarkers(info: VideoInfo): Chapter[] {
  const bar = info.player_overlays?.decorated_player_bar?.player_bar
  const markers = bar?.markers_map ?? []
  const pick =
    markers.find((m) => m.marker_key === 'DESCRIPTION_CHAPTERS' && m.value?.chapters?.length) ??
    markers.find((m) => m.value?.chapters?.length)
  const list = pick?.value?.chapters ?? []
  return list
    .map((c) =>
      cleanObj<Chapter>({
        title: txt(c.title),
        start: Math.max(0, Math.round((c.time_range_start_millis ?? 0) / 1000)),
        thumbnail: bestThumbUrl(c.thumbnail)
      })
    )
    .filter((c) => c.title)
}

function chaptersFromMacroMarkers(info: VideoInfo): Chapter[] {
  const out: Chapter[] = []
  const panels = (info.engagement_panels ?? [])
    .filter((p) => /macro-markers/i.test(p.panel_identifier ?? ''))
    .sort((a, b) => Number(/auto-chapters/i.test(a.panel_identifier ?? '')) - Number(/auto-chapters/i.test(b.panel_identifier ?? '')))
  for (const panel of panels) {
    const content = loose(panel.content)
    for (const item of (content?.contents as unknown[]) ?? []) {
      if (!isNode(item) || !item.is(YTNodes.MacroMarkersListItem)) continue
      const start = payloadOf(item.on_tap_endpoint).startTimeSeconds
      const title = txt(item.title)
      if (!title) continue
      out.push(
        cleanObj<Chapter>({
          title,
          start: typeof start === 'number' ? start : parseTimestamp(txt(item.time_description)) ?? 0,
          thumbnail: bestThumbUrl(item.thumbnail)
        })
      )
    }
    if (out.length) break
  }
  return out
}

function parseTimestamp(text: string): number | null {
  const m = text.trim().match(/^(?:(\d+):)?(\d{1,2}):(\d{2})$/)
  if (!m) return null
  return (m[1] ? parseInt(m[1], 10) * 3600 : 0) + parseInt(m[2], 10) * 60 + parseInt(m[3], 10)
}

/** YouTube-style chapters from a description (first at 0:00, ascending, ≥ 2 entries). */
export function chaptersFromDescription(description: string, duration: number): Chapter[] {
  const out: Chapter[] = []
  const re = /^\s*[[(]?((?:\d+:)?\d{1,2}:\d{2})[\])]?\s*(?:[-–—:|•·]\s*)?(.+?)\s*$/
  const reTrailing = /^\s*(.+?)\s*[-–—:|•·]?\s*[[(]?((?:\d+:)?\d{1,2}:\d{2})[\])]?\s*$/
  for (const line of description.split(/\r?\n/)) {
    let m = line.match(re)
    let ts: string | undefined
    let title: string | undefined
    if (m) {
      ts = m[1]
      title = m[2]
    } else {
      m = line.match(reTrailing)
      if (m) {
        ts = m[2]
        title = m[1]
      }
    }
    if (!ts || !title) continue
    const start = parseTimestamp(ts)
    if (start === null) continue
    if (duration && start > duration) continue
    title = title.replace(/^[-–—:|•·\s]+/, '').trim()
    if (!title) continue
    out.push({ title, start })
  }
  if (out.length < 2 || out[0].start > 1) return []
  for (let i = 1; i < out.length; i++) if (out[i].start <= out[i - 1].start) return []
  return out
}

function mapCaptions(info: VideoInfo): CaptionTrack[] {
  const tracks = info.captions?.caption_tracks ?? []
  return tracks.map((t) =>
    cleanObj<CaptionTrack>({
      url: t.base_url,
      languageCode: t.language_code,
      label: txt(t.name) || t.language_code,
      isAutoGenerated: t.kind === 'asr' || /^a\./.test(t.vss_id ?? ''),
      isTranslatable: t.is_translatable || undefined
    })
  )
}

function mapStoryboard(info: VideoInfo): StoryboardInfo | undefined {
  const sb = info.storyboards
  if (!sb || !sb.is(YTNodes.PlayerStoryboardSpec)) return undefined
  const boards = sb.boards.filter((b) => b.interval > 0 && b.storyboard_count > 0 && b.template_url)
  if (!boards.length) return undefined
  const best = boards.reduce((a, b) => (b.thumbnail_width * b.thumbnail_height > a.thumbnail_width * a.thumbnail_height ? b : a))
  return {
    templateUrl: best.template_url,
    thumbnailWidth: best.thumbnail_width,
    thumbnailHeight: best.thumbnail_height,
    columns: best.columns,
    rows: best.rows,
    count: best.thumbnail_count,
    interval: best.interval,
    storyboardCount: best.storyboard_count
  }
}

function extraInfoOf(info: VideoInfo): Array<{ title: string; value: string }> {
  const out: Array<{ title: string; value: string }> = []
  const seen = new Set<string>()
  const push = (title: string, value: string): void => {
    const t = title.trim()
    const v = value.trim()
    if (!t || !v) return
    const key = `${t}\u0000${v}`
    if (seen.has(key)) return
    seen.add(key)
    out.push({ title: t, value: v })
  }
  // Structured description: music section (localized labels from YouTube)
  for (const panel of info.engagement_panels ?? []) {
    const content = panel.content
    if (!content || !content.is(YTNodes.StructuredDescriptionContent)) continue
    for (const item of content.items ?? []) {
      if (item.is(YTNodes.VideoDescriptionMusicSection)) {
        for (const lockup of item.carousel_lockups ?? []) {
          for (const row of lockup.info_rows ?? []) {
            push(txt(row.title), txt(row.default_metadata) || txt(row.expanded_metadata))
          }
        }
      } else if (item.is(YTNodes.VideoDescriptionGamingSection)) {
        for (const media of item.media_lockups ?? []) {
          const lm = loose(media)
          const title = txt(lm?.title)
          if (title) push(txt(item.section_title) || L('Oyun', 'Game'), title)
        }
      }
    }
  }
  // Legacy metadata rows (game, licenses, ...)
  for (const row of info.secondary_info?.metadata?.rows ?? []) {
    if (row.is(YTNodes.MetadataRow)) {
      push(txt(row.title), row.contents.map((c) => txt(c)).filter(Boolean).join(', '))
    } else if (row.is(YTNodes.RichMetadataRow)) {
      for (const c of row.contents ?? []) {
        if (c.is(YTNodes.RichMetadata)) push(txt(c.subtitle) || L('Oyun', 'Game'), txt(c.title))
      }
    }
  }
  if (info.game_info?.title) {
    const year = txt(info.game_info.release_year)
    push(L('Oyun', 'Game'), txt(info.game_info.title) + (year ? ` (${year})` : ''))
  }
  if (!out.length) {
    for (const t of info.music_tracks ?? []) {
      if (t.song) push(L('Şarkı', 'Song'), t.song)
      if (t.artist) push(L('Sanatçı', 'Artist'), t.artist)
      if (t.album) push(L('Albüm', 'Album'), t.album)
      if (t.license) push(L('Lisans', 'Licenses'), t.license)
    }
  }
  if (info.basic_info.category) push(L('Kategori', 'Category'), info.basic_info.category)
  return out
}

function commentCountOf(info: VideoInfo): string | undefined {
  for (const panel of info.engagement_panels ?? []) {
    if (!/comments/i.test(panel.panel_identifier ?? '')) continue
    const h = panel.header
    const t = nonEmpty(txt(h?.contextual_info))
    if (t) return t
  }
  const ep = loose(info.comments_entry_point_header)
  return nonEmpty(txt(ep?.comment_count))
}

function handleFromUrl(url: string | undefined | null): string | undefined {
  if (!url) return undefined
  const m = url.match(/\/(@[^/?#]+)/)
  return m ? decodeURIComponent(m[1]) : undefined
}

function emptyStreams(): StreamData {
  return { formats: [], source: 'local:none' }
}

async function video(id: string): Promise<VideoDetails> {
  const yt = await getInnertube()
  const [infoRes, streamsRes] = await Promise.allSettled([yt.getInfo(id), fetchStreams(yt, id, 0)])
  if (infoRes.status === 'rejected') {
    if (streamsRes.status === 'rejected' && streamsRes.reason instanceof PlayabilityError) throw streamsRes.reason
    throw infoRes.reason
  }
  const info = infoRes.value
  const b = info.basic_info
  const primary = info.primary_info
  const secondary = info.secondary_info
  const owner = secondary?.owner
  const lang = currentLang()

  const description = b.short_description || txt(secondary?.description) || ''
  const duration = b.duration ?? 0

  let chapters = chaptersFromMarkers(info)
  if (!chapters.length) chapters = chaptersFromMacroMarkers(info)
  if (!chapters.length) chapters = chaptersFromDescription(description, duration)

  const related = extractFeed([info.watch_next_feed ?? []], { lang, shelves: 'flatten' })

  let likeCountText: string | undefined
  for (const btn of primary?.menu?.top_level_buttons ?? []) {
    if (btn.is(YTNodes.SegmentedLikeDislikeButtonView)) likeCountText = nonEmpty(btn.short_like_count)
  }

  const viewCountNode = primary?.view_count
  const viewCountText = nonEmpty(txt(viewCountNode?.view_count)) ?? nonEmpty(txt(viewCountNode?.short_view_count))

  const hashtags = (txt(primary?.super_title_link).match(/#[^\s#]+/g) ?? []).map((h) => h.slice(1))

  const ps = info.playability_status
  const psReason = ps && ps.status !== 'OK' ? ps.reason || ps.status : undefined

  let streams: StreamData = emptyStreams()
  let playabilityError: string | undefined
  if (streamsRes.status === 'fulfilled') {
    streams = streamsRes.value
  } else {
    const err = streamsRes.reason
    playabilityError = err instanceof PlayabilityError ? err.message : psReason
    if (!playabilityError && b.is_upcoming) playabilityError = psReason
  }
  if (!playabilityError && b.is_upcoming && !streams.hlsUrl && !streams.dashManifest && !streams.formats.length) {
    playabilityError = psReason
  }

  const ageRestricted =
    !!ps &&
    ps.status !== 'OK' &&
    /age|yaş|inappropriate|uygunsuz|confirm your|doğrula/i.test(`${ps.reason ?? ''}`) &&
    ps.status === 'LOGIN_REQUIRED'

  const start = b.start_timestamp instanceof Date && !Number.isNaN(b.start_timestamp.getTime()) ? b.start_timestamp.getTime() : undefined

  const author = owner?.author
  const details: VideoDetails = {
    id,
    title: b.title || txt(primary?.title),
    description,
    thumbnails: mapThumbs(b.thumbnail).length ? mapThumbs(b.thumbnail) : defaultVideoThumbs(id),
    duration,
    viewCount: b.view_count ?? parseCount(viewCountText, lang),
    viewCountText,
    likeCount: b.like_count,
    likeCountText,
    publishedText: nonEmpty(txt(primary?.relative_date)),
    publishDate: nonEmpty(txt(primary?.published)) ?? nonEmpty(b.publish_date?.slice(0, 10)),
    channelId: b.channel_id || author?.id || '',
    channelName: b.author || author?.name || '',
    channelAvatar: bestThumbUrl(author?.thumbnails),
    channelHandle: handleFromUrl(b.channel?.url) ?? handleFromUrl(author?.url),
    channelVerified: !!(author?.is_verified || author?.is_verified_artist) || undefined,
    subscriberCountText: nonEmpty(txt(owner?.subscriber_count)),
    keywords: b.keywords ?? [],
    category: b.category ?? undefined,
    isLive: !!b.is_live,
    isUpcoming: !!b.is_upcoming,
    isPostLiveDvr: b.is_post_live_dvr || undefined,
    isLiveContent: b.is_live_content || undefined,
    premiereTimestamp: b.is_upcoming ? start : undefined,
    isFamilySafe: b.is_family_safe,
    isUnlisted: b.is_unlisted,
    ageRestricted: ageRestricted || undefined,
    chapters,
    captions: mapCaptions(info),
    storyboard: mapStoryboard(info),
    related: relatedOnly(related.items),
    relatedContinuation:
      tokenFor(related.continuation) ?? (info.wn_has_continuation ? putToken({ kind: 'watchNext', info }) : undefined),
    commentCountText: commentCountOf(info),
    extraInfo: undefined,
    hashtags: hashtags.length ? hashtags : undefined,
    streams,
    playabilityError
  }
  const extra = extraInfoOf(info)
  details.extraInfo = extra.length ? extra : undefined
  return cleanObj(details)
}

async function streams(id: string, attempt = 0): Promise<StreamData> {
  const yt = await getInnertube()
  return fetchStreams(yt, id, attempt)
}

async function relatedContinuation(token: string): Promise<Paged<VideoSummary | PlaylistSummary>> {
  const entry = takeToken(token)
  if (entry.kind === 'watchNext') {
    // youtubei.js keeps the watch-next continuation private inside VideoInfo;
    // the result is memoised so that a retried token does not skip a page.
    if (!entry.result) {
      const run = async (): Promise<Paged<VideoSummary | PlaylistSummary>> => {
        const next = await entry.info.getWatchNextContinuation()
        const ex = extractFeed([next.watch_next_feed ?? []], { lang: currentLang(), shelves: 'flatten' })
        const cont =
          tokenFor(ex.continuation) ?? (next.wn_has_continuation ? putToken({ kind: 'watchNext', info: next }) : undefined)
        return cleanObj({ items: relatedOnly(ex.items), continuation: cont })
      }
      entry.result = run()
      entry.result.catch(() => {
        entry.result = undefined
      })
    }
    return entry.result
  }
  if (entry.kind !== 'endpoint') throw new Error('CONTINUATION_EXPIRED')
  const roots = await runEndpoint(entry.ep)
  const ex = extractFeed(roots, { lang: currentLang(), shelves: 'flatten' })
  return cleanObj({ items: relatedOnly(ex.items), continuation: tokenFor(ex.continuation) })
}

// ---------------------------------------------------------------------------
// Comments
// ---------------------------------------------------------------------------

function repliesTokenOf(thread: YTNodes.CommentThread): string | undefined {
  const data = thread.comment_replies_data
  if (!data) return undefined
  const all = [...(data.sub_threads ?? []), ...(data.contents ?? [])]
  const prepopulated = all.filter((n) => n.is(YTNodes.CommentThread) || n.is(YTNodes.CommentView))
  const cont = all.find((n): n is YTNodes.ContinuationItem => n.is(YTNodes.ContinuationItem))
  const contEp = cont ? (cont.button?.endpoint && Object.keys(cont.button.endpoint.payload ?? {}).length ? cont.button.endpoint : cont.endpoint) : undefined
  if (prepopulated.length) return putToken({ kind: 'nodes', nodes: prepopulated, next: contEp })
  return tokenFor(contEp)
}

function extractComments(roots: unknown[], lang: string): { items: Comment[]; continuation?: NavigationEndpoint } {
  const items: Comment[] = []
  const seen = new Set<string>()
  let continuation: NavigationEndpoint | undefined
  const walk = (n: unknown, depth: number): void => {
    if (depth > 10 || !n) return
    if (Array.isArray(n)) {
      for (const x of n) walk(x, depth + 1)
      return
    }
    if (!isNode(n)) return
    if (n.is(YTNodes.CommentThread)) {
      const c = n.comment
      if (c && !seen.has(c.comment_id)) {
        seen.add(c.comment_id)
        items.push(mapCommentView(c, lang, n.has_replies ? repliesTokenOf(n) : undefined))
      }
      return
    }
    if (n.is(YTNodes.CommentView)) {
      if (!seen.has(n.comment_id)) {
        seen.add(n.comment_id)
        items.push(mapCommentView(n, lang))
      }
      return
    }
    if (n.is(YTNodes.ContinuationItem)) {
      const ep = n.button?.endpoint && Object.keys(n.button.endpoint.payload ?? {}).length ? n.button.endpoint : n.endpoint
      if (ep && Object.keys(ep.payload ?? {}).length) continuation = ep
      return
    }
    const l = loose(n)
    if (l) for (const k of ['contents', 'content', 'items']) if (k in l) walk(l[k], depth + 1)
  }
  walk(roots, 0)
  return { items, continuation }
}

async function comments(videoId: string, sort: CommentSort = 'top'): Promise<CommentsPage> {
  const yt = await getInnertube()
  const c = await yt.getComments(videoId, sort === 'newest' ? 'NEWEST_FIRST' : 'TOP_COMMENTS')
  const lang = currentLang()
  const roots = continuationRoots(c.page)
  const ex = extractComments(roots.length ? roots : [c.contents], lang)
  return cleanObj<CommentsPage>({
    items: ex.items,
    continuation: tokenFor(ex.continuation),
    totalCountText: nonEmpty(txt(c.header?.count)) ?? nonEmpty(txt(c.header?.comments_count))
  })
}

async function commentsContinuation(token: string): Promise<CommentsPage> {
  const entry = takeToken(token)
  if (entry.kind !== 'endpoint') throw new Error('CONTINUATION_EXPIRED')
  const roots = await runEndpoint(entry.ep)
  const ex = extractComments(roots, currentLang())
  return cleanObj<CommentsPage>({ items: ex.items, continuation: tokenFor(ex.continuation) })
}

async function commentReplies(token: string): Promise<CommentsPage> {
  const entry = takeToken(token)
  const lang = currentLang()
  if (entry.kind === 'nodes') {
    const ex = extractComments(entry.nodes, lang)
    return cleanObj<CommentsPage>({ items: ex.items, continuation: tokenFor(entry.next) })
  }
  if (entry.kind !== 'endpoint') throw new Error('CONTINUATION_EXPIRED')
  const roots = await runEndpoint(entry.ep)
  const ex = extractComments(roots, lang)
  return cleanObj<CommentsPage>({ items: ex.items, continuation: tokenFor(ex.continuation) })
}

// ---------------------------------------------------------------------------
// Channels
// ---------------------------------------------------------------------------

const channelCache = new TtlCache<ChannelFeed>(3 * 60 * 1000, 30)
const resolvedIds = new TtlCache<string>(60 * 60 * 1000, 200)

async function resolveChannelId(id: string): Promise<string> {
  const raw = id.trim()
  if (isChannelId(raw)) return raw
  const cached = resolvedIds.get(raw)
  if (cached) return cached
  const yt = await getInnertube()
  const path = raw.startsWith('@') ? raw : raw.startsWith('/') ? raw.slice(1) : `@${raw}`
  const ep = await yt.resolveURL(`https://www.youtube.com/${encodeURI(path)}`)
  const browseId = payloadOf(ep).browseId
  if (typeof browseId !== 'string' || !browseId) throw new Error('CHANNEL_NOT_FOUND')
  resolvedIds.set(raw, browseId)
  return browseId
}

async function getChannelFeed(id: string): Promise<ChannelFeed> {
  const channelId = await resolveChannelId(id)
  const cached = channelCache.get(channelId)
  if (cached) return cached
  const yt = await getInnertube()
  const ch = await yt.getChannel(channelId)
  channelCache.set(channelId, ch)
  return ch
}

function availableTabs(ch: ChannelFeed): ChannelTab[] {
  const tabs: ChannelTab[] = []
  const safe = (fn: () => boolean): boolean => {
    try {
      return fn()
    } catch {
      return false
    }
  }
  if (safe(() => ch.has_home)) tabs.push('home')
  if (safe(() => ch.has_videos)) tabs.push('videos')
  if (safe(() => ch.has_shorts)) tabs.push('shorts')
  if (safe(() => ch.has_live_streams)) tabs.push('live')
  if (safe(() => ch.has_releases)) tabs.push('releases')
  if (safe(() => ch.has_podcasts)) tabs.push('podcasts')
  if (safe(() => ch.has_playlists)) tabs.push('playlists')
  if (safe(() => ch.has_community)) tabs.push('community')
  tabs.push('about')
  return tabs
}

function externalUrl(raw: string | undefined, endpoint?: NavigationEndpoint): string | undefined {
  const fromEp = payloadOf(endpoint).url
  const candidate = typeof fromEp === 'string' && fromEp ? fromEp : raw
  if (!candidate) return undefined
  try {
    const u = new URL(candidate, 'https://www.youtube.com')
    if (/youtube\.com$/.test(u.hostname) && u.pathname === '/redirect') {
      const q = u.searchParams.get('q')
      if (q) return q
    }
    if (!/^https?:/i.test(candidate) && !candidate.startsWith('/')) return `https://${candidate}`
    return u.toString()
  } catch {
    return /^https?:/i.test(candidate) ? candidate : `https://${candidate}`
  }
}

interface HeaderInfo {
  name?: string
  handle?: string
  avatar?: string
  banner?: string
  subs?: string
  videos?: string
  verified?: boolean
  description?: string
}

function parseHeader(ch: ChannelFeed): HeaderInfo {
  const h = ch.header
  const out: HeaderInfo = {}
  if (!h) return out
  if (h.is(YTNodes.PageHeader)) {
    const c = h.content
    out.name = nonEmpty(txt(c?.title?.text)) ?? nonEmpty(h.page_title)
    const img = c?.image
    if (img) {
      if (img.is(YTNodes.DecoratedAvatarView)) out.avatar = bestThumbUrl(img.avatar?.image)
      else out.avatar = bestThumbUrl(loose(img)?.image)
    }
    out.banner = bestThumbUrl(c?.banner?.image)
    const parts: string[] = []
    for (const row of c?.metadata?.metadata_rows ?? []) {
      for (const p of row.metadata_parts ?? []) {
        const t = nonEmpty(txt(p.text))
        if (t) parts.push(t)
      }
    }
    out.handle = parts.find((p) => p.startsWith('@'))
    const numeric = parts.filter((p) => !p.startsWith('@') && /\d/.test(p))
    out.subs = numeric[0]
    out.videos = numeric[1]
    out.description = nonEmpty(txt(c?.description?.description))
    // verified badge is rendered as an attachment run / icon in the title
    const titleRaw = loose(c?.title?.text)
    const runs = (titleRaw?.runs as unknown[]) ?? []
    out.verified = runs.some((r) => /CHECK|VERIFIED/i.test(JSON.stringify(loose(r)?.attachment ?? loose(r)?.emoji ?? ''))) || undefined
    return out
  }
  if (h.is(YTNodes.C4TabbedHeader)) {
    out.name = nonEmpty(h.author?.name)
    out.avatar = bestThumbUrl(h.author?.thumbnails)
    out.banner = bestThumbUrl(h.banner)
    out.subs = nonEmpty(txt(h.subscribers))
    out.videos = nonEmpty(txt(h.videos_count))
    out.handle = nonEmpty(txt(h.channel_handle))
    out.verified = !!(h.author?.is_verified || h.author?.is_verified_artist) || undefined
    return out
  }
  if (h.is(YTNodes.InteractiveTabbedHeader)) {
    out.name = nonEmpty(txt(h.title))
    out.avatar = bestThumbUrl(h.box_art)
    out.banner = bestThumbUrl(h.banner)
    out.subs = nonEmpty(txt(h.metadata))
    out.description = nonEmpty(txt(h.description))
    return out
  }
  if (h.is(YTNodes.CarouselHeader)) {
    for (const c of h.contents ?? []) {
      const lc = loose(c)
      if (!lc) continue
      if (c.type === 'TopicChannelDetails') {
        out.name = nonEmpty(txt(lc.title))
        out.avatar = bestThumbUrl(lc.avatar)
        out.subs = nonEmpty(txt(lc.subtitle))
      }
    }
  }
  return out
}

async function channel(id: string): Promise<ChannelDetails> {
  const ch = await getChannelFeed(id)
  const md = ch.metadata
  const header = parseHeader(ch)
  const tabs = availableTabs(ch)

  let aboutDesc: string | undefined
  let country: string | undefined
  let joined: string | undefined
  let views: string | undefined
  let subs: string | undefined
  let videos: string | undefined
  let links: Array<{ title: string; url: string }> = []
  try {
    const about = await ch.getAbout()
    if (about.is(YTNodes.AboutChannel)) {
      const m = about.metadata
      if (m) {
        aboutDesc = nonEmpty(m.description)
        country = nonEmpty(m.country)
        joined = nonEmpty(txt(m.joined_date))
        views = nonEmpty(m.view_count)
        subs = nonEmpty(m.subscriber_count)
        videos = nonEmpty(m.video_count)
        links = (m.links ?? [])
          .map((l) => {
            const url = externalUrl(txt(l.link), l.link?.endpoint)
            return url ? { title: txt(l.title) || txt(l.link) || url, url } : null
          })
          .filter((x): x is { title: string; url: string } => !!x)
      }
    } else if (about.is(YTNodes.ChannelAboutFullMetadata)) {
      aboutDesc = nonEmpty(txt(about.description))
      country = nonEmpty(txt(about.country))
      joined = nonEmpty(txt(about.joined_date))
      views = nonEmpty(txt(about.view_count))
      links = (about.primary_links ?? [])
        .map((l) => {
          const url = externalUrl(undefined, l.endpoint)
          return url ? { title: txt(l.title) || url, url } : null
        })
        .filter((x): x is { title: string; url: string } => !!x)
    }
  } catch (err) {
    console.warn('[yt] channel about failed:', err instanceof Error ? err.message : err)
  }

  const channelId = md.external_id || (await resolveChannelId(id))
  return cleanObj<ChannelDetails>({
    id: channelId,
    name: header.name ?? md.title ?? '',
    handle: header.handle ?? handleFromUrl(md.vanity_channel_url),
    avatar: header.avatar ?? bestThumbUrl(md.avatar ?? md.thumbnail),
    banner: header.banner,
    description: aboutDesc ?? md.description ?? header.description ?? '',
    subscriberCountText: subs ?? header.subs,
    videoCountText: videos ?? header.videos,
    viewCountText: views,
    joinedDate: joined,
    country,
    verified: header.verified,
    links,
    tags: md.keywords ?? md.tags ?? [],
    tabs
  })
}

function tabRoots(feed: { current_tab?: unknown; page_contents?: unknown }): unknown[] {
  const tab = loose(feed.current_tab)
  if (tab && 'content' in tab && tab.content) return [tab.content]
  try {
    const pc = feed.page_contents
    if (pc) return [pc]
  } catch {
    /* ignore */
  }
  return []
}

async function openTab(ch: ChannelFeed, tab: ChannelTab): Promise<ChannelFeed> {
  switch (tab) {
    case 'home':
      return ch.getHome()
    case 'videos':
      return ch.getVideos()
    case 'shorts':
      return ch.getShorts()
    case 'live':
      return ch.getLiveStreams()
    case 'releases':
      return ch.getReleases()
    case 'podcasts':
      return ch.getPodcasts()
    case 'playlists':
      return ch.getPlaylists()
    case 'community':
      return ch.getCommunity()
    default:
      return ch
  }
}

interface ChannelOwner {
  id: string
  name?: string
  avatar?: string
}

/** Owner info per channel id, so continuation pages can be filled in as well. */
const channelOwners = new Map<string, ChannelOwner>()

function rememberOwner(ch: ChannelFeed, requestedId: string): ChannelOwner {
  const h = parseHeader(ch)
  const id = ch.metadata?.external_id || requestedId
  const owner: ChannelOwner = {
    id,
    name: h.name ?? nonEmpty(ch.metadata?.title),
    avatar: h.avatar ?? bestThumbUrl(ch.metadata?.avatar ?? ch.metadata?.thumbnail)
  }
  channelOwners.set(id, owner)
  if (requestedId !== id) channelOwners.set(requestedId, owner)
  while (channelOwners.size > 500) {
    const oldest = channelOwners.keys().next().value
    if (oldest === undefined) break
    channelOwners.delete(oldest)
  }
  return owner
}

/**
 * Channel tab lockups usually omit the channel (it's implied by the page);
 * fill it in so cards, history and playlists know who uploaded the video.
 */
function fillOwner(content: ChannelTabContent, owner: ChannelOwner | undefined): ChannelTabContent {
  if (!owner || content.tab === 'community') return content
  const fillVideo = (v: VideoSummary, topLevel: boolean): VideoSummary => {
    if (v.channelId && v.channelId !== owner.id) return v
    if (!v.channelId && !topLevel) return v
    return cleanObj({
      ...v,
      channelId: owner.id,
      channelName: v.channelName ?? owner.name,
      channelAvatar: v.channelAvatar ?? owner.avatar
    })
  }
  const fillPlaylist = (p: PlaylistSummary, topLevel: boolean): PlaylistSummary => {
    if (p.channelId && p.channelId !== owner.id) return p
    if (!p.channelId && !topLevel) return p
    return cleanObj({ ...p, channelId: owner.id, channelName: owner.name ?? p.channelName })
  }
  const fill = <T extends FeedItem>(item: T, topLevel: boolean): T => {
    if (item.kind === 'video') return fillVideo(item, topLevel) as T
    if (item.kind === 'playlist') return fillPlaylist(item, topLevel) as T
    if (item.kind === 'shelf') {
      return { ...item, items: item.items.map((i) => fill(i, false)) } as T
    }
    return item
  }
  if (content.tab === 'playlists') return { ...content, items: content.items.map((p) => fillPlaylist(p, true)) }
  return { ...content, items: content.items.map((i) => fill(i, true)) }
}

function buildTabContent(tab: ChannelTab, roots: unknown[], lang: string): ChannelTabContent {
  if (tab === 'community') {
    const ex = extractPosts(roots, lang)
    return cleanObj({ tab: 'community' as const, items: ex.items as CommunityPost[], continuation: tokenFor(ex.continuation) })
  }
  if (tab === 'playlists') {
    const ex = extractFeed(roots, { lang, shelves: 'flatten' })
    return cleanObj({ tab: 'playlists' as const, items: onlyPlaylists(ex.items), continuation: tokenFor(ex.continuation) })
  }
  const shelves = tab === 'home' ? 'keep' : 'flatten'
  const ex = extractFeed(roots, { lang, shelves })
  const t: 'videos' | 'shorts' | 'live' | 'releases' | 'podcasts' | 'home' = tab === 'about' ? 'home' : tab
  let items = ex.items
  if (tab === 'shorts') items = onlyVideos(items).map((v) => ({ ...v, isShort: true }))
  return cleanObj({ tab: t, items, continuation: tokenFor(ex.continuation) })
}

async function channelTab(id: string, tab: ChannelTab, sort?: ChannelVideoSort): Promise<ChannelTabContent> {
  const lang = currentLang()
  if (tab === 'about') return { tab: 'home', items: [] }
  const ch = await getChannelFeed(id)
  const owner = rememberOwner(ch, id)
  const feed = await openTab(ch, tab)
  const sortable = tab === 'videos' || tab === 'shorts' || tab === 'live'
  if (sortable && sort && sort !== 'latest') {
    try {
      const chips = feed.filter_nodes?.primary_filters ?? []
      const idx = sort === 'popular' ? 1 : 2
      const chip = chips[Math.min(idx, chips.length - 1)]
      if (chip && chips.length > 1) {
        const filtered = await feed.applyFilter(chip.is(YTNodes.ChipCloudChip) ? chip.text : chip)
        const roots: unknown[] = filtered.contents ? [filtered.contents] : tabRoots(filtered as unknown as ChannelFeed)
        return fillOwner(buildTabContent(tab, roots, lang), owner)
      }
    } catch (err) {
      console.warn('[yt] channel sort failed:', err instanceof Error ? err.message : err)
    }
  }
  return fillOwner(buildTabContent(tab, tabRoots(feed), lang), owner)
}

async function channelTabContinuation(id: string, tab: ChannelTab, token: string): Promise<ChannelTabContent> {
  const entry = takeToken(token)
  if (entry.kind !== 'endpoint') throw new Error('CONTINUATION_EXPIRED')
  const roots = await runEndpoint(entry.ep)
  return fillOwner(buildTabContent(tab, roots, currentLang()), channelOwners.get(id))
}

async function channelSearch(id: string, query: string): Promise<Paged<FeedItem>> {
  const q = query.trim()
  if (!q) return { items: [] }
  const ch = await getChannelFeed(id)
  const res = await ch.search(q)
  const ex = extractFeed(tabRoots(res), { lang: currentLang(), shelves: 'flatten' })
  return cleanObj({ items: ex.items, continuation: tokenFor(ex.continuation) })
}

// --- RSS ----------------------------------------------------------------------

function decodeXml(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#x([0-9a-f]+);/gi, (_m, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_m, d: string) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}

function tag(block: string, name: string): string | undefined {
  const re = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`)
  const m = block.match(re)
  return m ? decodeXml(m[1]).trim() : undefined
}

function attr(block: string, name: string, attribute: string): string | undefined {
  const re = new RegExp(`<${name}\\s[^>]*${attribute}="([^"]*)"`)
  const m = block.match(re)
  return m ? decodeXml(m[1]) : undefined
}

export function parseRss(xml: string): VideoSummary[] {
  const out: VideoSummary[] = []
  const feedAuthor = tag(xml.split('<entry>')[0] ?? '', 'name')
  const entries = xml.match(/<entry>[\s\S]*?<\/entry>/g) ?? []
  for (const e of entries) {
    const id = tag(e, 'yt:videoId')
    if (!id) continue
    const title = tag(e, 'media:title') ?? tag(e, 'title') ?? ''
    const link = attr(e, 'link', 'href') ?? ''
    const published = Date.parse(tag(e, 'published') ?? '')
    const thumb = attr(e, 'media:thumbnail', 'url')
    const w = Number(attr(e, 'media:thumbnail', 'width'))
    const h = Number(attr(e, 'media:thumbnail', 'height'))
    const views = Number(attr(e, 'media:statistics', 'views'))
    const author = tag(e, 'name') ?? feedAuthor
    const channelId = tag(e, 'yt:channelId')
    const description = tag(e, 'media:description')
    const v: VideoSummary = {
      kind: 'video',
      id,
      title,
      thumbnails: thumb
        ? [{ url: thumb.replace(/^http:/, 'https:'), width: w || undefined, height: h || undefined }, ...defaultVideoThumbs(id).slice(1)]
        : defaultVideoThumbs(id),
      published: Number.isFinite(published) ? published : undefined,
      viewCount: Number.isFinite(views) ? views : undefined,
      channelId: channelId ? (channelId.startsWith('UC') ? channelId : `UC${channelId}`) : undefined,
      channelName: author,
      description: description || undefined,
      isShort: /\/shorts\//.test(link) || undefined
    }
    out.push(cleanObj(v))
  }
  return out
}

async function channelLatestRss(id: string): Promise<VideoSummary[]> {
  const res = await apiFetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(id)}`, {
    headers: { Accept: 'application/atom+xml, application/xml;q=0.9, */*;q=0.5' }
  })
  if (!res.ok) throw new Error(`RSS ${res.status}`)
  const xml = await res.text()
  if (!xml.includes('<feed')) throw new Error('RSS invalid')
  return parseRss(xml)
}

async function channelLatest(id: string, useRss: boolean): Promise<VideoSummary[]> {
  const channelId = await resolveChannelId(id)
  if (useRss) {
    try {
      const items = await channelLatestRss(channelId)
      if (items.length) return items
    } catch (err) {
      console.warn(`[yt] RSS failed for ${channelId}, using videos tab:`, err instanceof Error ? err.message : err)
    }
  }
  const content = await channelTab(channelId, 'videos', 'latest')
  const items = content.tab === 'videos' ? onlyVideos(content.items) : []
  // fill channel info (videos tab items carry no author)
  let name: string | undefined
  let avatar: string | undefined
  try {
    const ch = await getChannelFeed(channelId)
    const header = parseHeader(ch)
    name = header.name ?? ch.metadata.title
    avatar = header.avatar ?? bestThumbUrl(ch.metadata.avatar)
  } catch {
    /* ignore */
  }
  return items.map((v) => cleanObj({ ...v, channelId: v.channelId ?? channelId, channelName: v.channelName ?? name, channelAvatar: v.channelAvatar ?? avatar }))
}

// ---------------------------------------------------------------------------
// Playlists
// ---------------------------------------------------------------------------

async function mixPlaylist(id: string): Promise<PlaylistDetails> {
  const yt = await getInnertube()
  const videoId = /^RD[\w-]{11}$/.test(id) ? id.slice(2) : undefined
  const payload: Record<string, unknown> = { playlistId: id, parse: true }
  if (videoId) payload.videoId = videoId
  const resp = await yt.actions.execute('/next', payload as { parse: true; [k: string]: unknown })
  const panel = resp.contents_memo?.getType(YTNodes.PlaylistPanel)?.[0]
  const watchNext = resp.contents_memo?.getType(YTNodes.TwoColumnWatchNextResults)?.[0]
  const wnPlaylist = watchNext?.playlist
  const contents: unknown[] = panel?.contents ?? wnPlaylist?.contents ?? []
  if (!panel && !wnPlaylist) throw new Error('PLAYLIST_NOT_FOUND')
  const lang = currentLang()
  const videos: VideoSummary[] = []
  for (const item of contents) {
    const m = mapItem(item, lang)
    if (m && m.kind === 'video') videos.push({ ...m, index: videos.length })
  }
  if (!videos.length) throw new Error('PLAYLIST_NOT_FOUND')
  const first = videos[0]
  const title = panel ? nonEmpty(panel.title) ?? nonEmpty(txt(panel.title_text)) : nonEmpty(wnPlaylist?.title)
  return cleanObj<PlaylistDetails>({
    id,
    title: title ?? L('Karışık', 'Mix'),
    description: undefined,
    thumbnails: first ? first.thumbnails : [],
    channelName: 'YouTube',
    videoCount: videos.length,
    videoCountText: undefined,
    videos
  })
}

async function playlist(id: string): Promise<PlaylistDetails> {
  const yt = await getInnertube()
  const plId = id.startsWith('VL') ? id.slice(2) : id
  let pl: Awaited<ReturnType<Innertube['getPlaylist']>>
  try {
    pl = await yt.getPlaylist(plId)
  } catch (err) {
    if (plId.startsWith('RD')) return mixPlaylist(plId)
    throw err
  }
  const lang = currentLang()
  const info = pl.info
  const ex = extractFeed([pl.page.contents], { lang, shelves: 'flatten' })
  let videos = onlyVideos(ex.items)
  if (!videos.length && pl.items?.length) {
    videos = pl.items.map((n) => mapItem(n, lang)).filter((v): v is VideoSummary => !!v && v.kind === 'video')
  }
  videos = videos.map((v, i) => ({ ...v, index: v.index ?? i }))
  const author = info.author
  const totalText = nonEmpty(info.total_items)
  return cleanObj<PlaylistDetails>({
    id: plId,
    title: info.title ?? '',
    description: nonEmpty(info.description),
    thumbnails: mapThumbs(info.thumbnails).length ? mapThumbs(info.thumbnails) : videos[0]?.thumbnails ?? [],
    channelId: author?.id && author.id.startsWith('UC') ? author.id : undefined,
    channelName: nonEmpty(author?.name),
    channelAvatar: bestThumbUrl(author?.thumbnails),
    videoCount: parseCount(totalText, lang),
    videoCountText: totalText,
    viewCountText: nonEmpty(info.views),
    lastUpdatedText: nonEmpty(info.last_updated),
    videos,
    continuation: tokenFor(ex.continuation) ?? playlistToken(pl, videos.length)
  })
}

function hasPlaylistContinuation(pl: PlaylistFeed): boolean {
  try {
    return pl.has_continuation
  } catch {
    return false
  }
}

function playlistToken(pl: PlaylistFeed, offset: number): string | undefined {
  return hasPlaylistContinuation(pl) ? putToken({ kind: 'playlist', playlist: pl, offset }) : undefined
}

async function playlistContinuation(_id: string, token: string): Promise<Paged<VideoSummary>> {
  const entry = takeToken(token)
  if (entry.kind === 'playlist') {
    // Memoised so that retrying the same token yields the same page.
    if (!entry.result) {
      const run = async (): Promise<Paged<VideoSummary>> => {
        const lang = currentLang()
        const next = await entry.playlist.getContinuation()
        const videos = next.items
          .map((n) => mapItem(n, lang))
          .filter((v): v is VideoSummary => !!v && v.kind === 'video')
          .map((v, i) => ({ ...v, index: v.index ?? entry.offset + i }))
        return cleanObj({ items: videos, continuation: playlistToken(next, entry.offset + videos.length) })
      }
      entry.result = run()
      entry.result.catch(() => {
        entry.result = undefined
      })
    }
    return entry.result
  }
  if (entry.kind !== 'endpoint') throw new Error('CONTINUATION_EXPIRED')
  const roots = await runEndpoint(entry.ep)
  const ex = extractFeed(roots, { lang: currentLang(), shelves: 'flatten' })
  return cleanObj({ items: onlyVideos(ex.items), continuation: tokenFor(ex.continuation) })
}

// ---------------------------------------------------------------------------
// Trending / Popular / Hashtag
// ---------------------------------------------------------------------------

/** Explore destination channels (still served after the 2025 Trending removal). */
const DESTINATIONS = {
  news: 'UCYfdidRxbB8Qhf0Nx7ioOYw',
  sports: 'UCEgdi0XIXXZ-qJOFPf4JSKw',
  gaming: 'UCOpNcN46UbXVtpKMrmU4Abg',
  live: 'UC4R8DWoMoI7CAwX8_LjQHig',
  learning: 'UCtFRv9O2AHqOZjjynzrv-xg',
  fashion: 'UCrpQ4p1Ql_hG8rKXIKM1MOQ',
  movies: 'UClgRkhTL3_hImCAmdLfDE4g',
  music: 'UC-9-kyTW8ZkZNDHQJ6FgpwQ'
} as const

const trendingCache = new TtlCache<FeedItem[]>(15 * 60 * 1000, 20)
let classicTrendingBrokenUntil = 0

function cacheKey(...parts: string[]): string {
  let region = ''
  try {
    region = getSettings().region
  } catch {
    /* ignore */
  }
  return [...parts, region, currentLang()].join('|')
}

async function browseFeed(browseId: string, params?: string): Promise<FeedItem[]> {
  const yt = await getInnertube()
  const args: Record<string, unknown> = { browseId, parse: true }
  if (params) args.params = params
  const resp = await yt.actions.execute('/browse', args as { parse: true; [k: string]: unknown })
  const tabs = resp.contents_memo?.getType(YTNodes.Tab) ?? []
  const selected = tabs.find((t) => t.selected) ?? tabs[0]
  const roots: unknown[] = selected?.content ? [selected.content] : resp.contents ? [resp.contents] : []
  return extractFeed(roots, { lang: currentLang() }).items
}

function asShelves(items: FeedItem[], fallbackTitle: string, maxShelves: number, maxItems = 24): ShelfItem[] {
  const shelves: ShelfItem[] = []
  const loose: Array<VideoSummary | ChannelSummary | PlaylistSummary> = []
  for (const it of items) {
    if (it.kind === 'shelf') {
      const vids = it.items.filter((x) => x.kind !== 'channel')
      if (vids.length) shelves.push({ kind: 'shelf', title: it.title, items: vids.slice(0, maxItems) })
    } else if (it.kind !== 'channel') loose.push(it)
  }
  if (loose.length) shelves.unshift({ kind: 'shelf', title: fallbackTitle, items: loose.slice(0, maxItems) })
  return shelves.slice(0, maxShelves)
}

async function musicTrendingShelves(): Promise<ShelfItem[]> {
  const yt = await getInnertube()
  const explore = await yt.music.getExplore()
  const lang = currentLang()
  const shelves: ShelfItem[] = []
  for (const section of explore.sections ?? []) {
    if (!section.is(YTNodes.MusicCarouselShelf)) continue
    const items: VideoSummary[] = []
    for (const c of section.contents ?? []) {
      const m = mapItem(c, lang)
      if (m && m.kind === 'video') items.push(m)
    }
    if (items.length) shelves.push({ kind: 'shelf', title: txt(section.header?.title) || L('Müzik', 'Music'), items })
  }
  return shelves
}

async function searchFallback(query: string, filters: SearchFilters): Promise<FeedItem[]> {
  const res = await search(query, filters)
  return flattenFeed(res.items).filter((i) => i.kind === 'video')
}

async function settle<T>(p: Promise<T>, label: string): Promise<T | null> {
  try {
    return await p
  } catch (err) {
    console.warn(`[yt] trending source ${label} failed:`, err instanceof Error ? err.message : err)
    return null
  }
}

async function trendingNow(): Promise<FeedItem[]> {
  if (Date.now() > classicTrendingBrokenUntil) {
    try {
      const items = await browseFeed('FEtrending')
      if (flattenFeed(items).length >= 5) return items
    } catch {
      /* removed by YouTube in 2025 → aggregated fallback below */
    }
    classicTrendingBrokenUntil = Date.now() + 6 * 60 * 60 * 1000
  }
  const [music, news, live, sports, gaming, learning] = await Promise.all([
    settle(musicTrendingShelves(), 'music'),
    settle(browseFeed(DESTINATIONS.news), 'news'),
    settle(browseFeed(DESTINATIONS.live), 'live'),
    settle(browseFeed(DESTINATIONS.sports), 'sports'),
    settle(browseFeed(DESTINATIONS.gaming), 'gaming'),
    settle(browseFeed(DESTINATIONS.learning), 'learning')
  ])
  const shelves: ShelfItem[] = []
  const trendMusic = music?.[0]
  if (trendMusic) shelves.push(trendMusic)
  if (news) shelves.push(...asShelves(news, L('Haberler', 'News'), 2))
  if (live) shelves.push(...asShelves(live, L('Canlı', 'Live'), 1))
  if (sports) shelves.push(...asShelves(sports, L('Spor', 'Sports'), 1))
  if (gaming) shelves.push(...asShelves(gaming, L('Oyun', 'Gaming'), 2))
  if (learning) shelves.push(...asShelves(learning, L('Öğrenme', 'Learning'), 1))
  if (music && music.length > 1) shelves.push(...music.slice(1, 2))
  if (shelves.length) return shelves
  // last resort: popular uploads of the week
  return searchFallback(L('gündem', 'trending'), { date: 'week', sort: 'view_count', type: 'video' })
}

async function trendingMusic(): Promise<FeedItem[]> {
  const shelves = await settle(musicTrendingShelves(), 'music explore')
  if (shelves?.length) return shelves
  const dest = await settle(browseFeed(DESTINATIONS.music), 'music destination')
  if (dest && flattenFeed(dest).length) return dest
  return searchFallback(L('müzik', 'music'), { date: 'week', sort: 'view_count', type: 'video' })
}

async function trendingGaming(): Promise<FeedItem[]> {
  const dest = await settle(browseFeed(DESTINATIONS.gaming), 'gaming destination')
  if (dest && flattenFeed(dest).length) return asShelves(dest, L('Oyun', 'Gaming'), 12)
  return searchFallback(L('oyun', 'gaming'), { date: 'week', sort: 'view_count', type: 'video' })
}

async function trendingMovies(): Promise<FeedItem[]> {
  const dest = await settle(browseFeed(DESTINATIONS.movies), 'movies destination')
  if (dest && flattenFeed(dest).length) return asShelves(dest, L('Filmler', 'Movies'), 12)
  const trailers = await settle(
    searchFallback(L('fragman', 'official trailer'), { date: 'week', sort: 'view_count', type: 'video' }),
    'trailers'
  )
  if (trailers?.length) return trailers
  return searchFallback(L('film', 'movie'), { date: 'month', sort: 'view_count', type: 'movie' })
}

async function trending(tab: TrendingTab): Promise<FeedItem[]> {
  const key = cacheKey('trending', tab)
  const cached = trendingCache.get(key)
  if (cached) return cached
  let items: FeedItem[]
  switch (tab) {
    case 'music':
      items = await trendingMusic()
      break
    case 'gaming':
      items = await trendingGaming()
      break
    case 'movies':
      items = await trendingMovies()
      break
    default:
      items = await trendingNow()
  }
  if (items.length) trendingCache.set(key, items)
  return items
}

async function popular(): Promise<Paged<FeedItem>> {
  try {
    const yt = await getInnertube()
    const home = await yt.getHomeFeed()
    const roots: unknown[] = home.contents ? [home.contents] : []
    const ex = extractFeed(roots, { lang: currentLang() })
    if (flattenFeed(ex.items).length >= 6) return cleanObj({ items: ex.items, continuation: tokenFor(ex.continuation) })
  } catch (err) {
    console.warn('[yt] home feed failed:', err instanceof Error ? err.message : err)
  }
  // Logged-out home feeds are empty nowadays → popular = trending (aggregated)
  return { items: await trending('now') }
}

async function popularContinuation(token: string): Promise<Paged<FeedItem>> {
  const ex = await continueFeed(token, false)
  return cleanObj({ items: ex.items, continuation: tokenFor(ex.continuation) })
}

async function hashtag(tag: string): Promise<Paged<FeedItem>> {
  const name = tag.trim().replace(/^#/, '')
  if (!name) return { items: [] }
  const yt = await getInnertube()
  const h = await yt.getHashtag(name)
  const ex = extractFeed([h.contents], { lang: currentLang() })
  return cleanObj({ items: ex.items, continuation: tokenFor(ex.continuation) })
}

async function hashtagContinuation(token: string): Promise<Paged<FeedItem>> {
  const ex = await continueFeed(token, false)
  return cleanObj({ items: ex.items, continuation: tokenFor(ex.continuation) })
}

// ---------------------------------------------------------------------------
// URL resolution
// ---------------------------------------------------------------------------

const VIDEO_ID_RE = /^[\w-]{11}$/
const PLAYLIST_ID_RE = /^(PL|OL|UU|FL|RD|LL|OLAK5uy_|RDCLAK)[\w-]{8,}$/

/** "1h2m3s" | "90" | "90s" | "1:30" → seconds */
export function parseTimeParam(t: string | null | undefined): number | undefined {
  if (!t) return undefined
  const v = t.trim()
  if (/^\d+$/.test(v)) return parseInt(v, 10)
  const hms = v.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/i)
  if (hms && (hms[1] || hms[2] || hms[3])) {
    return (parseInt(hms[1] ?? '0', 10) || 0) * 3600 + (parseInt(hms[2] ?? '0', 10) || 0) * 60 + (parseInt(hms[3] ?? '0', 10) || 0)
  }
  const ts = parseTimestamp(v)
  return ts ?? undefined
}

/** Pure URL parser; returns null when the handle/vanity must be resolved online. */
export function parseYoutubeUrl(input: string): UrlResolution | { needsResolve: string } {
  const raw = input.trim()
  if (!raw) return { type: 'unknown' }
  if (VIDEO_ID_RE.test(raw) && !/^[a-z]+$/i.test(raw)) return { type: 'video', id: raw }
  if (isChannelId(raw)) return { type: 'channel', id: raw }
  if (PLAYLIST_ID_RE.test(raw)) return { type: 'playlist', id: raw }
  if (/^@[\w.\-·]{2,}$/u.test(raw)) return { needsResolve: `https://www.youtube.com/${raw}` }
  if (/^#[^\s#]+$/u.test(raw)) return { type: 'hashtag', id: raw.slice(1) }

  let url: URL
  try {
    const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : /^(www\.|m\.|music\.)?(youtube\.com|youtu\.be|youtube-nocookie\.com)\b/i.test(raw) ? `https://${raw}` : ''
    if (!withScheme) return { type: 'unknown' }
    url = new URL(withScheme)
  } catch {
    return { type: 'unknown' }
  }
  const host = url.hostname.toLowerCase().replace(/^(www|m|music|gaming)\./, '')
  const parts = url.pathname.split('/').filter(Boolean).map((p) => decodeURIComponent(p))
  const q = url.searchParams
  const hashT = url.hash.match(/t=([^&]+)/)?.[1]
  const time = parseTimeParam(q.get('t') ?? q.get('start') ?? q.get('time_continue') ?? hashT)
  const list = q.get('list') ?? undefined

  const videoResult = (id: string | undefined): UrlResolution => {
    if (id && VIDEO_ID_RE.test(id)) return cleanObj<UrlResolution>({ type: 'video', id, time, playlistId: list })
    if (list) return { type: 'playlist', id: list }
    return { type: 'unknown' }
  }

  if (host === 'youtu.be') return videoResult(parts[0])
  if (host !== 'youtube.com' && host !== 'youtube-nocookie.com') return { type: 'unknown' }

  const first = parts[0] ?? ''
  switch (first.toLowerCase()) {
    case '':
      if (q.get('v')) return videoResult(q.get('v') ?? undefined)
      return { type: 'unknown' }
    case 'watch':
      return videoResult(q.get('v') ?? undefined)
    case 'shorts':
    case 'live':
    case 'embed':
    case 'v':
    case 'e':
    case 'clip':
      if (first.toLowerCase() === 'clip') return { needsResolve: url.toString() }
      return videoResult(parts[1])
    case 'playlist':
      return list ? { type: 'playlist', id: list } : { type: 'unknown' }
    case 'channel':
      return parts[1] && isChannelId(parts[1]) ? { type: 'channel', id: parts[1] } : { type: 'unknown' }
    case 'browse': {
      const id = parts[1] ?? ''
      if (id.startsWith('VL')) return { type: 'playlist', id: id.slice(2) }
      if (isChannelId(id)) return { type: 'channel', id }
      return { needsResolve: url.toString() }
    }
    case 'hashtag':
      return parts[1] ? { type: 'hashtag', id: parts[1] } : { type: 'unknown' }
    case 'results':
    case 'search': {
      const query = q.get('search_query') ?? q.get('q')
      return query ? { type: 'search', query } : { type: 'unknown' }
    }
    case 'c':
    case 'user':
      return parts[1] ? { needsResolve: `https://www.youtube.com/${first}/${encodeURIComponent(parts[1])}` } : { type: 'unknown' }
    case 'feed':
    case 'about':
    case 'premium':
    case 'account':
    case 'redirect':
    case 'attribution_link':
      if (first === 'attribution_link') {
        const u = q.get('u')
        if (u) return parseYoutubeUrl(`https://www.youtube.com${u}`)
      }
      if (first === 'redirect') return { type: 'unknown' }
      return { type: 'unknown' }
    default:
      if (first.startsWith('@')) return { needsResolve: `https://www.youtube.com/${encodeURIComponent(first)}` }
      // legacy vanity url: youtube.com/<name>
      if (parts.length === 1 && /^[\w.-]+$/.test(first)) return { needsResolve: `https://www.youtube.com/${first}` }
      return { type: 'unknown' }
  }
}

async function resolveUrl(input: string): Promise<UrlResolution> {
  const parsed = parseYoutubeUrl(input)
  if (!('needsResolve' in parsed)) return parsed
  const yt = await getInnertube()
  const candidates = [parsed.needsResolve]
  const legacy = parsed.needsResolve.match(/youtube\.com\/(?:c|user)\/([^/?#]+)/i)
  if (legacy) {
    // Legacy custom URLs often moved to handles; try those spellings too.
    candidates.push(`https://www.youtube.com/@${legacy[1]}`, `https://www.youtube.com/${legacy[1]}`)
  }
  for (const candidate of candidates) {
    const res = await resolveOne(yt, candidate)
    if (res) return res
  }
  return { type: 'unknown' }
}

async function resolveOne(yt: Innertube, url: string): Promise<UrlResolution | null> {
  try {
    const ep = await yt.resolveURL(url)
    const p = payloadOf(ep)
    if (typeof p.videoId === 'string') {
      return cleanObj<UrlResolution>({
        type: 'video',
        id: p.videoId,
        time: typeof p.startTimeSeconds === 'number' ? p.startTimeSeconds : undefined,
        playlistId: typeof p.playlistId === 'string' ? p.playlistId : undefined
      })
    }
    if (typeof p.browseId === 'string') {
      const bid = p.browseId
      if (bid.startsWith('VL')) return { type: 'playlist', id: bid.slice(2) }
      if (isChannelId(bid)) return { type: 'channel', id: bid }
    }
    if (typeof p.playlistId === 'string') return { type: 'playlist', id: p.playlistId }
    if (typeof p.query === 'string') return { type: 'search', query: p.query }
  } catch (err) {
    console.warn('[yt] resolveURL failed:', url, err instanceof Error ? err.message : err)
  }
  return null
}

// ---------------------------------------------------------------------------
// Captions
// ---------------------------------------------------------------------------

function vttTime(ms: number): string {
  const t = Math.max(0, Math.round(ms))
  const h = Math.floor(t / 3600000)
  const m = Math.floor((t % 3600000) / 60000)
  const s = Math.floor((t % 60000) / 1000)
  const msPart = t % 1000
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(msPart).padStart(3, '0')}`
}

function escapeVtt(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

interface Cue {
  start: number
  end: number
  text: string
}

function cuesToVtt(cues: Cue[]): string {
  const lines = ['WEBVTT', '']
  for (const c of cues) {
    const text = c.text.trim()
    if (!text || c.end <= c.start) continue
    lines.push(`${vttTime(c.start)} --> ${vttTime(c.end)}`, escapeVtt(text), '')
  }
  return lines.join('\n')
}

/** json3 (YouTube timed text JSON) → VTT */
export function json3ToVtt(json: string): string {
  const data = JSON.parse(json) as { events?: Array<{ tStartMs?: number; dDurationMs?: number; segs?: Array<{ utf8?: string }> }> }
  const cues: Cue[] = []
  for (const ev of data.events ?? []) {
    if (!ev.segs) continue
    const text = ev.segs.map((s) => s.utf8 ?? '').join('')
    if (!text.trim()) continue
    const start = ev.tStartMs ?? 0
    cues.push({ start, end: start + (ev.dDurationMs ?? 2000), text })
  }
  return cuesToVtt(cues)
}

/** srv1/srv3/ttml-like XML (<text start dur> or <p t d>) → VTT */
export function xmlCaptionsToVtt(xml: string): string {
  const cues: Cue[] = []
  const strip = (s: string): string => decodeXml(s.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ''))
  for (const m of xml.matchAll(/<p\b([^>]*)>([\s\S]*?)<\/p>/g)) {
    const t = Number(m[1].match(/\bt="(\d+)"/)?.[1])
    const d = Number(m[1].match(/\bd="(\d+)"/)?.[1])
    if (!Number.isFinite(t)) continue
    cues.push({ start: t, end: t + (Number.isFinite(d) ? d : 2000), text: strip(m[2]) })
  }
  if (!cues.length) {
    for (const m of xml.matchAll(/<text\b([^>]*)>([\s\S]*?)<\/text>/g)) {
      const start = parseFloat(m[1].match(/\bstart="([\d.]+)"/)?.[1] ?? 'NaN')
      const dur = parseFloat(m[1].match(/\bdur="([\d.]+)"/)?.[1] ?? '2')
      if (!Number.isFinite(start)) continue
      cues.push({ start: start * 1000, end: (start + (Number.isFinite(dur) ? dur : 2)) * 1000, text: strip(m[2]) })
    }
  }
  return cuesToVtt(cues)
}

async function captionVtt(url: string): Promise<string> {
  let u: URL
  try {
    u = new URL(url, 'https://www.youtube.com')
  } catch {
    throw new Error('CAPTION_URL_INVALID')
  }
  if (!/(^|\.)(youtube\.com|googlevideo\.com|youtube-nocookie\.com)$/i.test(u.hostname)) throw new Error('CAPTION_URL_INVALID')
  const fetchFmt = async (fmt: string | null): Promise<string> => {
    const target = new URL(u.toString())
    if (fmt) target.searchParams.set('fmt', fmt)
    else target.searchParams.delete('fmt')
    const res = await apiFetch(target.toString())
    if (!res.ok) throw new Error(`CAPTION_HTTP_${res.status}`)
    return res.text()
  }
  const text = await fetchFmt('vtt')
  if (/^﻿?WEBVTT/.test(text)) return text
  const trimmed = text.trim()
  if (trimmed.startsWith('{')) return json3ToVtt(trimmed)
  if (trimmed.startsWith('<')) return xmlCaptionsToVtt(trimmed)
  // empty / unknown → try json3 explicitly
  const j = await fetchFmt('json3')
  if (j.trim().startsWith('{')) return json3ToVtt(j)
  throw new Error('CAPTION_EMPTY')
}

// ---------------------------------------------------------------------------
// Backend object
// ---------------------------------------------------------------------------

/** Clears caches that depend on the Innertube session (region / language). */
export function clearLocalCaches(): void {
  channelCache.clear()
  trendingCache.clear()
  classicTrendingBrokenUntil = 0
}

export function createLocalBackend(): YoutubeBackend {
  return {
    search,
    searchContinuation,
    suggestions,
    video,
    streams,
    relatedContinuation,
    comments,
    commentsContinuation,
    commentReplies,
    channel,
    channelTab,
    channelTabContinuation,
    channelSearch,
    channelLatest,
    playlist,
    playlistContinuation,
    trending,
    popular,
    popularContinuation,
    hashtag,
    hashtagContinuation,
    resolveUrl,
    captionVtt
  }
}
