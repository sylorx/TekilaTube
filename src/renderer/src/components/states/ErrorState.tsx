import type { ReactNode } from 'react'
import { RefreshCw, TriangleAlert, WifiOff } from 'lucide-react'
import { useT } from '../../i18n'
import Button from '../ui/Button'
import styles from './States.module.css'

export interface ErrorStateProps {
  message?: string
  onRetry?(): void
  title?: string
  /** smaller inline variant (e.g. below a list) */
  compact?: boolean
  className?: string
}

const NETWORK_RE = /(ENOTFOUND|ECONNRE|ETIMEDOUT|ERR_INTERNET|ERR_NETWORK|ERR_CONNECTION|ERR_NAME_NOT_RESOLVED|network|fetch failed|timed? ?out)/i

export function ErrorState({ message, onRetry, title, compact, className }: ErrorStateProps): ReactNode {
  const t = useT()
  const network = !!message && NETWORK_RE.test(message)
  const Icon = network ? WifiOff : TriangleAlert
  if (compact) {
    return (
      <div className={`${styles.errorInline} ${className ?? ''}`} role="alert">
        <Icon size={18} className={styles.errorInlineIcon} />
        <span className={styles.errorInlineText}>{message || t('states.errorGeneric')}</span>
        {onRetry && (
          <Button size="sm" variant="ghost" icon={<RefreshCw size={14} />} onClick={onRetry}>
            {t('common.retry')}
          </Button>
        )}
      </div>
    )
  }
  return (
    <div className={`${styles.state} ${className ?? ''}`} role="alert">
      <div className={`${styles.stateIcon} ${styles.stateIconError}`}>
        <Icon size={28} />
      </div>
      <h3 className={styles.stateTitle}>{title ?? (network ? t('states.networkTitle') : t('states.errorTitle'))}</h3>
      <p className={styles.stateText}>{network ? t('states.networkHint') : t('states.errorHint')}</p>
      {message && (
        <details className={styles.details}>
          <summary>{t('states.errorDetails')}</summary>
          <code className={styles.code}>{message}</code>
        </details>
      )}
      {onRetry && (
        <Button variant="primary" icon={<RefreshCw size={16} />} onClick={onRetry} className={styles.stateAction}>
          {t('common.retry')}
        </Button>
      )}
    </div>
  )
}

export default ErrorState
