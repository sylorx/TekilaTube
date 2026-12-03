import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  Clapperboard,
  Disc3,
  House,
  Info,
  ListVideo,
  MessagesSquare,
  Podcast,
  Radio,
  Search,
  ShieldBan,
  ShieldCheck,
  Zap
} from 'lucide-react'
import type { ChannelTab, ChannelVideoSort } from '@shared/types'
import { useT } from '../i18n'
import { useSetting } from '../store/settings'
import { useLibrary } from '../store/library'
import { toast } from '../store/ui'
import { useAsync } from '../lib/useAsync'
import ChannelHeader, { ChannelHeaderSkeleton } from '../components/channel/ChannelHeader'
import ChannelFeedTab from '../components/channel/ChannelFeedTab'
import CommunityTab from '../components/channel/CommunityTab'
import ChannelAbout from '../components/channel/ChannelAbout'
import ChannelSearchResults from '../components/channel/ChannelSearchResults'
import { TAB_ORDER, isChannelSort, isChannelTab, loadChannel } from '../components/channel/channelUtils'
import ErrorState from '../components/states/ErrorState'
import EmptyState from '../components/states/EmptyState'
import { GridSkeleton } from '../components/states/Skeletons'
import Tabs, { type TabDef } from '../components/ui/Tabs'
import TextInput from '../components/ui/TextInput'
import Button from '../components/ui/Button'
import styles from './ChannelPage.module.css'

const TAB_ICONS: Record<ChannelTab, ReactNode> = {
  home: <House size={16} />,
  videos: <Clapperboard size={16} />,
  shorts: <Zap size={16} />,
  live: <Radio size={16} />,
  releases: <Disc3 size={16} />,
  podcasts: <Podcast size={16} />,
  playlists: <ListVideo size={16} />,
  community: <MessagesSquare size={16} />,
  about: <Info size={16} />
}

type TabValue = ChannelTab | 'search'

