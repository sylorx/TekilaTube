import { useEffect, useId, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { useT } from '../../i18n'
import styles from './Modal.module.css'

export interface ModalProps {
  open: boolean
  onClose(): void
  title?: ReactNode
  /** small text under the title */
  subtitle?: ReactNode
  icon?: ReactNode
  children?: ReactNode
  footer?: ReactNode
  /** px number or any CSS width */
  width?: number | string
  closeOnBackdrop?: boolean
  /** hide the × button */
  hideClose?: boolean
  className?: string
  /** element to focus initially (selector inside the dialog) */
  initialFocus?: string
  /** tints the icon / border with the danger color */
  danger?: boolean
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]'

const modalStack: symbol[] = []

/** Accessible dialog: portal, focus trap, Esc to close, blurred backdrop, focus restore. */
export default function Modal({
  open,
  onClose,
  title,
  subtitle,
  icon,
  children,
  footer,
  width = 520,
  closeOnBackdrop = true,
  hideClose,
  className,
  initialFocus,
  danger
}: ModalProps): ReactNode {
  const t = useT()
  const dialogRef = useRef<HTMLDivElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const titleId = useId()
  const downOnBackdrop = useRef(false)

  useEffect(() => {
    if (!open) return
    const token = Symbol('modal')
    modalStack.push(token)
    const previouslyFocused = document.activeElement as HTMLElement | null
    const dialog = dialogRef.current
    const focusFirst = (): void => {
      if (!dialog) return
      const preferred = initialFocus ? dialog.querySelector<HTMLElement>(initialFocus) : null
      const autofocus = dialog.querySelector<HTMLElement>('[autofocus], [data-autofocus]')
      const body = bodyRef.current?.querySelector<HTMLElement>(FOCUSABLE) ?? null
      const target = preferred ?? autofocus ?? body ?? dialog.querySelector<HTMLElement>(FOCUSABLE) ?? dialog
      target.focus({ preventScroll: true })
    }
    const raf = requestAnimationFrame(focusFirst)

    const onKey = (e: KeyboardEvent): void => {
      if (modalStack[modalStack.length - 1] !== token) return // only the top-most modal reacts
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onCloseRef.current()
        return
      }
      if (e.key === 'Tab' && dialog) {
        const items = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null || el === document.activeElement)
        if (items.length === 0) {
          e.preventDefault()
          dialog.focus()
          return
        }
        const first = items[0]
        const last = items[items.length - 1]
        const activeEl = document.activeElement as HTMLElement | null
        if (e.shiftKey && (activeEl === first || !dialog.contains(activeEl))) {
          e.preventDefault()
          last.focus()
        } else if (!e.shiftKey && (activeEl === last || !dialog.contains(activeEl))) {
          e.preventDefault()
          first.focus()
        }
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      cancelAnimationFrame(raf)
      document.removeEventListener('keydown', onKey)
      const i = modalStack.indexOf(token)
      if (i >= 0) modalStack.splice(i, 1)
      if (previouslyFocused && document.contains(previouslyFocused)) previouslyFocused.focus({ preventScroll: true })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  if (!open) return null

  return createPortal(
    <div
      className={styles.backdrop}
      onMouseDown={(e) => {
        downOnBackdrop.current = e.target === e.currentTarget
      }}
      onClick={(e) => {
        if (closeOnBackdrop && downOnBackdrop.current && e.target === e.currentTarget) onClose()
        downOnBackdrop.current = false
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        tabIndex={-1}
        className={`${styles.dialog} ${danger ? styles.danger : ''} ${className ?? ''}`}
        style={{ width: typeof width === 'number' ? `${width}px` : width }}
      >
        {(title || !hideClose) && (
          <div className={`${styles.header} ${title ? '' : styles.headerBare}`}>
            {icon && <span className={styles.icon}>{icon}</span>}
            {title && (
              <div className={styles.titles}>
                <h2 id={titleId} className={styles.title}>
                  {title}
                </h2>
                {subtitle && <div className={styles.subtitle}>{subtitle}</div>}
              </div>
            )}
            {!hideClose && (
              <button type="button" className={styles.close} onClick={onClose} aria-label={t('common.close')}>
                <X size={18} />
              </button>
            )}
          </div>
        )}
        <div ref={bodyRef} className={styles.body}>
          {children}
        </div>
        {footer && <div className={styles.footer}>{footer}</div>}
      </div>
    </div>,
    document.body
  )
}
