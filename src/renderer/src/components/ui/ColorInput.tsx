import { useEffect, useState, type ReactNode } from 'react'
import { Check, Pipette } from 'lucide-react'
import { useT } from '../../i18n'
import styles from './ColorInput.module.css'

export interface ColorInputProps {
  value: string
  onChange(v: string): void
  presets?: string[]
  disabled?: boolean
  ariaLabel?: string
  className?: string
  /** value used when the user clears the field (shows a reset swatch) */
  resetValue?: string
}

const HEX_RE = /^#?([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i

/** Normalises "#abc" / "abc" / "#aabbcc" to "#aabbcc" (lowercase). Returns null when invalid. */
export function normalizeHex(input: string): string | null {
  const m = HEX_RE.exec(input.trim())
  if (!m) return null
  let hex = m[1].toLowerCase()
  if (hex.length === 3) hex = hex.split('').map((c) => c + c).join('')
  return `#${hex}`
}

/** Swatch + native color picker + hex text field + optional preset palette. */
export default function ColorInput({ value, onChange, presets, disabled, ariaLabel, className, resetValue }: ColorInputProps): ReactNode {
  const t = useT()
  const [text, setText] = useState(value)
  const [invalid, setInvalid] = useState(false)

  useEffect(() => {
    setText(value)
    setInvalid(false)
  }, [value])

  const native = normalizeHex(value)?.slice(0, 7) ?? '#000000'

  const commit = (raw: string): void => {
    if (!raw.trim() && resetValue !== undefined) {
      onChange(resetValue)
      return
    }
    const hex = normalizeHex(raw)
    if (!hex) {
      setInvalid(true)
      return
    }
    setInvalid(false)
    if (hex !== value.toLowerCase()) onChange(hex)
    else setText(hex)
  }

  return (
    <div className={`${styles.wrap} ${disabled ? styles.disabled : ''} ${className ?? ''}`}>
      <div className={styles.row}>
        <label className={styles.swatch} style={{ background: value || 'transparent' }} title={t('common.pickColor')}>
          <input
            type="color"
            className={styles.native}
            value={native}
            disabled={disabled}
            aria-label={ariaLabel ?? t('common.pickColor')}
            onChange={(e) => onChange(e.target.value)}
          />
          <Pipette size={14} className={styles.pipette} aria-hidden="true" />
        </label>
        <div className={`${styles.hex} ${invalid ? styles.invalid : ''}`}>
          <span className={styles.hash}>#</span>
          <input
            type="text"
            className={styles.hexInput}
            value={text.replace(/^#/, '')}
            maxLength={8}
            disabled={disabled}
            spellCheck={false}
            aria-label={t('common.hexColor')}
            aria-invalid={invalid || undefined}
            onChange={(e) => {
              const v = e.target.value.replace(/[^0-9a-f]/gi, '')
              setText(`#${v}`)
              const hex = normalizeHex(v)
              setInvalid(false)
              if (hex && (v.length === 6 || v.length === 8)) onChange(hex)
            }}
            onBlur={() => commit(text)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commit(text)
              if (e.key === 'Escape') {
                setText(value)
                setInvalid(false)
              }
            }}
          />
        </div>
        {resetValue !== undefined && value !== resetValue && (
          <button type="button" className={styles.reset} onClick={() => onChange(resetValue)} disabled={disabled}>
            {t('common.reset')}
          </button>
        )}
      </div>
      {presets && presets.length > 0 && (
        <div className={styles.presets} role="radiogroup" aria-label={t('common.presets')}>
          {presets.map((p) => {
            const selected = normalizeHex(p) === normalizeHex(value)
            return (
              <button
                key={p}
                type="button"
                role="radio"
                aria-checked={selected}
                aria-label={p}
                title={p}
                disabled={disabled}
                className={`${styles.preset} ${selected ? styles.presetOn : ''}`}
                style={{ background: p, color: p }}
                onClick={() => onChange(normalizeHex(p) ?? p)}
              >
                {selected && <Check size={12} strokeWidth={3} className={styles.presetCheck} />}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
