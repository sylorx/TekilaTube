import type { HistoryEntry, LibraryData, Subscription, Thumbnail, UserPlaylist, VideoSummary } from '@shared/types'
import type { Language } from '@shared/settings'
import type { TFunction } from '../../i18n'
import { FAVORITES_ID, WATCH_LATER_ID, useLibrary } from '../../store/library'
import { videoThumbnail } from '../../lib/thumbnails'
import { localeOf } from '../../lib/format'

// ============================================================================
// Library area helpers: bulk library mutations (atomic, single persist),
// playlist JSON import/export, day grouping and sorting utilities.
// ============================================================================

export type PlaylistVideo = UserPlaylist['videos'][number]

/** Atomically applies a change to the whole library (one render, one persist). */
function commit(fn: (d: LibraryData) => LibraryData): void {
  const s = useLibrary.getState()
  const next = fn(s.data)
  if (next !== s.data) s.replace(next)
}

export function isBuiltinPlaylist(id: string): boolean {
  return id === FAVORITES_ID || id === WATCH_LATER_ID
}

/** Translated name for the built-in playlists, the stored title otherwise. */
export function playlistName(p: Pick<UserPlaylist, 'id' | 'title'>, t: TFunction): string {
  if (p.id === FAVORITES_ID) return t('library.favorites')
  if (p.id === WATCH_LATER_ID) return t('library.watchLater')
  return p.title
}

export function playlistVideoToSummary(v: PlaylistVideo): VideoSummary {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { addedAt, ...rest } = v
  return { ...rest, kind: 'video', thumbnails: v.thumbnails?.length ? v.thumbnails : [{ url: videoThumbnail(v.id, 'mq') }] }
}

export function historyToSummary(h: HistoryEntry): VideoSummary {
  const thumbnails: Thumbnail[] = h.thumbnail ? [{ url: h.thumbnail }] : [{ url: videoThumbnail(h.videoId, 'mq') }]
  return {
    kind: 'video',
    id: h.videoId,
    title: h.title,
    thumbnails,
    duration: h.duration,
    channelId: h.channelId,
    channelName: h.channelName
  }
}

export function totalDuration(videos: Array<{ duration?: number }>): number {
  let sum = 0
  for (const v of videos) if (v.duration && Number.isFinite(v.duration) && v.duration > 0) sum += v.duration
  return sum
}

/** "3 sa 12 dk" / "45 dk" / "2 gün 3 sa" */
export function formatLongDuration(seconds: number, t: TFunction): string {
  const s = Math.max(0, Math.round(seconds))
  const days = Math.floor(s / 86400)
  const hours = Math.floor((s % 86400) / 3600)
  const minutes = Math.floor((s % 3600) / 60)
  const parts: string[] = []
  if (days) parts.push(t('library.unit.days', { count: days }))
  if (hours) parts.push(t('library.unit.hours', { count: hours }))
  if (minutes && !days) parts.push(t('library.unit.minutes', { count: minutes }))
  if (!parts.length) {
    if (s > 0 && s < 60) return t('library.unit.seconds', { count: s })
    return t('library.unit.minutes', { count: 0 })
  }
  return parts.join(' ')
}

// ---------------------------------------------------------------------------
// Profiles / subscriptions
// ---------------------------------------------------------------------------

function mergeSubs(target: Subscription[], incoming: Subscription[]): { subs: Subscription[]; added: number } {
  const seen = new Set(target.map((s) => s.id))
  const fresh = incoming.filter((s) => s.id && !seen.has(s.id) && (seen.add(s.id), true))
  return { subs: [...target, ...fresh], added: fresh.length }
}

/** Copies every subscription of `fromId` into `toId` (deduped). Returns the number added. */
export function copySubscriptions(fromId: string, toId: string): number {
  let added = 0
  commit((d) => {
    const from = d.profiles.find((p) => p.id === fromId)
    if (!from || fromId === toId) return d
    return {
      ...d,
      profiles: d.profiles.map((p) => {
        if (p.id !== toId) return p
        const r = mergeSubs(p.subscriptions, from.subscriptions)
        added = r.added
        return { ...p, subscriptions: r.subs }
      })
    }
  })
  return added
}

/** Moves every subscription of `fromId` into `toId` (source ends up empty). Returns the number moved in. */
export function moveSubscriptions(fromId: string, toId: string): number {
  let added = 0
  commit((d) => {
    const from = d.profiles.find((p) => p.id === fromId)
    if (!from || fromId === toId) return d
    return {
      ...d,
      profiles: d.profiles.map((p) => {
        if (p.id === fromId) return { ...p, subscriptions: [] }
        if (p.id !== toId) return p
        const r = mergeSubs(p.subscriptions, from.subscriptions)
        added = r.added
        return { ...p, subscriptions: r.subs }
      })
    }
  })
  return added
}

