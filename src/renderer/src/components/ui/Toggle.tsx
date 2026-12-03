import { useId, type ReactNode } from 'react'
import styles from './Toggle.module.css'

export interface ToggleProps {
  checked: boolean
  onChange(v: boolean): void
  label?: ReactNode
  description?: ReactNode
  disabled?: boolean
  size?: 'sm' | 'md'
  className?: string
  /** accessible label when no visible label is rendered */
  ariaLabel?: string
}

/** Animated switch. With a label it renders a full-width settings row. */
export default function Toggle({ checked, onChange, label, description, disabled, size = 'md', className, ariaLabel }: ToggleProps): ReactNode {
  const id = useId()
  const descId = description ? `${id}-desc` : undefined
  const sw = (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label ? undefined : ariaLabel}
      aria-labelledby={label ? `${id}-label` : undefined}
      aria-describedby={descId}
      disabled={disabled}
      className={`${styles.switch} ${styles[size]} ${checked ? styles.on : ''}`}
      onClick={() => onChange(!checked)}
    >
      <span className={styles.thumb} />
    </button>
  )
  if (!label && !description) return <span className={className}>{sw}</span>
  return (
    <div
      className={`${styles.row} ${disabled ? styles.disabled : ''} ${className ?? ''}`}
      onClick={(e) => {
        if (disabled) return
        if ((e.target as HTMLElement).closest('button, a, input, select, textarea')) return
        onChange(!checked)
      }}
    >
      <div className={styles.text}>
        {label && (
          <span id={`${id}-label`} className={styles.label}>
            {label}
          </span>
        )}
        {description && (
          <span id={descId} className={styles.description}>
            {description}
          </span>
        )}
      </div>
      {sw}
    </div>
  )
}
