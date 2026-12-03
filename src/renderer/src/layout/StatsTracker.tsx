import { useEffect, type ReactNode } from 'react'
import { addWatchTime } from '../lib/stats'
import { playerBridge, usePlayerStore } from '../player/store'

const TICK = 10

/** Adds watch time to the local statistics while a video is playing. */
export default function StatsTracker(): ReactNode {
  useEffect(() => {
    const id = setInterval(() => {
      const v = playerBridge.video
      if (!v || v.paused || v.ended) return
      const d = usePlayerStore.getState().current?.details
      addWatchTime(TICK, d?.channelId, d?.channelName)
    }, TICK * 1000)
    return () => clearInterval(id)
  }, [])
  return null
}
