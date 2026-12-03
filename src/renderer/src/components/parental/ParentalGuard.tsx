import { useEffect, useState, type ReactNode } from 'react'
import { Hourglass } from 'lucide-react'
import { useT } from '../../i18n'
import { addUsage, askPin, dailyBudgetSeconds, useParental, usedSecondsToday } from '../../lib/parental'
import { useSettings } from '../../store/settings'
import { playerBridge } from '../../player/store'
import Button from '../ui/Button'
import styles from './Parental.module.css'

const TICK = 5

/**
 * Counts playback time against the daily budget and blocks playback once it
 * is used up (the parent can grant more time with the PIN).
 */
export default function ParentalGuard(): ReactNode {
  const t = useT()
  const s = useSettings()
  const bonus = useParental((p) => p.bonus)
  const [blocked, setBlocked] = useState(false)
  const active = s.parentalEnabled && !!s.parentalPinHash && s.parentalDailyMinutes > 0

  useEffect(() => {
    if (!active) {
      setBlocked(false)
      return
    }
    const check = (): void => {
      const over = usedSecondsToday() >= dailyBudgetSeconds()
      setBlocked(over)
      if (over) {
        const v = playerBridge.video
        if (v && !v.paused) v.pause()
      }
    }
    check()
    const id = setInterval(() => {
      const v = playerBridge.video
      if (v && !v.paused && !v.ended && !document.hidden) addUsage(TICK)
      check()
    }, TICK * 1000)
    // block immediately when something starts playing while over budget
    const onPlay = (e: Event): void => {
      if (usedSecondsToday() >= dailyBudgetSeconds()) {
        ;(e.target as HTMLMediaElement).pause()
        setBlocked(true)
      }
    }
    document.addEventListener('play', onPlay, true)
    return () => {
      clearInterval(id)
      document.removeEventListener('play', onPlay, true)
    }
  }, [active, s.parentalDailyMinutes, bonus])

  if (!blocked) return null

  const extend = async (minutes: number): Promise<void> => {
    if (await askPin(t, t('x.parental.extendTitle', { n: minutes }))) {
      useParental.getState().grantBonus(minutes)
      setBlocked(false)
    }
  }

  return (
    <div className={styles.overlay} role="alertdialog" aria-modal="true" aria-labelledby="parental-title">
      <div className={styles.lockCard}>
        <span className={styles.lockIcon}>
          <Hourglass size={30} />
        </span>
        <h1 id="parental-title">{t('x.parental.limitTitle')}</h1>
        <p>{t('x.parental.limitText', { n: s.parentalDailyMinutes })}</p>
        <div className={styles.actions}>
          <Button variant="secondary" onClick={() => void extend(15)}>
            {t('x.parental.extend', { n: 15 })}
          </Button>
          <Button variant="primary" onClick={() => void extend(60)}>
            {t('x.parental.extend', { n: 60 })}
          </Button>
        </div>
      </div>
    </div>
  )
}
