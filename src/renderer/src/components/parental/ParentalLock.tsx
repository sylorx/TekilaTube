import { useEffect, useState, type ReactNode } from 'react'
import { LockKeyhole } from 'lucide-react'
import { useT } from '../../i18n'
import { askPin, useParental } from '../../lib/parental'
import { useSettings } from '../../store/settings'
import Button from '../ui/Button'
import styles from './Parental.module.css'

/** Renders children only when parental controls don't lock them (or after the PIN). */
export function SettingsGate({ children }: { children: ReactNode }): ReactNode {
  const t = useT()
  const s = useSettings()
  const until = useParental((p) => p.unlockedUntil)
  const [, force] = useState(0)
  const locked = s.parentalEnabled && !!s.parentalPinHash && s.parentalLockSettings && until <= Date.now()

  // re-lock when the unlock window expires
  useEffect(() => {
    if (until <= Date.now()) return
    const id = setTimeout(() => force((n) => n + 1), until - Date.now() + 50)
    return () => clearTimeout(id)
  }, [until])

  if (!locked) return children
  return (
    <div className={styles.lockPage}>
      <div className={styles.lockCard}>
        <span className={styles.lockIcon}>
          <LockKeyhole size={30} />
        </span>
        <h1>{t('x.parental.lockedTitle')}</h1>
        <p>{t('x.parental.lockedText')}</p>
        <Button variant="primary" onClick={() => void askPin(t)}>
          {t('x.parental.unlock')}
        </Button>
      </div>
    </div>
  )
}
