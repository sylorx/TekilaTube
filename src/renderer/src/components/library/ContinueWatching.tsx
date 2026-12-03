import { useMemo, useRef, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ChevronLeft, ChevronRight, History, X } from 'lucide-react'
import { useT } from '../../i18n'
import { useLibrary } from '../../store/library'
import { useSetting } from '../../store/settings'
import { formatDuration } from '../../lib/format'
import styles from './ContinueWatching.module.css'

// ============================================================================
// "Continue watching" — half-watched videos from local history, newest first.
// ============================================================================

const MAX_AGE_MS = 30 * 24 * 3600 * 1000
const MAX_ITEMS = 16

export default function ContinueWatching(): ReactNode {
  const t = useT()
  const enabled = useSetting('showContinueWatching')
  const history = useLibrary((s) => s.data.history)
  const blocked = useLibrary((s) => s.data.blockedChannels)
  const scroller = useRef<HTMLDivElement>(null)

  const items = useMemo(() => {
    if (!enabled) return []
    const now = Date.now()
    const blockedIds = new Set(blocked.map((b) => b.id))
    return history
      .filter((h) => {
        if (!h.duration || h.duration < 90) return false
        if (now - h.watchedAt > MAX_AGE_MS) return false
        if (h.channelId && blockedIds.has(h.channelId)) return false
        const left = h.duration - h.position
        return h.position >= 30 && left > 30 && h.position / h.duration < 0.92
      })
      .sort((a, b) => b.watchedAt - a.watchedAt)
      .slice(0, MAX_ITEMS)
  }, [enabled, history, blocked])

  if (items.length === 0) return null

  const scrollBy = (dir: 1 | -1): void => {
    const el = scroller.current
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: 'smooth' })
  }

  return (
    <section className={styles.shelf} aria-label={t('x.continue.title')}>
      <header className={styles.head}>
        <h2 className={styles.title}>
          <History size={18} />
          <span>{t('x.continue.title')}</span>
        </h2>
        <div className={styles.nav}>
          <button type="button" className={styles.navBtn} aria-label={t('common.previous')} onClick={() => scrollBy(-1)}>
            <ChevronLeft size={18} />
          </button>
          <button type="button" className={styles.navBtn} aria-label={t('common.next')} onClick={() => scrollBy(1)}>
            <ChevronRight size={18} />
          </button>
        </div>
      </header>
      <div className={styles.row} ref={scroller}>
        {items.map((h) => {
          const pct = Math.min(100, Math.round((h.position / (h.duration || 1)) * 100))
          const left = Math.max(0, (h.duration ?? 0) - h.position)
          return (
            <div key={h.videoId} className={styles.card}>
              <Link to={`/watch/${encodeURIComponent(h.videoId)}`} className={styles.link} title={h.title}>
                <span className={styles.thumb}>
                  <img src={h.thumbnail || `https://i.ytimg.com/vi/${h.videoId}/mqdefault.jpg`} alt="" loading="lazy" draggable={false} />
                  <span className={styles.left}>{t('x.continue.left', { time: formatDuration(left) })}</span>
                  <span className={styles.bar}>
                    <span style={{ width: `${pct}%` }} />
                  </span>
                </span>
                <span className={styles.name}>{h.title}</span>
                {h.channelName && <span className={styles.channel}>{h.channelName}</span>}
              </Link>
              <button
                type="button"
                className={styles.remove}
                aria-label={t('x.continue.remove')}
                title={t('x.continue.remove')}
                onClick={() => useLibrary.getState().updatePosition(h.videoId, h.duration ?? 0)}
              >
                <X size={14} />
              </button>
            </div>
          )
        })}
      </div>
    </section>
  )
}
