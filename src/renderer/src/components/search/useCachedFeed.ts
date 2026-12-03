import { useCallback, useEffect, useRef, useState } from 'react'
import { usePaged, type PagedState } from '../../lib/useAsync'
import { useSettingsStore } from '../../store/settings'

// ============================================================================
// In-memory feed cache for discovery pages (search, trending, popular,
// hashtags). Caches every loaded page plus the latest continuation token, so
// going back to a feed restores it instantly (and scroll restoration can find
// the same content). Entries expire after `ttl` ms; refresh() bypasses them.
// ============================================================================

export interface FeedPage<T, M> {
  items: T[]
  continuation?: string
  meta?: M
}

interface CacheEntry {
  items: unknown[]
  continuation?: string
  meta?: unknown
  at: number
}

const MAX_ENTRIES = 40
const cache = new Map<string, CacheEntry>()

function cacheGet(key: string, ttl: number): CacheEntry | undefined {
  const entry = cache.get(key)
  if (!entry) return undefined
  if (Date.now() - entry.at > ttl) {
    cache.delete(key)
    return undefined
  }
  return entry
}

function cachePut(key: string, entry: CacheEntry): void {
  cache.delete(key)
  cache.set(key, entry)
  while (cache.size > MAX_ENTRIES) {
    const oldest = cache.keys().next().value
    if (oldest === undefined) break
    cache.delete(oldest)
  }
}

/** Drops cached feeds whose key starts with `prefix` (everything when omitted). */
export function clearFeedCache(prefix?: string): void {
  if (!prefix) {
    cache.clear()
    return
  }
  for (const key of [...cache.keys()]) if (key.startsWith(prefix)) cache.delete(key)
}

/** Part of every cache key: results depend on backend, region and content language. */
export function useBackendKey(): string {
  return useSettingsStore((s) => {
    const st = s.settings
    return [st.backend, st.backend === 'invidious' ? st.invidiousInstance : '', st.region, st.contentLanguage].join('|')
  })
}

export interface CachedFeedState<T, M> extends PagedState<T> {
  meta?: M
  /** epoch ms when the first page was fetched */
  updatedAt?: number
  /** true when the shown data came from the in-memory cache */
  fromCache: boolean
  /** drop the cache entry and fetch again */
  refresh(): void
}

export function useCachedFeed<T, M = undefined>(
  key: string,
  ttl: number,
  first: () => Promise<FeedPage<T, M>>,
  next: (token: string) => Promise<FeedPage<T, M>>
): CachedFeedState<T, M> {
  const firstRef = useRef(first)
  firstRef.current = first
  const nextRef = useRef(next)
  nextRef.current = next

  const genRef = useRef(0)
  const tokenRef = useRef<string | undefined>(undefined)
  /** key the currently loaded items belong to */
  const ownerRef = useRef<string | null>(null)
  const atRef = useRef(0)
  const [info, setInfo] = useState<{ key: string; meta?: M; at: number; fromCache: boolean } | null>(null)

  const state = usePaged<T>(
    async () => {
      const gen = ++genRef.current
      const hit = cacheGet(key, ttl)
      if (hit) {
        tokenRef.current = hit.continuation
        ownerRef.current = key
        atRef.current = hit.at
        setInfo({ key, meta: hit.meta as M | undefined, at: hit.at, fromCache: true })
        return { items: hit.items as T[], continuation: hit.continuation }
      }
      const page = await firstRef.current()
      if (gen === genRef.current) {
        const at = Date.now()
        tokenRef.current = page.continuation
        ownerRef.current = key
        atRef.current = at
        setInfo({ key, meta: page.meta, at, fromCache: false })
      }
      return { items: page.items, continuation: page.continuation }
    },
    async (token) => {
      const gen = genRef.current
      const page = await nextRef.current(token)
      if (gen === genRef.current) tokenRef.current = page.continuation && page.continuation !== token ? page.continuation : undefined
      return { items: page.items, continuation: page.continuation }
    },
    [key]
  )

  // snapshot every successful change of the item list into the cache
  const { items, loading } = state
  useEffect(() => {
    if (loading || items.length === 0 || ownerRef.current !== key) return
    const current = info && info.key === key ? info : null
    cachePut(key, { items, continuation: tokenRef.current, meta: current?.meta, at: atRef.current || Date.now() })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, loading])

  const { reload } = state
  const refresh = useCallback(() => {
    cache.delete(key)
    ownerRef.current = null
    reload()
  }, [key, reload])

  const current = info && info.key === key ? info : null
  return {
    ...state,
    meta: current?.meta,
    updatedAt: current?.at,
    fromCache: current?.fromCache ?? false,
    refresh
  }
}
