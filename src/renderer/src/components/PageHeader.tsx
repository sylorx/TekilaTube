import type { ReactNode } from 'react'
import styles from './PageHeader.module.css'

export interface PageHeaderProps {
  title: ReactNode
  subtitle?: ReactNode
  icon?: ReactNode
  actions?: ReactNode
  /** content rendered below the title row (tabs, filters…) */
  children?: ReactNode
  className?: string
}

export default function PageHeader({ title, subtitle, icon, actions, children, className }: PageHeaderProps): ReactNode {
  return (
    <header className={`${styles.header} ${className ?? ''}`}>
      <div className={styles.row}>
        {icon && <div className={styles.icon}>{icon}</div>}
        <div className={styles.titles}>
          <h1 className={styles.title}>{title}</h1>
          {subtitle && <div className={styles.subtitle}>{subtitle}</div>}
        </div>
        {actions && <div className={styles.actions}>{actions}</div>}
      </div>
      {children && <div className={styles.extra}>{children}</div>}
    </header>
  )
}
