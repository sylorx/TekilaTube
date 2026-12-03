import { DEFAULT_SETTINGS, type Settings } from '@shared/settings'
import { api } from './api'
import { getSettings, updateSettings } from '../store/settings'

// Shareable theme files: a JSON subset of the appearance settings.

export const THEME_KEYS = [
  'theme',
  'customTheme',
  'accentColor',
  'secondaryColor',
  'playerAccentColor',
  'fontFamily',
  'baseFontSize',
  'cornerRadius',
  'cardStyle',
  'density',
  'animations',
  'blurEffects',
  'customCss'
] as const satisfies ReadonlyArray<keyof Settings>

export async function exportThemeFile(name: string): Promise<boolean> {
  const s = getSettings()
  const values: Record<string, unknown> = {}
  for (const k of THEME_KEYS) values[k] = s[k]
  const file = { app: 'TekilaTube', kind: 'theme', version: 1, name: name || 'Theme', settings: values }
  const safe = (name || 'theme').replace(/[^\p{L}\p{N}_-]+/gu, '-').toLowerCase()
  return api.store.exportFile(`tekilatube-theme-${safe}.json`, JSON.stringify(file, null, 2))
}

/** returns the theme name, or null when cancelled; throws on invalid files */
export async function importThemeFile(): Promise<string | null> {
  const picked = await api.store.importFile([{ name: 'TekilaTube theme', extensions: ['json'] }])
  if (!picked) return null
  const raw = JSON.parse(picked.content) as { kind?: string; name?: string; settings?: Record<string, unknown> }
  if (!raw || raw.kind !== 'theme' || typeof raw.settings !== 'object' || !raw.settings) throw new Error('invalid-theme')
  const patch: Partial<Settings> = {}
  for (const k of THEME_KEYS) {
    const v = raw.settings[k]
    const def = DEFAULT_SETTINGS[k]
    if (v === undefined || v === null) continue
    if (typeof v !== typeof def) continue
    if (typeof def === 'object' && (Array.isArray(def) !== Array.isArray(v))) continue
    ;(patch as Record<string, unknown>)[k] = v
  }
  if (Object.keys(patch).length === 0) throw new Error('invalid-theme')
  await updateSettings(patch)
  return raw.name || picked.name
}
