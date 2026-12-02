import { create } from 'zustand'
import { DEFAULT_SETTINGS, type Settings } from '@shared/settings'
import { api } from '../lib/api'

interface SettingsState {
  settings: Settings
  loaded: boolean
  load(): Promise<void>
  /** optimistic update + persist in main */
  update(patch: Partial<Settings>): Promise<void>
  reset(): Promise<void>
}

export const useSettingsStore = create<SettingsState>((set, get) => ({
  settings: DEFAULT_SETTINGS,
  loaded: false,
  async load() {
    const settings = await api.store.getSettings()
    set({ settings, loaded: true })
  },
  async update(patch) {
    set({ settings: { ...get().settings, ...patch } })
    const saved = await api.store.setSettings(patch)
    set({ settings: saved })
  },
  async reset() {
    const settings = await api.store.resetSettings()
    set({ settings })
  }
}))

/** Read the whole settings object (re-renders on any change). */
export function useSettings(): Settings {
  return useSettingsStore((s) => s.settings)
}

/** Read one setting key (re-renders only when that key changes). */
export function useSetting<K extends keyof Settings>(key: K): Settings[K] {
  return useSettingsStore((s) => s.settings[key])
}

export function updateSettings(patch: Partial<Settings>): Promise<void> {
  return useSettingsStore.getState().update(patch)
}

export function getSettings(): Settings {
  return useSettingsStore.getState().settings
}
