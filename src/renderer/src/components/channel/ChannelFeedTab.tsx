import { useMemo, type ReactNode } from 'react'
import { ArrowDownWideNarrow, Clapperboard, Flame, History, Sparkles } from 'lucide-react'
import type { ChannelTab, ChannelTabContent, ChannelVideoSort, FeedItem, VideoSummary } from '@shared/types'
import { useT } from '../../i18n'
import { useSetting } from '../../store/settings'
import { api } from '../../lib/api'
import { usePaged, type PagedPage, type PagedState } from '../../lib/useAsync'
import { filterFeed, useContentFilter } from '../../lib/filters'
import FeedGrid from '../FeedGrid'
import InfiniteScroll from '../InfiniteScroll'
import ErrorState from '../states/ErrorState'
import EmptyState from '../states/EmptyState'
import Chip from '../ui/Chip'
import ShortsGrid from './ShortsGrid'
import { SORTABLE_TABS, SORTS } from './channelUtils'
import styles from './ChannelTabs.module.css'

function toFeedPage(res: ChannelTabContent): PagedPage<FeedItem> {
  if (res.tab === 'community') return { items: [], continuation: undefined }
  const items: FeedItem[] = res.items
  return { items, continuation: res.continuation }
}

const SORT_ICON: Record<ChannelVideoSort, ReactNode> = {
  latest: <Sparkles size={14} />,
  popular: <Flame size={14} />,
  oldest: <History size={14} />
}

export interface ChannelFeedTabProps {
  channelId: string
  tab: Exclude<ChannelTab, 'community' | 'about'>
  sort: ChannelVideoSort
  onSortChange(sort: ChannelVideoSort): void
}

/** Videos / Shorts / Live / Releases / Podcasts / Playlists / Home tab content with sort chips and infinite scroll. */
export default function ChannelFeedTab({ channelId, tab, sort, onSortChange }: ChannelFeedTabProps): ReactNode {
  const t = useT()
  const pref = useSetting('thumbnailPreference')
  const sortable = SORTABLE_TABS.has(tab)
  const effectiveSort = sortable ? sort : undefined

  const paged = usePaged<FeedItem>(
    async () => toFeedPage(await api.yt.channelTab(channelId, tab, effectiveSort)),
    async (token) => toFeedPage(await api.yt.channelTabContinuation(channelId, tab, token)),
    [channelId, tab, effectiveSort]
  )

  const emptyText = t(`channel.empty.${tab}`)
  const useShorts = tab === 'shorts' && pref !== 'hidden'

  return (
    <div className={styles.tabContent}>
      {sortable && (
        <div className={styles.toolbar} role="group" aria-label={t('channel.sortLabel')}>
          <span className={styles.toolbarLabel}>
            <ArrowDownWideNarrow size={15} aria-hidden="true" />
            {t('channel.sortLabel')}
          </span>
          {SORTS.map((s) => (
            <Chip key={s} active={s === sort} icon={SORT_ICON[s]} onClick={() => s !== sort && onSortChange(s)} size="sm">
              {t(`channel.sort.${s}`)}
            </Chip>
          ))}
        </div>
      )}

      {useShorts ? (
        <ShortsContent paged={paged} emptyText={emptyText} />
      ) : (
        <FeedGrid
          items={paged.items}
          loading={paged.loading}
          loadingMore={paged.loadingMore}
          hasMore={paged.hasMore}
          onLoadMore={paged.loadMore}
          error={paged.error}
          onRetry={paged.reload}
          emptyText={emptyText}
          emptyIcon={<Clapperboard size={28} />}
          hideChannel={tab !== 'home' && tab !== 'playlists'}
          skeletonCount={tab === 'playlists' ? 8 : 12}
        />
      )}
    </div>
  )
}

function ShortsContent({ paged, emptyText }: { paged: PagedState<FeedItem>; emptyText: string }): ReactNode {
  const t = useT()
  const keep = useContentFilter()
  const videos = useMemo(
    () => filterFeed(paged.items, keep).filter((i): i is VideoSummary => i.kind === 'video'),
    [paged.items, keep]
  )

  if (paged.loading && paged.items.length === 0) return <ShortsSkeleton />
  if (paged.error && paged.items.length === 0) return <ErrorState message={paged.error} onRetry={paged.reload} />

  const footer = (
    <>
      {paged.error && <ErrorState compact message={paged.error} onRetry={paged.loadMore} />}
      {paged.hasMore && !paged.error && <InfiniteScroll onLoadMore={paged.loadMore} hasMore={paged.hasMore} loading={paged.loadingMore} />}
    </>
  )

  if (videos.length === 0) {
    return (
      <>
        {paged.items.length > 0 ? (
          <EmptyState title={t('states.allFiltered')} description={t('states.allFilteredHint')} />
        ) : (
          <EmptyState icon={<Clapperboard size={28} />} title={emptyText} />
        )}
        {footer}
      </>
    )
  }

  return (
    <>
      <ShortsGrid videos={videos} />
      {footer}
    </>
  )
}

function ShortsSkeleton(): ReactNode {
  const t = useT()
  return (
    <div className={styles.shortsSkeleton} aria-busy="true" aria-label={t('common.loading')}>
      {Array.from({ length: 12 }, (_, i) => (
        <div key={i} className={styles.shortSk}>
          <div className={`skeleton ${styles.shortSkThumb}`} />
          <div className={`skeleton ${styles.shortSkLine}`} />
          <div className={`skeleton ${styles.shortSkLine}`} style={{ width: '60%' }} />
        </div>
      ))}
    </div>
  )
}
