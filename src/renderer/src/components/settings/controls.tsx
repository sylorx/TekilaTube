import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Check } from 'lucide-react'
import type { Settings } from '@shared/settings'
import { useT } from '../../i18n'
import { useSetting } from '../../store/settings'
import Button from '../ui/Button'
import ColorInput from '../ui/ColorInput'
import Select, { type SelectOption } from '../ui/Select'
import Slider from '../ui/Slider'
import TextInput from '../ui/TextInput'
import Toggle from '../ui/Toggle'
import SettingRow, { type SettingRowProps } from './SettingRow'
import { setLive, setSetting } from './live'
import styles from './controls.module.css'

// ============================================================================
// Setting rows bound to a Settings key. Every control writes through
// setSetting / setLive so changes apply instantly (live theming).
// ============================================================================

type KeysOfType<T, V> = { [K in keyof T]-?: T[K] extends V ? K : never }[keyof T]
export type BooleanKey = KeysOfType<Settings, boolean>
export type NumberKey = KeysOfType<Settings, number>
export type StringKey = KeysOfType<Settings, string>

type RowBase = Omit<SettingRowProps, 'children' | 'keys' | 'onRowClick'>

// ---------------------------------------------------------------------------
// Toggle
// ---------------------------------------------------------------------------

export interface ToggleSettingProps extends RowBase {
  k: BooleanKey
  /** called after the value was written (side effects) */
  onChanged?(v: boolean): void
  /** replace the default write (e.g. to go through a dedicated IPC) */
  onToggle?(v: boolean): void
}

export function ToggleSetting({ k, onChanged, onToggle, ...row }: ToggleSettingProps): ReactNode {
  const value = useSetting(k)
  const change = (v: boolean): void => {
    if (onToggle) onToggle(v)
    else void setSetting({ [k]: v } as Partial<Settings>)
    onChanged?.(v)
  }
  return (
    <SettingRow {...row} keys={[k]} onRowClick={() => change(!value)}>
      <Toggle checked={value} onChange={change} ariaLabel={row.label} disabled={row.disabled} />
    </SettingRow>
  )
}

// ---------------------------------------------------------------------------
// Select
// ---------------------------------------------------------------------------

export interface SelectSettingProps<K extends StringKey> extends RowBase {
  k: K
  options: Array<SelectOption<Settings[K]>>
  minWidth?: number
  onChanged?(v: Settings[K]): void
}

export function SelectSetting<K extends StringKey>({ k, options, minWidth = 220, onChanged, ...row }: SelectSettingProps<K>): ReactNode {
  const value = useSetting(k)
  return (
    <SettingRow {...row} keys={[k]}>
      <div className={styles.selectWrap} style={{ minWidth }}>
        <Select<Settings[K]>
          value={value}
          options={options}
          fullWidth
          minWidth={minWidth}
          ariaLabel={row.label}
          disabled={row.disabled}
          onChange={(v) => {
            void setSetting({ [k]: v } as Partial<Settings>)
            onChanged?.(v)
          }}
        />
      </div>
    </SettingRow>
  )
}

/** Select for numeric settings (options carry numbers). */
export interface NumberSelectSettingProps extends RowBase {
  k: NumberKey
  options: Array<{ value: number; label: string; description?: string }>
  minWidth?: number
}

export function NumberSelectSetting({ k, options, minWidth = 200, ...row }: NumberSelectSettingProps): ReactNode {
  const value = useSetting(k)
  const opts: Array<SelectOption<string>> = options.map((o) => ({ value: String(o.value), label: o.label, description: o.description }))
  // keep unusual persisted values selectable
  if (!options.some((o) => o.value === value)) opts.push({ value: String(value), label: String(value) })
  return (
    <SettingRow {...row} keys={[k]}>
      <div className={styles.selectWrap} style={{ minWidth }}>
        <Select<string>
          value={String(value)}
          options={opts}
          fullWidth
          minWidth={minWidth}
          ariaLabel={row.label}
          disabled={row.disabled}
          onChange={(v) => void setSetting({ [k]: Number(v) } as Partial<Settings>)}
        />
      </div>
    </SettingRow>
  )
}

