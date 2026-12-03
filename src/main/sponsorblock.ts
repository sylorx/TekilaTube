// ============================================================================
// TekilaTube — SponsorBlock client (https://sponsor.ajay.app, API docs:
// https://wiki.sponsor.ajay.app/w/API_Docs). Privacy mode uses the sha256
// hash-prefix endpoint so the server never learns the exact video id.
// ============================================================================

import { ipcMain } from 'electron'
import { createHash, randomBytes } from 'crypto'
import type { SponsorAction, SponsorCategory, SponsorSegment } from '../shared/types'
import { SPONSOR_CATEGORIES } from '../shared/settings'
import { atomicWrite, getSettings, readJsonSync, userDataPath } from './store'
import { fetchWithTimeout, HttpError } from './network'

const ACTION_TYPES: SponsorAction[] = ['skip', 'mute', 'poi', 'full', 'chapter']
const CACHE_TTL = 10 * 60_000
const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/

interface RawSegment {
  UUID: string
  category: string
  actionType?: string
  segment: [number, number]
  votes?: number
  locked?: number
  description?: string
  videoDuration?: number
}

interface HashedResponseItem {
  videoID: string
  hash?: string
  segments: RawSegment[]
}

const cache = new Map<string, { at: number; segments: SponsorSegment[] }>()
const inflight = new Map<string, Promise<SponsorSegment[]>>()

export function sha256Hex(text: string): string {
  return createHash('sha256').update(text).digest('hex')
}

export function sponsorServer(): string {
  const raw = (getSettings().sponsorBlockServer || 'https://sponsor.ajay.app').trim().replace(/\/+$/, '')
  try {
    const url = new URL(raw)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('bad protocol')
    return url.origin + url.pathname.replace(/\/+$/, '')
  } catch {
    return 'https://sponsor.ajay.app'
  }
}

function mapSegments(raw: RawSegment[], categories: Set<SponsorCategory>, minDuration: number): SponsorSegment[] {
  const seen = new Set<string>()
  const out: SponsorSegment[] = []
  for (const s of raw) {
    if (!s || !Array.isArray(s.segment) || s.segment.length < 2) continue
    const category = s.category as SponsorCategory
    if (!categories.has(category)) continue
    const actionType = (ACTION_TYPES as string[]).includes(s.actionType ?? '') ? (s.actionType as SponsorAction) : 'skip'
    const start = Number(s.segment[0])
    const end = Number(s.segment[1])
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) continue
    if ((actionType === 'skip' || actionType === 'mute') && minDuration > 0 && end - start < minDuration) continue
    if (seen.has(s.UUID)) continue
    seen.add(s.UUID)
    out.push({
      uuid: s.UUID,
      category,
      actionType,
      start,
      end,
      votes: typeof s.votes === 'number' ? s.votes : undefined,
      description: s.description || undefined
    })
  }
  return out.sort((a, b) => a.start - b.start)
}

async function fetchSegments(videoId: string, cats: SponsorCategory[]): Promise<RawSegment[]> {
  const settings = getSettings()
  const server = sponsorServer()
  const query =
    `categories=${encodeURIComponent(JSON.stringify(cats))}` +
    `&actionTypes=${encodeURIComponent(JSON.stringify(ACTION_TYPES))}`
  try {
    if (settings.sponsorBlockPrivacyHash) {
      const prefix = sha256Hex(videoId).slice(0, 4)
      const res = await fetchWithTimeout(`${server}/api/skipSegments/${prefix}?${query}`, {
        headers: { Accept: 'application/json' },
        timeout: 12_000
      })
      if (res.status === 404) return []
      if (!res.ok) throw new HttpError(res.status, `SponsorBlock HTTP ${res.status}`)
      const items = (await res.json()) as HashedResponseItem[]
      const match = Array.isArray(items) ? items.find((i) => i.videoID === videoId) : undefined
      return match?.segments ?? []
    }
    const res = await fetchWithTimeout(`${server}/api/skipSegments?videoID=${encodeURIComponent(videoId)}&${query}`, {
      headers: { Accept: 'application/json' },
      timeout: 12_000
    })
    if (res.status === 404) return []
    if (!res.ok) throw new HttpError(res.status, `SponsorBlock HTTP ${res.status}`)
    const items = (await res.json()) as RawSegment[]
    return Array.isArray(items) ? items : []
  } catch (err) {
    if (err instanceof HttpError && err.status === 404) return []
    throw err
  }
}

