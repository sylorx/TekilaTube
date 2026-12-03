// ============================================================================
// TekilaTube — Return YouTube Dislike (https://returnyoutubedislike.com).
// Never throws to the UI: returns null on failure.
// ============================================================================

import { ipcMain } from 'electron'
import type { DislikeData } from '../shared/types'
import { fetchWithTimeout } from './network'
import { getSettings } from './store'

const API = 'https://returnyoutubedislikeapi.com'
const CACHE_TTL = 10 * 60_000
const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/

interface VotesResponse {
  id: string
  likes?: number
  dislikes?: number
  rating?: number
  viewCount?: number
  deleted?: boolean
}

const cache = new Map<string, { at: number; data: DislikeData | null }>()
const inflight = new Map<string, Promise<DislikeData | null>>()

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)

async function fetchVotes(videoId: string): Promise<DislikeData | null> {
  const res = await fetchWithTimeout(`${API}/votes?videoId=${encodeURIComponent(videoId)}`, {
    headers: { Accept: 'application/json' },
    timeout: 10_000
  })
  if (res.status === 404 || res.status === 400) return null
  if (!res.ok) throw new Error(`RYD HTTP ${res.status}`)
  const data = (await res.json()) as VotesResponse
  if (!data || data.deleted) return null
  return { likes: num(data.likes), dislikes: num(data.dislikes), rating: num(data.rating), viewCount: num(data.viewCount) }
}

export async function getDislikes(videoId: string): Promise<DislikeData | null> {
  try {
    if (!VIDEO_ID_RE.test(String(videoId))) return null
    if (!getSettings().returnDislikeEnabled) return null
    const hit = cache.get(videoId)
    if (hit && Date.now() - hit.at < CACHE_TTL) return hit.data
    const pending = inflight.get(videoId)
    if (pending) return pending
    const job = fetchVotes(videoId)
      .then((data) => {
        cache.set(videoId, { at: Date.now(), data })
        if (cache.size > 500) cache.delete(cache.keys().next().value as string)
        return data
      })
      .catch((err) => {
        console.warn('[ryd] lookup failed:', err instanceof Error ? err.message : err)
        return null
      })
      .finally(() => inflight.delete(videoId))
    inflight.set(videoId, job)
    return await job
  } catch {
    return null
  }
}

export function clearRydCache(): void {
  cache.clear()
}

export function registerRydIpc(): void {
  ipcMain.handle('ryd:dislikes', (_e, videoId: string) => getDislikes(videoId))
}
