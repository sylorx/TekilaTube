import type { Language, Settings } from '@shared/settings'
import { getSettings } from '../../../store/settings'
import { localeOf } from '../../../lib/format'

// ============================================================================
// Static option catalogues used by the settings sections.
// ============================================================================

/** Regions YouTube accepts as "gl". */
export const REGION_CODES = [
  'AE', 'AR', 'AT', 'AU', 'AZ', 'BA', 'BD', 'BE', 'BG', 'BH', 'BO', 'BR', 'BY', 'CA', 'CH', 'CL', 'CO', 'CR', 'CY', 'CZ',
  'DE', 'DK', 'DO', 'DZ', 'EC', 'EE', 'EG', 'ES', 'FI', 'FR', 'GB', 'GE', 'GH', 'GR', 'GT', 'HK', 'HN', 'HR', 'HU', 'ID',
  'IE', 'IL', 'IN', 'IQ', 'IS', 'IT', 'JM', 'JO', 'JP', 'KE', 'KH', 'KR', 'KW', 'KZ', 'LA', 'LB', 'LI', 'LK', 'LT', 'LU',
  'LV', 'LY', 'MA', 'MD', 'ME', 'MK', 'MT', 'MX', 'MY', 'NG', 'NI', 'NL', 'NO', 'NP', 'NZ', 'OM', 'PA', 'PE', 'PG', 'PH',
  'PK', 'PL', 'PR', 'PT', 'PY', 'QA', 'RO', 'RS', 'RU', 'SA', 'SE', 'SG', 'SI', 'SK', 'SN', 'SV', 'TH', 'TN', 'TR', 'TW',
  'TZ', 'UA', 'UG', 'US', 'UY', 'VE', 'VN', 'YE', 'ZA', 'ZW'
]

/** Interface languages YouTube accepts as "hl". */
export const CONTENT_LANGUAGES = [
  'af', 'am', 'ar', 'as', 'az', 'be', 'bg', 'bn', 'bs', 'ca', 'cs', 'da', 'de', 'el', 'en', 'en-GB', 'en-IN', 'es', 'es-419',
  'es-US', 'et', 'eu', 'fa', 'fi', 'fil', 'fr', 'fr-CA', 'gl', 'gu', 'hi', 'hr', 'hu', 'hy', 'id', 'is', 'it', 'iw', 'ja',
  'ka', 'kk', 'km', 'kn', 'ko', 'ky', 'lo', 'lt', 'lv', 'mk', 'ml', 'mn', 'mr', 'ms', 'my', 'ne', 'nl', 'no', 'or', 'pa',
  'pl', 'pt', 'pt-PT', 'ro', 'ru', 'si', 'sk', 'sl', 'sq', 'sr', 'sr-Latn', 'sv', 'sw', 'ta', 'te', 'th', 'tr', 'uk', 'ur',
  'uz', 'vi', 'zh-CN', 'zh-HK', 'zh-TW', 'zu'
]

/** Base language codes for caption / audio track preferences. */
export const TRACK_LANGUAGES = [
  'tr', 'en', 'de', 'fr', 'es', 'it', 'pt', 'ru', 'ar', 'ja', 'ko', 'zh', 'hi', 'nl', 'pl', 'sv', 'no', 'da', 'fi', 'uk',
  'el', 'he', 'fa', 'id', 'ms', 'vi', 'th', 'cs', 'sk', 'ro', 'hu', 'bg', 'hr', 'sr', 'sl', 'az', 'ka', 'hy', 'kk', 'uz',
  'ur', 'bn', 'ta', 'te', 'fil', 'ku'
]

const displayCache = new Map<string, Intl.DisplayNames | null>()

function displayNames(locale: string, type: 'region' | 'language'): Intl.DisplayNames | null {
  const key = `${locale}|${type}`
  if (!displayCache.has(key)) {
    try {
      displayCache.set(key, new Intl.DisplayNames([locale], { type, fallback: 'code' }))
    } catch {
      displayCache.set(key, null)
    }
  }
  return displayCache.get(key) ?? null
}

function capitalize(s: string, locale: string): string {
  return s ? s.charAt(0).toLocaleUpperCase(locale) + s.slice(1) : s
}

export function regionLabel(code: string, lang: Language): string {
  const locale = localeOf(lang)
  try {
    return displayNames(locale, 'region')?.of(code) ?? code
  } catch {
    return code
  }
}

export function languageLabel(code: string, lang: Language): string {
  const locale = localeOf(lang)
  const normalized = code === 'iw' ? 'he' : code
  try {
    const name = displayNames(locale, 'language')?.of(normalized) ?? code
    return capitalize(name, locale)
  } catch {
    return code
  }
}

/** Native name of a language ("Deutsch"), used as a secondary hint. */
export function nativeLanguageLabel(code: string): string {
  const normalized = code === 'iw' ? 'he' : code
  try {
    const dn = displayNames(normalized, 'language')
    return capitalize(dn?.of(normalized) ?? code, normalized)
  } catch {
    return code
  }
}

export function sortByLabel<T extends { label: string }>(items: T[], lang: Language): T[] {
  const collator = new Intl.Collator(localeOf(lang))
  return [...items].sort((a, b) => collator.compare(a.label, b.label))
}

/**
 * Title bar style the window was created with. The page module is loaded
 * after the settings store, so this is the value at launch; changing the
 * setting needs a relaunch to take effect.
 */
export const LAUNCH_TITLEBAR: Settings['titleBarStyle'] = getSettings().titleBarStyle

export function isHttpUrl(v: string): boolean {
  try {
    const u = new URL(v)
    return (u.protocol === 'https:' || u.protocol === 'http:') && !!u.hostname
  } catch {
    return false
  }
}

export function stripTrailingSlash(v: string): string {
  return v.trim().replace(/\/+$/, '')
}