// ---------------------------------------------------------------------------
// Slider
// ---------------------------------------------------------------------------

export interface SliderSettingProps extends RowBase {
  k: NumberKey
  min: number
  max: number
  step?: number
  format?(v: number): string
  /** apply only when the thumb is released (for settings that re-layout the whole app) */
  commitOnly?: boolean
  /** map between the stored value and the slider value (e.g. 0..1 → 0..100) */
  toSlider?(v: number): number
  fromSlider?(v: number): number
  width?: number
}

export function SliderSetting({
  k,
  min,
  max,
  step = 1,
  format,
  commitOnly,
  toSlider = (v) => v,
  fromSlider = (v) => v,
  width = 260,
  ...row
}: SliderSettingProps): ReactNode {
  const stored = useSetting(k)
  const [draft, setDraft] = useState<number | null>(null)
  const shown = draft ?? toSlider(stored)

  return (
    <SettingRow {...row} keys={[k]}>
      <div className={styles.sliderWrap} style={{ width }}>
        <Slider
          value={shown}
          min={min}
          max={max}
          step={step}
          format={format}
          ariaLabel={row.label}
          disabled={row.disabled}
          onChange={(v) => {
            if (commitOnly) setDraft(v)
            else setLive({ [k]: fromSlider(v) } as Partial<Settings>)
          }}
          onCommit={(v) => {
            setDraft(null)
            void setSetting({ [k]: fromSlider(v) } as Partial<Settings>)
          }}
        />
      </div>
    </SettingRow>
  )
}

// ---------------------------------------------------------------------------
// Color
// ---------------------------------------------------------------------------

export interface ColorSettingProps extends RowBase {
  k: StringKey
  presets?: string[]
  resetValue?: string
}

export function ColorSetting({ k, presets, resetValue, ...row }: ColorSettingProps): ReactNode {
  const value = useSetting(k)
  return (
    <SettingRow {...row} keys={[k]} layout={presets ? 'stacked' : row.layout}>
      <ColorInput
        value={value}
        presets={presets}
        resetValue={resetValue}
        ariaLabel={row.label}
        disabled={row.disabled}
        onChange={(v) => setLive({ [k]: v } as Partial<Settings>)}
      />
    </SettingRow>
  )
}

// ---------------------------------------------------------------------------
// Text (draft + explicit commit on Enter / blur / save button)
// ---------------------------------------------------------------------------

export interface TextSettingProps extends RowBase {
  k: StringKey
  placeholder?: string
  /** returns an error message key when invalid */
  validate?(v: string): string | null
  /** normalise before saving */
  normalize?(v: string): string
  icon?: ReactNode
  mono?: boolean
  width?: number
  /** custom commit (e.g. through a dedicated IPC). Defaults to setSetting. */
  onCommit?(v: string): void | Promise<void>
  extra?: ReactNode
}

