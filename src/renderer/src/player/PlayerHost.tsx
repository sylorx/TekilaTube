import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { VideoSummary } from '@shared/types'
import { useT } from '../i18n'
import { usePlayerStore, toQueueItem, seekTo } from './store'
import { getHostElement, placeHost, setParkingElement } from './placement'
import { toast } from './notify'
import { clamp, cx, readLocal, writeLocal } from './utils'
import PlayerSurface from './PlayerSurface'
import styles from './PlayerHost.module.css'

// ============================================================================
// PlayerHost — mounted ONCE by the shell. Owns the persistent player node and
// decides where it lives: PlayerSlot (page), floating mini frame (mini) or a
// hidden parking spot. Also listens to app-wide player events.
// ============================================================================

const ENQUEUE_EVENT = 'tubes:enqueue'
const SEEK_EVENT = 'tubes:seek'
const MINI_KEY = 'tubes.player.mini'
const MINI_MIN_WIDTH = 280
const MINI_MARGIN = 16

interface MiniGeometry {
  right: number
  bottom: number
  width: number
}

const DEFAULT_GEO: MiniGeometry = { right: 24, bottom: 24, width: 400 }

function maxMiniWidth(): number {
  return Math.max(MINI_MIN_WIDTH, Math.min(960, window.innerWidth * 0.6))
}

function clampGeo(g: MiniGeometry): MiniGeometry {
  const width = clamp(g.width, MINI_MIN_WIDTH, maxMiniWidth())
  const height = (width * 9) / 16
  return {
    width,
    right: clamp(g.right, MINI_MARGIN, Math.max(MINI_MARGIN, window.innerWidth - width - MINI_MARGIN)),
    bottom: clamp(g.bottom, MINI_MARGIN, Math.max(MINI_MARGIN, window.innerHeight - height - MINI_MARGIN))
  }
}

function MiniFrame({ onTarget }: { onTarget(el: HTMLDivElement | null): void }) {
  const t = useT()
  const frameRef = useRef<HTMLDivElement>(null)
  const innerRef = useRef<HTMLDivElement>(null)
  const [geo, setGeo] = useState<MiniGeometry>(() => clampGeo({ ...DEFAULT_GEO, ...readLocal<Partial<MiniGeometry>>(MINI_KEY, {}) }))
  const [moving, setMoving] = useState<'drag' | 'resize' | null>(null)
  const geoRef = useRef(geo)
  geoRef.current = geo

  useLayoutEffect(() => {
    onTarget(innerRef.current)
    return () => onTarget(null)
  }, [onTarget])

  // Keep inside the window on resize.
  useEffect(() => {
    const onResize = (): void => setGeo((g) => clampGeo(g))
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  // Native listeners: the player content is a portal, so React synthetic events
  // from it do not bubble through this component — DOM events do.
  useEffect(() => {
    const el = frameRef.current
    if (!el) return
    let start: { x: number; y: number; geo: MiniGeometry; id: number } | null = null
    let dragging = false
    let suppressClick = false

    const onDown = (e: PointerEvent): void => {
      if (e.button !== 0) return
      const target = e.target as Element | null
      if (target?.closest('button, a, input, [role="slider"], [data-no-drag]')) return
      start = { x: e.clientX, y: e.clientY, geo: geoRef.current, id: e.pointerId }
      dragging = false
    }
    const onMove = (e: PointerEvent): void => {
      if (!start || e.pointerId !== start.id) return
      const dx = e.clientX - start.x
      const dy = e.clientY - start.y
      if (!dragging) {
        if (Math.hypot(dx, dy) < 5) return
        dragging = true
        setMoving('drag')
        try {
          el.setPointerCapture(e.pointerId)
        } catch {
          /* pointer already released */
        }
      }
      setGeo(clampGeo({ width: start.geo.width, right: start.geo.right - dx, bottom: start.geo.bottom - dy }))
    }
    const onUp = (e: PointerEvent): void => {
      if (!start || e.pointerId !== start.id) return
      if (dragging) {
        suppressClick = true
        setMoving(null)
        writeLocal(MINI_KEY, geoRef.current)
        if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId)
      }
      start = null
      dragging = false
    }
    const onClickCapture = (e: MouseEvent): void => {
      if (!suppressClick) return
      suppressClick = false
      e.stopPropagation()
      e.preventDefault()
    }
    el.addEventListener('pointerdown', onDown)
    el.addEventListener('pointermove', onMove)
    el.addEventListener('pointerup', onUp)
    el.addEventListener('pointercancel', onUp)
    el.addEventListener('click', onClickCapture, true)
    el.addEventListener('dblclick', onClickCapture, true)
    return () => {
      el.removeEventListener('pointerdown', onDown)
      el.removeEventListener('pointermove', onMove)
      el.removeEventListener('pointerup', onUp)
      el.removeEventListener('pointercancel', onUp)
      el.removeEventListener('click', onClickCapture, true)
      el.removeEventListener('dblclick', onClickCapture, true)
    }
  }, [])

  // Resize from the top-left corner (the frame is anchored bottom-right).
  const resizeStart = useRef<{ x: number; y: number; width: number } | null>(null)
  const onResizeDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    resizeStart.current = { x: e.clientX, y: e.clientY, width: geoRef.current.width }
    setMoving('resize')
  }
  const onResizeMove = (e: React.PointerEvent<HTMLDivElement>): void => {
    const s = resizeStart.current
    if (!s) return
    // use the dominant axis so diagonal drags feel natural
    const dx = s.x - e.clientX
    const dy = ((s.y - e.clientY) * 16) / 9
    const delta = Math.abs(dx) > Math.abs(dy) ? dx : dy
    setGeo((g) => clampGeo({ ...g, width: s.width + delta }))
  }
  const onResizeUp = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (!resizeStart.current) return
    resizeStart.current = null
    setMoving(null)
    writeLocal(MINI_KEY, geoRef.current)
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
  }
  const onResizeKey = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    let delta = 0
    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp' || e.key === '+') delta = 32
    else if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === '-') delta = -32
    if (!delta) return
    e.preventDefault()
    e.stopPropagation()
    setGeo((g) => {
      const next = clampGeo({ ...g, width: g.width + delta })
      writeLocal(MINI_KEY, next)
      return next
    })
  }

  return (
    <div
      ref={frameRef}
      className={cx(styles.mini, moving && styles.miniMoving)}
      style={{ right: geo.right, bottom: geo.bottom, width: geo.width }}
    >
      <div ref={innerRef} className={styles.miniInner} />
      <div
        className={styles.resize}
        data-no-drag=""
        role="slider"
        tabIndex={0}
        aria-label={t('player.mini.resize')}
        aria-valuemin={MINI_MIN_WIDTH}
        aria-valuemax={Math.round(maxMiniWidth())}
        aria-valuenow={Math.round(geo.width)}
        title={t('player.mini.resize')}
        onPointerDown={onResizeDown}
        onPointerMove={onResizeMove}
        onPointerUp={onResizeUp}
        onPointerCancel={onResizeUp}
        onKeyDown={onResizeKey}
      />
    </div>
  )
}