export async function getSegments(videoId: string, categories: SponsorCategory[]): Promise<SponsorSegment[]> {
  const settings = getSettings()
  if (!settings.sponsorBlockEnabled) return []
  if (!VIDEO_ID_RE.test(String(videoId))) return []
  const cats = [...new Set((Array.isArray(categories) ? categories : []).filter((c) => SPONSOR_CATEGORIES.includes(c)))].sort()
  if (cats.length === 0) return []
  const minDuration = Math.max(0, Number(settings.sponsorBlockMinDuration) || 0)
  const key = `${videoId}|${cats.join(',')}|${settings.sponsorBlockPrivacyHash ? 1 : 0}|${sponsorServer()}`

  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < CACHE_TTL) {
    return hit.segments.filter(
      (s) => !((s.actionType === 'skip' || s.actionType === 'mute') && minDuration > 0 && s.end - s.start < minDuration)
    )
  }
  const pending = inflight.get(key)
  if (pending) return pending

  const job = (async () => {
    try {
      const raw = await fetchSegments(videoId, cats)
      // cache unfiltered by min duration, so changing that setting applies instantly
      const all = mapSegments(raw, new Set(cats), 0)
      cache.set(key, { at: Date.now(), segments: all })
      if (cache.size > 300) cache.delete(cache.keys().next().value as string)
      return all.filter(
        (s) => !((s.actionType === 'skip' || s.actionType === 'mute') && minDuration > 0 && s.end - s.start < minDuration)
      )
    } catch (err) {
      // fail open: playback continues without segments
      console.warn('[sponsorblock] lookup failed:', err instanceof Error ? err.message : err)
      return []
    } finally {
      inflight.delete(key)
    }
  })()
  inflight.set(key, job)
  return job
}

// ---------------------------------------------------------------------------
// Voting (anonymous, random persistent local user id)
// ---------------------------------------------------------------------------

let userIdCache: string | null = null

function localUserId(): string {
  if (userIdCache) return userIdCache
  const file = userDataPath('sponsorblock-user.json')
  const saved = readJsonSync<{ userID?: string }>(file, {})
  if (saved.userID && saved.userID.length >= 32) {
    userIdCache = saved.userID
  } else {
    userIdCache = randomBytes(32).toString('hex')
    void atomicWrite(file, JSON.stringify({ userID: userIdCache })).catch((err) =>
      console.error('[sponsorblock] could not persist user id', err)
    )
  }
  return userIdCache
}

export async function vote(uuid: string, type: 0 | 1): Promise<boolean> {
  if (typeof uuid !== 'string' || !/^[A-Za-z0-9-]{8,128}$/.test(uuid)) return false
  const voteType = type === 1 ? 1 : 0
  try {
    const params = new URLSearchParams({ UUID: uuid, userID: localUserId(), type: String(voteType) })
    const res = await fetchWithTimeout(`${sponsorServer()}/api/voteOnSponsorTime?${params.toString()}`, {
      method: 'POST',
      timeout: 12_000
    })
    await res.arrayBuffer().catch(() => undefined)
    if (res.ok) {
      // segment votes changed: drop cached lookups so the next load is fresh
      cache.clear()
    }
    return res.ok
  } catch (err) {
    console.warn('[sponsorblock] vote failed:', err instanceof Error ? err.message : err)
    return false
  }
}

export function clearSponsorBlockCache(): void {
  cache.clear()
}

export function registerSponsorBlockIpc(): void {
  ipcMain.handle('sponsorblock:segments', (_e, videoId: string, categories: SponsorCategory[]) =>
    getSegments(videoId, categories)
  )
  ipcMain.handle('sponsorblock:vote', (_e, uuid: string, type: 0 | 1) => vote(uuid, type))
}
