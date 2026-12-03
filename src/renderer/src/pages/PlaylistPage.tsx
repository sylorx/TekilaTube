import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { BellPlus, BellRing, Filter, ListVideo, SearchX } from 'lucide-react'
import type { PlaylistDetails, VideoSummary } from '@shared/types'
import { useT } from '../i18n'
import { useLibrary, toPlaylistVideo } from '../store/library'
import { toast } from '../store/ui'
import { api, cleanIpcError } from '../lib/api'
import { useAsync } from '../lib/useAsync'
import { watchRoute } from '../lib/links'
import { normalizeForMatch } from '../lib/filters'
import { usePlayerStore } from '../player/store'
import PlaylistHero, { PlaylistHeroSkeleton } from '../components/channel/PlaylistHero'
import VideoCard from '../components/VideoCard'
import InfiniteScroll from '../components/InfiniteScroll'
import ErrorState from '../components/states/ErrorState'
import EmptyState from '../components/states/EmptyState'
import { ListSkeleton } from '../components/states/Skeletons'
import TextInput from '../components/ui/TextInput'
import Button from '../components/ui/Button'
import styles from './PlaylistPage.module.css'

/** Safety limits for "load everything" (save to library / load all). */
const MAX_PAGES = 120
const MAX_VIDEOS = 5000

type Bulk = null | 'save' | 'all'

interface PlaylistVideosState {
  videos: VideoSummary[]
  hasMore: boolean
  loadingMore: boolean
  error?: string
  /** fetch one more page (errors are surfaced through `error`) */
  loadMore(): void
  /** fetch every remaining page; resolves with the full list, rejects on error / unmount */
  loadAll(onProgress?: (count: number) => void): Promise<VideoSummary[]>
}

/**
 * Pagination for a YouTube playlist on top of the initially loaded details.
 * One request runs at a time; loadAll() reuses an in-flight page request.
 */
function usePlaylistVideos(details: PlaylistDetails | undefined): PlaylistVideosState {
  const [videos, setVideos] = useState<VideoSummary[]>([])
  const [token, setToken] = useState<string | undefined>()
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | undefined>()

  const videosRef = useRef<VideoSummary[]>([])
  const tokenRef = useRef<string | undefined>(undefined)
  const inflightRef = useRef<Promise<void> | null>(null)
  const genRef = useRef(0)

  useEffect(() => {
    const gen = ++genRef.current
    inflightRef.current = null
    videosRef.current = details?.videos ?? []
    tokenRef.current = details?.continuation
    setVideos(videosRef.current)
    setToken(tokenRef.current)
    setLoadingMore(false)
    setError(undefined)
    return () => {
      if (genRef.current === gen) genRef.current++
    }
  }, [details])

  const fetchNext = useCallback((): Promise<void> => {
    if (inflightRef.current) return inflightRef.current
    const current = tokenRef.current
    if (!current || !details) return Promise.resolve()
    const gen = genRef.current
    setLoadingMore(true)
    setError(undefined)
    const p = api.yt
      .playlistContinuation(details.id, current)
      .then(
        (page) => {
          if (gen !== genRef.current) return
          const next = page.continuation && page.continuation !== current ? page.continuation : undefined
          videosRef.current = [...videosRef.current, ...(page.items ?? [])]
          tokenRef.current = next
          setVideos(videosRef.current)
          setToken(next)
        },
        (err: unknown) => {
          if (gen === genRef.current) setError(cleanIpcError(err))
          throw err
        }
      )
      .finally(() => {
        if (gen !== genRef.current) return
        inflightRef.current = null
        setLoadingMore(false)
      })
    inflightRef.current = p
    return p
  }, [details])

  const loadMore = useCallback(() => {
    fetchNext().catch(() => {
      // surfaced via `error`
    })
  }, [fetchNext])

  const loadAll = useCallback(
    async (onProgress?: (count: number) => void): Promise<VideoSummary[]> => {
      const gen = genRef.current
      let pages = 0
      onProgress?.(videosRef.current.length)
      while (tokenRef.current && pages < MAX_PAGES && videosRef.current.length < MAX_VIDEOS) {
        await fetchNext()
        if (gen !== genRef.current) throw new Error('aborted')
        pages++
        onProgress?.(videosRef.current.length)
      }
      return videosRef.current
    },
    [fetchNext]
  )

  return { videos, hasMore: !!token, loadingMore, error, loadMore, loadAll }
}

