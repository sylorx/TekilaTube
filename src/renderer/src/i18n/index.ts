import { useCallback } from 'react'
import { useSetting } from '../store/settings'
import type { Language } from '@shared/settings'

// ============================================================================
// i18n. Each feature area owns ONE dictionary file: ./locales/<area>.ts with
//   export default { tr: { 'area.key': 'Metin' }, en: { 'area.key': 'Text' } }
// Keys must be prefixed with the area name to avoid collisions.
// Interpolation: t('search.results', { count: 3 }) with "{count} sonuç".
// Missing key: falls back to Turkish, then English, then the key itself.
// ============================================================================

type Dict = Record<string, string>
type LocaleModule = { default: { tr: Dict; en: Dict } }

const modules = import.meta.glob<LocaleModule>('./locales/*.ts', { eager: true })
const dictionaries: Record<Language, Dict> = { tr: {}, en: {} }
for (const mod of Object.values(modules)) {
  Object.assign(dictionaries.tr, mod.default.tr)
  Object.assign(dictionaries.en, mod.default.en)
}

export function translate(lang: Language, key: string, vars?: Record<string, string | number>): string {
  let s = dictionaries[lang][key] ?? dictionaries.tr[key] ?? dictionaries.en[key] ?? key
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v))
  return s
}

export type TFunction = (key: string, vars?: Record<string, string | number>) => string

/** React hook: const t = useT(); t('nav.home') */
export function useT(): TFunction {
  const lang = useSetting('language')
  return useCallback((key: string, vars?: Record<string, string | number>) => translate(lang, key, vars), [lang])
}
