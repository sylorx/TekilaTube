import { useEffect, useState } from 'react'

export interface MediaState {
  paused: boolean
  ended: boolean
  waiting: boolean
  seeking: boolean
  currentTime: number
  duration: number
  volume: number
  muted: boolean
  rate: number
  videoWidth: number
  videoHeight: number
  pip: boolean
  /** true once the current source produced its first frame */
  started: boolean
}

const INITIAL: MediaState = {
  paused: true,
  ended: false,
  waiting: false,
  seeking: false,
  currentTime: 0,
  duration: 0,
  volume: 1,
  muted: false,
  rate: 1,
  videoWidth: 0,
  videoHeight: 0,
  pip: false,
  started: false
}

const EVENTS = [
  'play',
  'pause',
  'playing',
  'waiting',
  'canplay',
  'seeking',
  'seeked',
  'timeupdate',
  'durationchange',
  'loadedmetadata',
  'volumechange',
  'ratechange',
  'ended',
  'emptied',
  'resize',
  'enterpictureinpicture',
  'leavepictureinpicture',
  'loadstart'
] as const

/** Reactive snapshot of a media element (re-renders ~4×/s while playing via timeupdate). */
export function useMediaState(video: HTMLVideoElement | null): MediaState {
  const [state, setState] = useState<MediaState>(INITIAL)

  useEffect(() => {
    if (!video) return
    let started = false
    let waiting = false
    const read = (e?: Event): void => {
      const type = e?.type
      if (type === 'loadstart' || type === 'emptied') started = false
      if (type === 'playing') started = true
      if (type === 'waiting') waiting = true
      if (type === 'playing' || type === 'canplay' || type === 'seeked' || type === 'pause' || type === 'emptied') waiting = false
      const next: MediaState = {
        paused: video.paused,
        ended: video.ended,
        waiting: waiting && !video.paused,
        seeking: video.seeking,
        currentTime: video.currentTime,
        duration: Number.isFinite(video.duration) ? video.duration : 0,
        volume: video.volume,
        muted: video.muted,
        rate: video.playbackRate,
        videoWidth: video.videoWidth,
        videoHeight: video.videoHeight,
        pip: document.pictureInPictureElement === video,
        started: started || (!video.paused && video.currentTime > 0)
      }
      setState((prev) => {
        for (const k of Object.keys(next) as Array<keyof MediaState>) if (prev[k] !== next[k]) return next
        return prev
      })
    }
    for (const ev of EVENTS) video.addEventListener(ev, read)
    read()
    return () => {
      for (const ev of EVENTS) video.removeEventListener(ev, read)
    }
  }, [video])

  return state
}