/** Snapshot of the profiles array, for undo. */
export function snapshotProfiles(): LibraryData['profiles'] {
  return useLibrary.getState().data.profiles
}

export function restoreProfiles(profiles: LibraryData['profiles'], activeProfileId?: string): void {
  commit((d) => {
    const active = activeProfileId && profiles.some((p) => p.id === activeProfileId) ? activeProfileId : d.activeProfileId
    return { ...d, profiles, activeProfileId: profiles.some((p) => p.id === active) ? active : profiles[0]?.id ?? d.activeProfileId }
  })
}

// ---------------------------------------------------------------------------
// History
// ---------------------------------------------------------------------------

export function restoreHistory(entries: HistoryEntry[]): void {
  commit((d) => {
    const existing = new Set(d.history.map((h) => h.videoId))
    const merged = [...d.history, ...entries.filter((e) => !existing.has(e.videoId))]
    merged.sort((a, b) => b.watchedAt - a.watchedAt)
    return { ...d, history: merged }
  })
}

export function removeHistoryMany(videoIds: string[]): void {
  const ids = new Set(videoIds)
  commit((d) => ({ ...d, history: d.history.filter((h) => !ids.has(h.videoId)) }))
}

// ---------------------------------------------------------------------------
// Playlists
// ---------------------------------------------------------------------------

function touch(p: UserPlaylist, videos: PlaylistVideo[]): UserPlaylist {
  return { ...p, videos, updatedAt: Date.now() }
}

export function duplicatePlaylist(id: string, title: string): string | null {
  const src = useLibrary.getState().data.playlists.find((p) => p.id === id)
  if (!src) return null
  return useLibrary.getState().importPlaylist({
    title,
    description: src.description,
    videos: src.videos.map((v) => ({ ...v }))
  })
}

/** Re-inserts a deleted playlist at its previous position (undo). */
export function restorePlaylist(pl: UserPlaylist, index: number): void {
  commit((d) => {
    if (d.playlists.some((p) => p.id === pl.id)) return d
    const playlists = [...d.playlists]
    playlists.splice(Math.max(0, Math.min(index, playlists.length)), 0, pl)
    return { ...d, playlists }
  })
}

/** Replaces a playlist's video array (undo of bulk edits). */
export function setPlaylistVideos(id: string, videos: PlaylistVideo[]): void {
  commit((d) => ({ ...d, playlists: d.playlists.map((p) => (p.id === id ? touch(p, videos) : p)) }))
}

export function removeManyFromPlaylist(id: string, videoIds: string[]): void {
  const ids = new Set(videoIds)
  commit((d) => ({ ...d, playlists: d.playlists.map((p) => (p.id === id ? touch(p, p.videos.filter((v) => !ids.has(v.id))) : p)) }))
}

/** Copies videos (by id, in source order) into another playlist. Returns the number newly added. */
export function copyVideosToPlaylist(fromId: string, toId: string, videoIds: string[]): number {
  let added = 0
  const ids = new Set(videoIds)
  commit((d) => {
    const from = d.playlists.find((p) => p.id === fromId)
    if (!from || fromId === toId) return d
    const picked = from.videos.filter((v) => ids.has(v.id))
    return {
      ...d,
      playlists: d.playlists.map((p) => {
        if (p.id !== toId) return p
        const have = new Set(p.videos.map((v) => v.id))
        const fresh = picked.filter((v) => !have.has(v.id)).map((v) => ({ ...v, addedAt: Date.now() }))
        added = fresh.length
        return fresh.length ? touch(p, [...p.videos, ...fresh]) : p
      })
    }
  })
  return added
}

export function moveVideosToPlaylist(fromId: string, toId: string, videoIds: string[]): number {
  if (fromId === toId) return 0
  const added = copyVideosToPlaylist(fromId, toId, videoIds)
  removeManyFromPlaylist(fromId, videoIds)
  return added
}

/** Adds videos to an existing playlist (deduped). Returns number added. */
export function addVideosToPlaylist(id: string, videos: PlaylistVideo[]): number {
  let added = 0
  commit((d) => ({
    ...d,
    playlists: d.playlists.map((p) => {
      if (p.id !== id) return p
      const have = new Set(p.videos.map((v) => v.id))
      const fresh = videos.filter((v) => v.id && !have.has(v.id) && (have.add(v.id), true))
      added = fresh.length
      return fresh.length ? touch(p, [...p.videos, ...fresh]) : p
    })
  }))
  return added
}

// ---------------------------------------------------------------------------
// Playlist JSON import / export
// ---------------------------------------------------------------------------

export const PLAYLIST_FORMAT = 'tubes-playlist'

