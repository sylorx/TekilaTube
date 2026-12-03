import { useEffect, useRef } from 'react'
import type { VideoDetails } from '@shared/types'
import { useLibrary } from '../../store/library'
import { bestThumbnailUrl } from '../store'

/** recordWatch on first play, periodic/pause/unload position saves. */
export function useWatchHistory(video: HTMLVideoElement | null, details: VideoDetails | null): void {
  const recorded = useRef<string | null>(null)
  const detailsRef = useRef(details)
  detailsRef.current = details

  useEffect(() => {
    if (!video || !details) return
    const id = details.id
    const live = details.isLive
    let lastSaved = -1

    const save = (): void => {
      if (live || recorded.current !== id) return
      const pos = video.ended ? (Number.isFinite(video.duration) ? video.duration : details.duration) : video.currentTime
      if (!Number.isFinite(pos) || pos <= 0 || Math.abs(pos - lastSaved) < 1) return
      lastSaved = pos
      useLibrary.getState().updatePosition(id, Math.floor(pos))
    }

    const onPlaying = (): void => {
      if (recorded.current === id) return
      recorded.current = id
      const d = detailsRef.current ?? details
      useLibrary.getState().recordWatch({
        videoId: d.id,
        title: d.title,
        channelId: d.channelId,
        channelName: d.channelName,
        thumbnail: bestThumbnailUrl(d.thumbnails) ?? `https://i.ytimg.com/vi/${d.id}/mqdefault.jpg`,
        duration: d.duration,
        position: 0
      })
    }

    const timer = window.setInterval(() => {
      if (!video.paused) save()
    }, 5000)
    video.addEventListener('playing', onPlaying)
    video.addEventListener('pause', save)
    video.addEventListener('ended', save)
    window.addEventListener('beforeunload', save)
    return () => {
      save()
      window.clearInterval(timer)
      video.removeEventListener('playing', onPlaying)
      video.removeEventListener('pause', save)
      video.removeEventListener('ended', save)
      window.removeEventListener('beforeunload', save)
      if (recorded.current === id) recorded.current = null
    }
    // details object may be refreshed for the same video; only the id matters here
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [video, details?.id])
}
