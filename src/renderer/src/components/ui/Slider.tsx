import { useState, type CSSProperties, type ReactNode } from 'react'
import styles from './Slider.module.css'

export interface SliderProps {
  value: number
  min: number
  max: number
  step?: number
  onChange(v: number): void
  format?(v: number): string
  disabled?: boolean
  ariaLabel?: string
  /** show the formatted value next to the track */
  showValue?: boolean
  className?: string
  /** fires once when the user releases the thumb */
  onCommit?(v: number): void
}

/** Styled range input with a filled track and a floating value bubble while dragging / hovering. */
export default function Slider({
  value,
  min,
  max,
  step = 1,
  onChange,
  format,
  disabled,
  ariaLabel,
  showValue = true,
  className,
  onCommit
}: SliderProps): ReactNode {
  const [active, setActive] = useState(false)
  const span = max - min || 1
  const clamped = Math.min(max, Math.max(min, Number.isFinite(value) ? value : min))
  const pct = ((clamped - min) / span) * 100
  const label = format ? format(clamped) : String(Math.round(clamped * 100) / 100)

  return (
    <div className={`${styles.wrap} ${disabled ? styles.disabled : ''} ${className ?? ''}`}>
      <div className={styles.trackWrap} style={{ '--pct': `${pct}%`, '--frac': pct / 100 } as CSSProperties}>
        <input
          type="range"
          className={styles.range}
          min={min}
          max={max}
          step={step}
          value={clamped}
          disabled={disabled}
          aria-label={ariaLabel}
          aria-valuetext={label}
          onChange={(e) => onChange(Number(e.target.value))}
          onPointerDown={() => setActive(true)}
          onPointerUp={(e) => {
            setActive(false)
            onCommit?.(Number((e.target as HTMLInputElement).value))
          }}
          onKeyUp={(e) => onCommit?.(Number((e.target as HTMLInputElement).value))}
          onBlur={() => setActive(false)}
        />
        <span className={`${styles.bubble} ${active ? styles.bubbleOn : ''}`} aria-hidden="true">
          {label}
        </span>
      </div>
      {showValue && <span className={styles.value}>{label}</span>}
    </div>
  )
}
