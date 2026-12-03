import { useCallback, useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ListVideo, Radio as RadioIcon, Sparkles } from 'lucide-react'
import type { PlaylistSummary, VideoSummary } from '@shared/types'
import { useT } from '../../i18n'
import { updateSettings } from '../../store/settings'
import { openContextMenu } from '../../store/ui'
import { api, cleanIpcError } from '../../lib/api'
import { useContentFilter } from '../../lib/filters'
import { bestThumbnail } from '../../lib/thumbnails'
import { playlistRoute, usePlaylistMenu } from '../../lib/menus'
import { usePlayerStore } from '../../player/store'
import VideoCard from '../VideoCard'
import Toggle from '../ui/Toggle'
import Button from '../ui/Button'
import { ErrorState } from '../states/ErrorState'
import { EmptyState } from '../states/EmptyState'
import styles from './RelatedList.module.css'

type RelatedItem = VideoSummary | PlaylistSummary

export interface RelatedListProps {
  videoId: string
  items: RelatedItem[]
  continuation?: string
  /** a playlist panel is shown above: autoplay applies to related videos only */
  inPlaylist?: boolean
}

function RelatedPlaylist({ playlist }: { playlist: PlaylistSummary }): ReactNode {
  const t = useT()
  const menu = usePlaylistMenu()
  const thumb = bestThumbnail(playlist.thumbnails, 320)
  const count = playlist.videoCountText ?? (playlist.videoCount !== undefined ? t('card.videoCount', { count: playlist.videoCount }) : '')
  return (
    <Link
      to={playlistRoute(playlist)}
      className={styles.playlist}
      onContextMenu={(e: MouseEvent) => openContextMenu(e, menu(playlist))}
    >
      <span className={styles.plThumbWrap}>
        <span className={styles.plStack} aria-hidden />
        {thumb ? <img className={styles.plThumb} src={thumb} alt="" loading="lazy" draggable={false} /> : <span className={styles.plThumb} />}
        <span className={styles.plBadge}>
          {playlist.isMix ? <RadioIcon size={12} aria-hidden /> : <ListVideo size={12} aria-hidden />}
          {playlist.isMix ? t('card.mix') : count}
        </span>
      </span>
      <span className={styles.plMeta}>
        <span className={styles.plTitle}>{playlist.title}</span>
        {playlist.channelName && <span className={styles.plSub}>{playlist.channelName}</span>}
        <span className={styles.plSub}>{playlist.isMix ? t('card.mixLong') : t('card.viewFullPlaylist')}</span>
      </span>
    </Link>
  )
}

export default function RelatedList({ videoId, items, continuation, inPlaylist }: RelatedListProps): ReactNode {
  const t = useT()
  const keep = useContentFilter()
  const autoplayNext = usePlayerStore((s) => s.autoplayNext)
  const [extra, setExtra] = useState<RelatedItem[]>([])
  const [token, setToken] = useState<string | undefined>(continuation)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string>()
  const busy = useRef(false)
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    setExtra([])
    setToken(continuation)
    setError(undefined)
    return () => {
      alive.current = false
    }
  }, [videoId, continuation])

  const loadMore = useCallback(async () => {
    if (!token || busy.current) return
    busy.current = true
    setLoadingMore(true)
    setError(undefined)
    try {
      const page = await api.yt.relatedContinuation(token)
      if (!alive.current) return
      setExtra((prev) => [...prev, ...page.items])
      setToken(page.continuation && page.continuation !== token ? page.continuation : undefined)
    } catch (err) {
      if (alive.current) setError(cleanIpcError(err))
    } finally {
      busy.current = false
      if (alive.current) setLoadingMore(false)
    }
  }, [token])

  const seen = new Set<string>([videoId])
  const all = [...items, ...extra].filter((it) => {
    const key = `${it.kind}:${it.id}`
    if (seen.has(key) || (it.kind === 'video' && seen.has(it.id))) return false
    seen.add(key)
    if (it.kind === 'video') seen.add(it.id)
    return keep(it)
  })
  const filteredOut = items.length + extra.length > 0 && all.length === 0

  const setAutoplay = (v: boolean): void => {
    usePlayerStore.getState().setAutoplayNext(v)
    void updateSettings({ autoplayNext: v })
  }

  return (
    <section className={styles.section} aria-labelledby="watch-related-title">
      <header className={styles.head}>
        <h2 id="watch-related-title" className={styles.title}>
          <Sparkles size={16} aria-hidden />
          {inPlaylist ? t('watch.related.titleMore') : t('watch.related.title')}
        </h2>
        <Toggle
          size="sm"
          checked={autoplayNext}
          onChange={setAutoplay}
          label={<span className={styles.autoplayLabel}>{t('watch.related.autoplay')}</span>}
          ariaLabel={t('watch.related.autoplayHint')}
        />
      </header>

      {all.length === 0 && !loadingMore && !error && (
        <EmptyState
          compact
          icon={<ListVideo size={26} />}
          title={filteredOut ? t('watch.related.allFiltered') : t('watch.related.empty')}
        />
      )}

      <div className={styles.list}>
        {all.map((it, i) =>
          it.kind === 'video' ? (
            <VideoCard key={`v-${it.id}-${i}`} video={it} layout="compact" showDescription={false} />
          ) : (
            <RelatedPlaylist key={`p-${it.id}-${i}`} playlist={it} />
          )
        )}
        {loadingMore &&
          Array.from({ length: 4 }, (_, i) => (
            <div key={`sk-${i}`} className={styles.skeletonRow} aria-hidden>
              <span className={`skeleton ${styles.skeletonThumb}`} />
              <span className={styles.skeletonLines}>
                <span className={`skeleton ${styles.skeletonLine}`} />
                <span className={`skeleton ${styles.skeletonLine}`} style={{ width: '60%' }} />
                <span className={`skeleton ${styles.skeletonLine}`} style={{ width: '40%' }} />
              </span>
            </div>
          ))}
      </div>

      {error && <ErrorState compact message={error} onRetry={() => void loadMore()} />}

      {token && !loadingMore && !error && (
        <Button variant="soft" size="sm" fullWidth onClick={() => void loadMore()}>
          {t('watch.related.more')}
        </Button>
      )}
    </section>
  )
}
