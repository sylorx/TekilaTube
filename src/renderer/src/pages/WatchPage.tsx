import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import type { VideoDetails } from '@shared/types'
import { useT } from '../i18n'
import { useSettings } from '../store/settings'
import { api, cleanIpcError } from '../lib/api'
import { useVideoTitle } from '../lib/branding'
import PlayerSlot from '../player/PlayerSlot'
import { ADHOC_QUEUE_ID, playerBridge, seekTo, usePlayerStore } from '../player/store'
import VideoInfo from '../components/watch/VideoInfo'
import DescriptionCard from '../components/watch/DescriptionCard'
import ChaptersPanel from '../components/watch/ChaptersPanel'
import TranscriptPanel from '../components/watch/TranscriptPanel'
import LiveChatPanel from '../components/watch/LiveChatPanel'
import CommentsSection from '../components/watch/CommentsSection'
import PlaylistPanel from '../components/watch/PlaylistPanel'
import RelatedList from '../components/watch/RelatedList'
import { PlayabilityNotice, WatchInfoSkeleton, WatchLoadError, WatchSideSkeleton } from '../components/watch/WatchStates'
import { cx, parseStartParam } from '../components/watch/watchUtils'
import styles from './WatchPage.module.css'

// ============================================================================
// /watch/:id?t=&list=&index=&local=1
// The page is keyed on the video id, so /watch/A → /watch/B gets a fresh view
// (the shell also remounts it). Playback itself lives in PlayerHost; this page
// only provides the PlayerSlot and the surrounding information.
// ============================================================================

export default function WatchPage(): ReactNode {
  const { id: rawId = '' } = useParams()
  let id = rawId
  try {
    id = decodeURIComponent(rawId)
  } catch {
    /* keep raw */
  }
  return <WatchView key={id} id={id} />
}

interface LoadState {
  details?: VideoDetails
  error?: string
  loading: boolean
}

function initialState(id: string): LoadState {
  const cur = usePlayerStore.getState().current
  return cur && cur.details.id === id ? { details: cur.details, loading: false } : { loading: true }
}

