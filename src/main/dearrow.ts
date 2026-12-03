// ============================================================================
// TekilaTube — DeArrow (crowd-sourced titles & thumbnails, https://dearrow.ajay.app).
// Uses the hash-prefix branding endpoint when privacy hashing is enabled.
// Never throws to the UI: returns null when nothing usable is available.
// ============================================================================

import { ipcMain } from 'electron'
import type { DeArrowData } from '../shared/types'
import { getSettings } from './store'
import { fetchWithTimeout } from './network'
import { sha256Hex, sponsorServer } from './sponsorblock'

const THUMB_SERVER = 'https://dearrow-thumb.ajay.app'
const CACHE_TTL = 30 * 60_000
const MAX_CONCURRENT = 6
const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/

interface BrandingTitle {
  title: string
  original?: boolean
  votes?: number
  locked?: boolean
}

interface BrandingThumbnail {
  timestamp?: number | null
  original?: boolean
  votes?: number
  locked?: boolean
}

interface BrandingResponse {
  titles?: BrandingTitle[]
  thumbnails?: BrandingThumbnail[]
  randomTime?: number
  videoDuration?: number | null
}

const cache = new Map<string, { at: number; data: DeArrowData | null }>()
const inflight = new Map<string, Promise<DeArrowData | null>>()

// small semaphore: grids request branding for dozens of cards at once
let active = 0
const waiters: Array<() => void> = []
async function withSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= MAX_CONCURRENT) await new Promise<void>((r) => waiters.push(r))
  active++
  try {
    return await fn()
  } finally {
    active--
    waiters.shift()?.()
  }
}

/** DeArrow uses ">" before a word to mean "keep this casing" — strip the markers. */
function cleanTitle(title: string): string {
  return title
    .replace(/(^|\s)>(\S)/g, '$1$2')
    .replace(/\s+/g, ' ')
    .trim()
}

function pick(videoId: string, data: BrandingResponse | undefined): DeArrowData | null {
  if (!data) return null
  const out: DeArrowData = {}
  const title = (data.titles ?? []).find((t) => t && !t.original && t.title && ((t.votes ?? 0) >= 0 || t.locked))
  if (title) out.title = cleanTitle(title.title)
  const thumb = (data.thumbnails ?? []).find(
    (t) => t && !t.original && typeof t.timestamp === 'number' && ((t.votes ?? 0) >= 0 || t.locked)
  )
  if (thumb && typeof thumb.timestamp === 'number') {
    out.thumbnailTime = thumb.timestamp
    out.thumbnailUrl = `${THUMB_SERVER}/api/v1/getThumbnail?videoID=${encodeURIComponent(videoId)}&time=${thumb.timestamp}`
  }
  return out.title || out.thumbnailUrl ? out : null
}

async function fetchBranding(videoId: string): Promise<DeArrowData | null> {
  const server = sponsorServer()
  if (getSettings().sponsorBlockPrivacyHash) {
    const prefix = sha256Hex(videoId).slice(0, 4)
    const res = await fetchWithTimeout(`${server}/api/branding/${prefix}`, {
      headers: { Accept: 'application/json' },
      timeout: 10_000
    })
    if (res.status === 404) return null
    if (!res.ok) throw new Error(`DeArrow HTTP ${res.status}`)
    const all = (await res.json()) as Record<string, BrandingResponse>
    return pick(videoId, all?.[videoId])
  }
  const res = await fetchWithTimeout(`${server}/api/branding?videoID=${encodeURIComponent(videoId)}`, {
    headers: { Accept: 'application/json' },
    timeout: 10_000
  })
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`DeArrow HTTP ${res.status}`)
  return pick(videoId, (await res.json()) as BrandingResponse)
}

export async function getBranding(videoId: string): Promise<DeArrowData | null> {
  try {
    if (!VIDEO_ID_RE.test(String(videoId))) return null
    const settings = getSettings()
    // privacy: no third-party lookups when the feature is switched off
    if (!settings.deArrowEnabled && !settings.deArrowThumbnails) return null
    const hit = cache.get(videoId)
    if (hit && Date.now() - hit.at < CACHE_TTL) return hit.data
    const pending = inflight.get(videoId)
    if (pending) return pending
    const job = withSlot(() => fetchBranding(videoId))
      .then((data) => {
        cache.set(videoId, { at: Date.now(), data })
        if (cache.size > 2000) cache.delete(cache.keys().next().value as string)
        return data
      })
      .catch((err) => {
        console.warn('[dearrow] lookup failed:', err instanceof Error ? err.message : err)
        return null
      })
      .finally(() => inflight.delete(videoId))
    inflight.set(videoId, job)
    return await job
  } catch {
    return null
  }
}

export function clearDeArrowCache(): void {
  cache.clear()
}

export function registerDeArrowIpc(): void {
  ipcMain.handle('dearrow:branding', (_e, videoId: string) => getBranding(videoId))
}
