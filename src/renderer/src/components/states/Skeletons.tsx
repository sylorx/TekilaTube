import type { ReactNode } from 'react'
import { useGridStyle } from '../../lib/grid'
import { useT } from '../../i18n'
import styles from './States.module.css'

export interface GridSkeletonProps {
  count?: number
  /** 'video' (16:9), 'channel' (round avatar) or 'playlist' */
  variant?: 'video' | 'channel' | 'playlist'
  className?: string
}

export function CardSkeleton({ variant = 'video' }: { variant?: 'video' | 'channel' | 'playlist' }): ReactNode {
  if (variant === 'channel') {
    return (
      <div className={`${styles.skCard} ${styles.skChannel}`}>
        <div className={`${styles.shimmer} ${styles.skAvatarLg}`} />
        <div className={`${styles.shimmer} ${styles.skLine}`} style={{ width: '60%' }} />
        <div className={`${styles.shimmer} ${styles.skLine} ${styles.skLineSm}`} style={{ width: '40%' }} />
        <div className={`${styles.shimmer} ${styles.skPill}`} />
      </div>
    )
  }
  return (
    <div className={styles.skCard}>
      <div className={`${styles.shimmer} ${styles.skThumb}`} />
      <div className={styles.skMeta}>
        {variant === 'video' && <div className={`${styles.shimmer} ${styles.skAvatar}`} />}
        <div className={styles.skLines}>
          <div className={`${styles.shimmer} ${styles.skLine}`} style={{ width: '92%' }} />
          <div className={`${styles.shimmer} ${styles.skLine}`} style={{ width: '64%' }} />
          <div className={`${styles.shimmer} ${styles.skLine} ${styles.skLineSm}`} style={{ width: '42%' }} />
        </div>
      </div>
    </div>
  )
}

/** Grid of card placeholders using the same column template as FeedGrid. */
export function GridSkeleton({ count = 12, variant = 'video', className }: GridSkeletonProps): ReactNode {
  const t = useT()
  const grid = useGridStyle()
  return (
    <div className={`${styles.skGrid} ${className ?? ''}`} style={grid} aria-busy="true" aria-label={t('common.loading')}>
      {Array.from({ length: count }, (_, i) => (
        <CardSkeleton key={i} variant={variant} />
      ))}
    </div>
  )
}

/** Vertical list of row placeholders (list layout, history, related videos…). */
export function ListSkeleton({ count = 8, compact, className }: { count?: number; compact?: boolean; className?: string }): ReactNode {
  const t = useT()
  return (
    <div className={`${styles.skList} ${className ?? ''}`} aria-busy="true" aria-label={t('common.loading')}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className={`${styles.skRow} ${compact ? styles.skRowCompact : ''}`}>
          <div className={`${styles.shimmer} ${styles.skRowThumb}`} />
          <div className={styles.skLines}>
            <div className={`${styles.shimmer} ${styles.skLine}`} style={{ width: '80%' }} />
            {!compact && <div className={`${styles.shimmer} ${styles.skLine}`} style={{ width: '55%' }} />}
            <div className={`${styles.shimmer} ${styles.skLine} ${styles.skLineSm}`} style={{ width: '35%' }} />
            {!compact && <div className={`${styles.shimmer} ${styles.skLine} ${styles.skLineSm}`} style={{ width: '70%', marginTop: 8 }} />}
          </div>
        </div>
      ))}
    </div>
  )
}

/** Generic text block placeholder. */
export function TextSkeleton({ lines = 3 }: { lines?: number }): ReactNode {
  return (
    <div className={styles.skLines} aria-hidden="true">
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} className={`${styles.shimmer} ${styles.skLine}`} style={{ width: i === lines - 1 ? '55%' : `${90 - i * 6}%` }} />
      ))}
    </div>
  )
}

export default GridSkeleton