function WatchView({ id }: { id: string }): ReactNode {
  const t = useT()
  const [params] = useSearchParams()
  const settings = useSettings()
  const theater = usePlayerStore((s) => s.theater)
  const playerHasThis = usePlayerStore((s) => s.current?.details.id === id)
  const [state, setState] = useState<LoadState>(() => initialState(id))
  const [reloadKey, setReloadKey] = useState(0)

  const tParam = params.get('t')
  const listId = params.get('list') || undefined
  const local = params.get('local') === '1'
  const indexRaw = params.get('index')
  const indexParam = indexRaw !== null && /^\d+$/.test(indexRaw) ? Number(indexRaw) : undefined
  const startTimeRef = useRef(parseStartParam(tParam))

  // ---------------------------------------------------------------- fetch + hand over to the player
  useEffect(() => {
    const store = usePlayerStore.getState()
    const cur = store.current
    const startTime = startTimeRef.current

    // Returning from the mini player (or a second mount): reuse the loaded details.
    if (reloadKey === 0 && cur && cur.details.id === id) {
      store.load(cur.details, startTime !== undefined ? { startTime } : undefined)
      setState({ details: cur.details, loading: false })
      return
    }

    // Another video is still loaded: pause it while this one loads.
    if (cur && cur.details.id !== id) playerBridge.video?.pause()

    let alive = true
    setState((s) => (reloadKey > 0 && s.details ? { ...s, error: undefined } : { loading: true }))
    api.yt
      .video(id)
      .then((details) => {
        if (!alive) return
        setState({ details, loading: false })
        const st = usePlayerStore.getState()
        if (reloadKey > 0 && st.current?.details.id === id) {
          // Retry: force the engine to reload the source while keeping the queue.
          const queue = st.queue
          st.close()
          st.load(details, { startTime })
          if (queue) usePlayerStore.getState().setQueue(queue)
        } else {
          st.load(details, { startTime })
        }
      })
      .catch((err: unknown) => {
        if (!alive) return
        setState({ error: cleanIpcError(err), loading: false })
      })
    return () => {
      alive = false
    }
  }, [id, reloadKey])

  // ---------------------------------------------------------------- leaving a playlist context
  // A video opened without ?list= must not keep advancing through a previous playlist.
  useEffect(() => {
    if (listId) return
    const st = usePlayerStore.getState()
    if (st.queue && st.queue.id !== ADHOC_QUEUE_ID && !st.queue.items.some((it) => it.id === id)) st.setQueue(null)
  }, [listId, id])

  // ---------------------------------------------------------------- ?t= changes on the same video → seek
  const lastT = useRef(tParam)
  useEffect(() => {
    if (lastT.current === tParam) return
    lastT.current = tParam
    const s = parseStartParam(tParam)
    if (s !== undefined) seekTo(s)
  }, [tParam])

  const retry = (): void => setReloadKey((k) => k + 1)

  if (state.error && !state.details) {
    return (
      <div className={styles.page}>
        <WatchLoadError videoId={id} message={state.error} onRetry={retry} />
      </div>
    )
  }

  const details = state.details
  const showSlot = !!details || playerHasThis
  const hasChapters = !!details && !settings.hideChapters && details.chapters.length > 0
  const hasChat = !!details && !settings.hideLiveChat && (details.isLive || !!details.isPostLiveDvr || !!details.isLiveContent)
  const hasSide = !!listId || hasChapters || hasChat || !settings.hideRecommended || (!!details && details.captions.length > 0)

  return (
    <div className={styles.page}>
      <div className={cx(styles.grid, theater && styles.theater, !hasSide && styles.noSide)}>
        <div className={styles.player}>
          {showSlot ? <PlayerSlot /> : <div className={cx('skeleton', styles.playerSkeleton, theater && styles.playerSkeletonTheater)} aria-hidden />}
        </div>

        <div className={styles.info}>
          {details ? (
            <LoadedInfo details={details} listId={listId} local={local} onRetry={retry} hideDescription={settings.hideDescription} />
          ) : (
            <WatchInfoSkeleton />
          )}
        </div>

        {hasSide && (
          <aside className={styles.side} aria-label={t('watch.side.label')}>
            {details && hasChat && <LiveChatPanel videoId={details.id} live={details.isLive} />}
            {listId && <PlaylistPanel listId={listId} local={local} videoId={id} indexParam={indexParam} />}
            {details && hasChapters && <ChaptersPanel videoId={details.id} chapters={details.chapters} duration={details.duration} />}
            {details && details.captions.length > 0 && <TranscriptPanel videoId={details.id} tracks={details.captions} />}
            {!settings.hideRecommended &&
              (details ? (
                <RelatedList videoId={details.id} items={details.related} continuation={details.relatedContinuation} inPlaylist={!!listId} />
              ) : (
                <WatchSideSkeleton />
              ))}
          </aside>
        )}

        {details && !settings.hideComments && (
          <div className={styles.comments}>
            <CommentsSection
              videoId={details.id}
              channelName={details.channelName}
              channelAvatar={details.channelAvatar}
              countText={details.commentCountText}
              isLive={details.isLive}
            />
          </div>
        )}
      </div>
    </div>
  )
}

function LoadedInfo({
  details,
  listId,
  local,
  onRetry,
  hideDescription
}: {
  details: VideoDetails
  listId?: string
  local: boolean
  onRetry(): void
  hideDescription: boolean
}): ReactNode {
  const title = useVideoTitle(details)

  // Window title follows the (DeArrow aware) video title.
  useEffect(() => {
    const prev = document.title
    return () => {
      document.title = prev
    }
  }, [])
  useEffect(() => {
    document.title = title || details.title
  }, [title, details.title])

  const unplayable = !!details.playabilityError && !details.isUpcoming

  return (
    <>
      {unplayable && (
        <PlayabilityNotice videoId={details.id} message={details.playabilityError} ageRestricted={details.ageRestricted} onRetry={onRetry} />
      )}
      <VideoInfo details={details} title={title} playlistId={listId} localPlaylist={local} />
      {!hideDescription && <DescriptionCard details={details} />}
    </>
  )
}
