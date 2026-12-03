import { useEffect, useRef, type ReactNode, type SyntheticEvent } from 'react'
import { CircleAlert, Clock, Maximize2, Pause, Play, RotateCcw, SkipBack, SkipForward, X } from 'lucide-react'
import { usePlayer } from '../context'
import { clamp, cx, formatTime } from '../utils'
import styles from './Panels.module.css'

const stop = (e: SyntheticEvent): void => e.stopPropagation()

function MiniButton({ label, onClick, className, children }: { label: string; onClick(): void; className?: string; children: ReactNode }) {
  return (
    <button
      type="button"
      className={cx(styles.miniBtn, className)}
      onClick={(e) => {
        stop(e)
        onClick()
      }}
      onDoubleClick={stop}
      aria-label={label}
      title={label}
    >
      {children}
    </button>
  )
}

/** Compact overlay used while the player floats as a mini player. */
export default function MiniControls() {
  const { media, actions, t, details, engine, nextItem, hasPrev, video } = usePlayer()
  const fillRef = useRef<HTMLDivElement>(null)
  const live = engine.isLive
  const blocked = engine.status === 'error' || engine.status === 'unplayable' || engine.status === 'upcoming'

  // Smooth progress without re-rendering every frame.
  useEffect(() => {
    if (!video) return
    let raf = 0
    const paint = (): void => {
      const el = fillRef.current
      const d = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : details.duration
      if (el) el.style.transform = `scaleX(${live ? 1 : d > 0 ? clamp(video.currentTime / d, 0, 1) : 0})`
    }
    const loop = (): void => {
      paint()
      raf = requestAnimationFrame(loop)
    }
    if (!media.paused) raf = requestAnimationFrame(loop)
    else paint()
    return () => cancelAnimationFrame(raf)
  }, [video, media.paused, media.currentTime, details.duration, live])

  const playLabel = media.ended ? t('player.replay') : media.paused ? t('player.play') : t('player.pause')

  return (
    <>
      <div className={cx(styles.miniUi, (media.paused || media.ended || blocked) && styles.miniUiShow, blocked && styles.miniUiBlocked)}>
        <div className={styles.miniTop}>
          <div className={styles.miniMeta}>
            <div className={styles.miniTitle} title={details.title}>
              {details.title}
            </div>
            <div className={styles.miniChannel}>{details.channelName}</div>
          </div>
          <MiniButton label={t('player.mini.expand')} onClick={actions.expand}>
            <Maximize2 size={16} />
          </MiniButton>
          <MiniButton label={t('player.mini.close')} onClick={actions.closePlayer}>
            <X size={17} />
          </MiniButton>
        </div>

        {blocked ? (
          <div className={styles.miniCenter}>
            <div className={styles.miniBlocked}>
              {engine.status === 'upcoming' ? <Clock size={18} /> : <CircleAlert size={18} />}
              <span>
                {engine.status === 'upcoming'
                  ? t('player.upcoming.title')
                  : engine.status === 'unplayable'
                    ? t('player.error.unplayable')
                    : t('player.error.title')}
              </span>
              {engine.status === 'error' && (
                <MiniButton label={t('player.error.retry')} onClick={engine.retry}>
                  <RotateCcw size={16} />
                </MiniButton>
              )}
            </div>
          </div>
        ) : (
          <div className={styles.miniCenter}>
            {hasPrev && (
              <MiniButton label={t('player.prev')} onClick={actions.prevVideo}>
                <SkipBack size={20} fill="currentColor" />
              </MiniButton>
            )}
            <MiniButton label={playLabel} onClick={actions.togglePlay} className={styles.miniPlay}>
              {media.ended ? <RotateCcw size={24} /> : media.paused ? <Play size={26} fill="currentColor" /> : <Pause size={26} fill="currentColor" />}
            </MiniButton>
            {nextItem && (
              <MiniButton label={t('player.nextNamed', { title: nextItem.title })} onClick={actions.nextVideo}>
                <SkipForward size={20} fill="currentColor" />
              </MiniButton>
            )}
          </div>
        )}

        {!blocked && (
          <div className={styles.miniBottom}>
            <span className={styles.miniTime}>
              {live ? t('player.live') : `${formatTime(media.currentTime)} / ${formatTime(media.duration || details.duration)}`}
            </span>
          </div>
        )}
      </div>
      {/* progress stays visible even when the overlay is hidden */}
      {!blocked && (
        <div className={styles.miniProgress} aria-hidden>
          <div ref={fillRef} className={styles.miniProgressFill} />
        </div>
      )}
    </>
  )
}
