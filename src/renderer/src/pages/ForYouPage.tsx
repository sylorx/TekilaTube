import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { RefreshCw, ShieldCheck, UserPlus, WandSparkles } from 'lucide-react'
import type { VideoSummary } from '@shared/types'
import { useT } from '../i18n'
import { api } from '../lib/api'
import { useSetting } from '../store/settings'
import { useLibrary, useSubscriptions } from '../store/library'
import { computeRecommendations, suggestedChannels, type RecommendResult } from '../lib/recommend'
import { timeAgo } from '../lib/format'
import PageHeader from '../components/PageHeader'
import FeedGrid from '../components/FeedGrid'
import EmptyState from '../components/states/EmptyState'
import Button from '../components/ui/Button'
import LayoutToggle from '../components/search/LayoutToggle'
import styles from './ForYouPage.module.css'

const TTL = 2 * 3600 * 1000
const MIN_HISTORY = 3

export default function ForYouPage(): ReactNode {
  const t = useT()
  const lang = useSetting('language')
  const layout = useSetting('layoutMode')
  const profileId = useLibrary((s) => s.data.activeProfileId)
  const history = useLibrary((s) => s.data.history)
  const blockedList = useLibrary((s) => s.data.blockedChannels)
  const subs = useSubscriptions()
  const [result, setResult] = useState<RecommendResult | null>(null)
  const [loading, setLoading] = useState(false)
  const genRef = useRef(0)
  const cacheKey = `foryou.${profileId}`
  const blocked = useMemo(() => new Set(blockedList.map((b) => b.id)), [blockedList])
  const enough = history.filter((h) => (h.duration ?? 0) > 60).length >= MIN_HISTORY

  const refresh = useCallback(async () => {
    const gen = ++genRef.current
    setLoading(true)
    try {
      const lib = useLibrary.getState()
      const res = await computeRecommendations(lib.data.history, lib.activeProfile().subscriptions, blocked, () => gen !== genRef.current)
      if (gen !== genRef.current) return
      setResult(res)
      void api.store.cacheSet(cacheKey, res).catch(() => undefined)
    } finally {
      if (gen === genRef.current) setLoading(false)
    }
  }, [blocked, cacheKey])

  useEffect(() => {
    let alive = true
    if (!enough) return
    api.store
      .cacheGet(cacheKey)
      .then((raw) => {
        if (!alive) return
        const c = raw as RecommendResult | null
        if (c && Array.isArray(c.items)) setResult(c)
        if (!c || Date.now() - c.at > TTL) void refresh()
      })
      .catch(() => void refresh())
    return () => {
      alive = false
      genRef.current++
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cacheKey, enough])

  // hide what got watched since the list was computed
  const watched = useMemo(() => new Set(history.map((h) => h.videoId)), [history])
  const items: VideoSummary[] = useMemo(
    () => (result?.items ?? []).filter((r) => !watched.has(r.video.id) && !(r.video.channelId && blocked.has(r.video.channelId))).map((r) => r.video),
    [result, watched, blocked]
  )
  const channels = useMemo(() => suggestedChannels(history, subs, blocked), [history, subs, blocked])

  const subtitle = (
    <span className={styles.subtitle}>
      <ShieldCheck size={14} />
      <span>{t('x.foryou.private')}</span>
      {result && (
        <>
          <span aria-hidden>·</span>
          <span>{t('x.foryou.updated', { time: timeAgo(result.at, lang) })}</span>
        </>
      )}
    </span>
  )

  return (
    <div className={styles.page}>
      <PageHeader
        icon={<WandSparkles />}
        title={t('x.foryou.title')}
        subtitle={subtitle}
        actions={
          enough ? (
            <>
              <Button variant="primary" icon={<RefreshCw size={16} className={loading ? styles.spin : undefined} />} disabled={loading} onClick={() => void refresh()}>
                {loading ? t('x.foryou.computing') : t('common.refresh')}
              </Button>
              <LayoutToggle />
            </>
          ) : undefined
        }
      />
      {!enough ? (
        <EmptyState art="history" icon={<WandSparkles size={30} />} title={t('x.foryou.emptyTitle')} description={t('x.foryou.emptyText', { n: MIN_HISTORY })} />
      ) : (
        <>
          {channels.length > 0 && (
            <section className={styles.channels} aria-label={t('x.foryou.channels')}>
              <h2>{t('x.foryou.channels')}</h2>
              <div className={styles.channelRow}>
                {channels.map((c) => (
                  <span key={c.id} className={styles.channel}>
                    <Link to={`/channel/${encodeURIComponent(c.id)}`}>{c.name}</Link>
                    <button
                      type="button"
                      aria-label={t('x.foryou.subscribe', { name: c.name })}
                      title={t('x.foryou.subscribe', { name: c.name })}
                      onClick={() => useLibrary.getState().subscribe({ id: c.id, name: c.name })}
                    >
                      <UserPlus size={14} />
                    </button>
                  </span>
                ))}
              </div>
            </section>
          )}
          <FeedGrid
            items={items}
            layout={layout}
            loading={loading && items.length === 0}
            emptyText={t('x.foryou.none')}
            emptyIcon={<WandSparkles size={28} />}
          />
        </>
      )}
    </div>
  )
}
