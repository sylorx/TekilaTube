import type { ReactNode } from 'react'
import { Inbox } from 'lucide-react'
import styles from './States.module.css'
import Illustration, { type ArtName } from './Illustration'

export interface EmptyStateProps {
  icon?: ReactNode
  /** brand illustration shown instead of the icon */
  art?: ArtName
  title: ReactNode
  description?: ReactNode
  action?: ReactNode
  compact?: boolean
  className?: string
}

export function EmptyState({ icon, art, title, description, action, compact, className }: EmptyStateProps): ReactNode {
  return (
    <div className={`${styles.state} ${compact ? styles.stateCompact : ''} ${className ?? ''}`}>
      {art ? (
        <Illustration name={art} compact={compact} />
      ) : (
        <div className={styles.stateIcon}>{icon ?? <Inbox size={28} />}</div>
      )}
      <h3 className={styles.stateTitle}>{title}</h3>
      {description && <p className={styles.stateText}>{description}</p>}
      {action && <div className={styles.stateAction}>{action}</div>}
    </div>
  )
}

export default EmptyState
