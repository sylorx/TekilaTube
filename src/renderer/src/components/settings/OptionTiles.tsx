import { useRef, type KeyboardEvent, type ReactNode } from 'react'
import { Check } from 'lucide-react'
import styles from './OptionTiles.module.css'

export interface TileOption<T extends string> {
  value: T
  label: string
  description?: string
  /** visual preview rendered at the top of the tile */
  preview?: ReactNode
  icon?: ReactNode
  disabled?: boolean
}

export interface OptionTilesProps<T extends string> {
  value: T
  options: Array<TileOption<T>>
  onChange(v: T): void
  ariaLabel?: string
  /** minimum tile width in px */
  minWidth?: number
  /** compact tiles: icon + label side by side */
  compact?: boolean
  disabled?: boolean
}

/** Radio group rendered as visual tiles (arrow keys move the selection). */
export default function OptionTiles<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  minWidth = 150,
  compact,
  disabled
}: OptionTilesProps<T>): ReactNode {
  const refs = useRef<Array<HTMLButtonElement | null>>([])

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    const enabled = options.filter((o) => !o.disabled)
    const idx = enabled.findIndex((o) => o.value === value)
    let next: TileOption<T> | undefined
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = enabled[(idx + 1) % enabled.length]
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = enabled[(idx - 1 + enabled.length) % enabled.length]
    else if (e.key === 'Home') next = enabled[0]
    else if (e.key === 'End') next = enabled[enabled.length - 1]
    if (!next) return
    e.preventDefault()
    onChange(next.value)
    const i = options.indexOf(next)
    requestAnimationFrame(() => refs.current[i]?.focus())
  }

  const hasSelection = options.some((o) => o.value === value)

  return (
    <div
      className={`${styles.grid} ${compact ? styles.compact : ''}`}
      style={{ gridTemplateColumns: `repeat(auto-fill, minmax(min(${minWidth}px, 100%), 1fr))` }}
      role="radiogroup"
      aria-label={ariaLabel}
      onKeyDown={onKeyDown}
    >
      {options.map((o, i) => {
        const selected = o.value === value
        return (
          <button
            key={o.value}
            ref={(el) => {
              refs.current[i] = el
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected || (!hasSelection && i === 0) ? 0 : -1}
            disabled={disabled || o.disabled}
            className={`${styles.tile} ${selected ? styles.selected : ''}`}
            onClick={() => onChange(o.value)}
          >
            {o.preview && <span className={styles.preview}>{o.preview}</span>}
            <span className={styles.body}>
              {o.icon && <span className={styles.icon}>{o.icon}</span>}
              <span className={styles.texts}>
                <span className={styles.label}>{o.label}</span>
                {o.description && <span className={styles.desc}>{o.description}</span>}
              </span>
            </span>
            <span className={styles.check} aria-hidden="true">
              <Check size={12} strokeWidth={3} />
            </span>
          </button>
        )
      })}
    </div>
  )
}
