import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Pencil } from 'lucide-react'
import styles from './InlineEdit.module.css'

export interface InlineEditProps {
  value: string
  onSave(value: string): void
  placeholder?: string
  multiline?: boolean
  disabled?: boolean
  /** if true an empty value is rejected (reverts) */
  required?: boolean
  maxLength?: number
  ariaLabel: string
  editHint?: string
  className?: string
  /** element used in display mode */
  as?: 'h1' | 'p' | 'div'
}

/** Click-to-edit text. Enter (Ctrl+Enter when multiline) saves, Escape cancels, blur saves. */
export default function InlineEdit({
  value,
  onSave,
  placeholder,
  multiline,
  disabled,
  required,
  maxLength,
  ariaLabel,
  editHint,
  className,
  as = 'div'
}: InlineEditProps): ReactNode {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value)
  const inputRef = useRef<HTMLInputElement>(null)
  const areaRef = useRef<HTMLTextAreaElement>(null)
  const cancelled = useRef(false)

  useEffect(() => {
    if (!editing) setDraft(value)
  }, [value, editing])

  useLayoutEffect(() => {
    if (!editing) return
    const el = multiline ? areaRef.current : inputRef.current
    if (!el) return
    el.focus()
    el.select()
  }, [editing, multiline])

  // auto-grow textarea
  useLayoutEffect(() => {
    const el = areaRef.current
    if (!editing || !multiline || !el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight + 2}px`
  }, [draft, editing, multiline])

  const commit = (): void => {
    if (cancelled.current) {
      cancelled.current = false
      return
    }
    const next = multiline ? draft.replace(/\s+$/, '') : draft.trim()
    setEditing(false)
    if (required && !next) {
      setDraft(value)
      return
    }
    if (next !== value) onSave(next)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>): void => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      cancelled.current = true
      setDraft(value)
      setEditing(false)
    } else if (e.key === 'Enter' && (!multiline || e.ctrlKey || e.metaKey)) {
      e.preventDefault()
      commit()
    }
  }

  if (editing) {
    return multiline ? (
      <textarea
        ref={areaRef}
        className={`${styles.field} ${styles.area} ${className ?? ''}`}
        value={draft}
        maxLength={maxLength}
        placeholder={placeholder}
        aria-label={ariaLabel}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={onKeyDown}
        rows={2}
      />
    ) : (
      <input
        ref={inputRef}
        className={`${styles.field} ${className ?? ''}`}
        value={draft}
        maxLength={maxLength}
        placeholder={placeholder}
        aria-label={ariaLabel}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={onKeyDown}
      />
    )
  }

  const Tag = as
  if (disabled) {
    return <Tag className={`${styles.display} ${styles.static} ${className ?? ''}`}>{value || placeholder}</Tag>
  }
  return (
    <Tag className={`${styles.display} ${className ?? ''}`}>
      <button
        type="button"
        className={`${styles.trigger} ${!value ? styles.placeholder : ''} ${multiline ? styles.multi : ''}`}
        onClick={() => setEditing(true)}
        aria-label={`${ariaLabel}: ${value || placeholder || ''}`}
        title={editHint}
      >
        <span className={styles.text}>{value || placeholder}</span>
        <Pencil size={14} className={styles.pencil} aria-hidden="true" />
      </button>
    </Tag>
  )
}
