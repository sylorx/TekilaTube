import { useEffect, useRef, useState } from 'react'
import { Play, X } from 'lucide-react'
import type { TFunction } from '../../i18n'
import type { QueueItem } from '../store'
import { cx, formatTime } from '../utils'
import styles from './Panels.module.css'

export const UP_NEXT_SECONDS = 5

interface Props {
  item: QueueItem
  /** auto-advance after UP_NEXT_SECONDS */
  countdown: boolean
  compact?: boolean
  t: TFunction
  onPlay(): void
  onCancel(): void
}

const R = 26
const CIRC = 2 * Math.PI * R

/** "Up next" card shown when a video ends (cancelable countdown when autoplay is on). */
export default function UpNextCard({ item, countdown, compact, t, onPlay, onCancel }: Props) {
  const [left, setLeft] = useState(UP_NEXT_SECONDS)
  const playRef = useRef(onPlay)
  playRef.current = onPlay
  const playBtn = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    // Only take focus when nothing else has it (never interrupt typing elsewhere).
    const active = document.activeElement
    if (!active || active === document.body) playBtn.current?.focus({ preventScroll: true })
  }, [])

  useEffect(() => {
    if (!countdown) return
    const started = Date.now()
    const id = window.setInterval(() => {
      const remaining = UP_NEXT_SECONDS - (Date.now() - started) / 1000
      if (remaining <= 0) {
        window.clearInterval(id)
        setLeft(0)
        playRef.current()
        return
      }
      setLeft(Math.ceil(remaining))
    }, 200)
    return () => window.clearInterval(id)
  }, [countdown])

  return (
    <div
      className={cx(styles.upNext, compact && styles.upNextCompact)}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      role="dialog"
      aria-label={t('player.upNext')}
    >
      <div className={styles.upNextLabel}>
        {t('player.upNext')}
        {countdown && <span className={styles.upNextIn}>{t('player.upNext.in', { n: left })}</span>}
      </div>
      <div className={styles.upNextBody}>
        {!compact && (
          <button type="button" className={styles.upNextThumb} onClick={onPlay} tabIndex={-1} aria-hidden>
            {item.thumbnail && <img src={item.thumbnail} alt="" loading="lazy" />}
            {countdown && (
              <svg className={styles.upNextRing} viewBox="0 0 64 64" aria-hidden>
                <circle cx="32" cy="32" r={R} className={styles.upNextRingTrack} />
                <circle
                  cx="32"
                  cy="32"
                  r={R}
                  className={styles.upNextRingFill}
                  style={{ strokeDasharray: CIRC, animationDuration: `${UP_NEXT_SECONDS}s` }}
                />
              </svg>
            )}
            <span className={styles.upNextPlayIcon}>
              <Play size={20} fill="currentColor" />
            </span>
            {item.duration ? <span className={styles.upNextDuration}>{formatTime(item.duration)}</span> : null}
          </button>
        )}
        <div className={styles.upNextMeta}>
          <div className={styles.upNextTitle} title={item.title}>
            {item.title}
          </div>
          {item.channelName && <div className={styles.upNextChannel}>{item.channelName}</div>}
        </div>
      </div>
      <div className={styles.upNextActions}>
        <button type="button" className={styles.upNextCancel} onClick={onCancel}>
          <X size={15} />
          {t('player.upNext.cancel')}
        </button>
        <button ref={playBtn} type="button" className={styles.upNextPlay} onClick={onPlay}>
          <Play size={14} fill="currentColor" />
          {countdown ? t('player.upNext.playNow') : t('player.upNext.play')}
        </button>
      </div>
    </div>
  )
}
