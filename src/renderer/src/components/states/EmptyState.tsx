import type { ReactNode } from 'react'
import { Inbox } from 'lucide-react'
import styles from './States.module.css'

export interface EmptyStateProps {
  icon?: ReactNode
  title: ReactNode
  description?: ReactNode
  action?: ReactNode
  compact?: boolean
  className?: string
}

export function EmptyState({ icon, title, description, action, compact, className }: EmptyStateProps): ReactNode {
  return (
    <div className={`${styles.state} ${compact ? styles.stateCompact : ''} ${className ?? ''}`}>
      <div className={styles.stateIcon}>{icon ?? <Inbox size={28} />}</div>
      <h3 className={styles.stateTitle}>{title}</h3>
      {description && <p className={styles.stateText}>{description}</p>}
      {action && <div className={styles.stateAction}>{action}</div>}
    </div>
  )
}

export default EmptyState
