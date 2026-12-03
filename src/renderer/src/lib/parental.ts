import { create } from 'zustand'
import { getSettings } from '../store/settings'
import { promptDialog, toast } from '../store/ui'
import type { TFunction } from '../i18n'

// ============================================================================
// Parental controls: PIN (salted SHA-256, never stored in clear), a settings
// lock and a daily watch-time budget counted locally per calendar day.
// ============================================================================

const SALT = 'tekilatube:parental:v1:'
const USAGE_KEY = 'tubes.parental.usage'
const UNLOCK_MS = 15 * 60_000

export async function hashPin(pin: string): Promise<string> {
  const data = new TextEncoder().encode(SALT + pin)
  const buf = await crypto.subtle.digest('SHA-256', data)
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

function today(): string {
  const d = new Date()
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`
}

export function usedSecondsToday(): number {
  try {
    const raw = JSON.parse(localStorage.getItem(USAGE_KEY) || 'null') as { date: string; seconds: number } | null
    return raw && raw.date === today() ? raw.seconds : 0
  } catch {
    return 0
  }
}

export function addUsage(seconds: number): number {
  const total = usedSecondsToday() + seconds
  try {
    localStorage.setItem(USAGE_KEY, JSON.stringify({ date: today(), seconds: total }))
  } catch {
    /* ignore */
  }
  return total
}

interface ParentalState {
  /** epoch ms until which the PIN-protected areas stay unlocked */
  unlockedUntil: number
  /** extra minutes granted today by the parent */
  bonus: { date: string; minutes: number }
  setUnlocked(until: number): void
  grantBonus(minutes: number): void
}

export const useParental = create<ParentalState>((set, get) => ({
  unlockedUntil: 0,
  bonus: { date: today(), minutes: 0 },
  setUnlocked(until) {
    set({ unlockedUntil: until })
  },
  grantBonus(minutes) {
    const b = get().bonus
    set({ bonus: { date: today(), minutes: (b.date === today() ? b.minutes : 0) + minutes } })
  }
}))

export function parentalActive(): boolean {
  const s = getSettings()
  return s.parentalEnabled && !!s.parentalPinHash
}

export function isUnlocked(): boolean {
  return !parentalActive() || useParental.getState().unlockedUntil > Date.now()
}

/** Daily budget in seconds (Infinity when unlimited). */
export function dailyBudgetSeconds(): number {
  const s = getSettings()
  if (!parentalActive() || !s.parentalDailyMinutes) return Infinity
  const b = useParental.getState().bonus
  return (s.parentalDailyMinutes + (b.date === today() ? b.minutes : 0)) * 60
}

/** Asks for the PIN; on success unlocks for 15 minutes. */
export async function askPin(t: TFunction, title?: string): Promise<boolean> {
  const hash = getSettings().parentalPinHash
  if (!hash) return true
  const pin = await promptDialog({
    title: title ?? t('x.parental.enterPin'),
    confirmLabel: t('x.parental.unlock'),
    input: { placeholder: '••••', type: 'password' }
  })
  if (pin === null) return false
  if ((await hashPin(pin)) !== hash) {
    toast(t('x.parental.wrongPin'), { type: 'error' })
    return false
  }
  useParental.getState().setUnlocked(Date.now() + UNLOCK_MS)
  return true
}
