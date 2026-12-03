import { useCallback, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import styles from './Tabs.module.css'

export interface TabDef<T extends string> {
  value: T
  label: string
  icon?: ReactNode
  /** small count / badge after the label */
  badge?: ReactNode
  disabled?: boolean
}

export interface TabsProps<T extends string> {
  value: T
  tabs: Array<TabDef<T>>
  onChange(v: T): void
  variant?: 'underline' | 'pill'
  size?: 'sm' | 'md'
  className?: string
  ariaLabel?: string
}

/** Tab bar with an animated indicator (underline or pill). Arrow keys move between tabs. */
export default function Tabs<T extends string>({ value, tabs, onChange, variant = 'underline', size = 'md', className, ariaLabel }: TabsProps<T>): ReactNode {
  const listRef = useRef<HTMLDivElement>(null)
  const [indicator, setIndicator] = useState<{ left: number; width: number; ready: boolean }>({ left: 0, width: 0, ready: false })

  const measure = useCallback(() => {
    const list = listRef.current
    if (!list) return
    const el = list.querySelector<HTMLElement>('[aria-selected="true"]')
    if (!el) {
      setIndicator((s) => ({ ...s, width: 0 }))
      return
    }
    setIndicator((s) => {
      const left = el.offsetLeft
      const width = el.offsetWidth
      if (s.left === left && s.width === width && s.ready) return s
      return { left, width, ready: true }
    })
  }, [])

  useLayoutEffect(() => {
    measure()
  }, [value, tabs, measure])

  useLayoutEffect(() => {
    const list = listRef.current
    if (!list || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => measure())
    ro.observe(list)
    for (const child of Array.from(list.children)) ro.observe(child)
    return () => ro.disconnect()
  }, [tabs, measure])

  // keep the selected tab in view on narrow screens
  useLayoutEffect(() => {
    const list = listRef.current
    const el = list?.querySelector<HTMLElement>('[aria-selected="true"]')
    if (!list || !el || list.scrollWidth <= list.clientWidth) return
    const left = el.offsetLeft
    const right = left + el.offsetWidth
    if (left < list.scrollLeft) list.scrollLeft = Math.max(0, left - 16)
    else if (right > list.scrollLeft + list.clientWidth) list.scrollLeft = right - list.clientWidth + 16
  }, [value])

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    const enabled = tabs.filter((t) => !t.disabled)
    const idx = enabled.findIndex((t) => t.value === value)
    let next: TabDef<T> | undefined
    if (e.key === 'ArrowRight') next = enabled[(idx + 1) % enabled.length]
    else if (e.key === 'ArrowLeft') next = enabled[(idx - 1 + enabled.length) % enabled.length]
    else if (e.key === 'Home') next = enabled[0]
    else if (e.key === 'End') next = enabled[enabled.length - 1]
    if (!next) return
    e.preventDefault()
    onChange(next.value)
    requestAnimationFrame(() => {
      listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus()
    })
  }

  return (
    <div className={`${styles.wrap} ${styles[variant]} ${styles[size]} ${className ?? ''}`}>
      <div ref={listRef} className={styles.list} role="tablist" aria-label={ariaLabel} onKeyDown={onKeyDown}>
        {tabs.map((t) => {
          const selected = t.value === value
          return (
            <button
              key={t.value}
              type="button"
              role="tab"
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              disabled={t.disabled}
              className={`${styles.tab} ${selected ? styles.selected : ''}`}
              onClick={() => onChange(t.value)}
            >
              {t.icon && <span className={styles.icon}>{t.icon}</span>}
              <span className={styles.label}>{t.label}</span>
              {t.badge !== undefined && t.badge !== null && t.badge !== false && <span className={styles.badge}>{t.badge}</span>}
            </button>
          )
        })}
        <span
          className={styles.indicator}
          aria-hidden="true"
          style={{
            transform: `translateX(${indicator.left}px)`,
            width: indicator.width,
            opacity: indicator.width ? 1 : 0,
            transition: indicator.ready ? undefined : 'none'
          }}
        />
      </div>
    </div>
  )
}