export function TextSetting({ k, placeholder, validate, normalize, icon, mono, width = 340, onCommit, extra, ...row }: TextSettingProps): ReactNode {
  const t = useT()
  const value = useSetting(k)
  const [draft, setDraft] = useState(value)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const savedTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => {
    setDraft(value)
    setError(null)
  }, [value])

  useEffect(() => () => clearTimeout(savedTimer.current), [])

  const dirty = draft !== value

  const commit = async (): Promise<void> => {
    const v = normalize ? normalize(draft) : draft.trim()
    const err = validate?.(v) ?? null
    setError(err)
    if (err) return
    if (v === value) {
      setDraft(v)
      return
    }
    if (onCommit) await onCommit(v)
    else await setSetting({ [k]: v } as Partial<Settings>)
    setSaved(true)
    clearTimeout(savedTimer.current)
    savedTimer.current = setTimeout(() => setSaved(false), 1600)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'Enter') {
      e.preventDefault()
      void commit()
    } else if (e.key === 'Escape') {
      setDraft(value)
      setError(null)
    }
  }

  return (
    <SettingRow
      {...row}
      keys={[k]}
      layout={row.layout ?? 'stacked'}
      footer={error ? <p className={styles.error} role="alert">{t(error)}</p> : row.footer}
    >
      <div className={styles.textWrap} style={{ maxWidth: width }}>
        <TextInput
          value={draft}
          icon={icon}
          placeholder={placeholder}
          invalid={!!error}
          disabled={row.disabled}
          aria-label={row.label}
          className={mono ? styles.mono : undefined}
          wrapperClassName={styles.textInput}
          onChange={(e) => {
            setDraft(e.target.value)
            if (error) setError(null)
          }}
          onKeyDown={onKeyDown}
          onBlur={() => {
            if (dirty) void commit()
          }}
        />
      </div>
      {dirty ? (
        <Button size="sm" variant="primary" onMouseDown={(e) => e.preventDefault()} onClick={() => void commit()} disabled={row.disabled}>
          {t('common.save')}
        </Button>
      ) : saved ? (
        <span className={styles.saved}>
          <Check size={14} /> {t('settings.saved')}
        </span>
      ) : null}
      {extra}
    </SettingRow>
  )
}

// ---------------------------------------------------------------------------
// Segmented control (small enumerations)
// ---------------------------------------------------------------------------

export interface SegmentedOption<T extends string> {
  value: T
  label: string
  icon?: ReactNode
  disabled?: boolean
}

export interface SegmentedProps<T extends string> {
  value: T
  options: Array<SegmentedOption<T>>
  onChange(v: T): void
  ariaLabel?: string
  disabled?: boolean
  size?: 'sm' | 'md'
}

export function Segmented<T extends string>({ value, options, onChange, ariaLabel, disabled, size = 'md' }: SegmentedProps<T>): ReactNode {
  const refs = useRef<Array<HTMLButtonElement | null>>([])
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    const enabled = options.filter((o) => !o.disabled)
    const idx = enabled.findIndex((o) => o.value === value)
    let next: SegmentedOption<T> | undefined
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = enabled[(idx + 1) % enabled.length]
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = enabled[(idx - 1 + enabled.length) % enabled.length]
    if (!next) return
    e.preventDefault()
    onChange(next.value)
    const i = options.indexOf(next)
    requestAnimationFrame(() => refs.current[i]?.focus())
  }
  return (
    <div className={`${styles.segmented} ${styles[`seg-${size}`]}`} role="radiogroup" aria-label={ariaLabel} onKeyDown={onKeyDown}>
      {options.map((o, i) => {
        const selected = o.value === value
        return (
          <button
            key={o.value}
            ref={(el) => {
              refs.current[i] = el
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            disabled={disabled || o.disabled}
            className={`${styles.segment} ${selected ? styles.segmentOn : ''}`}
            onClick={() => onChange(o.value)}
          >
            {o.icon && <span className={styles.segmentIcon}>{o.icon}</span>}
            <span className="truncate">{o.label}</span>
          </button>
        )
      })}
    </div>
  )
}

export interface SegmentedSettingProps<K extends StringKey> extends RowBase {
  k: K
  options: Array<SegmentedOption<Settings[K]>>
  onChanged?(v: Settings[K]): void
}

export function SegmentedSetting<K extends StringKey>({ k, options, onChanged, ...row }: SegmentedSettingProps<K>): ReactNode {
  const value = useSetting(k)
  return (
    <SettingRow {...row} keys={[k]}>
      <Segmented<Settings[K]>
        value={value}
        options={options}
        ariaLabel={row.label}
        disabled={row.disabled}
        onChange={(v) => {
          void setSetting({ [k]: v } as Partial<Settings>)
          onChanged?.(v)
        }}
      />
    </SettingRow>
  )
}
