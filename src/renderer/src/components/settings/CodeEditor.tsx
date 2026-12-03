import { useMemo, useRef, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import styles from './CodeEditor.module.css'

export interface CodeEditorProps {
  value: string
  onChange(v: string): void
  /** Ctrl+S / Ctrl+Enter */
  onSave?(): void
  placeholder?: string
  ariaLabel?: string
  rows?: number
  disabled?: boolean
  invalidLines?: Set<number>
}

const INDENT = '  '

/** Insert text at the selection keeping the native undo stack when possible. */
function insertText(el: HTMLTextAreaElement, text: string): void {
  el.focus()
  // execCommand keeps Ctrl+Z working inside textareas (Chromium)
  const ok = typeof document.execCommand === 'function' && document.execCommand('insertText', false, text)
  if (!ok) {
    el.setRangeText(text, el.selectionStart, el.selectionEnd, 'end')
    el.dispatchEvent(new Event('input', { bubbles: true }))
  }
}

/** Monospace editor with line numbers, Tab / Shift+Tab indentation and save shortcuts. */
export default function CodeEditor({ value, onChange, onSave, placeholder, ariaLabel, rows = 14, disabled, invalidLines }: CodeEditorProps): ReactNode {
  const ref = useRef<HTMLTextAreaElement>(null)
  const gutterRef = useRef<HTMLDivElement>(null)
  const lineCount = useMemo(() => Math.max(1, value.split('\n').length), [value])

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>): void => {
    const el = e.currentTarget
    if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S' || e.key === 'Enter')) {
      e.preventDefault()
      onSave?.()
      return
    }
    if (e.key === 'Escape') {
      // let focus leave the editor instead of trapping Tab users
      el.blur()
      return
    }
    if (e.key !== 'Tab' || e.ctrlKey || e.altKey || e.metaKey) return
    e.preventDefault()
    const { selectionStart: start, selectionEnd: end } = el
    const text = el.value
    const lineStart = text.lastIndexOf('\n', start - 1) + 1
    const multiLine = text.slice(start, end).includes('\n')

    if (!multiLine && !e.shiftKey) {
      insertText(el, INDENT)
      return
    }
    // (out)dent every selected line
    const blockEndIdx = text.indexOf('\n', end - (end > start && text[end - 1] === '\n' ? 1 : 0))
    const blockEnd = blockEndIdx === -1 ? text.length : blockEndIdx
    const block = text.slice(lineStart, blockEnd)
    const lines = block.split('\n')
    let firstDelta = 0
    const changed = lines.map((ln, i) => {
      if (e.shiftKey) {
        const m = /^( {1,2}|\t)/.exec(ln)
        const n = m ? m[0].length : 0
        if (i === 0) firstDelta = -n
        return ln.slice(n)
      }
      if (i === 0) firstDelta = INDENT.length
      return INDENT + ln
    })
    const replacement = changed.join('\n')
    el.setSelectionRange(lineStart, blockEnd)
    insertText(el, replacement)
    const newStart = Math.max(lineStart, start + firstDelta)
    el.setSelectionRange(multiLine ? lineStart : newStart, multiLine ? lineStart + replacement.length : newStart)
  }

  return (
    <div className={`${styles.editor} ${disabled ? styles.disabled : ''}`} style={{ '--rows': rows } as CSSProperties}>
      <div ref={gutterRef} className={styles.gutter} aria-hidden="true">
        {Array.from({ length: lineCount }, (_, i) => (
          <span key={i} className={invalidLines?.has(i + 1) ? styles.badLine : undefined}>
            {i + 1}
          </span>
        ))}
      </div>
      <textarea
        ref={ref}
        className={styles.textarea}
        value={value}
        placeholder={placeholder}
        aria-label={ariaLabel}
        spellCheck={false}
        autoCapitalize="off"
        autoComplete="off"
        autoCorrect="off"
        wrap="off"
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        onScroll={(e) => {
          if (gutterRef.current) gutterRef.current.scrollTop = e.currentTarget.scrollTop
        }}
      />
    </div>
  )
}
