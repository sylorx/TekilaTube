import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from 'lucide-react'
import { usePlayerNotices } from '../notify'
import { cx } from '../utils'
import styles from './Panels.module.css'

const ICONS = { info: Info, success: CircleCheck, warning: TriangleAlert, error: CircleAlert }

/** In-player notices (used while the player is in element fullscreen, where app toasts are hidden). */
export default function NoticeStack({ label }: { label: string }) {
  const notices = usePlayerNotices((s) => s.notices)
  const dismiss = usePlayerNotices((s) => s.dismiss)
  if (notices.length === 0) return null
  return (
    <div className={styles.notices} aria-live="polite" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      {notices.map((n) => {
        const Icon = ICONS[n.type]
        return (
          <div key={n.id} className={cx(styles.notice, styles[`notice_${n.type}`])} role={n.type === 'error' ? 'alert' : 'status'}>
            <Icon size={16} className={styles.noticeIcon} />
            <span className={styles.noticeText}>{n.message}</span>
            {n.action && (
              <button
                type="button"
                className={styles.noticeAction}
                onClick={() => {
                  n.action?.onClick()
                  dismiss(n.id)
                }}
              >
                {n.action.label}
              </button>
            )}
            <button type="button" className={styles.iconBtn} onClick={() => dismiss(n.id)} aria-label={label}>
              <X size={14} />
            </button>
          </div>
        )
      })}
    </div>
  )
}