export default function PlaylistPage(): ReactNode {
  const t = useT()
  const navigate = useNavigate()
  const { id = '' } = useParams()
  const route = `/playlist/${encodeURIComponent(id)}`

  const { data: details, error, loading, reload } = useAsync(() => api.yt.playlist(id), [id])
  const { videos, hasMore, loadingMore, error: moreError, loadMore, loadAll } = usePlaylistVideos(details)

  // ---- follow ----------------------------------------------------------------------
  const followed = useLibrary((s) => (s.data.followedPlaylists ?? []).find((p) => p.id === id))
  const firstIds = useMemo(() => (details?.videos ?? []).map((v) => v.id), [details])
  useEffect(() => {
    // visiting a followed playlist marks its current videos as seen
    if (followed && firstIds.length > 0 && (followed.newCount || followed.seenIds.join() !== firstIds.join()))
      useLibrary.getState().updateFollowedPlaylist(id, { seenIds: firstIds, newCount: 0, videoCount: details?.videoCount, checkedAt: Date.now() })
  }, [followed, firstIds, id, details])
  const toggleFollow = (): void => {
    if (!details) return
    const lib = useLibrary.getState()
    if (followed) {
      lib.unfollowPlaylist(id)
      return
    }
    lib.followPlaylist({
      id,
      title: details.title,
      channelName: details.channelName,
      thumbnail: details.thumbnails?.[details.thumbnails.length - 1]?.url ?? details.videos[0]?.thumbnails?.[0]?.url,
      videoCount: details.videoCount,
      seenIds: firstIds,
      checkedAt: Date.now()
    })
    toast(t('x.follow.added'), { type: 'success' })
  }

  // ---- "save to library" ---------------------------------------------------------
  const [bulk, setBulk] = useState<Bulk>(null)
  const [bulkCount, setBulkCount] = useState(0)
  const [sessionSavedId, setSessionSavedId] = useState<string | undefined>()
  const mountedRef = useRef(true)
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const firstVideoId = details?.videos[0]?.id
  const savedLocalId = useLibrary((s) => {
    if (!details) return undefined
    if (sessionSavedId && s.data.playlists.some((p) => p.id === sessionSavedId)) return sessionSavedId
    // a local copy imported earlier: same title and same first video
    const match = s.data.playlists.find((p) => !p.protected && p.title === details.title && !!firstVideoId && p.videos[0]?.id === firstVideoId)
    return match?.id
  })

  const openLocal = useCallback((localId: string) => navigate(`/library/${encodeURIComponent(localId)}`), [navigate])

  const save = async (): Promise<void> => {
    if (!details || bulk) return
    if (savedLocalId) {
      toast(t('channel.pl.alreadySaved'), { action: { label: t('common.open'), onClick: () => openLocal(savedLocalId) } })
      return
    }
    setBulk('save')
    try {
      const all = await loadAll((n) => mountedRef.current && setBulkCount(n))
      const seen = new Set<string>()
      const unique = all.filter((v) => (seen.has(v.id) ? false : (seen.add(v.id), true)))
      const localId = useLibrary.getState().importPlaylist({
        title: details.title,
        description: details.description,
        videos: unique.map((v) => toPlaylistVideo(v))
      })
      if (mountedRef.current) setSessionSavedId(localId)
      toast(t('channel.pl.saved', { title: details.title, count: unique.length }), {
        type: 'success',
        action: { label: t('common.open'), onClick: () => openLocal(localId) }
      })
    } catch (err) {
      if (mountedRef.current) toast(t('channel.pl.saveFailed', { error: cleanIpcError(err) }), { type: 'error' })
    } finally {
      if (mountedRef.current) setBulk(null)
    }
  }

  const loadEverything = async (): Promise<void> => {
    if (bulk) return
    setBulk('all')
    try {
      await loadAll((n) => mountedRef.current && setBulkCount(n))
    } catch {
      // the error is shown inline by the pager
    } finally {
      if (mountedRef.current) setBulk(null)
    }
  }

  // ---- playback -----------------------------------------------------------------------
  const playAt = (index: number, shuffle: boolean): void => {
    const v = videos[index]
    if (!v || !details) return
    usePlayerStore.getState().setShuffle(shuffle)
    navigate(watchRoute(v.id, { list: details.id, index }))
  }
  const playAll = (): void => playAt(0, false)
  const shufflePlay = (): void => {
    if (videos.length === 0) return
    playAt(Math.floor(Math.random() * videos.length), true)
  }

  // highlight the item currently playing from this playlist
  const playingId = usePlayerStore((s) => (details && s.queue?.id === details.id ? s.current?.details.id : undefined))

  // ---- in-playlist filter -------------------------------------------------------------
  const [filter, setFilter] = useState('')
  const filterRef = useRef<HTMLInputElement>(null)
  const needle = normalizeForMatch(filter.trim())
  const indexed = useMemo(() => videos.map((video, index) => ({ video, index })), [videos])
  const shown = useMemo(() => {
    if (!needle) return indexed
    return indexed.filter(({ video }) => normalizeForMatch(`${video.title} ${video.channelName ?? ''}`).includes(needle))
  }, [indexed, needle])

  // Ctrl/Cmd+F focuses the playlist filter
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'f' && filterRef.current) {
        e.preventDefault()
        filterRef.current.focus()
        filterRef.current.select()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // ---- states -----------------------------------------------------------------------------
  if (!details && loading) {
    return (
      <div className={styles.page}>
        <PlaylistHeroSkeleton />
        <ListSkeleton count={8} className={styles.skeleton} />
      </div>
    )
  }
  if (!details) {
    return (
      <div className={styles.page}>
        <ErrorState title={t('channel.pl.loadError')} message={error ?? t('states.errorGeneric')} onRetry={reload} />
      </div>
    )
  }

  const total = details.videoCount
  const countText =
    hasMore && total && total > videos.length
      ? t('channel.pl.loadedOf', { loaded: videos.length, total })
      : t('channel.pl.videoCount', { count: total && !hasMore ? Math.max(total, videos.length) : videos.length })
  const filtering = needle.length > 0
  const isEmpty = videos.length === 0 && !hasMore

  return (
    <div className={styles.page}>
      <PlaylistHero
        details={details}
        videos={videos}
        route={route}
        saving={bulk === 'save'}
        savingCount={bulkCount}
        savedLocalId={savedLocalId}
        onPlayAll={playAll}
        onShuffle={shufflePlay}
        onSave={() => void save()}
        onOpenSaved={() => savedLocalId && openLocal(savedLocalId)}
      />

      {isEmpty ? (
        <EmptyState art="library" icon={<ListVideo size={28} />} title={t('channel.pl.empty')} description={t('channel.pl.emptyHint')} />
      ) : (
        <>
          <div className={styles.toolbar}>
            <div className={styles.count}>
              <ListVideo size={16} aria-hidden="true" />
              <span className="tabular-nums truncate">{countText}</span>
            </div>
            <Button size="sm" variant={followed ? 'soft' : 'secondary'} icon={followed ? <BellRing size={14} /> : <BellPlus size={14} />} onClick={toggleFollow}>
              {followed ? t('x.follow.following') : t('x.follow.follow')}
            </Button>
            <TextInput
              ref={filterRef}
              size="sm"
              icon={<Filter size={15} />}
              value={filter}
              placeholder={t('channel.pl.filterPlaceholder')}
              aria-label={t('channel.pl.filterLabel')}
              onChange={(e) => setFilter(e.target.value)}
              onClear={() => setFilter('')}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && filter) {
                  e.preventDefault()
                  e.stopPropagation()
                  setFilter('')
                }
              }}
              wrapperClassName={styles.filter}
            />
          </div>

          {filtering && (
            <div className={styles.filterInfo} role="status" aria-live="polite">
              <span className="tabular-nums">{t('channel.pl.filterResults', { shown: shown.length, total: videos.length })}</span>
              {hasMore && (
                <>
                  <span className={styles.filterPartial}>{t('channel.pl.filterPartial')}</span>
                  <Button size="sm" variant="soft" loading={bulk === 'all'} disabled={!!bulk} onClick={() => void loadEverything()}>
                    {bulk === 'all' ? `${t('channel.pl.loadingAll')} ${bulkCount}` : t('channel.pl.loadAll')}
                  </Button>
                </>
              )}
            </div>
          )}

          {filtering && shown.length === 0 ? (
            <EmptyState art="library"
              icon={<SearchX size={28} />}
              title={t('channel.pl.noMatch')}
              description={t('channel.pl.noMatchHint', { query: filter.trim() })}
              action={
                <Button variant="secondary" onClick={() => setFilter('')}>
                  {t('common.clear')}
                </Button>
              }
            />
          ) : (
            <ol className={styles.list} aria-label={details.title}>
              {shown.map(({ video, index }) => (
                <li key={`${video.id}-${index}`} className={styles.item}>
                  <VideoCard
                    video={video}
                    layout="list"
                    playlist={{ id: details.id, index }}
                    active={playingId === video.id}
                  />
                </li>
              ))}
            </ol>
          )}

          {moreError && <ErrorState compact message={moreError} onRetry={loadMore} />}
          {hasMore && !moreError && !filtering && <InfiniteScroll onLoadMore={loadMore} hasMore={hasMore} loading={loadingMore} />}
        </>
      )}
    </div>
  )
}
