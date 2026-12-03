import { useLayoutEffect, useRef } from 'react'
import { usePlayerStore } from './store'
import { parkIfInside } from './placement'
import { cx } from './utils'
import styles from './PlayerSlot.module.css'

export interface PlayerSlotProps {
  className?: string
}

/**
 * Placeholder box rendered by WatchPage. Registers itself in the player store;
 * PlayerHost moves the persistent player node into it while mode === 'page'.
 * Keeps 16:9 (normal) or a full-width box capped to the viewport height (theater).
 */
export default function PlayerSlot({ className }: PlayerSlotProps) {
  const ref = useRef<HTMLDivElement>(null)
  const theater = usePlayerStore((s) => s.theater)
  const hasVideo = usePlayerStore((s) => s.current !== null)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    usePlayerStore.getState().setSlot(el)
    return () => {
      // Rescue the player node before React detaches this element (keeps playback alive).
      parkIfInside(el)
      if (usePlayerStore.getState().slot === el) usePlayerStore.getState().setSlot(null)
    }
  }, [])

  return (
    <div
      ref={ref}
      className={cx(styles.slot, theater ? styles.theater : styles.normal, !hasVideo && styles.waiting, className)}
      data-player-slot=""
    />
  )
}
