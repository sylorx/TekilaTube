import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  CalendarDays,
  ChevronDown,
  CircleAlert,
  Clapperboard,
  Eye,
  FilterX,
  Tag,
  Timer,
  LayoutGrid,
  List,
  Radio,
  RefreshCw,
  Rss,
  Search,
  Upload,
  UserMinus,
  Users,
  Zap
} from 'lucide-react'
import type { Subscription, VideoSummary } from '@shared/types'
import type { Language } from '@shared/settings'
import { useT, type TFunction } from '../i18n'
import { api, cleanIpcError } from '../lib/api'
import { getSettings, updateSettings, useSetting } from '../store/settings'
import { useLibrary, useSubscriptions } from '../store/library'
import { confirmDialog, toast } from '../store/ui'
import { useContentFilter, isShortVideo } from '../lib/filters'
import { formatDate, formatDateTime, localeOf, timeAgo, truncate } from '../lib/format'
import { runPool, runSubscriptionImport, subscriptionFeedCacheKey } from '../lib/importExport'
import { focusSearch } from '../layout/ShortcutManager'
import PageHeader from '../components/PageHeader'
import FeedGrid from '../components/FeedGrid'
import InfiniteScroll from '../components/InfiniteScroll'
import Avatar from '../components/Avatar'
import EmptyState from '../components/states/EmptyState'
import ErrorState from '../components/states/ErrorState'
import { GridSkeleton, ListSkeleton } from '../components/states/Skeletons'
import Button from '../components/ui/Button'
import IconButton from '../components/ui/IconButton'
import Tabs from '../components/ui/Tabs'
import Tooltip from '../components/ui/Tooltip'
import ContinueWatching from '../components/library/ContinueWatching'
import styles from './SubscriptionsPage.module.css'

// ============================================================================
// Subscription feed: latest uploads of every channel of the active profile.
// Channels are fetched through a concurrency pool and rendered progressively;
// the merged per-channel result is cached per profile (api.store.cache*).
// ============================================================================

type FeedTab = 'videos' | 'shorts' | 'live'

interface ChannelFeed {
  videos: VideoSummary[]
  fetchedAt: number
}

interface FeedCache {
  version: number
  savedAt: number
  channels: Record<string, ChannelFeed>
}

const CACHE_VERSION = 2
const PAGE_SIZE = 48
const MAX_PER_CHANNEL = 30
const FLUSH_MS = 150
const DAY_MS = 24 * 3600 * 1000

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

const UNIT_MS: Array<[RegExp, number]> = [
  [/^(s|sec|secs|second|seconds|sn|saniye)$/, 1000],
  [/^(m|min|mins|minute|minutes|dk|dakika)$/, 60 * 1000],
  [/^(h|hr|hrs|hour|hours|sa|saat)$/, 3600 * 1000],
  [/^(d|day|days|gün|gun)$/, DAY_MS],
  [/^(w|wk|wks|week|weeks|hafta)$/, 7 * DAY_MS],
  [/^(mo|month|months|ay)$/, 30 * DAY_MS],
  [/^(y|yr|yrs|year|years|yıl|yil)$/, 365 * DAY_MS]
]

/** "3 days ago" / "3 gün önce" / "Streamed 2 weeks ago" → approximate epoch ms. */
function estimatePublished(text: string | undefined, now: number): number | undefined {
  if (!text) return undefined
  const m = text.toLocaleLowerCase('tr-TR').match(/(\d+|an?|bir)\s*([a-zçğıöşü]+)/)
  if (!m) return undefined
  const n = /^\d+$/.test(m[1]) ? Number(m[1]) : 1
  const unit = UNIT_MS.find(([re]) => re.test(m[2]))
  return unit ? now - n * unit[1] : undefined
}

