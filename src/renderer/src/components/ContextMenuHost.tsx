import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Check } from 'lucide-react'
import { closeContextMenu, useUI, type MenuItem } from '../store/ui'
import styles from './ContextMenuHost.module.css'

const MARGIN = 8

/** Global context menu, positioned inside the viewport and keyboard navigable. Mounted once by the shell. */
export default function ContextMenuHost(): ReactNode {
  const menu = useUI((s) => s.contextMenu)
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number; origin: string } | null>(null)
  const [active, setActive] = useState(-1)
  const restoreFocus = useRef<HTMLElement | null>(null)

  const items = menu?.items ?? []
  const actionable = items.map((it, i) => ({ it, i })).filter(({ it }) => it.label && !it.disabled)

  useLayoutEffect(() => {
    if (!menu || !ref.current) {
      setPos(null)
      return
    }
    const r = ref.current.getBoundingClientRect()
    const vw = window.innerWidth
    const vh = window.innerHeight
    let left = menu.x
    let top = menu.y
    let ox = 'left'
    let oy = 'top'
    if (left + r.width > vw - MARGIN) {
      left = Math.max(MARGIN, menu.x - r.width)
      ox = 'right'
    }
    if (top + r.height > vh - MARGIN) {
      top = Math.max(MARGIN, Math.min(menu.y - r.height, vh - r.height - MARGIN))
      oy = 'bottom'
    }
    setPos({ left, top, origin: `${oy} ${ox}` })
  }, [menu])

  useEffect(() => {
    if (!menu) return
    restoreFocus.current = document.activeElement as HTMLElement | null
    setActive(-1)
    const raf = requestAnimationFrame(() => ref.current?.focus({ preventScroll: true }))
    const onDown = (e: MouseEvent): void => {
      if (ref.current && e.target instanceof Node && ref.current.contains(e.target)) return
      closeContextMenu()
    }
    const onClose = (): void => closeContextMenu()
    const onScroll = (e: Event): void => {
      if (ref.current && e.target instanceof Node && ref.current.contains(e.target)) return
      closeContextMenu()
    }
    document.addEventListener('mousedown', onDown, true)
    document.addEventListener('contextmenu', onDown, true)
    window.addEventListener('resize', onClose)
    window.addEventListener('blur', onClose)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('hashchange', onClose)
    return () => {
      cancelAnimationFrame(raf)
      document.removeEventListener('mousedown', onDown, true)
      document.removeEventListener('contextmenu', onDown, true)
      window.removeEventListener('resize', onClose)
      window.removeEventListener('blur', onClose)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('hashchange', onClose)
    }
  }, [menu])

  // restore focus when the menu closes
  useEffect(() => {
    if (menu) return
    const el = restoreFocus.current
    restoreFocus.current = null
    if (el && document.contains(el) && document.activeElement === document.body) el.focus({ preventScroll: true })
  }, [menu])

  useEffect(() => {
    if (active < 0) return
    ref.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.focus({ preventScroll: true })
  }, [active])

  if (!menu) return null

  const run = (item: MenuItem): void => {
    if (item.disabled) return
    closeContextMenu()
    // let the menu unmount before running (actions may open dialogs)
    setTimeout(() => item.onClick?.(), 0)
  }

  const move = (dir: 1 | -1): void => {
    if (actionable.length === 0) return
    const pos = actionable.findIndex((a) => a.i === active)
    const next = pos < 0 ? (dir === 1 ? 0 : actionable.length - 1) : (pos + dir + actionable.length) % actionable.length
    setActive(actionable[next].i)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault()
        move(1)
        break
      case 'ArrowUp':
        e.preventDefault()
        move(-1)
        break
      case 'Home':
        e.preventDefault()
        if (actionable[0]) setActive(actionable[0].i)
        break
      case 'End':
        e.preventDefault()
        if (actionable.length) setActive(actionable[actionable.length - 1].i)
        break
      case 'Enter':
      case ' ': {
        e.preventDefault()
        const item = items[active]
        if (item) run(item)
        break
      }
      case 'Escape':
      case 'Tab':
        e.preventDefault()
        e.stopPropagation()
        closeContextMenu()
        break
      default: {
        if (e.key.length === 1) {
          const ch = e.key.toLocaleLowerCase('tr-TR')
          const start = actionable.findIndex((a) => a.i === active)
          for (let n = 1; n <= actionable.length; n++) {
            const cand = actionable[(start + n) % actionable.length]
            if (cand.it.label.toLocaleLowerCase('tr-TR').startsWith(ch)) {
              setActive(cand.i)
              break
            }
          }
        }
      }
    }
  }

  return createPortal(
    <div
      key={menu.key}
      ref={ref}
      role="menu"
      tabIndex={-1}
      className={styles.menu}
      style={{ left: pos?.left ?? menu.x, top: pos?.top ?? menu.y, transformOrigin: pos?.origin, visibility: pos ? 'visible' : 'hidden' }}
      onKeyDown={onKeyDown}
      onContextMenu={(e) => e.preventDefault()}
    >
      {items.map((item, i) => {
        const separatorOnly = item.divider && !item.label
        return (
          <div key={i} className={styles.group} role="none">
            {item.divider && i > 0 && <div className={styles.separator} role="separator" />}
            {!separatorOnly && (
              <button
                type="button"
                role="menuitem"
                data-index={i}
                tabIndex={-1}
                disabled={item.disabled}
                aria-disabled={item.disabled || undefined}
                className={[styles.item, item.danger ? styles.danger : '', i === active ? styles.active : ''].filter(Boolean).join(' ')}
                onMouseEnter={() => !item.disabled && setActive(i)}
                onMouseLeave={() => setActive(-1)}
                onClick={() => run(item)}
              >
                <span className={styles.icon}>{item.icon ?? (item.checked ? <Check size={16} /> : null)}</span>
                <span className={styles.label}>{item.label}</span>
                {item.hint && <span className={styles.hint}>{item.hint}</span>}
                {item.checked && item.icon && <Check size={14} className={styles.check} />}
              </button>
            )}
          </div>
        )
      })}
    </div>,
    document.body
  )
}
