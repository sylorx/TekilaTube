import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Keyboard } from 'lucide-react'
import { useT, type TFunction } from '../../i18n'
import { parseCombo } from '../../layout/ShortcutManager'
import styles from './ShortcutRecorder.module.css'

// ============================================================================
// Shortcut capture. Combos use the format understood by the shell / player
// (layout/ShortcutManager.matchesCombo): "Ctrl+Shift+K", "Alt+ArrowLeft", "/",
// " " (space). Shift is only stored for letters and named keys, because for
// symbols like ">" it is implied by the key itself.
// ============================================================================

const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'OS', 'CapsLock', 'NumLock', 'ScrollLock', 'Fn', 'FnLock', 'Hyper', 'Super', 'Symbol', 'SymbolLock'])
const IGNORED_KEYS = new Set(['Dead', 'Unidentified', 'Process', 'Compose'])

export function comboFromEvent(e: KeyboardEvent): string | null {
  let key = e.key
  if (MODIFIER_KEYS.has(key) || IGNORED_KEYS.has(key)) return null
  if (key === 'Spacebar' || key === 'Space') key = ' '
  if (key === 'Esc') key = 'Escape'
  const printable = key.length === 1
  const isLetter = printable && key.toLocaleLowerCase() !== key.toLocaleUpperCase()
  if (isLetter) key = e.shiftKey ? key.toLocaleUpperCase() : key.toLocaleLowerCase()
  const mods: string[] = []
  if (e.ctrlKey) mods.push('Ctrl')
  if (e.altKey) mods.push('Alt')
  if (e.shiftKey && (!printable || isLetter)) mods.push('Shift')
  if (e.metaKey) mods.push('Meta')
  return [...mods, key].join('+')
}

/** Canonical form used for conflict detection ("" for unbound). */
export function normalizeCombo(combo: string | undefined): string {
  if (!combo) return ''
  const p = parseCombo(combo)
  if (!p) return ''
  let key = p.key
  if (key === 'Space' || key === 'Spacebar') key = ' '
  if (key === 'Esc') key = 'Escape'
  const printable = key.length === 1
  const isLetter = printable && key.toLocaleLowerCase() !== key.toLocaleUpperCase()
  const shift = p.shift && (!printable || isLetter)
  return [p.ctrl ? 'ctrl' : '', p.alt ? 'alt' : '', shift ? 'shift' : '', p.meta ? 'meta' : '', key.toLocaleLowerCase()].filter(Boolean).join('+')
}

const KEY_LABELS: Record<string, string> = {
  ArrowLeft: '←',
  ArrowRight: '→',
  ArrowUp: '↑',
  ArrowDown: '↓',
  Escape: 'Esc',
  PageUp: 'PgUp',
  PageDown: 'PgDn',
  Delete: 'Del',
  Insert: 'Ins',
  Backspace: '⌫',
  Enter: 'Enter',
  Tab: 'Tab'
}

export function comboParts(combo: string, t: TFunction): string[] {
  const p = parseCombo(combo)
  if (!p) return []
  const parts: string[] = []
  if (p.ctrl) parts.push('Ctrl')
  if (p.alt) parts.push('Alt')
  if (p.shift) parts.push('Shift')
  if (p.meta) parts.push(navigator.platform.toLowerCase().includes('mac') ? '⌘' : 'Win')
  let key = p.key
  if (key === ' ' || key === 'Space') key = t('settings.keys.space')
  else if (KEY_LABELS[key]) key = KEY_LABELS[key]
  else if (key.length === 1) key = key.toLocaleUpperCase()
  parts.push(key)
  return parts
}

export function ComboKeys({ combo, empty }: { combo: string; empty?: string }): ReactNode {
  const t = useT()
  if (!combo) return <span className={styles.unbound}>{empty ?? t('settings.shortcuts.unbound')}</span>
  return (
    <span className={styles.keys}>
      {comboParts(combo, t).map((part, i) => (
        <kbd key={i} className={styles.kbd}>
          {part}
        </kbd>
      ))}
    </span>
  )
}

export interface ShortcutRecorderProps {
  value: string
  /** accessible name of the action */
  label: string
  onRecord(combo: string): void
  conflict?: boolean
  modified?: boolean
}

/** Button that shows the current combo; click (or Enter) to capture a new one. Esc cancels. */
export default function ShortcutRecorder({ value, label, onRecord, conflict, modified }: ShortcutRecorderProps): ReactNode {
  const t = useT()
  const [recording, setRecording] = useState(false)
  const btnRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!recording) return
    const onKey = (e: KeyboardEvent): void => {
      // swallow everything so the player / shell shortcuts don't fire meanwhile
      e.preventDefault()
      e.stopImmediatePropagation()
      if (e.repeat) return
      if (e.key === 'Escape' && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) {
        setRecording(false)
        return
      }
      if (e.key === 'Tab' && !e.ctrlKey && !e.altKey && !e.metaKey) {
        setRecording(false)
        return
      }
      const combo = comboFromEvent(e)
      if (!combo) return
      setRecording(false)
      onRecord(combo)
    }
    const onKeyUp = (e: KeyboardEvent): void => {
      e.preventDefault()
      e.stopImmediatePropagation()
    }
    const onDown = (e: MouseEvent): void => {
      if (btnRef.current && e.target instanceof Node && btnRef.current.contains(e.target)) return
      setRecording(false)
    }
    const onBlur = (): void => setRecording(false)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('keyup', onKeyUp, true)
    window.addEventListener('mousedown', onDown, true)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('keyup', onKeyUp, true)
      window.removeEventListener('mousedown', onDown, true)
      window.removeEventListener('blur', onBlur)
    }
  }, [recording, onRecord])

  return (
    <button
      ref={btnRef}
      type="button"
      className={[styles.recorder, recording ? styles.recording : '', conflict ? styles.conflict : '', modified ? styles.modified : ''].filter(Boolean).join(' ')}
      aria-label={recording ? t('settings.shortcuts.pressKeys') : t('settings.shortcuts.changeFor', { action: label })}
      aria-live="polite"
      onClick={() => setRecording((r) => !r)}
    >
      {recording ? (
        <span className={styles.prompt}>
          <Keyboard size={14} />
          {t('settings.shortcuts.pressKeys')}
        </span>
      ) : (
        <ComboKeys combo={value} />
      )}
    </button>
  )
}
