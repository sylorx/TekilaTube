import { useMemo, type ReactNode } from 'react'
import { useT } from '../../i18n'
import { useSetting } from '../../store/settings'
import { localeOf } from '../../lib/format'
import Select, { type SelectOption } from '../ui/Select'
import styles from './RegionPicker.module.css'

/** Common YouTube regions ("gl" codes) offered by the quick picker. */
export const COMMON_REGIONS = [
  'TR', 'US', 'GB', 'DE', 'FR', 'NL', 'BE', 'AT', 'CH', 'IT', 'ES', 'PT', 'IE', 'SE', 'NO', 'DK', 'FI', 'PL', 'CZ',
  'GR', 'RO', 'BG', 'HU', 'UA', 'RU', 'AZ', 'GE', 'KZ', 'CY', 'CA', 'MX', 'BR', 'AR', 'CO', 'CL', 'JP', 'KR', 'TW',
  'HK', 'IN', 'PK', 'BD', 'ID', 'PH', 'VN', 'TH', 'MY', 'SG', 'AU', 'NZ', 'SA', 'AE', 'QA', 'EG', 'MA', 'IL', 'ZA', 'NG'
]

const namesCache = new Map<string, Intl.DisplayNames | null>()

/** Localized country name for a region code ("TR" → "Türkiye" / "Türkiye"). */
export function regionName(code: string, locale: string): string {
  const upper = code.toUpperCase()
  let dn = namesCache.get(locale)
  if (dn === undefined) {
    try {
      dn = new Intl.DisplayNames([locale], { type: 'region' })
    } catch {
      dn = null
    }
    namesCache.set(locale, dn)
  }
  try {
    return dn?.of(upper) ?? upper
  } catch {
    return upper
  }
}

/** Localized name of the configured region. */
export function useRegionName(): string {
  const region = useSetting('region')
  const lang = useSetting('language')
  return regionName(region || 'US', localeOf(lang))
}

export interface RegionPickerProps {
  value: string
  onChange(code: string): void
  disabled?: boolean
  size?: 'sm' | 'md'
}

export default function RegionPicker({ value, onChange, disabled, size = 'md' }: RegionPickerProps): ReactNode {
  const t = useT()
  const lang = useSetting('language')
  const current = (value || 'US').toUpperCase()

  const options = useMemo<Array<SelectOption<string>>>(() => {
    const locale = localeOf(lang)
    const codes = COMMON_REGIONS.includes(current) ? COMMON_REGIONS : [current, ...COMMON_REGIONS]
    return codes
      .map((code) => ({
        value: code,
        label: regionName(code, locale),
        icon: <span className={styles.code}>{code}</span>
      }))
      .sort((a, b) => a.label.localeCompare(b.label, locale))
  }, [lang, current])

  return (
    <div className={styles.wrap}>
      <Select
        value={current}
        options={options}
        onChange={onChange}
        disabled={disabled}
        size={size}
        minWidth={240}
        ariaLabel={t('discovery.region.label')}
        className={styles.select}
      />
    </div>
  )
}
