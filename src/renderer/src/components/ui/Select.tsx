import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown } from 'lucide-react'
import styles from './Select.module.css'

export interface SelectOption<T extends string> {
  value: T
  label: string
  icon?: ReactNode
  description?: string
  disabled?: boolean
}

export interface SelectProps<T extends string> {
  value: T
  options: Array<SelectOption<T>>
  onChange(v: T): void
  disabled?: boolean
  placeholder?: string
  size?: 'sm' | 'md'
  className?: string
  ariaLabel?: string
  /** stretch to the container width */
  fullWidth?: boolean
  /** minimum popover width in px */
  minWidth?: number
  id?: string
}

interface PopPos {
  left: number
  top: number
  width: number
  maxHeight: number
  above: boolean
}

/** Custom styled, keyboard accessible dropdown (listbox pattern). */
export default function Select<T extends string>({
  value,
  options,
  onChange,
  disabled,
  placeholder,
  size = 'md',
  className,
  ariaLabel,
  fullWidth,
  minWidth = 180,
  id
}: SelectProps<T>): ReactNode {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const [pos, setPos] = useState<PopPos | null>(null)
  const btnRef = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const typeahead = useRef<{ text: string; time: number }>({ text: '', time: 0 })
  const uid = useId()
  const listId = `${uid}-list`

  const selectedIndex = options.findIndex((o) => o.value === value)
  const selected = selectedIndex >= 0 ? options[selectedIndex] : undefined

  const place = useCallback(() => {
    const btn = btnRef.current
    if (!btn) return
    const r = btn.getBoundingClientRect()
    const vh = window.innerHeight
    const vw = window.innerWidth
    const spaceBelow = vh - r.bottom - 12
    const spaceAbove = r.top - 12
    const desired = Math.min(320, options.length * 40 + 12)
    const above = spaceBelow < Math.min(desired, 200) && spaceAbove > spaceBelow
    const width = Math.max(r.width, minWidth)
    const left = Math.max(8, Math.min(r.left, vw - width - 8))
    setPos({
      left,
      top: above ? r.top - 6 : r.bottom + 6,
      width,
      maxHeight: Math.max(120, Math.min(320, above ? spaceAbove : spaceBelow)),
      above
    })
  }, [options.length, minWidth])

  const openList = useCallback(() => {
    if (disabled) return
    place()
    setActive(selectedIndex >= 0 ? selectedIndex : options.findIndex((o) => !o.disabled))
    setOpen(true)
  }, [disabled, place, selectedIndex, options])

  const close = useCallback((focusButton = true) => {
    setOpen(false)
    if (focusButton) btnRef.current?.focus()
  }, [])

  const choose = useCallback(
    (i: number) => {
      const opt = options[i]
      if (!opt || opt.disabled) return
      if (opt.value !== value) onChange(opt.value)
      close()
    },
    [options, value, onChange, close]
  )

  useLayoutEffect(() => {
    if (!open) return
    place()
  }, [open, place])

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent): void => {
      const target = e.target as Node
      if (btnRef.current?.contains(target) || listRef.current?.contains(target)) return
      close(false)
    }
    const onScroll = (e: Event): void => {
      if (listRef.current && e.target instanceof Node && listRef.current.contains(e.target)) return
      close(false)
    }
    const onResize = (): void => close(false)
    document.addEventListener('mousedown', onDown, true)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onResize)
    window.addEventListener('blur', onResize)
    return () => {
      document.removeEventListener('mousedown', onDown, true)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onResize)
      window.removeEventListener('blur', onResize)
    }
  }, [open, close])

  // keep the active option visible
  useEffect(() => {
    if (!open || active < 0) return
    const el = listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)
    el?.scrollIntoView({ block: 'nearest' })
  }, [open, active])

  const move = (dir: 1 | -1, from = active): void => {
    if (options.length === 0) return
    let i = from
    for (let n = 0; n < options.length; n++) {
      i = (i + dir + options.length) % options.length
      if (!options[i].disabled) {
        setActive(i)
        return
      }
    }
  }

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>): void => {
    if (disabled) return
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault()
        if (!open) openList()
        else move(1)
        break
      case 'ArrowUp':
        e.preventDefault()
        if (!open) openList()
        else move(-1)
        break
      case 'Home':
        if (open) {
          e.preventDefault()
          move(1, -1)
        }
        break
      case 'End':
        if (open) {
          e.preventDefault()
          move(-1, options.length)
        }
        break
      case 'Enter':
      case ' ':
        e.preventDefault()
        if (open) choose(active)
        else openList()
        break
      case 'Escape':
        if (open) {
          e.preventDefault()
          e.stopPropagation()
          close()
        }
        break
      case 'Tab':
        if (open) close(false)
        break
      default:
        if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
          const now = Date.now()
          const ta = typeahead.current
          ta.text = now - ta.time > 700 ? e.key.toLocaleLowerCase() : ta.text + e.key.toLocaleLowerCase()
          ta.time = now
          const idx = options.findIndex((o) => !o.disabled && o.label.toLocaleLowerCase().startsWith(ta.text))
          if (idx >= 0) {
            if (open) setActive(idx)
            else if (options[idx].value !== value) onChange(options[idx].value)
          }
        }
    }
  }

  return (
    <>
      <button
        ref={btnRef}
        id={id}
        type="button"
        className={[styles.trigger, styles[size], fullWidth ? styles.full : '', open ? styles.open : '', className ?? ''].filter(Boolean).join(' ')}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={ariaLabel}
        aria-activedescendant={open && active >= 0 ? `${uid}-opt-${active}` : undefined}
        disabled={disabled}
        onClick={() => (open ? close() : openList())}
        onKeyDown={onKeyDown}
      >
        {selected?.icon && <span className={styles.icon}>{selected.icon}</span>}
        <span className={`${styles.value} ${selected ? '' : styles.placeholder}`}>{selected?.label ?? placeholder ?? ''}</span>
        <ChevronDown className={styles.chevron} size={16} aria-hidden="true" />
      </button>
      {open &&
        pos &&
        createPortal(
          <div
            ref={listRef}
            id={listId}
            role="listbox"
            aria-label={ariaLabel}
            className={`${styles.popover} ${pos.above ? styles.above : ''}`}
            style={{
              left: pos.left,
              top: pos.above ? undefined : pos.top,
              bottom: pos.above ? window.innerHeight - pos.top : undefined,
              minWidth: pos.width,
              maxHeight: pos.maxHeight
            }}
            onMouseDown={(e) => e.preventDefault()}
          >
            {options.map((o, i) => (
              <div
                key={o.value}
                id={`${uid}-opt-${i}`}
                role="option"
                data-index={i}
                aria-selected={o.value === value}
                aria-disabled={o.disabled || undefined}
                className={[styles.option, i === active ? styles.active : '', o.value === value ? styles.selected : '', o.disabled ? styles.disabled : '']
                  .filter(Boolean)
                  .join(' ')}
                onMouseEnter={() => !o.disabled && setActive(i)}
                onClick={() => choose(i)}
              >
                {o.icon && <span className={styles.icon}>{o.icon}</span>}
                <span className={styles.optText}>
                  <span className={styles.optLabel}>{o.label}</span>
                  {o.description && <span className={styles.optDesc}>{o.description}</span>}
                </span>
                <Check className={styles.check} size={16} aria-hidden="true" />
              </div>
            ))}
          </div>,
          document.body
        )}
    </>
  )
}
