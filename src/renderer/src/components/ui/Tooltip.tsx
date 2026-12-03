import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import styles from './Tooltip.module.css'

export interface TooltipProps {
  label: ReactNode
  children: ReactNode
  placement?: 'top' | 'bottom' | 'left' | 'right'
  /** ms before showing */
  delay?: number
  disabled?: boolean
  className?: string
}

const MARGIN = 8

/** Lightweight tooltip shown on hover / keyboard focus, rendered in a portal. */
export default function Tooltip({ label, children, placement = 'top', delay = 350, disabled, className }: TooltipProps): ReactNode {
  const anchorRef = useRef<HTMLSpanElement>(null)
  const tipRef = useRef<HTMLDivElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ x: number; y: number; side: string } | null>(null)
  const id = useId()

  const show = useCallback(() => {
    if (disabled || label === undefined || label === null || label === '') return
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setOpen(true), delay)
  }, [delay, disabled, label])

  const hide = useCallback(() => {
    clearTimeout(timer.current)
    setOpen(false)
    setPos(null)
  }, [])

  useEffect(() => () => clearTimeout(timer.current), [])

  useEffect(() => {
    if (!open) return
    const onScroll = (): void => hide()
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('blur', onScroll)
    return () => {
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('blur', onScroll)
    }
  }, [open, hide])

  useLayoutEffect(() => {
    if (!open || !anchorRef.current || !tipRef.current) return
    const a = anchorRef.current.getBoundingClientRect()
    const t = tipRef.current.getBoundingClientRect()
    const vw = window.innerWidth
    const vh = window.innerHeight
    let side = placement
    if (side === 'top' && a.top - t.height - MARGIN < 0) side = 'bottom'
    else if (side === 'bottom' && a.bottom + t.height + MARGIN > vh) side = 'top'
    else if (side === 'left' && a.left - t.width - MARGIN < 0) side = 'right'
    else if (side === 'right' && a.right + t.width + MARGIN > vw) side = 'left'
    let x: number
    let y: number
    if (side === 'top' || side === 'bottom') {
      x = a.left + a.width / 2 - t.width / 2
      y = side === 'top' ? a.top - t.height - MARGIN : a.bottom + MARGIN
    } else {
      y = a.top + a.height / 2 - t.height / 2
      x = side === 'left' ? a.left - t.width - MARGIN : a.right + MARGIN
    }
    x = Math.max(MARGIN, Math.min(x, vw - t.width - MARGIN))
    y = Math.max(MARGIN, Math.min(y, vh - t.height - MARGIN))
    setPos({ x, y, side })
  }, [open, placement, label])

  return (
    <>
      <span
        ref={anchorRef}
        className={`${styles.anchor} ${className ?? ''}`}
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={show}
        onBlur={hide}
        onMouseDown={hide}
        onKeyDown={(e) => {
          if (e.key === 'Escape') hide()
        }}
        aria-describedby={open ? id : undefined}
      >
        {children}
      </span>
      {open &&
        createPortal(
          <div
            ref={tipRef}
            id={id}
            role="tooltip"
            className={styles.tip}
            data-side={pos?.side ?? placement}
            style={{ left: pos?.x ?? -9999, top: pos?.y ?? -9999, opacity: pos ? undefined : 0 }}
          >
            {label}
          </div>,
          document.body
        )}
    </>
  )
}
