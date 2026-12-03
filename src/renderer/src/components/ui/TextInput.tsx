import type { InputHTMLAttributes, ReactNode, Ref } from 'react'
import { X } from 'lucide-react'
import { useT } from '../../i18n'
import styles from './TextInput.module.css'

export interface TextInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> {
  icon?: ReactNode
  /** shows a clear (×) button when the input has a value */
  onClear?(): void
  /** element rendered at the right edge (e.g. a button or unit) */
  suffix?: ReactNode
  size?: 'sm' | 'md' | 'lg'
  invalid?: boolean
  wrapperClassName?: string
  ref?: Ref<HTMLInputElement>
}

export default function TextInput({
  icon,
  onClear,
  suffix,
  size = 'md',
  invalid,
  className,
  wrapperClassName,
  ref,
  value,
  disabled,
  type = 'text',
  ...rest
}: TextInputProps): ReactNode {
  const t = useT()
  const hasValue = value !== undefined && value !== null && String(value).length > 0
  return (
    <div
      className={[styles.wrap, styles[size], invalid ? styles.invalid : '', disabled ? styles.disabled : '', wrapperClassName ?? ''].filter(Boolean).join(' ')}
    >
      {icon && <span className={styles.icon}>{icon}</span>}
      <input
        ref={ref}
        type={type}
        className={`${styles.input} ${className ?? ''}`}
        value={value}
        disabled={disabled}
        aria-invalid={invalid || undefined}
        spellCheck={false}
        {...rest}
      />
      {onClear && hasValue && !disabled && (
        <button type="button" className={styles.clear} onClick={onClear} aria-label={t('common.clear')} tabIndex={-1}>
          <X size={14} />
        </button>
      )}
      {suffix && <span className={styles.suffix}>{suffix}</span>}
    </div>
  )
}
