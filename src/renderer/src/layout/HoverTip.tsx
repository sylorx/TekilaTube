import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type SyntheticEvent } from 'react'
import { createPortal } from 'react-dom'
import styles from './HoverTip.module.css'

type Placement = 'right' | 'bottom' | 'top' | 'left'

interface HoverTipProps {
  label: ReactNode
  placement?: Placement
  disabled?: boolean
  delay?: number
  children: ReactNode
}

interface TipPos {
  x: number
  y: number
}

/**
 * Lightweight tooltip rendered in a portal with fixed positioning, so it is
 * never clipped by scroll containers (e.g. the collapsed sidebar).
 * Wraps its child in a `display: contents` span and measures the child.
 */
export default function HoverTip({ label, placement = 'bottom', disabled, delay = 350, children }: HoverTipProps) {
  const [pos, setPos] = useState<TipPos | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const tipRef = useRef<HTMLDivElement>(null)
  const [shift, setShift] = useState({ x: 0, y: 0 })

  // keep the tooltip inside the viewport
  useLayoutEffect(() => {
    const el = tipRef.current
    if (!pos || !el) return
    const r = el.getBoundingClientRect()
    const m = 8
    let dx = 0
    let dy = 0
    if (r.right > window.innerWidth - m) dx = window.innerWidth - m - r.right
    if (r.left + dx < m) dx = m - r.left
    if (r.bottom > window.innerHeight - m) dy = window.innerHeight - m - r.bottom
    if (r.top + dy < m) dy = m - r.top
    if (dx || dy) setShift({ x: dx, y: dy })
  }, [pos])

  const hide = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    setPos(null)
  }, [])

  const show = useCallback(
    (e: SyntheticEvent<HTMLSpanElement>, immediate: boolean) => {
      if (disabled) return
      const target = (e.currentTarget.firstElementChild as HTMLElement | null) ?? null
      if (!target) return
      if (timer.current) clearTimeout(timer.current)
      const place = (): void => {
        const r = target.getBoundingClientRect()
        const gap = 8
        let x = r.left + r.width / 2
        let y = r.bottom + gap
        if (placement === 'right') {
          x = r.right + gap
          y = r.top + r.height / 2
        } else if (placement === 'left') {
          x = r.left - gap
          y = r.top + r.height / 2
        } else if (placement === 'top') {
          y = r.top - gap
        }
        setShift({ x: 0, y: 0 })
        setPos({ x, y })
      }
      if (immediate) place()
      else timer.current = setTimeout(place, delay)
    },
    [delay, disabled, placement]
  )

  useEffect(() => {
    if (!pos) return
    const onScroll = (): void => hide()
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('blur', onScroll)
    return () => {
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('blur', onScroll)
    }
  }, [pos, hide])

  useEffect(() => () => timer.current && clearTimeout(timer.current), [])
  useEffect(() => {
    if (disabled) hide()
  }, [disabled, hide])

  return (
    <span
      className={styles.anchor}
      onMouseEnter={(e) => show(e, false)}
      onMouseLeave={hide}
      onMouseDown={hide}
      onFocus={(e) => {
        if ((e.target as HTMLElement).matches(':focus-visible')) show(e, true)
      }}
      onBlur={hide}
    >
      {children}
      {pos &&
        !disabled &&
        createPortal(
          <div
            ref={tipRef}
            role="tooltip"
            className={`${styles.tip} ${styles[placement]}`}
            style={{ left: pos.x + shift.x, top: pos.y + shift.y }}
          >
            {label}
          </div>,
          document.body
        )}
    </span>
  )
}
