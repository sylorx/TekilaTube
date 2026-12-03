import { RefreshCw } from 'lucide-react'
import { useT } from '../i18n'
import Logo from './Logo'
import splashVideo from '../assets/splash.mp4'
import logoUrl from '../assets/logo.png'
import styles from './Splash.module.css'

interface SplashProps {
  error?: string
  onRetry?(): void
}

/** Minimal branded boot screen shown while settings + library load. */
export default function Splash({ error, onRetry }: SplashProps) {
  const t = useT()
  return (
    <div className={`${styles.splash} ${error ? styles.hasError : ''}`} role={error ? 'alert' : 'status'} aria-live="polite">
      <div className={styles.drag} />
      <div className={styles.inner}>
        <div className={styles.logoWrap}>
          <span className={styles.glow} aria-hidden />
          {error || document.body.classList.contains('no-animations') ? (
            <Logo size={96} />
          ) : (
            <video
              className={styles.video}
              src={splashVideo}
              poster={logoUrl}
              autoPlay
              muted
              loop
              playsInline
              aria-hidden
            />
          )}
        </div>
        <div className={styles.name}>{t('shell.appName')}</div>
        {error ? (
          <div className={styles.error}>
            <strong>{t('shell.bootError')}</strong>
            <span className={styles.errorText}>{error}</span>
            {onRetry && (
              <button type="button" className={styles.retry} onClick={onRetry}>
                <RefreshCw size={16} aria-hidden />
                {t('shell.retry')}
              </button>
            )}
          </div>
        ) : (
          <>
            <div className={styles.tagline}>{t('shell.tagline')}</div>
            <div className={styles.bar} aria-hidden>
              <span className={styles.barFill} />
            </div>
            <span className="sr-only">{t('shell.loading')}</span>
          </>
        )}
      </div>
    </div>
  )
}
