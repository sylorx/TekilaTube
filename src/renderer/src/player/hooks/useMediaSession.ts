import { useEffect, useRef } from 'react'
import type { VideoDetails } from '@shared/types'

export interface MediaSessionHandlers {
  play(): void
  pause(): void
  next(): void
  prev(): void
  seekBy(delta: number): void
  seekTo(time: number): void
}

/** OS media keys / overlay integration through the MediaSession API. */
export function useMediaSession(
  video: HTMLVideoElement | null,
  details: VideoDetails | null,
  handlers: MediaSessionHandlers,
  opts: { hasNext: boolean; hasPrev: boolean; seekStep: number }
): void {
  const h = useRef(handlers)
  h.current = handlers

  useEffect(() => {
    const ms = navigator.mediaSession
    if (!ms) return
    if (!details) {
      ms.metadata = null
      return
    }
    const sorted = [...details.thumbnails].sort((a, b) => (a.width ?? 0) - (b.width ?? 0))
    ms.metadata = new MediaMetadata({
      title: details.title,
      artist: details.channelName,
      album: 'TekilaTube',
      artwork: sorted.map((t) => ({
        src: t.url,
        sizes: t.width && t.height ? `${t.width}x${t.height}` : undefined,
        type: 'image/jpeg'
      }))
    })
  }, [details])

  useEffect(() => {
    const ms = navigator.mediaSession
    if (!ms) return
    const set = (action: MediaSessionAction, fn: MediaSessionActionHandler | null): void => {
      try {
        ms.setActionHandler(action, fn)
      } catch {
        /* unsupported action */
      }
    }
    set('play', () => h.current.play())
    set('pause', () => h.current.pause())
    set('nexttrack', opts.hasNext ? () => h.current.next() : null)
    set('previoustrack', opts.hasPrev ? () => h.current.prev() : null)
    set('seekbackward', (d) => h.current.seekBy(-(d.seekOffset ?? opts.seekStep)))
    set('seekforward', (d) => h.current.seekBy(d.seekOffset ?? opts.seekStep))
    set('seekto', (d) => {
      if (typeof d.seekTime === 'number') h.current.seekTo(d.seekTime)
    })
    set('stop', () => h.current.pause())
    return () => {
      for (const a of ['play', 'pause', 'nexttrack', 'previoustrack', 'seekbackward', 'seekforward', 'seekto', 'stop'] as MediaSessionAction[]) {
        set(a, null)
      }
    }
  }, [opts.hasNext, opts.hasPrev, opts.seekStep])

  useEffect(() => {
    const ms = navigator.mediaSession
    if (!ms || !video || !details) return
    const update = (): void => {
      ms.playbackState = video.paused ? 'paused' : 'playing'
      const duration = Number.isFinite(video.duration) ? video.duration : 0
      if (duration > 0 && !details.isLive) {
        try {
          ms.setPositionState({
            duration,
            playbackRate: video.playbackRate || 1,
            position: Math.min(duration, Math.max(0, video.currentTime))
          })
        } catch {
          /* invalid state during source switches */
        }
      }
    }
    const evs = ['play', 'pause', 'ratechange', 'seeked', 'durationchange', 'loadedmetadata']
    for (const e of evs) video.addEventListener(e, update)
    update()
    return () => {
      for (const e of evs) video.removeEventListener(e, update)
    }
  }, [video, details])
}
