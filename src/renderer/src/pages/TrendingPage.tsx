import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Clapperboard, Flame, Gamepad2, Music2, TrendingUp } from 'lucide-react'
import type { FeedItem, TrendingTab } from '@shared/types'
import { useT } from '../i18n'
import { updateSettings, useSetting } from '../store/settings'
import { toast } from '../store/ui'
import { api, cleanIpcError } from '../lib/api'
import { localeOf } from '../lib/format'
import PageHeader from '../components/PageHeader'
import FeedGrid from '../components/FeedGrid'
import Tabs, { type TabDef } from '../components/ui/Tabs'
import LayoutToggle from '../components/search/LayoutToggle'
import RegionPicker, { regionName, useRegionName } from '../components/search/RegionPicker'
import { HiddenPageNotice, RefreshButton, UpdatedLabel } from '../components/search/FeedTools'
import { clearFeedCache, useBackendKey, useCachedFeed } from '../components/search/useCachedFeed'
import styles from './TrendingPage.module.css'

const TRENDING_TTL = 10 * 60 * 1000
const TABS: TrendingTab[] = ['now', 'music', 'gaming', 'movies']
const TAB_ICONS: Record<TrendingTab, ReactNode> = {
  now: <TrendingUp size={16} />,
  music: <Music2 size={16} />,
  gaming: <Gamepad2 size={16} />,
  movies: <Clapperboard size={16} />
}

function isTab(v: string | null): v is TrendingTab {
  return v !== null && (TABS as string[]).includes(v)
}

export default function TrendingPage(): ReactNode {
  const t = useT()
  const hidden = useSetting('hideTrending')
  const [showAnyway, setShowAnyway] = useState(false)
  if (hidden && !showAnyway) {
    return (
      <div className={styles.page}>
        <PageHeader icon={<Flame />} title={t('discovery.trending.title')} />
        <HiddenPageNotice title={t('discovery.trending.title')} onShowAnyway={() => setShowAnyway(true)} />
      </div>
    )
  }
  return <TrendingContent />
}

function TrendingContent(): ReactNode {
  const t = useT()
  const [params, setParams] = useSearchParams()
  const defaultTab = useSetting('defaultTrendingTab')
  const region = useSetting('region')
  const lang = useSetting('language')
  const regionLabel = useRegionName()
  const backendKey = useBackendKey()
  const rawTab = params.get('tab')
  const tab: TrendingTab = isTab(rawTab) ? rawTab : isTab(defaultTab) ? defaultTab : 'now'

  // while the region is being switched, keep showing the old feed until the
  // backend session was reset, so the new request uses the new region
  const [heldKey, setHeldKey] = useState<string | null>(null)
  const [switching, setSwitching] = useState(false)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const liveKey = `trending|${backendKey}|${tab}`
  const key = heldKey ?? liveKey
  const feed = useCachedFeed<FeedItem>(
    key,
    TRENDING_TTL,
    async () => ({ items: await api.yt.trending(tab) }),
    async () => ({ items: [] })
  )

  const changeTab = (next: TrendingTab): void => {
    if (next === tab) return
    const p = new URLSearchParams(params)
    p.set('tab', next)
    setParams(p, { replace: true })
  }

  const changeRegion = useCallback(
    async (code: string) => {
      if (!code || code === region) return
      setHeldKey(key)
      setSwitching(true)
      try {
        await updateSettings({ region: code })
        await api.yt.resetSession()
        clearFeedCache()
        if (mounted.current) toast(t('discovery.region.changed', { name: regionName(code, localeOf(lang)) }), { type: 'success' })
      } catch (err) {
        if (mounted.current) toast(t('discovery.region.failed', { error: cleanIpcError(err) }), { type: 'error' })
      } finally {
        if (mounted.current) {
          setHeldKey(null)
          setSwitching(false)
        }
      }
    },
    [key, region, lang, t]
  )

  const tabs: Array<TabDef<TrendingTab>> = TABS.map((value) => ({ value, label: t(`discovery.trending.tab.${value}`), icon: TAB_ICONS[value] }))
  const busy = feed.loading || switching

  return (
    <div className={styles.page}>
      <PageHeader
        icon={<Flame />}
        title={t('discovery.trending.title')}
        subtitle={
          <span className={styles.subtitle}>
            <span>{t('discovery.trending.subtitle', { region: regionLabel })}</span>
            {!busy && feed.updatedAt && (
              <>
                <span className={styles.dot} aria-hidden="true" />
                <UpdatedLabel at={feed.updatedAt} />
              </>
            )}
          </span>
        }
        actions={
          <>
            <RegionPicker value={region} onChange={(c) => void changeRegion(c)} disabled={switching} />
            <RefreshButton onClick={feed.refresh} loading={busy} />
            <LayoutToggle />
          </>
        }
      >
        <Tabs value={tab} tabs={tabs} onChange={changeTab} ariaLabel={t('discovery.trending.tabsLabel')} />
      </PageHeader>

      <div className={`${styles.feed} ${switching ? styles.stale : ''}`} aria-busy={busy || undefined}>
        <FeedGrid
          items={feed.items}
          loading={feed.loading}
          error={feed.error}
          onRetry={feed.refresh}
          emptyText={t('discovery.trending.empty')}
          emptyDescription={t('discovery.trending.emptyHint')}
          emptyIcon={<Flame size={28} />}
        />
      </div>
    </div>
  )
}
