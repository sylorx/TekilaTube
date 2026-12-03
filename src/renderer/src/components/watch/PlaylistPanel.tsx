import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type UIEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ChevronDown, ExternalLink, ListMusic, Play, Repeat, Save, Shuffle } from 'lucide-react'
import type { VideoSummary } from '@shared/types'
import { useT } from '../../i18n'
import { getSettings } from '../../store/settings'
import { FAVORITES_ID, WATCH_LATER_ID, useLibrary } from '../../store/library'
import { api, cleanIpcError } from '../../lib/api'
import { openExternal, watchRoute, youtubePlaylistUrl } from '../../lib/links'
import { savePlaylistLocally } from '../../lib/menus'
import { playerBridge, toQueueItem, usePlayerStore } from '../../player/store'
import VideoCard from '../VideoCard'
import IconButton from '../ui/IconButton'
import Button from '../ui/Button'
import Spinner from '../ui/Spinner'
import { ErrorState } from '../states/ErrorState'
import { cx, readFlag, writeFlag } from './watchUtils'
import styles from './PlaylistPanel.module.css'

export interface PlaylistPanelProps {
  listId: string
  local: boolean
  videoId: string
  /** ?index= from the route (fallback when the video is not found in the list) */
  indexParam?: number
}

interface RemoteList {
  title: string
  channelName?: string
  channelId?: string
  total?: number
  videos: VideoSummary[]
  continuation?: string
}

/** Session cache so moving between videos of the same playlist does not refetch it. */
const remoteCache = new Map<string, RemoteList>()
const LOOP_KEY = 'tubes.watch.loopPlaylist'
const OPEN_KEY = 'tubes.watch.playlistOpen'
const RENDER_STEP = 100
const AUTO_PAGES = 8

function dedupe(videos: VideoSummary[]): VideoSummary[] {
  const seen = new Set<string>()
  return videos.filter((v) => (seen.has(v.id) ? false : (seen.add(v.id), true)))
}