export interface ParsedPlaylist {
  title: string
  description?: string
  videos: PlaylistVideo[]
  /** set when the file describes FreeTube's / TekilaTube' built-in favorites or watch-later list */
  builtin?: typeof FAVORITES_ID | typeof WATCH_LATER_ID
}

export function serializePlaylist(p: UserPlaylist, name: string): string {
  return JSON.stringify(
    {
      format: PLAYLIST_FORMAT,
      version: 1,
      exportedAt: Date.now(),
      playlist: {
        title: name,
        description: p.description ?? '',
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
        builtin: isBuiltinPlaylist(p.id) ? p.id : undefined,
        videos: p.videos
      }
    },
    null,
    2
  )
}

export function exportFileName(name: string): string {
  const safe = name
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
  return `${safe || 'playlist'}.tubes-playlist.json`
}

type Json = Record<string, unknown>

const isObj = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined)
const num = (v: unknown): number | undefined => {
  const n = typeof v === 'string' ? Number(v) : v
  return typeof n === 'number' && Number.isFinite(n) ? n : undefined
}

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{6,20}$/

function parseVideo(raw: unknown, fallbackTime: number): PlaylistVideo | null {
  if (typeof raw === 'string') {
    if (!VIDEO_ID_RE.test(raw)) return null
    return { id: raw, title: raw, thumbnails: [{ url: videoThumbnail(raw, 'mq') }], addedAt: fallbackTime }
  }
  if (!isObj(raw)) return null
  const id = str(raw.id) ?? str(raw.videoId)
  if (!id || !VIDEO_ID_RE.test(id)) return null
  const thumbs = Array.isArray(raw.thumbnails)
    ? (raw.thumbnails as unknown[])
        .filter(isObj)
        .map((t) => ({ url: str(t.url) ?? '', width: num(t.width), height: num(t.height) }))
        .filter((t) => t.url)
    : []
  const duration = num(raw.duration) ?? num(raw.lengthSeconds)
  const addedAt = num(raw.addedAt) ?? num(raw.timeAdded) ?? fallbackTime
  const video: PlaylistVideo = {
    id,
    title: str(raw.title) ?? id,
    thumbnails: thumbs.length ? thumbs : [{ url: videoThumbnail(id, 'mq') }],
    addedAt
  }
  if (duration && duration > 0) video.duration = duration
  const channelId = str(raw.channelId) ?? str(raw.authorId)
  const channelName = str(raw.channelName) ?? str(raw.author)
  if (channelId) video.channelId = channelId
  if (channelName) video.channelName = channelName
  const viewCount = num(raw.viewCount)
  if (viewCount !== undefined) video.viewCount = viewCount
  const published = num(raw.published)
  if (published !== undefined) video.published = published
  const publishedText = str(raw.publishedText)
  if (publishedText) video.publishedText = publishedText
  if (raw.isShort === true) video.isShort = true
  return video
}

function parsePlaylistObject(o: Json, now: number): ParsedPlaylist | null {
  // TekilaTube wrapper
  if (o.format === PLAYLIST_FORMAT && isObj(o.playlist)) return parsePlaylistObject(o.playlist, now)
  const rawVideos = Array.isArray(o.videos) ? o.videos : Array.isArray(o.items) ? o.items : null
  if (!rawVideos) return null
  const title = str(o.title) ?? str(o.playlistName) ?? str(o.name)
  if (!title) return null
  const seen = new Set<string>()
  const videos: PlaylistVideo[] = []
  rawVideos.forEach((rv, i) => {
    const v = parseVideo(rv, now + i)
    if (v && !seen.has(v.id)) {
      seen.add(v.id)
      videos.push(v)
    }
  })
  const marker = str(o.builtin) ?? str(o._id) ?? str(o.id)
  const builtin = marker === FAVORITES_ID || marker === WATCH_LATER_ID ? marker : o.protected === true && /favou?rite/i.test(title) ? FAVORITES_ID : undefined
  return { title, description: str(o.description), videos, builtin }
}

function collect(value: unknown, now: number, out: ParsedPlaylist[]): void {
  if (Array.isArray(value)) {
    for (const v of value) collect(v, now, out)
    return
  }
  if (!isObj(value)) return
  if (value.format === 'tubes-playlists' && Array.isArray(value.playlists)) {
    collect(value.playlists, now, out)
    return
  }
  const single = parsePlaylistObject(value, now)
  if (single) {
    out.push(single)
    return
  }
  // full TekilaTube backups / library dumps: { playlists: [...] } or { library: { playlists } }
  if (Array.isArray(value.playlists)) collect(value.playlists, now, out)
  else if (isObj(value.library)) collect(value.library, now, out)
}

/**
 * Parses playlist files: TekilaTube playlist JSON, TekilaTube backups, plain UserPlaylist
 * objects / arrays and FreeTube playlist exports (JSON or newline-delimited .db).
 * Throws when nothing usable is found.
 */
