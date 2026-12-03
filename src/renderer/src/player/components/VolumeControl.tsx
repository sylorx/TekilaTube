import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { Volume1, Volume2, VolumeX } from 'lucide-react'
import { usePlayer } from '../context'
import { clamp, cx, shortcutLabel } from '../utils'
import styles from './ControlBar.module.css'

export default function VolumeControl() {
  const { media, actions, t, settings } = usePlayer()
  const trackRef = useRef<HTMLDivElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const [dragging, setDragging] = useState(false)
  const level = media.muted ? 0 : media.volume
  const Icon = level === 0 ? VolumeX : level < 0.5 ? Volume1 : Volume2

  const setFromX = (clientX: number): void => {
    const el = trackRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    actions.setVolume(clamp((clientX - rect.left) / rect.width, 0, 1))
  }
  const onPointerDown = (e: PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    setDragging(true)
    actions.setControlsLocked(true)
    setFromX(e.clientX)
  }
  const onPointerMove = (e: PointerEvent<HTMLDivElement>): void => {
    if (dragging) setFromX(e.clientX)
  }
  const onPointerUp = (e: PointerEvent<HTMLDivElement>): void => {
    if (!dragging) return
    setDragging(false)
    actions.setControlsLocked(false)
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
  }
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    let v: number | null = null
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') v = level + 0.05
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') v = level - 0.05
    else if (e.key === 'Home') v = 0
    else if (e.key === 'End') v = 1
    if (v === null) return
    e.preventDefault()
    e.stopPropagation()
    actions.setVolume(clamp(v, 0, 1))
  }
  // Native non-passive listener so the page does not scroll while adjusting the volume.
  const wheelRef = useRef({ level, setVolume: actions.setVolume })
  wheelRef.current = { level, setVolume: actions.setVolume }
  useEffect(() => {
    const el = rootRef.current
    if (!el) return
    const onWheel = (e: globalThis.WheelEvent): void => {
      if (e.deltaY === 0) return
      e.preventDefault()
      e.stopPropagation()
      const { level: lv, setVolume } = wheelRef.current
      setVolume(clamp(lv + (e.deltaY < 0 ? 0.05 : -0.05), 0, 1), true)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  return (
    <div ref={rootRef} className={cx(styles.volume, dragging && styles.volumeOpen)}>
      <button
        type="button"
        className={styles.btn}
        onPointerDown={(e) => e.preventDefault()}
        onClick={actions.toggleMute}
        aria-label={media.muted ? t('player.unmute') : t('player.mute')}
        data-tip={`${media.muted ? t('player.unmute') : t('player.mute')} (${shortcutLabel(settings.shortcuts.mute)})`}
      >
        <Icon size={22} />
      </button>
      <div className={styles.volumeSliderWrap}>
        <div
          ref={trackRef}
          className={styles.volumeSlider}
          role="slider"
          tabIndex={0}
          aria-label={t('player.volume')}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(level * 100)}
          aria-valuetext={`%${Math.round(level * 100)}`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onKeyDown={onKeyDown}
        >
          <div className={styles.volumeTrack}>
            <div className={styles.volumeFill} style={{ width: `${level * 100}%` }} />
          </div>
          <div className={styles.volumeKnob} style={{ left: `${level * 100}%` }} />
        </div>
      </div>
    </div>
  )
}
