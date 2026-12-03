import { create } from 'zustand'
import { updateSettings, getSettings } from '../store/settings'
import type { PlayerFormat } from '@shared/settings'

// ============================================================================
// Player "tools": session-level playback helpers that sit on top of the engine.
// Sleep timer here; A-B loop, chapter loop and the audio graph build on it.
// ============================================================================

export type SleepTimer = { kind: 'off' } | { kind: 'time'; endsAt: number; minutes: number } | { kind: 'video' }

interface ToolsState {
  sleep: SleepTimer
  setSleep(s: SleepTimer): void
  startSleepMinutes(minutes: number): void
}

export const useTools = create<ToolsState>((set) => ({
  sleep: { kind: 'off' },
  setSleep(sleep) {
    set({ sleep })
  },
  startSleepMinutes(minutes) {
    set({ sleep: { kind: 'time', minutes, endsAt: Date.now() + minutes * 60_000 } })
  }
}))

export const SLEEP_PRESETS = [5, 10, 15, 30, 45, 60, 90, 120]

// ---------------------------------------------------------------- audio-only quick toggle
const LAST_VIDEO_FORMAT_KEY = 'tubes.player.lastVideoFormat'

export function isAudioOnlyFormat(): boolean {
  return getSettings().playerFormat === 'audio'
}

/** Switch between audio-only and the last video format; the engine reloads at the same time. */
export function toggleAudioOnly(): void {
  const cur = getSettings().playerFormat
  if (cur === 'audio') {
    const back = (localStorage.getItem(LAST_VIDEO_FORMAT_KEY) as PlayerFormat | null) ?? 'dash'
    void updateSettings({ playerFormat: back === 'audio' ? 'dash' : back })
  } else {
    localStorage.setItem(LAST_VIDEO_FORMAT_KEY, cur)
    void updateSettings({ playerFormat: 'audio' })
  }
}

export function formatRemaining(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${m}:${String(s).padStart(2, '0')}`
}