export function parsePlaylistFile(content: string): ParsedPlaylist[] {
  const now = Date.now()
  const text = content.replace(/^﻿/, '').trim()
  const out: ParsedPlaylist[] = []
  let parsed = false
  try {
    collect(JSON.parse(text), now, out)
    parsed = true
  } catch {
    // FreeTube .db files are NDJSON: one playlist per line
    for (const line of text.split(/\r?\n/)) {
      const l = line.trim()
      if (!l) continue
      try {
        collect(JSON.parse(l), now, out)
        parsed = true
      } catch {
        // ignore malformed lines
      }
    }
  }
  if (!parsed) throw new Error('invalid-json')
  if (!out.length) throw new Error('no-playlists')
  return out
}

export interface ImportOutcome {
  playlists: number
  videos: number
  lastId?: string
}

/** Imports parsed playlists: built-ins are merged, everything else becomes a new playlist. */
export function importParsedPlaylists(list: ParsedPlaylist[]): ImportOutcome {
  const lib = useLibrary.getState()
  let playlists = 0
  let videos = 0
  let lastId: string | undefined
  for (const p of list) {
    if (p.builtin) {
      videos += addVideosToPlaylist(p.builtin, p.videos)
      playlists++
      lastId = p.builtin
      continue
    }
    lastId = lib.importPlaylist({ title: p.title, description: p.description, videos: p.videos })
    playlists++
    videos += p.videos.length
  }
  return { playlists, videos, lastId }
}

// ---------------------------------------------------------------------------
// Dates / grouping
// ---------------------------------------------------------------------------

function startOfDay(ms: number): number {
  const d = new Date(ms)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

export interface DayGroup<T> {
  key: number
  label: string
  items: T[]
}

const weekdayCache = new Map<string, Intl.DateTimeFormat>()
const dayCache = new Map<string, Intl.DateTimeFormat>()

export function dayLabel(dayStart: number, t: TFunction, lang: Language): string {
  const today = startOfDay(Date.now())
  const diffDays = Math.round((today - dayStart) / 86400000)
  if (diffDays <= 0) return t('library.history.today')
  if (diffDays === 1) return t('library.history.yesterday')
  const locale = localeOf(lang)
  if (diffDays < 7) {
    let f = weekdayCache.get(locale)
    if (!f) {
      f = new Intl.DateTimeFormat(locale, { weekday: 'long' })
      weekdayCache.set(locale, f)
    }
    const s = f.format(new Date(dayStart))
    return s.charAt(0).toLocaleUpperCase(locale) + s.slice(1)
  }
  const sameYear = new Date(dayStart).getFullYear() === new Date().getFullYear()
  const key = `${locale}:${sameYear ? 'y0' : 'y1'}`
  let f = dayCache.get(key)
  if (!f) {
    f = new Intl.DateTimeFormat(locale, sameYear ? { day: 'numeric', month: 'long', weekday: 'long' } : { day: 'numeric', month: 'long', year: 'numeric' })
    dayCache.set(key, f)
  }
  return f.format(new Date(dayStart))
}

/** Groups items (already sorted newest first) by local calendar day. */
export function groupByDay<T>(items: T[], getTime: (item: T) => number, t: TFunction, lang: Language): Array<DayGroup<T>> {
  const groups: Array<DayGroup<T>> = []
  let current: DayGroup<T> | undefined
  for (const item of items) {
    const key = startOfDay(getTime(item))
    if (!current || current.key !== key) {
      current = { key, label: dayLabel(key, t, lang), items: [] }
      groups.push(current)
    }
    current.items.push(item)
  }
  return groups
}

const timeCache = new Map<string, Intl.DateTimeFormat>()

export function formatClock(ms: number, lang: Language): string {
  const locale = localeOf(lang)
  let f = timeCache.get(locale)
  if (!f) {
    f = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' })
    timeCache.set(locale, f)
  }
  return f.format(new Date(ms))
}

export function compareText(a: string, b: string, lang: Language): number {
  return a.localeCompare(b, localeOf(lang), { sensitivity: 'base', numeric: true })
}

// ---------------------------------------------------------------------------
// Persisted per-page view preferences (localStorage, renderer only)
// ---------------------------------------------------------------------------

export function readPref<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const v = localStorage.getItem(`tubes.library.${key}`)
    return v && (allowed as readonly string[]).includes(v) ? (v as T) : fallback
  } catch {
    return fallback
  }
}

export function writePref(key: string, value: string): void {
  try {
    localStorage.setItem(`tubes.library.${key}`, value)
  } catch {
    // storage unavailable (private mode / quota) — preference just isn't remembered
  }
}

/** Fisher–Yates shuffle (copy). */
export function shuffled<T>(arr: T[]): T[] {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}
