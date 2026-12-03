import { create } from 'zustand'
import { updateSettings, getSettings } from '../store/settings'
import type { PlayerFormat } from '@shared/settings'

// ============================================================================
// Player "tools": session-level playback helpers that sit on top of the engine.
// Sleep timer here; A-B loop, chapter loop and the audio graph build on it.
// ============================================================================

export type SleepTimer = { kind: 'off' } | { kind: 'time'; endsAt: number; minutes: number } | { kind: 'video' }

/** A-B repeat range (seconds); `label` set when it came from a chapter */
export interface AbLoop {
  a: number | null
  b: number | null
  label?: string
}

interface ToolsState {
  sleep: SleepTimer
  setSleep(s: SleepTimer): void
  startSleepMinutes(minutes: number): void
  ab: AbLoop
  setAb(ab: AbLoop): void
  markA(time: number): void
  markB(time: number): void
  clearAb(): void
}

export const useTools = create<ToolsState>((set, get) => ({
  ab: { a: null, b: null },
  setAb(ab) {
    set({ ab })
  },
  markA(time) {
    const { b } = get().ab
    set({ ab: { a: time, b: b !== null && b > time + 0.2 ? b : null } })
  },
  markB(time) {
    const { a } = get().ab
    if (a === null || time > a + 0.2) set({ ab: { a: a ?? 0, b: time } })
  },
  clearAb() {
    set({ ab: { a: null, b: null } })
  },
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
