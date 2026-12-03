import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { EyeOff, RefreshCw, Settings2 } from 'lucide-react'
import { useT } from '../../i18n'
import { useSetting } from '../../store/settings'
import { timeAgo } from '../../lib/format'
import IconButton from '../ui/IconButton'
import Button from '../ui/Button'
import EmptyState from '../states/EmptyState'
import styles from './FeedTools.module.css'

/** Refresh button whose icon spins while a request is running. */
export function RefreshButton({ onClick, loading, label }: { onClick(): void; loading?: boolean; label?: string }): ReactNode {
  const t = useT()
  return (
    <IconButton
      label={label ?? t('common.refresh')}
      icon={<RefreshCw size={18} className={loading ? styles.spin : undefined} />}
      variant="solid"
      onClick={onClick}
      disabled={loading}
      aria-busy={loading || undefined}
    />
  )
}

/** "Updated 3 minutes ago" — re-renders every 30 s so the relative time stays fresh. */
export function UpdatedLabel({ at }: { at?: number }): ReactNode {
  const t = useT()
  const lang = useSetting('language')
  const [, setTick] = useState(0)
  useEffect(() => {
    if (!at) return
    const id = window.setInterval(() => setTick((n) => n + 1), 30_000)
    return () => window.clearInterval(id)
  }, [at])
  if (!at) return null
  return <span className={styles.updated}>{t('discovery.updated', { time: timeAgo(at, lang) })}</span>
}

/** Shown when a discovery page was hidden in the distraction-free settings. */
export function HiddenPageNotice({ title, onShowAnyway }: { title: string; onShowAnyway(): void }): ReactNode {
  const t = useT()
  return (
    <EmptyState
      icon={<EyeOff size={28} />}
      title={t('discovery.hidden.title', { page: title })}
      description={t('discovery.hidden.text')}
      action={
        <div className={styles.hiddenActions}>
          <Button variant="primary" onClick={onShowAnyway}>
            {t('discovery.hidden.showAnyway')}
          </Button>
          <Link to="/settings/distraction" className={styles.linkBtn}>
            <Settings2 size={16} />
            {t('discovery.hidden.openSettings')}
          </Link>
        </div>
      }
    />
  )
}
