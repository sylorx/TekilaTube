import { Component, type ErrorInfo, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft, House, RefreshCw, TriangleExclamationPoint } from 'lucide-react'
import { useSettings } from '../store/settings'
import { useT } from '../i18n'
import { startRoute } from './startPage'
import styles from './RouteStates.module.css'

// ---------------------------------------------------------------------------
// Suspense fallback: page-shaped skeleton (header + card grid)
// ---------------------------------------------------------------------------

export function RouteSkeleton() {
  const t = useT()
  return (
    <div className={styles.skeleton} role="status" aria-live="polite">
      <span className="sr-only">{t('shell.loading')}</span>
      <div className={styles.skHeader}>
        <div className={`skeleton ${styles.skIcon}`} />
        <div className={styles.skHeaderText}>
          <div className={`skeleton ${styles.skTitle}`} />
          <div className={`skeleton ${styles.skSubtitle}`} />
        </div>
      </div>
      <div className={styles.skGrid}>
        {Array.from({ length: 12 }, (_, i) => (
          <div key={i} className={styles.skCard} style={{ animationDelay: `${i * 30}ms` }}>
            <div className={`skeleton ${styles.skThumb}`} />
            <div className={styles.skMeta}>
              <div className={`skeleton ${styles.skAvatar}`} />
              <div className={styles.skLines}>
                <div className={`skeleton ${styles.skLine}`} />
                <div className={`skeleton ${styles.skLineShort}`} />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// 404
// ---------------------------------------------------------------------------

export function NotFound() {
  const t = useT()
  const navigate = useNavigate()
  const settings = useSettings()
  return (
    <div className={styles.center}>
      <div className={styles.code} aria-hidden>
        404
      </div>
      <h1 className={styles.title}>{t('shell.notFoundTitle')}</h1>
      <p className={styles.text}>{t('shell.notFoundText')}</p>
      <div className={styles.actions}>
        <button type="button" className={styles.secondary} onClick={() => navigate(-1)}>
          <ArrowLeft size={16} aria-hidden />
          {t('shell.goBack')}
        </button>
        <Link to={startRoute(settings)} className={styles.primary}>
          <House size={16} aria-hidden />
          {t('shell.goHome')}
        </Link>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Error boundary around each routed page
// ---------------------------------------------------------------------------

function RouteErrorView({ error, onRetry }: { error: Error; onRetry(): void }) {
  const t = useT()
  const isChunkError = /dynamically imported module|Failed to fetch|Importing a module script failed|error loading/i.test(error.message)
  return (
    <div className={styles.center} role="alert">
      <div className={styles.errorIcon} aria-hidden>
        <TriangleExclamationPoint size={30} />
      </div>
      <h1 className={styles.title}>{t('shell.pageError')}</h1>
      <p className={styles.text}>{t('shell.pageErrorHint')}</p>
      <div className={styles.actions}>
        <button type="button" className={styles.secondary} onClick={() => window.location.reload()}>
          <RefreshCw size={16} aria-hidden />
          {t('shell.reload')}
        </button>
        {!isChunkError && (
          <button type="button" className={styles.primary} onClick={onRetry}>
            <RefreshCw size={16} aria-hidden />
            {t('shell.retry')}
          </button>
        )}
      </div>
      <details className={styles.details}>
        <summary>{t('shell.errorDetails')}</summary>
        <pre>{error.stack || error.message}</pre>
      </details>
    </div>
  )
}

interface BoundaryState {
  error: Error | null
}

export class RouteErrorBoundary extends Component<{ children: ReactNode }, BoundaryState> {
  state: BoundaryState = { error: null }

  static getDerivedStateFromError(error: unknown): BoundaryState {
    return { error: error instanceof Error ? error : new Error(String(error)) }
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error('[TekilaTube] page crashed', error, info.componentStack)
  }

  render(): ReactNode {
    if (this.state.error) return <RouteErrorView error={this.state.error} onRetry={() => this.setState({ error: null })} />
    return this.props.children
  }
}