function compactVideo(v: VideoSummary, sub: Subscription | undefined, now: number): VideoSummary {
  return {
    ...v,
    kind: 'video',
    channelId: v.channelId || sub?.id,
    channelName: v.channelName || sub?.name,
    description: v.description ? truncate(v.description, 300) : undefined,
    published: v.published ?? (v.isLive ? undefined : estimatePublished(v.publishedText, now))
  }
}

function sortKey(v: VideoSummary): number {
  if (v.isLive) return Number.MAX_SAFE_INTEGER
  return v.published ?? v.premiereTimestamp ?? 0
}

type DurationFilter = 'any' | 'short' | 'medium' | 'long'

function matchesDuration(v: VideoSummary, f: DurationFilter): boolean {
  if (f === 'any') return true
  const d = v.duration
  if (!d || d <= 0) return false
  if (f === 'short') return d < 240
  if (f === 'medium') return d >= 240 && d <= 1200
  return d > 1200
}

function classify(v: VideoSummary): FeedTab {
  if (v.isLive || v.isUpcoming) return 'live'
  if (isShortVideo(v)) return 'shorts'
  return 'videos'
}

function parseCache(raw: unknown): FeedCache | null {
  if (!raw || typeof raw !== 'object') return null
  const c = raw as Partial<FeedCache>
  if (c.version !== CACHE_VERSION || typeof c.savedAt !== 'number' || !c.channels || typeof c.channels !== 'object') return null
  const channels: Record<string, ChannelFeed> = {}
  for (const [id, feed] of Object.entries(c.channels)) {
    if (feed && Array.isArray(feed.videos)) channels[id] = { videos: feed.videos.filter((v) => v && typeof v.id === 'string'), fetchedAt: Number(feed.fetchedAt) || 0 }
  }
  return { version: CACHE_VERSION, savedAt: c.savedAt, channels }
}

function startOfDay(ms: number): number {
  const d = new Date(ms)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

interface DayGroup {
  key: string
  label: string
  items: VideoSummary[]
}

function groupByDay(items: VideoSummary[], t: TFunction, lang: Language, now: number): DayGroup[] {
  const groups: DayGroup[] = []
  const today = startOfDay(now)
  const locale = localeOf(lang)
  const weekday = new Intl.DateTimeFormat(locale, { weekday: 'long' })
  const sameYear = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' })
  const cap = (s: string): string => s.charAt(0).toLocaleUpperCase(locale) + s.slice(1)
  const labelFor = (v: VideoSummary): { key: string; label: string } => {
    if (v.isLive) return { key: 'live', label: t('subscriptions.feed.liveNow') }
    const ms = v.published ?? v.premiereTimestamp
    if (v.isUpcoming && (!ms || ms > now)) return { key: 'upcoming', label: t('subscriptions.feed.upcoming') }
    if (!ms) return { key: 'unknown', label: t('subscriptions.feed.unknownDate') }
    const day = startOfDay(ms)
    const diff = Math.round((today - day) / DAY_MS)
    if (diff <= 0) return { key: 'today', label: t('subscriptions.feed.today') }
    if (diff === 1) return { key: 'yesterday', label: t('subscriptions.feed.yesterday') }
    const key = `d${day}`
    if (diff < 7) return { key, label: cap(weekday.format(day)) }
    if (new Date(day).getFullYear() === new Date(now).getFullYear()) return { key, label: cap(sameYear.format(day)) }
    return { key, label: formatDate(day, lang) }
  }
  for (const v of items) {
    const { key, label } = labelFor(v)
    const last = groups[groups.length - 1]
    if (last && last.key === key) last.items.push(v)
    else {
      const existing = groups.find((g) => g.key === key)
      if (existing) existing.items.push(v)
      else groups.push({ key, label, items: [v] })
    }
  }
  return groups
}

/** Re-renders every `interval` ms (for relative "updated N min ago" labels). */
function useNow(interval: number): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), interval)
    return () => clearInterval(id)
  }, [interval])
  return now
}

