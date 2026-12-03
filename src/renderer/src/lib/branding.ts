import { useEffect, useState } from 'react'
import type { DeArrowData, Thumbnail } from '@shared/types'
import { api } from './api'
import { useSetting } from '../store/settings'
import { sentenceCase } from './format'
import { bestThumbnail, thumbnailForPreference, videoThumbnail } from './thumbnails'

// ============================================================================
// DeArrow (community titles / thumbnails) + clickbait handling.
// Results are cached per video id for the session; concurrent requests for the
// same id are de-duplicated and the number of parallel requests is limited.
// ============================================================================

const cache = new Map<string, DeArrowData | null>()
const inflight = new Map<string, Promise<DeArrowData | null>>()
const MAX_PARALLEL = 6
let active = 0
const waiting: Array<() => void> = []

function acquire(): Promise<void> {
  if (active < MAX_PARALLEL) {
    active++
    return Promise.resolve()
  }
  return new Promise((resolve) => waiting.push(() => (active++, resolve())))
}

function release(): void {
  active--
  const nextFn = waiting.shift()
  if (nextFn) nextFn()
}

function cleanTitle(title: string | undefined): string | undefined {
  if (!title) return undefined
  // DeArrow uses a leading ">" to mark "keep original casing"
  const t = title.replace(/^>\s*/, '').trim()
  return t || undefined
}

/** Fetch DeArrow branding (cached + de-duplicated). Never rejects. */
export function fetchBranding(videoId: string): Promise<DeArrowData | null> {
  if (cache.has(videoId)) return Promise.resolve(cache.get(videoId) ?? null)
  const pending = inflight.get(videoId)
  if (pending) return pending
  const p = (async () => {
    await acquire()
    try {
      const data = await api.dearrow.branding(videoId)
      const normalized: DeArrowData | null = data ? { ...data, title: cleanTitle(data.title) } : null
      cache.set(videoId, normalized)
      return normalized
    } catch {
      cache.set(videoId, null)
      return null
    } finally {
      release()
      inflight.delete(videoId)
    }
  })()
  inflight.set(videoId, p)
  return p
}

/** Synchronous cache lookup (undefined = not fetched yet). */
export function getCachedBranding(videoId: string): DeArrowData | null | undefined {
  return cache.has(videoId) ? (cache.get(videoId) ?? null) : undefined
}

/** Reactive DeArrow data for a video (undefined while loading or when disabled). */
export function useDeArrow(videoId: string, enabled: boolean): DeArrowData | null | undefined {
  const [data, setData] = useState<DeArrowData | null | undefined>(() => (enabled ? getCachedBranding(videoId) : undefined))
  useEffect(() => {
    if (!enabled || !videoId) {
      setData(undefined)
      return
    }
    const cached = getCachedBranding(videoId)
    if (cached !== undefined) {
      setData(cached)
      return
    }
    setData(undefined)
    let alive = true
    void fetchBranding(videoId).then((d) => {
      if (alive) setData(d)
    })
    return () => {
      alive = false
    }
  }, [videoId, enabled])
  return enabled ? data : undefined
}

/** Display title: DeArrow title (when enabled) + optional sentence-casing of clickbait. */
export function useVideoTitle(video: { id: string; title: string }): string {
  const deArrow = useSetting('deArrowEnabled')
  const declickbait = useSetting('hideVideoTitlesClickbait')
  const data = useDeArrow(video.id, deArrow)
  const base = (deArrow && data?.title) || video.title || ''
  return declickbait ? sentenceCase(base) : base
}

/**
 * Display thumbnail honoring DeArrow thumbnails and `thumbnailPreference`.
 * 'hidden' → undefined; 'blur' → regular URL (the card applies the blur).
 */
export function useVideoThumbnail(video: { id: string; thumbnails: Thumbnail[] }): string | undefined {
  const pref = useSetting('thumbnailPreference')
  const deArrow = useSetting('deArrowEnabled')
  const deArrowThumbs = useSetting('deArrowThumbnails')
  const data = useDeArrow(video.id, deArrow && deArrowThumbs && pref !== 'hidden')
  if (pref === 'hidden') return undefined
  if (deArrow && deArrowThumbs && data?.thumbnailUrl) return data.thumbnailUrl
  const fallback = bestThumbnail(video.thumbnails, 320) ?? videoThumbnail(video.id, 'hq')
  return thumbnailForPreference(video.id, pref, fallback)
}
