import { useEffect, useState } from 'react'
import { useTools } from '../tools'

/**
 * Enforces the sleep timer on the given <video>:
 *  - 'time': pauses when the deadline passes (fading the volume over the last 10 s)
 *  - 'video': pauses just before the current video ends (so autoplay-next never fires)
 * Returns the remaining ms for 'time' timers (re-rendering once per second), else null.
 */
export function useSleepTimer(video: HTMLVideoElement | null, onFired: (kind: 'time' | 'video') => void): number | null {
  const sleep = useTools((s) => s.sleep)
  const [remaining, setRemaining] = useState<number | null>(null)

  useEffect(() => {
    if (!video || sleep.kind !== 'time') {
      setRemaining(null)
      return
    }
    let baseVolume: number | null = null
    const tick = (): void => {
      const left = sleep.endsAt - Date.now()
      setRemaining(left)
      if (left <= 10_000 && left > 0 && !video.paused) {
        if (baseVolume === null) baseVolume = video.volume
        video.volume = Math.max(0, baseVolume * (left / 10_000))
      }
      if (left <= 0) {
        video.pause()
        if (baseVolume !== null) video.volume = baseVolume
        useTools.getState().setSleep({ kind: 'off' })
        onFired('time')
      }
    }
    tick()
    const id = window.setInterval(tick, 1000)
    return () => {
      window.clearInterval(id)
      if (baseVolume !== null && video.volume < baseVolume) video.volume = baseVolume
    }
  }, [video, sleep, onFired])

  useEffect(() => {
    if (!video || sleep.kind !== 'video') return
    const onTime = (): void => {
      const d = video.duration
      if (!Number.isFinite(d) || d <= 0) return
      if (video.currentTime >= d - 0.35) {
        video.pause()
        useTools.getState().setSleep({ kind: 'off' })
        onFired('video')
      }
    }
    video.addEventListener('timeupdate', onTime)
    return () => video.removeEventListener('timeupdate', onTime)
  }, [video, sleep, onFired])

  return remaining
}
