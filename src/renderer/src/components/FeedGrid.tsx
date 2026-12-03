import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, Filter, Inbox } from 'lucide-react'
import type { ChannelSummary, FeedItem, PlaylistSummary, ShelfItem, VideoSummary } from '@shared/types'
import { useT } from '../i18n'
import { useSetting } from '../store/settings'
import { filterFeed, useContentFilter } from '../lib/filters'
import { useGridStyle } from '../lib/grid'
import VideoCard from './VideoCard'
import ChannelCard from './ChannelCard'
import PlaylistCard from './PlaylistCard'
import InfiniteScroll from './InfiniteScroll'
import { GridSkeleton, ListSkeleton } from './states/Skeletons'
import ErrorState from './states/ErrorState'
import EmptyState from './states/EmptyState'
import IconButton from './ui/IconButton'
import type { MenuItem } from '../store/ui'
import styles from './FeedGrid.module.css'

type LeafItem = VideoSummary | ChannelSummary | PlaylistSummary

export interface FeedGridProps {
  items: FeedItem[]
  layout?: 'grid' | 'list'
  loading?: boolean
  loadingMore?: boolean
  hasMore?: boolean
  onLoadMore?(): void
  error?: string
  onRetry?(): void
  emptyText?: string
  emptyDescription?: ReactNode
  emptyIcon?: ReactNode
  emptyAction?: ReactNode
  /** apply the content filter (default true) */
  filter?: boolean
  /** playlist context: cards link to /watch/ID?list=…&index=… */
  playlist?: { id: string; local?: boolean; activeIndex?: number }
  hideChannel?: boolean
  /** adds a remove entry to each video's menu */
  onRemoveItem?(video: VideoSummary, index: number): void
  removeLabel?: string
  /** extra menu entries per video */
  menuExtra?(video: VideoSummary, index: number): MenuItem[]
  skeletonCount?: number
  className?: string
}

export default function FeedGrid({
  items,
  layout,
  loading,
  loadingMore,
  hasMore,
  onLoadMore,
  error,
  onRetry,
  emptyText,
  emptyDescription,
  emptyIcon,
  emptyAction,
  filter = true,
  playlist,
  hideChannel,
  onRemoveItem,
  removeLabel,
  menuExtra,
  skeletonCount,
  className
}: FeedGridProps): ReactNode {
  const t = useT()
  const layoutSetting = useSetting('layoutMode')
  const mode = layout ?? layoutSetting
  const keep = useContentFilter()
  const grid = useGridStyle()

  // remember original positions (for playlist indexes) before filtering
  const { visible, indexOf } = useMemo(() => {
    const idx = new Map<FeedItem, number>()
    items.forEach((it, i) => idx.set(it, i))
    return { visible: filter ? filterFeed(items, keep) : items.filter(Boolean), indexOf: idx }
  }, [items, filter, keep])

  const renderLeaf = (item: LeafItem, key: string, lay: 'grid' | 'list'): ReactNode => {
    switch (item.kind) {
      case 'video': {
        const index = item.index ?? indexOf.get(item) ?? 0
        return (
          <VideoCard
            key={key}
            video={item}
            layout={lay}
            hideChannel={hideChannel}
            playlist={playlist ? { id: playlist.id, index, local: playlist.local } : undefined}
            active={playlist?.activeIndex !== undefined && playlist.activeIndex === index}
            onRemove={onRemoveItem ? () => onRemoveItem(item, index) : undefined}
            removeLabel={removeLabel}
            menuExtra={menuExtra?.(item, index)}
          />
        )
      }
      case 'channel':
        return <ChannelCard key={key} channel={item} layout={lay} />
      case 'playlist':
        return <PlaylistCard key={key} playlist={item} layout={lay} />
      default:
        return null
    }
  }

  // ---- states ------------------------------------------------------------------
  if (loading && items.length === 0) {
    return mode === 'list' ? <ListSkeleton count={Math.min(skeletonCount ?? 8, 10)} /> : <GridSkeleton count={skeletonCount ?? 12} />
  }
  if (error && items.length === 0) {
    return <ErrorState message={error} onRetry={onRetry} />
  }

  const autoLoad = !!onLoadMore && !!hasMore && !error
  const footer = (
    <>
      {error && items.length > 0 && (
        <div className={styles.inlineError}>
          <ErrorState compact message={error} onRetry={hasMore && onLoadMore ? onLoadMore : onRetry} />
        </div>
      )}
      {autoLoad && <InfiniteScroll onLoadMore={onLoadMore} hasMore={!!hasMore} loading={!!loadingMore} />}
      {!autoLoad && loadingMore && (
        <div className={styles.moreSkeleton}>{mode === 'list' ? <ListSkeleton count={2} /> : <GridSkeleton count={4} />}</div>
      )}
    </>
  )

  if (visible.length === 0) {
    const filteredAll = items.length > 0
    return (
      <div className={className}>
        {filteredAll ? (
          <EmptyState art="search" icon={<Filter size={28} />} title={t('states.allFiltered')} description={t('states.allFilteredHint')} />
        ) : (
          <EmptyState art="search" icon={emptyIcon ?? <Inbox size={28} />} title={emptyText ?? t('states.empty')} description={emptyDescription} action={emptyAction} />
        )}
        {footer}
      </div>
    )
  }

  // group consecutive leaf items into runs; shelves render as rows
  const blocks: Array<{ type: 'run'; items: LeafItem[] } | { type: 'shelf'; shelf: ShelfItem }> = []
  for (const item of visible) {
    if (item.kind === 'shelf') blocks.push({ type: 'shelf', shelf: item })
    else {
      const last = blocks[blocks.length - 1]
      if (last && last.type === 'run') last.items.push(item)
      else blocks.push({ type: 'run', items: [item] })
    }
  }

  return (
    <div className={`${styles.feed} ${className ?? ''}`}>
      {blocks.map((b, bi) =>
        b.type === 'shelf' ? (
          <Shelf key={`s${bi}-${b.shelf.title}`} title={b.shelf.title}>
            {b.shelf.items.map((it, i) => renderLeaf(it, `${it.kind}-${it.id}-${i}`, 'grid'))}
          </Shelf>
        ) : (
          <Fragment key={`r${bi}`}>
            {mode === 'list' ? (
              <div className={styles.list}>{b.items.map((it, i) => renderLeaf(it, `${it.kind}-${it.id}-${i}`, 'list'))}</div>
            ) : (
              <div className={styles.grid} style={grid}>
                {b.items.map((it, i) => renderLeaf(it, `${it.kind}-${it.id}-${i}`, 'grid'))}
              </div>
            )}
          </Fragment>
        )
      )}
      {footer}
    </div>
  )
}