export default function PlaylistPanel({ listId, local, videoId, indexParam }: PlaylistPanelProps): ReactNode {
  const t = useT()
  const navigate = useNavigate()
  const shuffle = usePlayerStore((s) => s.shuffle)
  const [loop, setLoopState] = useState(() => readFlag(LOOP_KEY, false))
  const [open, setOpenState] = useState(() => readFlag(OPEN_KEY, true))
  const listRef = useRef<HTMLDivElement>(null)

  // ---------------------------------------------------------------- local playlist
  const localList = useLibrary((s) => (local ? s.data.playlists.find((p) => p.id === listId) : undefined))
  const localVideos = useMemo<VideoSummary[]>(
    () => (localList ? localList.videos.map((v) => ({ ...v, kind: 'video' as const })) : []),
    [localList]
  )

  // ---------------------------------------------------------------- YouTube playlist
  const [remote, setRemote] = useState<RemoteList | undefined>(() => (local ? undefined : remoteCache.get(listId)))
  const [loading, setLoading] = useState(!local && !remoteCache.has(listId))
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string>()
  const [moreError, setMoreError] = useState<string>()
  const [reloadKey, setReloadKey] = useState(0)
  const remoteRef = useRef(remote)
  remoteRef.current = remote
  const loadingMoreRef = useRef(false)

  useEffect(() => {
    if (local) return
    const cached = remoteCache.get(listId)
    if (cached && reloadKey === 0) {
      setRemote(cached)
      setLoading(false)
      return
    }
    let alive = true
    setLoading(true)
    setError(undefined)
    api.yt
      .playlist(listId)
      .then((d) => {
        if (!alive) return
        const data: RemoteList = {
          title: d.title,
          channelName: d.channelName,
          channelId: d.channelId,
          total: d.videoCount,
          videos: dedupe(d.videos),
          continuation: d.continuation
        }
        remoteCache.set(listId, data)
        setRemote(data)
        setLoading(false)
      })
      .catch((err: unknown) => {
        if (!alive) return
        setError(cleanIpcError(err))
        setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [listId, local, reloadKey])

  const loadMore = useCallback(async (): Promise<boolean> => {
    const cur = remoteRef.current
    if (local || !cur?.continuation || loadingMoreRef.current) return false
    loadingMoreRef.current = true
    setLoadingMore(true)
    setMoreError(undefined)
    const token = cur.continuation
    try {
      const page = await api.yt.playlistContinuation(listId, token)
      const latest = remoteRef.current ?? cur
      const next: RemoteList = {
        ...latest,
        videos: dedupe([...latest.videos, ...page.items]),
        continuation: page.continuation && page.continuation !== token ? page.continuation : undefined
      }
      remoteCache.set(listId, next)
      remoteRef.current = next
      setRemote(next)
      return true
    } catch (err) {
      setMoreError(cleanIpcError(err))
      return false
    } finally {
      loadingMoreRef.current = false
      setLoadingMore(false)
    }
  }, [listId, local])

  // Keep loading pages until the current video shows up (bounded).
  const autoPages = useRef(0)
  useEffect(() => {
    autoPages.current = 0
  }, [listId])
  useEffect(() => {
    if (local || !remote || loadingMore || moreError) return
    if (remote.videos.some((v) => v.id === videoId) || !remote.continuation) return
    if (autoPages.current >= AUTO_PAGES) return
    autoPages.current++
    void loadMore()
  }, [remote, local, videoId, loadMore, loadingMore, moreError])

  // ---------------------------------------------------------------- derived
  const videos = local ? localVideos : (remote?.videos ?? [])
  const foundIndex = videos.findIndex((v) => v.id === videoId)
  const currentIndex =
    foundIndex >= 0 ? foundIndex : indexParam !== undefined && indexParam >= 0 && indexParam < videos.length && videos[indexParam]?.id === videoId ? indexParam : -1
  const title = local
    ? localList
      ? localList.id === FAVORITES_ID
        ? t('watch.playlist.favorites')
        : localList.id === WATCH_LATER_ID
          ? t('watch.playlist.watchLater')
          : localList.title
      : ''
    : (remote?.title ?? '')
  const total = local ? videos.length : Math.max(remote?.total ?? 0, videos.length)

  // ---------------------------------------------------------------- queue sync
  useEffect(() => {
    if (videos.length === 0) return
    const st = usePlayerStore.getState()
    const q = st.queue
    const index = currentIndex >= 0 ? currentIndex : -1
    if (
      q &&
      q.id === listId &&
      q.index === index &&
      q.items.length === videos.length &&
      q.title === title &&
      q.items.every((it, i) => it.id === videos[i].id)
    ) {
      return
    }
    st.setQueue({ id: listId, title, items: videos.map((v) => toQueueItem(v)), index, local: local || undefined })
  }, [videos, listId, title, currentIndex, local])

  // ---------------------------------------------------------------- loop playlist at the end
  const loopRef = useRef(loop)
  loopRef.current = loop
  useEffect(() => {
    const onEnded = (e: Event): void => {
      if (!(e.target instanceof HTMLVideoElement) || e.target !== playerBridge.video) return
      const st = usePlayerStore.getState()
      if (!loopRef.current || st.loop || !st.queue || st.queue.id !== listId || st.mode !== 'page') return
      if (st.current?.details.id !== videoId) return
      if (st.peekNext()) return
      if (!getSettings().autoplayPlaylists) return
      const first = st.jumpTo(0)
      if (!first) return
      playerBridge.forceAutoplay = true
      navigate(watchRoute(first, { list: listId, index: 0, local }))
    }
    // media events do not bubble, but they can be captured at the document
    document.addEventListener('ended', onEnded, true)
    return () => document.removeEventListener('ended', onEnded, true)
  }, [listId, local, videoId, navigate])

  // ---------------------------------------------------------------- rendering window
  const [renderLimit, setRenderLimit] = useState(RENDER_STEP)
  const limit = Math.max(renderLimit, currentIndex + 30)
  const shown = videos.slice(0, limit)
  const hasHiddenLocal = videos.length > shown.length

  // Scroll the current entry into the middle of the panel (not the page).
  useLayoutEffect(() => {
    if (!open || currentIndex < 0) return
    const list = listRef.current
    const el = list?.querySelector<HTMLElement>(`[data-pl-index="${currentIndex}"]`)
    if (!list || !el) return
    list.scrollTop = Math.max(0, el.offsetTop - list.clientHeight / 2 + el.offsetHeight / 2)
  }, [currentIndex, open, videos.length > 0])

  const onScroll = (e: UIEvent<HTMLDivElement>): void => {
    const el = e.currentTarget
    if (el.scrollTop + el.clientHeight < el.scrollHeight - 200) return
    if (hasHiddenLocal) setRenderLimit((l) => Math.max(l, limit) + RENDER_STEP)
    else if (remote?.continuation && !loadingMore && !moreError) void loadMore()
  }

  const setOpen = (v: boolean): void => {
    setOpenState(v)
    writeFlag(OPEN_KEY, v)
  }
  const toggleLoop = (): void => {
    const v = !loop
    setLoopState(v)
    writeFlag(LOOP_KEY, v)
  }

  const listRoute = local ? `/library/${encodeURIComponent(listId)}` : `/playlist/${encodeURIComponent(listId)}`
  const isMix = !local && /^RD/.test(listId)

  // ---------------------------------------------------------------- states
  if (local && !localList) {
    return (
      <section className={styles.panel}>
        <ErrorState compact title={t('watch.playlist.notFound')} message={t('watch.playlist.notFoundHint')} />
      </section>
    )
  }

  return (
    <section className={styles.panel} aria-label={t('watch.playlist.label')}>
      <header className={styles.header}>
        <div className={styles.headTop}>
          <span className={styles.headIcon}>
            <ListMusic size={16} aria-hidden />
          </span>
          <div className={styles.headText}>
            {loading && !title ? (
              <span className={`skeleton ${styles.titleSkeleton}`} />
            ) : isMix ? (
              <span className={styles.title} title={title}>
                {title || t('watch.playlist.mix')}
              </span>
            ) : (
              <Link to={listRoute} className={styles.title} title={title}>
                {title || t('watch.playlist.untitled')}
              </Link>
            )}
            <span className={styles.sub}>
              {remote?.channelName && !local && (
                <>
                  {remote.channelId ? (
                    <Link to={`/channel/${encodeURIComponent(remote.channelId)}`} className={styles.channel}>
                      {remote.channelName}
                    </Link>
                  ) : (
                    <span className={styles.channel}>{remote.channelName}</span>
                  )}
                  <span aria-hidden> · </span>
                </>
              )}
              {local && <span className={styles.localBadge}>{t('watch.playlist.local')}</span>}
              {videos.length > 0 && (
                <span className="tabular-nums">
                  {currentIndex >= 0
                    ? t('watch.playlist.position', { index: currentIndex + 1, total })
                    : t('watch.playlist.count', { count: total })}
                </span>
              )}
            </span>
          </div>
          <IconButton
            label={open ? t('watch.playlist.collapse') : t('watch.playlist.expand')}
            icon={<ChevronDown size={18} className={cx(styles.chevron, open && styles.chevronOpen)} />}
            size="sm"
            onClick={() => setOpen(!open)}
            aria-expanded={open}
          />
        </div>
        <div className={styles.controls}>
          <IconButton
            label={loop ? t('watch.playlist.loopOn') : t('watch.playlist.loopOff')}
            icon={<Repeat size={16} />}
            size="sm"
            active={loop}
            onClick={toggleLoop}
            aria-pressed={loop}
          />
          <IconButton
            label={shuffle ? t('watch.playlist.shuffleOn') : t('watch.playlist.shuffleOff')}
            icon={<Shuffle size={16} />}
            size="sm"
            active={shuffle}
            onClick={() => usePlayerStore.getState().setShuffle(!shuffle)}
            aria-pressed={shuffle}
          />
          <span className={styles.controlsSpacer} />
          {!local && !isMix && (
            <IconButton
              label={t('watch.playlist.saveLocal')}
              icon={<Save size={16} />}
              size="sm"
              onClick={() => void savePlaylistLocally(listId, t, (id) => navigate(`/library/${encodeURIComponent(id)}`))}
            />
          )}
          {!local && (
            <IconButton
              label={t('watch.playlist.openYoutube')}
              icon={<ExternalLink size={16} />}
              size="sm"
              onClick={() => openExternal(youtubePlaylistUrl(listId))}
            />
          )}
        </div>
      </header>

      {open && (
        <div ref={listRef} className={styles.list} onScroll={onScroll}>
          {loading && videos.length === 0 && (
            <div className={styles.skeletons} aria-hidden>
              {Array.from({ length: 5 }, (_, i) => (
                <div key={i} className={styles.skeletonRow}>
                  <span className={`skeleton ${styles.skeletonThumb}`} />
                  <span className={styles.skeletonLines}>
                    <span className={`skeleton ${styles.skeletonLine}`} />
                    <span className={`skeleton ${styles.skeletonLine}`} style={{ width: '55%' }} />
                  </span>
                </div>
              ))}
            </div>
          )}

          {error && <ErrorState compact message={error} onRetry={() => setReloadKey((k) => k + 1)} />}

          {!loading && !error && videos.length === 0 && <p className={styles.empty}>{t('watch.playlist.empty')}</p>}

          {shown.map((v, i) => (
            <div key={`${v.id}-${i}`} className={cx(styles.row, i === currentIndex && styles.rowActive)} data-pl-index={i}>
              <span className={styles.rowIndex} aria-hidden>
                {i === currentIndex ? <Play size={12} fill="currentColor" /> : i + 1}
              </span>
              <VideoCard
                video={v}
                layout="compact"
                playlist={{ id: listId, index: i, local }}
                active={i === currentIndex}
                className={styles.card}
              />
            </div>
          ))}

          {loadingMore && (
            <div className={styles.more}>
              <Spinner size={20} />
            </div>
          )}
          {moreError && (
            <div className={styles.more}>
              <ErrorState compact message={moreError} onRetry={() => void loadMore()} />
            </div>
          )}
          {!loadingMore && !moreError && (hasHiddenLocal || remote?.continuation) && (
            <div className={styles.more}>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  if (hasHiddenLocal) setRenderLimit((l) => Math.max(l, limit) + RENDER_STEP)
                  else void loadMore()
                }}
              >
                {t('common.loadMore')}
              </Button>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
