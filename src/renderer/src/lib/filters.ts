import { useCallback, useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import type { FeedItem, VideoSummary, ShelfItem } from '@shared/types'
import { useSettingsStore } from '../store/settings'
import { useLibrary } from '../store/library'

// ============================================================================
// Content filtering: distraction-free settings + blocked channels / keywords.
// ============================================================================

/** Case-insensitive normalisation that is safe for Turkish (I/ı/İ/i collapse to "i"). */
export function normalizeForMatch(text: string): string {
  return text.toLocaleLowerCase('tr-TR').replace(/ı/g, 'i').normalize('NFC')
}

const SHORTS_RE = /\bshorts?\b/i

export function isShortVideo(v: Pick<VideoSummary, 'isShort' | 'duration' | 'badges' | 'title'>): boolean {
  if (v.isShort) return true
  const hasShortsBadge = !!v.badges?.some((b) => SHORTS_RE.test(b.label) || (b.style ? /shorts/i.test(b.style) : false))
  if (hasShortsBadge) return true
  return !!v.duration && v.duration > 0 && v.duration <= 60 && /#shorts\b/i.test(v.title ?? '')
}

export interface ContentFilterOptions {
  hideShorts: boolean
  hideLive: boolean
  hideUpcoming: boolean
  hideWatched: boolean
  blockedKeywords: string[]
  blockedChannelIds: Set<string>
  /** videoId → watched fraction check */
  isWatched(videoId: string, duration?: number): boolean
}

export function makeContentFilter(o: ContentFilterOptions): (item: FeedItem) => boolean {
  const keywords = o.blockedKeywords.map((k) => normalizeForMatch(k.trim())).filter(Boolean)
  const matchesKeyword = (text: string | undefined): boolean => {
    if (!text || keywords.length === 0) return false
    const n = normalizeForMatch(text)
    return keywords.some((k) => n.includes(k))
  }
  return (item: FeedItem): boolean => {
    switch (item.kind) {
      case 'shelf':
        return true
      case 'channel':
        if (o.blockedChannelIds.has(item.id)) return false
        return !matchesKeyword(item.name)
      case 'playlist':
        if (item.channelId && o.blockedChannelIds.has(item.channelId)) return false
        return !matchesKeyword(item.title)
      case 'video': {
        if (item.channelId && o.blockedChannelIds.has(item.channelId)) return false
        if (o.hideShorts && isShortVideo(item)) return false
        if (o.hideLive && item.isLive) return false
        if (o.hideUpcoming && item.isUpcoming) return false
        if (o.hideWatched && o.isWatched(item.id, item.duration)) return false
        if (matchesKeyword(item.title)) return false
        return true
      }
      default:
        return true
    }
  }
}

/** Reactive predicate honoring the user's filters. Returns true for items to KEEP. */
export function useContentFilter(): (item: FeedItem) => boolean {
  const s = useSettingsStore(
    useShallow((st) => ({
      hideShorts: st.settings.hideShorts,
      hideLive: st.settings.hideLive,
      hideUpcoming: st.settings.hideUpcoming,
      hideWatched: st.settings.hideWatched,
      blockedKeywords: st.settings.blockedKeywords
    }))
  )
  const blocked = useLibrary((st) => st.data.blockedChannels)
  const history = useLibrary((st) => st.data.history)

  const watched = useMemo(() => {
    const map = new Map<string, { position: number; duration?: number }>()
    if (!s.hideWatched) return map
    for (const h of history) map.set(h.videoId, { position: h.position, duration: h.duration })
    return map
  }, [history, s.hideWatched])

  const blockedIds = useMemo(() => new Set(blocked.map((b) => b.id)), [blocked])

  const isWatched = useCallback(
    (videoId: string, duration?: number) => {
      const h = watched.get(videoId)
      if (!h) return false
      const d = duration || h.duration
      if (!d) return false
      return h.position >= d * 0.9
    },
    [watched]
  )

  return useMemo(
    () =>
      makeContentFilter({
        hideShorts: s.hideShorts,
        hideLive: s.hideLive,
        hideUpcoming: s.hideUpcoming,
        hideWatched: s.hideWatched,
        blockedKeywords: s.blockedKeywords ?? [],
        blockedChannelIds: blockedIds,
        isWatched
      }),
    [s.hideShorts, s.hideLive, s.hideUpcoming, s.hideWatched, s.blockedKeywords, blockedIds, isWatched]
  )
}

/** Applies `keep` to a feed, recursing into shelves and dropping empty shelves. */
export function filterFeed(items: FeedItem[], keep: (i: FeedItem) => boolean): FeedItem[] {
  const out: FeedItem[] = []
  for (const item of items) {
    if (!item) continue
    if (item.kind === 'shelf') {
      if (!keep(item)) continue
      const inner = item.items.filter((x) => keep(x))
      if (inner.length > 0) out.push({ ...item, items: inner } as ShelfItem)
      continue
    }
    if (keep(item)) out.push(item)
  }
  return out
}