async function askImportProfiles(t: TFunction, count: number): Promise<boolean> {
  return confirmDialog({
    title: t('subscriptions.import.profilesTitle'),
    message: t('subscriptions.import.profilesMessage', { count }),
    confirmLabel: t('subscriptions.import.profilesConfirm'),
    cancelLabel: t('subscriptions.import.profilesCancel')
  })
}

// ---------------------------------------------------------------------------
// page
// ---------------------------------------------------------------------------

export default function SubscriptionsPage(): ReactNode {
  const profileId = useLibrary((s) => s.data.activeProfileId)
  // remount per profile so caches / in-flight requests never mix
  return <SubscriptionsFeed key={profileId} profileId={profileId} />
}

function SubscriptionsFeed({ profileId }: { profileId: string }): ReactNode {
  const t = useT()
  const lang = useSetting('language')
  const layout = useSetting('layoutMode')
  const showShorts = useSetting('subscriptionsShowShorts')
  const showLive = useSetting('subscriptionsShowLive')
  const groupDays = useSetting('subscriptionsGroupByDay')
  const useRss = useSetting('subscriptionsUseRss')
  const hideShortsGlobal = useSetting('hideShorts')
  const hideLiveGlobal = useSetting('hideLive')
  const durationFilter = useSetting('subscriptionsDuration')
  const unwatchedOnly = useSetting('subscriptionsUnwatchedOnly')
  const history = useLibrary((s) => s.data.history)
  const subs = useSubscriptions()
  const keep = useContentFilter()
  const now = useNow(30_000)
  const [params, setParams] = useSearchParams()

  const cacheKey = subscriptionFeedCacheKey(profileId)
  const [channels, setChannels] = useState<Record<string, ChannelFeed>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [savedAt, setSavedAt] = useState<number | undefined>()
  const [cacheLoaded, setCacheLoaded] = useState(false)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [visible, setVisible] = useState(PAGE_SIZE)
  const [errorsOpen, setErrorsOpen] = useState(false)

  const channelsRef = useRef<Record<string, ChannelFeed>>({})
  const errorsRef = useRef<Record<string, string>>({})
  const savedAtRef = useRef<number | undefined>(undefined)
  const subsRef = useRef(subs)
  subsRef.current = subs
  const genRef = useRef(0)
  const refreshingRef = useRef(false)
  const autoRefreshedRef = useRef(false)
  const flushTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const pendingMeta = useRef(new Map<string, { name?: string; avatar?: string }>())

  const subsKey = useMemo(() => subs.map((s) => s.id).sort().join(','), [subs])
  const subsSet = useMemo(() => new Set(subs.map((s) => s.id)), [subs])
  const allGroups = useMemo(() => {
    const set = new Set<string>()
    for (const s of subs) for (const g of s.groups ?? []) set.add(g)
    return [...set].sort((a, b) => a.localeCompare(b, localeOf(lang)))
  }, [subs, lang])
  const mutedCount = useMemo(() => subs.filter((s) => s.muted).length, [subs])
  const requestedGroup = params.get('group')
  const group = requestedGroup && allGroups.includes(requestedGroup) ? requestedGroup : null
  /** channels whose videos appear in the feed right now */
  const feedSet = useMemo(
    () => new Set(subs.filter((s) => !s.muted && (!group || s.groups?.includes(group))).map((s) => s.id)),
    [subs, group]
  )
  const watchedIds = useMemo(() => {
    const set = new Set<string>()
    if (!unwatchedOnly) return set
    for (const h of history) if (h.duration && h.position >= h.duration * 0.9) set.add(h.videoId)
    return set
  }, [history, unwatchedOnly])

  // ---- cache -----------------------------------------------------------------
  const persist = useCallback(
    (stamp: number) => {
      const ids = new Set(subsRef.current.map((s) => s.id))
      const kept: Record<string, ChannelFeed> = {}
      for (const [id, feed] of Object.entries(channelsRef.current)) if (ids.has(id)) kept[id] = feed
      const value: FeedCache = { version: CACHE_VERSION, savedAt: stamp, channels: kept }
      api.store.cacheSet(cacheKey, value).catch(() => undefined)
    },
    [cacheKey]
  )

  useEffect(() => {
    let alive = true
    api.store
      .cacheGet(cacheKey)
      .then((raw) => {
        if (!alive) return
        const cache = parseCache(raw)
        if (cache) {
          channelsRef.current = cache.channels
          savedAtRef.current = cache.savedAt
          setChannels(cache.channels)
          setSavedAt(cache.savedAt)
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (alive) setCacheLoaded(true)
      })
    return () => {
      alive = false
    }
  }, [cacheKey])

  // ---- progressive flush -------------------------------------------------------
  const flush = useCallback(() => {
    flushTimer.current = undefined
    setChannels(channelsRef.current)
    setErrors(errorsRef.current)
    if (pendingMeta.current.size > 0) {
      const lib = useLibrary.getState()
      const current = new Map(subsRef.current.map((s) => [s.id, s]))
      for (const [id, patch] of pendingMeta.current) {
        const sub = current.get(id)
        if (!sub) continue
        const diff: { name?: string; avatar?: string } = {}
        if (patch.name && patch.name !== sub.name) diff.name = patch.name
        if (patch.avatar && patch.avatar !== sub.avatar) diff.avatar = patch.avatar
        if (diff.name || diff.avatar) lib.updateSubscriptionMeta(id, diff)
      }
      pendingMeta.current.clear()
    }
  }, [])

  const scheduleFlush = useCallback(() => {
    if (!flushTimer.current) flushTimer.current = setTimeout(flush, FLUSH_MS)
  }, [flush])

  // ---- fetching ---------------------------------------------------------------
  /** Fetches the given channels (default: all). Partial refreshes keep the last full refresh time. */
  const refresh = useCallback(
    async (ids?: string[]) => {
      const gen = ++genRef.current
      const settings = getSettings()
      const targets = ids ?? subsRef.current.map((s) => s.id)
      if (targets.length === 0) return
      refreshingRef.current = true
      const nextErrors = { ...errorsRef.current }
      for (const id of targets) delete nextErrors[id]
      errorsRef.current = nextErrors
      setErrors(nextErrors)
      setProgress({ done: 0, total: targets.length })
      let done = 0
      const concurrency = Math.max(1, Math.min(20, Math.round(settings.subscriptionsFetchConcurrency || 6)))

      await runPool(
        targets,
        concurrency,
        async (id) => {
          try {
            const list = await api.yt.channelLatest(id, settings.subscriptionsUseRss)
            if (gen !== genRef.current) return
            const stamp = Date.now()
            const sub = subsRef.current.find((s) => s.id === id)
            const videos = (Array.isArray(list) ? list : []).slice(0, MAX_PER_CHANNEL).map((v) => compactVideo(v, sub, stamp))
            channelsRef.current = { ...channelsRef.current, [id]: { videos, fetchedAt: stamp } }
            const named = videos.find((v) => v.channelId === id && v.channelName)
            const avatar = videos.find((v) => v.channelId === id && v.channelAvatar)?.channelAvatar
            if (named?.channelName || avatar) pendingMeta.current.set(id, { name: named?.channelName, avatar })
          } catch (err) {
            if (gen !== genRef.current) return
            errorsRef.current = { ...errorsRef.current, [id]: cleanIpcError(err) || t('states.errorGeneric') }
          } finally {
            if (gen === genRef.current) {
              done++
              setProgress({ done, total: targets.length })
              scheduleFlush()
            }
          }
        },
        () => gen !== genRef.current
      )

      if (gen !== genRef.current) return
      if (flushTimer.current) clearTimeout(flushTimer.current)
      flush()
      refreshingRef.current = false
      const stamp = ids ? (savedAtRef.current ?? 0) : Date.now()
      if (!ids) {
        savedAtRef.current = stamp
        setSavedAt(stamp)
      }
      persist(stamp)
      setProgress(null)
      const failed = targets.filter((id) => errorsRef.current[id]).length
      if (failed > 0 && failed === targets.length && targets.length > 1) {
        toast(t('subscriptions.feed.allFailed'), { type: 'error' })
      }
    },
    [flush, persist, scheduleFlush, t]
  )

  // cancel on unmount; keep what was fetched so far (marked stale)
  useEffect(
    () => () => {
      genRef.current++
      if (flushTimer.current) clearTimeout(flushTimer.current)
      if (refreshingRef.current) {
        const ids = new Set(subsRef.current.map((s) => s.id))
        const kept: Record<string, ChannelFeed> = {}
        for (const [id, feed] of Object.entries(channelsRef.current)) if (ids.has(id)) kept[id] = feed
        api.store.cacheSet(cacheKey, { version: CACHE_VERSION, savedAt: savedAtRef.current ?? 0, channels: kept }).catch(() => undefined)
      }
    },
    [cacheKey]
  )

  const refreshing = progress !== null

  // automatic refresh: stale cache → everything; new subscriptions → only those
  useEffect(() => {
    if (!cacheLoaded || refreshing || subsRef.current.length === 0) return
    const minutes = Math.max(0, getSettings().subscriptionsCacheMinutes)
    const stale = !savedAtRef.current || Date.now() - savedAtRef.current > minutes * 60 * 1000
    if (stale && !autoRefreshedRef.current) {
      autoRefreshedRef.current = true
      void refresh()
      return
    }
    const missing = subsRef.current.filter((s) => !channelsRef.current[s.id] && !errorsRef.current[s.id]).map((s) => s.id)
    if (missing.length > 0) void refresh(missing)
  }, [cacheLoaded, refreshing, subsKey, refresh])

  // ---- derived feed ---------------------------------------------------------------
  const merged = useMemo(() => {
    const seen = new Set<string>()
    const out: VideoSummary[] = []
    for (const [id, feed] of Object.entries(channels)) {
      if (!feedSet.has(id)) continue
      for (const v of feed.videos) {
        if (seen.has(v.id)) continue
        seen.add(v.id)
        out.push(v)
      }
    }
    out.sort((a, b) => sortKey(b) - sortKey(a))
    return out
  }, [channels, feedSet])

  const buckets = useMemo(() => {
    const b: Record<FeedTab, VideoSummary[]> = { videos: [], shorts: [], live: [] }
    for (const v of merged) {
      if (!keep(v)) continue
      if (unwatchedOnly && watchedIds.has(v.id)) continue
      const kind = classify(v)
      if (kind === 'videos' && !matchesDuration(v, durationFilter)) continue
      b[kind].push(v)
    }
    return b
  }, [merged, keep, unwatchedOnly, watchedIds, durationFilter])

  const tabsAvailable = useMemo(() => {
    const list: FeedTab[] = ['videos']
    if (showShorts && !hideShortsGlobal) list.push('shorts')
    if (showLive && !hideLiveGlobal) list.push('live')
    return list
  }, [showShorts, showLive, hideShortsGlobal, hideLiveGlobal])

  const requested = params.get('tab') as FeedTab | null
  const tab: FeedTab = requested && tabsAvailable.includes(requested) ? requested : 'videos'
  const setTab = (next: FeedTab): void => {
    setVisible(PAGE_SIZE)
    setParams(
      (p) => {
        const np = new URLSearchParams(p)
        if (next === 'videos') np.delete('tab')
        else np.set('tab', next)
        return np
      },
      { replace: true }
    )
  }

  const setGroup = (next: string | null): void => {
    setVisible(PAGE_SIZE)
    setParams(
      (p) => {
        const np = new URLSearchParams(p)
        if (next) np.set('group', next)
        else np.delete('group')
        return np
      },
      { replace: true }
    )
  }
  const filtersActive = durationFilter !== 'any' || unwatchedOnly || !!group
  const clearFilters = (): void => {
    setGroup(null)
    void updateSettings({ subscriptionsDuration: 'any', subscriptionsUnwatchedOnly: false })
  }

  const items = buckets[tab]
  const shown = useMemo(() => items.slice(0, visible), [items, visible])
  const groups = useMemo(() => (groupDays ? groupByDay(shown, t, lang, now) : null), [groupDays, shown, t, lang, now])
  const hasMore = items.length > visible
  const loadMore = useCallback(() => setVisible((v) => v + PAGE_SIZE), [])

  const errorList = useMemo(
    () =>
      Object.entries(errors)
        .filter(([id]) => subsSet.has(id))
        .map(([id, message]) => ({ sub: subs.find((s) => s.id === id)!, message }))
        .filter((e) => !!e.sub)
        .sort((a, b) => a.sub.name.localeCompare(b.sub.name, localeOf(lang))),
    [errors, subs, subsSet, lang]
  )

  // ---- actions -------------------------------------------------------------------
  const onImport = async (): Promise<void> => {
    await runSubscriptionImport(t, { askProfiles: (count) => askImportProfiles(t, count) })
  }

  const retryFailed = (): void => {
    const ids = errorList.map((e) => e.sub.id)
    if (ids.length) void refresh(ids)
  }

  const unsubscribeDead = (sub: Subscription): void => {
    useLibrary.getState().unsubscribe(sub.id)
    toast(t('subscriptions.feed.unsubscribed', { name: sub.name }), {
      action: { label: t('common.undo'), onClick: () => useLibrary.getState().subscribe({ id: sub.id, name: sub.name, avatar: sub.avatar }) }
    })
  }

  // ---- render ----------------------------------------------------------------------
  if (subs.length === 0) {
    return (
      <div className={styles.page}>
        <PageHeader title={t('subscriptions.feed.title')} icon={<Rss />} />
        <EmptyState art="subscriptions"
          icon={<Users size={30} />}
          title={t('subscriptions.feed.emptyTitle')}
          description={t('subscriptions.feed.emptyText')}
          action={
            <div className={styles.emptyActions}>
              <Button variant="primary" icon={<Search size={16} />} onClick={() => focusSearch()}>
                {t('subscriptions.feed.searchChannels')}
              </Button>
              <Button variant="secondary" icon={<Upload size={16} />} onClick={() => void onImport()}>
                {t('subscriptions.feed.importSubscriptions')}
              </Button>
            </div>
          }
        />
      </div>
    )
  }

  const pct = progress && progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0
  const subtitle = (
    <span className={styles.subtitle}>
      <span>{t('subscriptions.feed.channelCount', { count: subs.length })}</span>
      <span className={styles.dot} aria-hidden="true">
        ·
      </span>
      {refreshing ? (
        <span className={styles.updating}>{t('subscriptions.feed.updating')}</span>
      ) : savedAt ? (
        <Tooltip label={formatDateTime(savedAt, lang)}>
          <span>{t('subscriptions.feed.lastUpdated', { time: timeAgo(Math.min(savedAt, now), lang) })}</span>
        </Tooltip>
      ) : (
        <span>{t('subscriptions.feed.neverUpdated')}</span>
      )}
      <span className={styles.dot} aria-hidden="true">
        ·
      </span>
      <span>{useRss ? t('subscriptions.feed.sourceRss') : t('subscriptions.feed.sourceApi')}</span>
    </span>
  )

  const tabIcon: Record<FeedTab, ReactNode> = { videos: <Clapperboard size={16} />, shorts: <Zap size={16} />, live: <Radio size={16} /> }
  const tabs = tabsAvailable.map((value) => ({
    value,
    label: t(`subscriptions.feed.tab.${value}`),
    icon: tabIcon[value],
    badge: buckets[value].length > 0 ? <span className="tabular-nums">{buckets[value].length > 999 ? '999+' : buckets[value].length}</span> : undefined
  }))

  const initialLoading = merged.length === 0 && (!cacheLoaded || refreshing)
  const allFailed = !refreshing && cacheLoaded && merged.length === 0 && errorList.length > 0 && errorList.length >= subs.length

  let body: ReactNode
  if (initialLoading) {
    body = layout === 'list' ? <ListSkeleton count={8} /> : <GridSkeleton count={12} />
  } else if (allFailed) {
    body = <ErrorState title={t('subscriptions.feed.allFailedTitle')} message={errorList[0]?.message} onRetry={() => void refresh()} />
  } else if (items.length === 0) {
    body = (
      <EmptyState art="subscriptions"
        icon={tabIcon[tab]}
        title={t(`subscriptions.feed.empty.${tab}`)}
        description={merged.length > 0 && tab === 'videos' ? t('subscriptions.feed.emptyFilteredHint') : t('subscriptions.feed.emptyTabHint')}
        action={
          <Button variant="secondary" icon={<RefreshCw size={16} />} onClick={() => void refresh()} disabled={refreshing}>
            {t('common.refresh')}
          </Button>
        }
      />
    )
  } else if (groups) {
    body = (
      <div className={styles.groups}>
        {groups.map((g) => (
          <section key={g.key} className={styles.group} aria-label={g.label}>
            <h2 className={styles.groupTitle}>
              <span>{g.label}</span>
              <span className={styles.groupCount}>{t('subscriptions.feed.videoCount', { count: g.items.length })}</span>
            </h2>
            <FeedGrid items={g.items} layout={layout} filter={false} />
          </section>
        ))}
        {hasMore && <InfiniteScroll onLoadMore={loadMore} hasMore={hasMore} loading={false} />}
      </div>
    )
  } else {
    body = <FeedGrid items={shown} layout={layout} filter={false} hasMore={hasMore} onLoadMore={loadMore} loadingMore={false} />
  }

  return (
    <div className={styles.page}>
      <PageHeader
        title={t('subscriptions.feed.title')}
        icon={<Rss />}
        subtitle={subtitle}
        actions={
          <>
            <div className={styles.segment} role="group" aria-label={t('subscriptions.feed.layout')}>
              <IconButton
                label={t('common.layoutGrid')}
                icon={<LayoutGrid size={18} />}
                active={layout === 'grid'}
                aria-pressed={layout === 'grid'}
                onClick={() => void updateSettings({ layoutMode: 'grid' })}
              />
              <IconButton
                label={t('common.layoutList')}
                icon={<List size={18} />}
                active={layout === 'list'}
                aria-pressed={layout === 'list'}
                onClick={() => void updateSettings({ layoutMode: 'list' })}
              />
            </div>
            <IconButton
              label={groupDays ? t('subscriptions.feed.ungroup') : t('subscriptions.feed.groupByDay')}
              icon={<CalendarDays size={18} />}
              active={groupDays}
              aria-pressed={groupDays}
              onClick={() => void updateSettings({ subscriptionsGroupByDay: !groupDays })}
            />
            <Link to="/channels" className={styles.manageLink}>
              <Users size={16} />
              <span>{t('subscriptions.feed.manage')}</span>
            </Link>
            <Button variant="primary" icon={<RefreshCw size={16} className={refreshing ? styles.spin : undefined} />} disabled={refreshing} onClick={() => void refresh()}>
              {refreshing ? t('subscriptions.feed.refreshing') : t('common.refresh')}
            </Button>
          </>
        }
      >
        <div className={styles.toolbar}>
          {tabs.length > 1 && <Tabs value={tab} tabs={tabs} onChange={setTab} variant="pill" ariaLabel={t('subscriptions.feed.tabsLabel')} />}
          <div className={styles.filters} role="toolbar" aria-label={t('x.filter.duration')}>
            {allGroups.length > 0 && (
              <div className={styles.chips}>
                <Tag size={14} className={styles.chipIcon} />
                <button type="button" className={`${styles.chip} ${!group ? styles.chipOn : ''}`} aria-pressed={!group} onClick={() => setGroup(null)}>
                  {t('x.groups.all')}
                </button>
                {allGroups.map((g) => (
                  <button key={g} type="button" className={`${styles.chip} ${group === g ? styles.chipOn : ''}`} aria-pressed={group === g} onClick={() => setGroup(group === g ? null : g)}>
                    {g}
                  </button>
                ))}
              </div>
            )}
            <div className={styles.chips}>
              <Timer size={14} className={styles.chipIcon} />
              {(['any', 'short', 'medium', 'long'] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  className={`${styles.chip} ${durationFilter === d ? styles.chipOn : ''}`}
                  aria-pressed={durationFilter === d}
                  onClick={() => void updateSettings({ subscriptionsDuration: d })}
                >
                  {t(`x.filter.${d}`)}
                </button>
              ))}
              <button
                type="button"
                className={`${styles.chip} ${unwatchedOnly ? styles.chipOn : ''}`}
                aria-pressed={unwatchedOnly}
                onClick={() => void updateSettings({ subscriptionsUnwatchedOnly: !unwatchedOnly })}
              >
                <Eye size={13} />
                {t('x.filter.unwatched')}
              </button>
              {filtersActive && (
                <button type="button" className={`${styles.chip} ${styles.chipGhost}`} onClick={clearFilters}>
                  <FilterX size={13} />
                  {t('x.filter.clear')}
                </button>
              )}
              {mutedCount > 0 && (
                <Link to="/channels?muted=1" className={styles.mutedLink}>
                  {t('x.groups.muted')}: {mutedCount}
                </Link>
              )}
            </div>
          </div>
          {progress && (
            <div className={styles.progress} role="progressbar" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.done} aria-label={t('subscriptions.feed.updating')}>
              <div className={styles.progressTrack}>
                <div className={styles.progressFill} style={{ width: `${pct}%` }} />
              </div>
              <span className={`${styles.progressLabel} tabular-nums`}>{t('subscriptions.feed.progress', { done: progress.done, total: progress.total })}</span>
            </div>
          )}
        </div>
      </PageHeader>

      {errorList.length > 0 && !allFailed && (
        <section className={`${styles.errors} ${errorsOpen ? styles.errorsOpen : ''}`}>
          <div className={styles.errorsHead}>
            <button type="button" className={styles.errorsToggle} aria-expanded={errorsOpen} onClick={() => setErrorsOpen((o) => !o)}>
              <CircleAlert size={18} className={styles.errorsIcon} />
              <span className={styles.errorsTitle}>{t('subscriptions.feed.failedCount', { count: errorList.length })}</span>
              <ChevronDown size={16} className={styles.chevron} />
            </button>
            <Button size="sm" variant="ghost" icon={<RefreshCw size={14} />} disabled={refreshing} onClick={retryFailed}>
              {t('subscriptions.feed.retryAll')}
            </Button>
          </div>
          {errorsOpen && (
            <ul className={styles.errorList}>
              {errorList.map(({ sub, message }) => (
                <li key={sub.id} className={styles.errorRow}>
                  <Link to={`/channel/${encodeURIComponent(sub.id)}`} className={styles.errorChannel}>
                    <Avatar src={sub.avatar} name={sub.name} size={28} />
                    <span className="truncate">{sub.name}</span>
                  </Link>
                  <span className={`${styles.errorMessage} truncate`} title={message}>
                    {message}
                  </span>
                  <div className={styles.errorActions}>
                    <IconButton size="sm" label={t('common.retry')} icon={<RefreshCw size={15} />} disabled={refreshing} onClick={() => void refresh([sub.id])} />
                    <IconButton size="sm" label={t('subscriptions.feed.unsubscribe')} icon={<UserMinus size={15} />} onClick={() => unsubscribeDead(sub)} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <div className={styles.body}>
        <ContinueWatching />
        {body}
      </div>
    </div>
  )
}
