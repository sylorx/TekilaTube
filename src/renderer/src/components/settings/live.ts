import { DEFAULT_SETTINGS, type Settings } from '@shared/settings'
import { cleanIpcError } from '@shared/ipc'
import { translate } from '../../i18n'
import { getSettings, updateSettings, useSettingsStore } from '../../store/settings'
import { toast } from '../../store/ui'

// ============================================================================
// Settings write helpers used by the settings center.
//  - setSetting(): immediate persist (toggles, selects…)
//  - setLive(): instant local update (live theming while dragging a slider or
//    a color picker) + a debounced persist so main isn't flooded with IPC.
// ============================================================================

let pending: Partial<Settings> = {}
let timer: ReturnType<typeof setTimeout> | undefined

function reportFailure(err: unknown): void {
  const lang = getSettings().language
  toast(`${translate(lang, 'settings.saveFailed')}: ${cleanIpcError(err)}`, { type: 'error' })
}

/** Persist any queued live changes right away. */
export function flushLive(): void {
  if (timer) clearTimeout(timer)
  timer = undefined
  if (Object.keys(pending).length === 0) return
  const patch = pending
  pending = {}
  updateSettings(patch).catch(reportFailure)
}

/** Apply a patch locally at once and persist it after `delay` ms of inactivity. */
export function setLive(patch: Partial<Settings>, delay = 280): void {
  useSettingsStore.setState((s) => ({ settings: { ...s.settings, ...patch } }))
  pending = { ...pending, ...patch }
  if (timer) clearTimeout(timer)
  timer = setTimeout(flushLive, delay)
}

/** Persist a patch now (merged with anything still queued by setLive). */
export function setSetting(patch: Partial<Settings>): Promise<void> {
  if (timer) clearTimeout(timer)
  timer = undefined
  const merged = { ...pending, ...patch }
  pending = {}
  return updateSettings(merged).catch(reportFailure)
}

/** Update the local store only (used after main already persisted, e.g. adblock / proxy IPC). */
export function patchLocal(patch: Partial<Settings>): void {
  useSettingsStore.setState((s) => ({ settings: { ...s.settings, ...patch } }))
}

export function defaultValue<K extends keyof Settings>(key: K): Settings[K] {
  return structuredClone(DEFAULT_SETTINGS[key])
}

export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false
    return a.every((v, i) => deepEqual(v, b[i]))
  }
  const ao = a as Record<string, unknown>
  const bo = b as Record<string, unknown>
  const ak = Object.keys(ao)
  const bk = Object.keys(bo)
  if (ak.length !== bk.length) return false
  return ak.every((k) => Object.prototype.hasOwnProperty.call(bo, k) && deepEqual(ao[k], bo[k]))
}

export function isModified(settings: Settings, key: keyof Settings): boolean {
  return !deepEqual(settings[key], DEFAULT_SETTINGS[key])
}

export function resetPatch(keys: Array<keyof Settings>): Partial<Settings> {
  const patch: Record<string, unknown> = {}
  for (const k of keys) patch[k] = defaultValue(k)
  return patch as Partial<Settings>
}

/** Reset the given keys to their defaults and persist. */
export function resetKeys(keys: Array<keyof Settings>): Promise<void> {
  return setSetting(resetPatch(keys))
}

/**
 * Validate an imported settings object: only known keys whose value type
 * matches the default are kept. Returns the clean patch and the number of
 * ignored keys.
 */
export function sanitizeImportedSettings(raw: unknown): { patch: Partial<Settings>; ignored: number } {
  const out: Record<string, unknown> = {}
  let ignored = 0
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { patch: {}, ignored: 0 }
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!Object.prototype.hasOwnProperty.call(DEFAULT_SETTINGS, key)) {
      ignored++
      continue
    }
    const def = (DEFAULT_SETTINGS as unknown as Record<string, unknown>)[key]
    if (Array.isArray(def)) {
      if (Array.isArray(value) && value.every((v) => typeof v === 'string')) out[key] = value
      else ignored++
    } else if (def && typeof def === 'object') {
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        const merged: Record<string, unknown> = { ...(def as Record<string, unknown>) }
        for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
          const sub = (def as Record<string, unknown>)[k]
          // shortcuts accept any action name; other objects only known keys of the same type
          if (key === 'shortcuts' ? typeof v === 'string' : sub !== undefined && typeof v === typeof sub) merged[k] = v
        }
        out[key] = merged
      } else ignored++
    } else if (typeof value === typeof def && (typeof value !== 'number' || Number.isFinite(value))) {
      out[key] = value
    } else ignored++
  }
  return { patch: out as Partial<Settings>, ignored }
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', flushLive)
}