export default function ChannelPage(): ReactNode {
  const t = useT()
  const navigate = useNavigate()
  // react-router already decodes params
  const { id: rawId = '', tab: tabParam } = useParams()
  const [searchParams, setSearchParams] = useSearchParams()
  const hideCommunity = useSetting('hideChannelCommunity')
  const hideShorts = useSetting('hideShorts')
  const defaultSort = useSetting('defaultChannelSort')

  const { data: details, error, loading, reload } = useAsync(() => loadChannel(rawId), [rawId])
  const channelId = details?.id ?? rawId
  const blocked = useLibrary((s) => s.data.blockedChannels.some((b) => b.id === channelId))

  // ---- keep local subscription metadata (name / avatar) fresh -----------------
  const staleSub = useLibrary((s) => {
    if (!details) return false
    for (const p of s.data.profiles) {
      const sub = p.subscriptions.find((x) => x.id === details.id)
      if (sub && (sub.name !== details.name || (!!details.avatar && sub.avatar !== details.avatar))) return true
    }
    return false
  })
  useEffect(() => {
    if (!details || !staleSub) return
    useLibrary.getState().updateSubscriptionMeta(details.id, { name: details.name, ...(details.avatar ? { avatar: details.avatar } : {}) })
  }, [details, staleSub])

  // ---- tabs -----------------------------------------------------------------------
  const tabs = useMemo<ChannelTab[]>(() => {
    if (!details) return []
    const set = new Set<ChannelTab>(details.tabs)
    set.add('about')
    if (hideCommunity) set.delete('community')
    if (hideShorts) set.delete('shorts')
    return TAB_ORDER.filter((x) => set.has(x))
  }, [details, hideCommunity, hideShorts])

  const defaultTab: ChannelTab = tabs.includes('videos') ? 'videos' : (tabs[0] ?? 'about')
  const activeTab: ChannelTab = isChannelTab(tabParam) && tabs.includes(tabParam) ? tabParam : defaultTab
  const sortParam = searchParams.get('sort')
  const sort: ChannelVideoSort = isChannelSort(sortParam) ? sortParam : defaultSort
  const query = (searchParams.get('q') ?? '').trim()

  const tabDefs = useMemo<Array<TabDef<TabValue>>>(
    () => tabs.map((x) => ({ value: x, label: t(`channel.tab.${x}`), icon: TAB_ICONS[x] })),
    [tabs, t]
  )

  // ---- scroll helpers -------------------------------------------------------------------
  const anchorRef = useRef<HTMLDivElement>(null)
  /** When the header is scrolled away, bring the tab bar back to the top of the viewport. */
  const revealTabs = (): void => {
    const scroller = document.getElementById('main-scroll')
    const anchor = anchorRef.current
    if (!scroller || !anchor) return
    const offset = anchor.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop
    if (scroller.scrollTop > offset) scroller.scrollTop = offset
  }

  const base = `/channel/${encodeURIComponent(rawId)}`
  const selectTab = (next: TabValue): void => {
    if (next === 'search') return
    revealTabs()
    navigate(`${base}/${next}`, { state: { keepScroll: true } })
  }

  const changeSort = (next: ChannelVideoSort): void => {
    setSearchParams(
      (prev) => {
        const p = new URLSearchParams(prev)
        p.set('sort', next)
        return p
      },
      { replace: true, state: { keepScroll: true } }
    )
  }

  // ---- channel search -------------------------------------------------------------------
  const searchRef = useRef<HTMLInputElement>(null)
  const [searchText, setSearchText] = useState(query)
  useEffect(() => setSearchText(query), [query])

  const submitSearch = (e?: FormEvent): void => {
    e?.preventDefault()
    const q = searchText.trim()
    if (!q) {
      if (query) clearSearch()
      return
    }
    if (q === query) return
    revealTabs()
    setSearchParams({ q }, { state: { keepScroll: true } })
  }
  const clearSearch = (): void => {
    setSearchText('')
    if (!query) return
    revealTabs()
    navigate(`${base}/${activeTab}`, { state: { keepScroll: true } })
  }

  // ---- states ---------------------------------------------------------------------------------
  if (!details && loading) {
    return (
      <div className={styles.page}>
        <ChannelHeaderSkeleton />
        <div className={styles.tabBarSkeleton}>
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="skeleton" style={{ width: 84 + (i % 2) * 24, height: 18 }} />
          ))}
        </div>
        <GridSkeleton count={12} />
      </div>
    )
  }
  if (!details) {
    return (
      <div className={styles.page}>
        <ErrorState title={t('channel.loadError')} message={error} onRetry={reload} />
      </div>
    )
  }

  const unblock = (): void => {
    useLibrary.getState().unblockChannel(details.id)
    toast(t('channel.unblocked', { name: details.name }), { type: 'success' })
  }

  const renderTab = (): ReactNode => {
    switch (activeTab) {
      case 'about':
        return <ChannelAbout details={details} />
      case 'community':
        return <CommunityTab channelId={details.id} />
      default:
        return <ChannelFeedTab channelId={details.id} tab={activeTab} sort={sort} onSortChange={changeSort} />
    }
  }

  return (
    <div className={styles.page}>
      <ChannelHeader details={details} route={`${base}/${activeTab}`} blocked={blocked} onOpenAbout={() => selectTab('about')} />

      {blocked ? (
        <div className={styles.blocked}>
          <EmptyState
            icon={<ShieldBan size={28} />}
            title={t('channel.blockedTitle')}
            description={t('channel.blockedText', { name: details.name })}
            action={
              <Button variant="primary" icon={<ShieldCheck size={16} />} onClick={unblock}>
                {t('channel.unblock')}
              </Button>
            }
          />
        </div>
      ) : (
        <>
          <div ref={anchorRef} className={styles.anchor} aria-hidden="true" />
          <div className={styles.tabBar}>
            <Tabs<TabValue>
              value={query ? 'search' : activeTab}
              tabs={tabDefs}
              onChange={selectTab}
              ariaLabel={t('channel.tabsLabel')}
              className={styles.tabs}
            />
            <form
              role="search"
              className={`${styles.search} ${searchText ? styles.searchFilled : ''}`}
              onSubmit={submitSearch}
              onClick={() => searchRef.current?.focus()}
              aria-label={t('channel.searchLabel')}
            >
              <TextInput
                ref={searchRef}
                size="sm"
                icon={<Search size={15} />}
                value={searchText}
                placeholder={t('channel.searchPlaceholder')}
                aria-label={t('channel.searchLabel')}
                onChange={(e) => setSearchText(e.target.value)}
                onClear={clearSearch}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && (searchText || query)) {
                    e.preventDefault()
                    e.stopPropagation()
                    clearSearch()
                  }
                }}
                enterKeyHint="search"
                wrapperClassName={styles.searchInput}
              />
            </form>
          </div>

          <div className={styles.content} key={query ? `search:${query}` : activeTab}>
            {query ? <ChannelSearchResults channelId={details.id} query={query} onClear={clearSearch} /> : renderTab()}
          </div>
        </>
      )}
    </div>
  )
}
