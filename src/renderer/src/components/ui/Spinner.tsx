import type { ReactNode } from 'react'
import { useT } from '../../i18n'
import styles from './Spinner.module.css'

export interface SpinnerProps {
  size?: number
  className?: string
  /** accessible label; defaults to "Yükleniyor" */
  label?: string
}

export default function Spinner({ size = 20, className, label }: SpinnerProps): ReactNode {
  const t = useT()
  const stroke = Math.max(2, Math.round(size / 9))
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  return (
    <span className={`${styles.spinner} ${className ?? ''}`} role="status" aria-label={label ?? t('common.loading')} style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle className={styles.track} cx={size / 2} cy={size / 2} r={r} strokeWidth={stroke} fill="none" />
        <circle
          className={styles.arc}
          cx={size / 2}
          cy={size / 2}
          r={r}
          strokeWidth={stroke}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={`${c * 0.28} ${c}`}
        />
      </svg>
    </span>
  )
}
