import type { ReactNode } from 'react'
import { X } from 'lucide-react'
import { useT } from '../../i18n'
import styles from './Chip.module.css'

export interface ChipProps {
  active?: boolean
  onClick?(): void
  children: ReactNode
  icon?: ReactNode
  /** renders a small × button */
  onRemove?(): void
  disabled?: boolean
  size?: 'sm' | 'md'
  className?: string
  title?: string
}

export default function Chip({ active, onClick, children, icon, onRemove, disabled, size = 'md', className, title }: ChipProps): ReactNode {
  const t = useT()
  const cls = [styles.chip, styles[size], active ? styles.active : '', onClick ? styles.clickable : '', className ?? ''].filter(Boolean).join(' ')
  const content = (
    <>
      {icon && <span className={styles.icon}>{icon}</span>}
      <span className={styles.label}>{children}</span>
    </>
  )
  if (!onRemove) {
    if (onClick) {
      return (
        <button type="button" className={cls} onClick={onClick} disabled={disabled} aria-pressed={active ?? undefined} title={title}>
          {content}
        </button>
      )
    }
    return (
      <span className={cls} title={title}>
        {content}
      </span>
    )
  }
  return (
    <span className={`${cls} ${styles.removable}`} title={title}>
      {onClick ? (
        <button type="button" className={styles.inner} onClick={onClick} disabled={disabled} aria-pressed={active ?? undefined}>
          {content}
        </button>
      ) : (
        <span className={styles.inner}>{content}</span>
      )}
      <button type="button" className={styles.remove} onClick={onRemove} disabled={disabled} aria-label={t('common.remove')}>
        <X size={12} />
      </button>
    </span>
  )
}
