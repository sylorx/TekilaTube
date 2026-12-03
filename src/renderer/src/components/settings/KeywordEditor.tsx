import { useState, type ClipboardEvent, type KeyboardEvent, type ReactNode } from 'react'
import { Plus, Tag } from 'lucide-react'
import { useT } from '../../i18n'
import { normalizeForMatch } from '../../lib/filters'
import { confirmDialog } from '../../store/ui'
import Button from '../ui/Button'
import Chip from '../ui/Chip'
import styles from './KeywordEditor.module.css'

export interface KeywordEditorProps {
  value: string[]
  onChange(next: string[]): void
  placeholder?: string
  ariaLabel?: string
  disabled?: boolean
}

const SPLIT_RE = /[,\n;]+/

/** Chip editor: Enter / comma adds, Backspace on empty input removes the last chip, pasting a list adds all. */
export default function KeywordEditor({ value, onChange, placeholder, ariaLabel, disabled }: KeywordEditorProps): ReactNode {
  const t = useT()
  const [draft, setDraft] = useState('')
  const [notice, setNotice] = useState<string | null>(null)

  const add = (raw: string[]): void => {
    const existing = new Set(value.map(normalizeForMatch))
    const next = [...value]
    let dupes = 0
    for (const r of raw) {
      const word = r.trim().replace(/\s+/g, ' ')
      if (!word) continue
      const norm = normalizeForMatch(word)
      if (existing.has(norm)) {
        dupes++
        continue
      }
      existing.add(norm)
      next.push(word)
    }
    if (next.length !== value.length) onChange(next)
    setNotice(dupes > 0 ? t('settings.keywords.duplicate', { count: dupes }) : null)
  }

  const commitDraft = (): void => {
    if (!draft.trim()) return
    add(draft.split(SPLIT_RE))
    setDraft('')
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'Enter' || e.key === ',' || e.key === ';') {
      e.preventDefault()
      commitDraft()
    } else if (e.key === 'Backspace' && draft === '' && value.length > 0) {
      e.preventDefault()
      const last = value[value.length - 1]
      onChange(value.slice(0, -1))
      setDraft(last)
    } else if (e.key === 'Escape') {
      setDraft('')
    }
  }

  const onPaste = (e: ClipboardEvent<HTMLInputElement>): void => {
    const text = e.clipboardData.getData('text')
    if (!SPLIT_RE.test(text)) return
    e.preventDefault()
    add((draft + text).split(SPLIT_RE))
    setDraft('')
  }

  const remove = (word: string): void => {
    onChange(value.filter((w) => w !== word))
  }

  const clearAll = async (): Promise<void> => {
    const ok = await confirmDialog({
      title: t('settings.keywords.clearTitle'),
      message: t('settings.keywords.clearMessage', { count: value.length }),
      confirmLabel: t('common.clearAll'),
      danger: true
    })
    if (ok) onChange([])
  }

  return (
    <div className={`${styles.wrap} ${disabled ? styles.disabled : ''}`}>
      <div className={styles.box} onClick={(e) => (e.currentTarget.querySelector('input') as HTMLInputElement | null)?.focus()}>
        {value.map((w) => (
          <Chip key={w} size="sm" icon={<Tag size={11} />} onRemove={disabled ? undefined : () => remove(w)}>
            {w}
          </Chip>
        ))}
        <input
          className={styles.input}
          value={draft}
          disabled={disabled}
          placeholder={value.length === 0 ? placeholder : t('settings.keywords.addMore')}
          aria-label={ariaLabel}
          spellCheck={false}
          onChange={(e) => {
            setDraft(e.target.value)
            setNotice(null)
          }}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          onBlur={commitDraft}
        />
      </div>
      <div className={styles.footer}>
        <span className={styles.hint}>{notice ?? t('settings.keywords.hint')}</span>
        <div className={styles.actions}>
          {draft.trim() && (
            <Button size="sm" variant="soft" icon={<Plus size={14} />} onMouseDown={(e) => e.preventDefault()} onClick={commitDraft}>
              {t('common.add')}
            </Button>
          )}
          {value.length > 0 && (
            <Button size="sm" variant="ghost" onClick={() => void clearAll()} disabled={disabled}>
              {t('common.clearAll')}
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
