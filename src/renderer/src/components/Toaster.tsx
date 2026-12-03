import { useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { CircleCheck, CircleX, Info, TriangleAlert, X } from 'lucide-react'
import { useT } from '../i18n'
import { dismissToast, useUI, type ToastItem } from '../store/ui'
import styles from './Toaster.module.css'

const ICONS = {
  info: Info,
  success: CircleCheck,
  error: CircleX,
  warning: TriangleAlert
} as const

function ToastView({ item }: { item: ToastItem }): ReactNode {
  const t = useT()
  const remaining = useRef(item.duration)
  const startedAt = useRef(Date.now())
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const barRef = useRef<HTMLSpanElement>(null)

  const start = (): void => {
    if (item.duration <= 0) return
    startedAt.current = Date.now()
    clearTimeout(timer.current)
    timer.current = setTimeout(() => dismissToast(item.id), remaining.current)
    if (barRef.current) barRef.current.style.animationPlayState = 'running'
  }
  const pause = (): void => {
    if (item.duration <= 0) return
    clearTimeout(timer.current)
    remaining.current = Math.max(400, remaining.current - (Date.now() - startedAt.current))
    if (barRef.current) barRef.current.style.animationPlayState = 'paused'
  }

  useEffect(() => {
    start()
    return () => clearTimeout(timer.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const Icon = ICONS[item.type]
  return (
    <div
      className={`${styles.toast} ${styles[item.type]} ${item.leaving ? styles.leaving : ''}`}
      role={item.type === 'error' ? 'alert' : 'status'}
      onMouseEnter={pause}
      onMouseLeave={start}
      onFocus={pause}
      onBlur={start}
    >
      <span className={styles.icon}>
        <Icon size={18} />
      </span>
      <span className={styles.message}>{item.message}</span>
      {item.action && (
        <button
          type="button"
          className={styles.action}
          onClick={() => {
            item.action?.onClick()
            dismissToast(item.id)
          }}
        >
          {item.action.label}
        </button>
      )}
      <button type="button" className={styles.close} onClick={() => dismissToast(item.id)} aria-label={t('common.close')}>
        <X size={14} />
      </button>
      {item.duration > 0 && <span ref={barRef} className={styles.bar} style={{ animationDuration: `${item.duration}ms` }} aria-hidden="true" />}
    </div>
  )
}

/** Toast stack (bottom-left). Mounted once by the shell. */
export default function Toaster(): ReactNode {
  const toasts = useUI((s) => s.toasts)
  return createPortal(
    <div className={styles.region} aria-live="polite" aria-relevant="additions">
      {toasts.map((item) => (
        <ToastView key={item.id} item={item} />
      ))}
    </div>,
    document.body
  )
}