export default function PlayerHost() {
  const t = useT()
  const host = getHostElement()
  const mode = usePlayerStore((s) => s.mode)
  const slot = usePlayerStore((s) => s.slot)
  const hasCurrent = usePlayerStore((s) => s.current !== null)
  const theater = usePlayerStore((s) => s.theater)
  const parkingRef = useRef<HTMLDivElement>(null)
  const [miniTarget, setMiniTarget] = useState<HTMLDivElement | null>(null)
  const onMiniTarget = useCallback((el: HTMLDivElement | null) => setMiniTarget(el), [])

  useLayoutEffect(() => {
    host.className = styles.host
    setParkingElement(parkingRef.current)
    return () => setParkingElement(null)
  }, [host])

  const showMini = mode === 'mini' && hasCurrent

  // Move the persistent node to where it belongs (synchronously after commit).
  useLayoutEffect(() => {
    let target: HTMLElement | null = null
    if (mode === 'page' && slot && slot.isConnected) target = slot
    else if (showMini && miniTarget) target = miniTarget
    placeHost(target)
    host.dataset.mode = target === slot && slot ? (theater ? 'theater' : 'page') : showMini ? 'mini' : 'parked'
  })

  // App-wide events: "add to queue" from cards, timestamp seeks from descriptions/comments.
  const tRef = useRef(t)
  tRef.current = t
  useEffect(() => {
    const onEnqueue = (e: Event): void => {
      const v = (e as CustomEvent<VideoSummary & { __playNext?: boolean }>).detail
      if (!v || !v.id) return
      const s = usePlayerStore.getState()
      if (v.__playNext && s.current) {
        if (s.current.details.id === v.id) return
        s.playNext(toQueueItem(v))
        toast(tRef.current('x.queue.playNextAdded', { title: v.title }), { type: 'success', duration: 3000 })
        return
      }
      const exists = s.queue?.items.some((it) => it.id === v.id) || (!s.queue && s.current?.details.id === v.id)
      if (exists) {
        toast(tRef.current('player.queue.exists'), { type: 'info', duration: 2500 })
        return
      }
      s.addToQueue(toQueueItem(v))
      toast(tRef.current('player.queue.added', { title: v.title }), { type: 'success', duration: 3000 })
    }
    const onSeek = (e: Event): void => {
      const seconds = Number((e as CustomEvent<number>).detail)
      if (Number.isFinite(seconds)) seekTo(seconds)
    }
    window.addEventListener(ENQUEUE_EVENT, onEnqueue)
    window.addEventListener(SEEK_EVENT, onSeek)
    return () => {
      window.removeEventListener(ENQUEUE_EVENT, onEnqueue)
      window.removeEventListener(SEEK_EVENT, onSeek)
    }
  }, [])

  return (
    <>
      <div ref={parkingRef} className={styles.parking} aria-hidden />
      {showMini && <MiniFrame onTarget={onMiniTarget} />}
      {createPortal(<PlayerSurface />, host)}
    </>
  )
}
