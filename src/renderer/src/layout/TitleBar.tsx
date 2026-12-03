import { useEffect, useState } from 'react'
import { Minus, X } from 'lucide-react'
import { api } from '../lib/api'
import { useT } from '../i18n'
import Logo from './Logo'
import styles from './TitleBar.module.css'

const IS_MAC = /Mac/i.test(navigator.userAgent)

function MaximizeIcon({ maximized }: { maximized: boolean }) {
  // Windows-style glyphs (single / overlapping squares)
  return maximized ? (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
      <path d="M2.5 2.5V1.2c0-.4.3-.7.7-.7h5.6c.4 0 .7.3.7.7v5.6c0 .4-.3.7-.7.7H7.5" fill="none" stroke="currentColor" strokeWidth="1" />
      <rect x="0.5" y="2.5" width="7" height="7" rx="0.7" fill="none" stroke="currentColor" strokeWidth="1" />
    </svg>
  ) : (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
      <rect x="0.5" y="0.5" width="9" height="9" rx="0.8" fill="none" stroke="currentColor" strokeWidth="1" />
    </svg>
  )
}

/** Custom, draggable title bar (frameless window). Rendered only when titleBarStyle === 'custom'. */
export default function TitleBar() {
  const t = useT()
  const [maximized, setMaximized] = useState(false)
  const [focused, setFocused] = useState(() => document.hasFocus())

  useEffect(() => {
    let alive = true
    api.app
      .isMaximized()
      .then((v) => alive && setMaximized(v))
      .catch(() => undefined)
    const off = api.on('window:maximized', (v) => setMaximized(!!v))
    const onFocus = (): void => setFocused(true)
    const onBlur = (): void => setFocused(false)
    window.addEventListener('focus', onFocus)
    window.addEventListener('blur', onBlur)
    return () => {
      alive = false
      off()
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('blur', onBlur)
    }
  }, [])

  const toggleMax = (): void => {
    api.app
      .toggleMaximize()
      .then((v) => setMaximized(v))
      .catch(() => undefined)
  }

  return (
    <header className={`${styles.bar} ${focused ? '' : styles.blurred} ${IS_MAC ? styles.mac : ''}`}>
      <div className={styles.brand}>
        <Logo size={16} />
        <span className={styles.name}>{t('shell.appName')}</span>
      </div>
      <div className={styles.drag} onDoubleClick={IS_MAC ? toggleMax : undefined} />
      {!IS_MAC && (
        <div className={styles.controls}>
          <button type="button" className={styles.ctrl} onClick={() => void api.app.minimize()} aria-label={t('shell.minimize')} title={t('shell.minimize')}>
            <Minus size={15} strokeWidth={1.5} aria-hidden />
          </button>
          <button
            type="button"
            className={styles.ctrl}
            onClick={toggleMax}
            aria-label={maximized ? t('shell.restore') : t('shell.maximize')}
            title={maximized ? t('shell.restore') : t('shell.maximize')}
          >
            <MaximizeIcon maximized={maximized} />
          </button>
          <button type="button" className={`${styles.ctrl} ${styles.close}`} onClick={() => void api.app.close()} aria-label={t('shell.close')} title={t('shell.close')}>
            <X size={16} strokeWidth={1.5} aria-hidden />
          </button>
        </div>
      )}
    </header>
  )
}
