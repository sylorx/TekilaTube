import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react'
import Spinner from './Spinner'
import styles from './Button.module.css'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'soft'
export type ButtonSize = 'sm' | 'md' | 'lg'

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
  icon?: ReactNode
  iconRight?: ReactNode
  loading?: boolean
  fullWidth?: boolean
  ref?: Ref<HTMLButtonElement>
}

export default function Button({
  variant = 'secondary',
  size = 'md',
  icon,
  iconRight,
  loading,
  fullWidth,
  className,
  children,
  disabled,
  type = 'button',
  ref,
  ...rest
}: ButtonProps): ReactNode {
  const cls = [styles.button, styles[variant], styles[size], fullWidth ? styles.full : '', !children ? styles.iconOnly : '', className ?? '']
    .filter(Boolean)
    .join(' ')
  return (
    <button ref={ref} type={type} className={cls} disabled={disabled || loading} aria-busy={loading || undefined} {...rest}>
      {loading ? <Spinner size={size === 'lg' ? 18 : 15} className={styles.spinner} /> : icon ? <span className={styles.icon}>{icon}</span> : null}
      {children !== undefined && children !== null && children !== false && <span className={styles.label}>{children}</span>}
      {iconRight && <span className={styles.icon}>{iconRight}</span>}
    </button>
  )
}
