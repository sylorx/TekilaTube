import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react'
import Tooltip from './Tooltip'
import styles from './IconButton.module.css'

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  /** tooltip + aria-label */
  label: string
  icon: ReactNode
  active?: boolean
  size?: 'xs' | 'sm' | 'md' | 'lg'
  variant?: 'ghost' | 'solid' | 'overlay'
  tooltip?: boolean
  tooltipPlacement?: 'top' | 'bottom' | 'left' | 'right'
  /** optional badge (e.g. a count) */
  badge?: ReactNode
  ref?: Ref<HTMLButtonElement>
}

export default function IconButton({
  label,
  icon,
  active,
  size = 'md',
  variant = 'ghost',
  tooltip = true,
  tooltipPlacement = 'top',
  badge,
  className,
  type = 'button',
  ref,
  ...rest
}: IconButtonProps): ReactNode {
  const btn = (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      aria-pressed={active === undefined ? undefined : active}
      className={[styles.btn, styles[size], styles[variant], active ? styles.active : '', className ?? ''].filter(Boolean).join(' ')}
      {...rest}
    >
      {icon}
      {badge !== undefined && badge !== null && badge !== false && <span className={styles.badge}>{badge}</span>}
    </button>
  )
  if (!tooltip) return btn
  return (
    <Tooltip label={label} placement={tooltipPlacement}>
      {btn}
    </Tooltip>
  )
}