/** Titled horizontal scroll row with arrow buttons. */
export function Shelf({ title, children, action }: { title: ReactNode; children: ReactNode; action?: ReactNode }): ReactNode {
  const t = useT()
  const ref = useRef<HTMLDivElement>(null)
  const [edges, setEdges] = useState({ start: true, end: true })

  const update = useCallback(() => {
    const el = ref.current
    if (!el) return
    const start = el.scrollLeft <= 4
    const end = el.scrollLeft + el.clientWidth >= el.scrollWidth - 4
    setEdges((s) => (s.start === start && s.end === end ? s : { start, end }))
  }, [])

  useEffect(() => {
    update()
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [update, children])

  const scroll = (dir: 1 | -1): void => {
    const el = ref.current
    if (!el) return
    el.scrollBy({ left: dir * el.clientWidth * 0.85, behavior: 'smooth' })
  }

  return (
    <section className={styles.shelf}>
      <div className={styles.shelfHead}>
        <h2 className={styles.shelfTitle}>{title}</h2>
        <div className={styles.shelfActions}>
          {action}
          <IconButton label={t('common.previous')} icon={<ChevronLeft />} size="sm" variant="solid" disabled={edges.start} onClick={() => scroll(-1)} />
          <IconButton label={t('common.next')} icon={<ChevronRight />} size="sm" variant="solid" disabled={edges.end} onClick={() => scroll(1)} />
        </div>
      </div>
      <div className={styles.shelfViewport}>
        <span className={`${styles.fade} ${styles.fadeStart} ${edges.start ? styles.fadeHidden : ''}`} aria-hidden="true" />
        <div ref={ref} className={styles.shelfRow} onScroll={update}>
          {children}
        </div>
        <span className={`${styles.fade} ${styles.fadeEnd} ${edges.end ? styles.fadeHidden : ''}`} aria-hidden="true" />
      </div>
    </section>
  )
}
