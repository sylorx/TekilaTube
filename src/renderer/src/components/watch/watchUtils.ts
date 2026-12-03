import { useEffect, useRef, useState, type RefObject } from 'react'
import type { Chapter, VideoDetails, VideoSummary } from '@shared/types'
import { parseTimestamp } from '../../lib/format'
import { getPlayerTime, usePlayerStore } from '../../player/store'

// ============================================================================
// Small helpers shared by the watch page components.
// ============================================================================

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ')
}

/** VideoDetails → VideoSummary (for menus, playlists, queue). */
export function detailsToSummary(d: VideoDetails): VideoSummary {
  return {
    kind: 'video',
    id: d.id,
    title: d.title,
    thumbnails: d.thumbnails,
    duration: d.duration || undefined,
    viewCount: d.viewCount,
    viewCountText: d.viewCountText,
    publishedText: d.publishedText,
    channelId: d.channelId,
    channelName: d.channelName,
    channelAvatar: d.channelAvatar,
    channelVerified: d.channelVerified,
    isLive: d.isLive,
    isUpcoming: d.isUpcoming,
    premiereTimestamp: d.premiereTimestamp
  }
}

/** "?t=" accepts 90, 90s, 1m30s, 1:30. */
export function parseStartParam(value: string | null): number | undefined {
  if (!value) return undefined
  const n = parseTimestamp(value.trim())
  return n !== null && n > 0 ? n : undefined
}

/** True once the element has come within `rootMargin` of the main scroll viewport (sticky). */
export function useInViewOnce(ref: RefObject<Element | null>, rootMargin = 400): boolean {
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    if (seen) return
    const el = ref.current
    if (!el) return
    if (typeof IntersectionObserver === 'undefined') {
      setSeen(true)
      return
    }
    const root = document.getElementById('main-scroll')
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setSeen(true)
          io.disconnect()
        }
      },
      { root, rootMargin: `${rootMargin}px 0px ${rootMargin}px 0px` }
    )
    io.observe(el)
    return () => io.disconnect()
  }, [ref, rootMargin, seen])
  return seen
}

/** Index of the chapter that contains `time` (chapters sorted by start). */
export function chapterIndexAt(chapters: Chapter[], time: number): number {
  let idx = -1
  for (let i = 0; i < chapters.length; i++) {
    if (chapters[i].start <= time + 0.25) idx = i
    else break
  }
  return idx
}

/**
 * Polls the player time and returns the active chapter index for `videoId`
 * (-1 when the player shows another video or before the first chapter).
 * Only re-renders when the index changes.
 */
export function useActiveChapter(videoId: string, chapters: Chapter[], intervalMs = 500): number {
  const [index, setIndex] = useState(-1)
  const chaptersRef = useRef(chapters)
  chaptersRef.current = chapters
  useEffect(() => {
    if (chapters.length === 0) {
      setIndex(-1)
      return
    }
    const tick = (): void => {
      const cur = usePlayerStore.getState().current
      const next = cur && cur.details.id === videoId ? chapterIndexAt(chaptersRef.current, getPlayerTime()) : -1
      setIndex((prev) => (prev === next ? prev : next))
    }
    tick()
    const timer = window.setInterval(tick, intervalMs)
    return () => window.clearInterval(timer)
  }, [videoId, chapters.length, intervalMs])
  return index
}

/** Reads/writes a boolean flag in localStorage. */
export function readFlag(key: string, fallback: boolean): boolean {
  try {
    const v = localStorage.getItem(key)
    return v === null ? fallback : v === '1'
  } catch {
    return fallback
  }
}

export function writeFlag(key: string, value: boolean): void {
  try {
    localStorage.setItem(key, value ? '1' : '0')
  } catch {
    /* storage unavailable */
  }
}
