// ============================================================================
// Local watch statistics (never leaves the machine): seconds watched per day
// and per channel, plus time saved by SponsorBlock skips.
// ============================================================================

const KEY = 'tubes.stats.v1'
const KEEP_DAYS = 400

export interface StatsData {
  /** 'YYYY-MM-DD' -> seconds watched */
  days: Record<string, number>
  /** channelId -> { name, seconds } */
  channels: Record<string, { name: string; seconds: number }>
  /** 'YYYY-MM-DD' -> hour bucket counts (24) */
  hours: number[]
  sbSaved: number
  sbSkips: number
  since: number
}

export function dayKey(d = new Date()): string {
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

export function readStats(): StatsData {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null') as Partial<StatsData> | null
    if (raw && typeof raw === 'object')
      return {
        days: raw.days ?? {},
        channels: raw.channels ?? {},
        hours: Array.isArray(raw.hours) && raw.hours.length === 24 ? raw.hours : new Array(24).fill(0),
        sbSaved: raw.sbSaved ?? 0,
        sbSkips: raw.sbSkips ?? 0,
        since: raw.since ?? Date.now()
      }
  } catch {
    /* corrupt → reset */
  }
  return { days: {}, channels: {}, hours: new Array(24).fill(0), sbSaved: 0, sbSkips: 0, since: Date.now() }
}

function write(s: StatsData): void {
  const keys = Object.keys(s.days).sort()
  for (const k of keys.slice(0, Math.max(0, keys.length - KEEP_DAYS))) delete s.days[k]
  try {
    localStorage.setItem(KEY, JSON.stringify(s))
  } catch {
    /* quota */
  }
}

export function addWatchTime(seconds: number, channelId?: string, channelName?: string): void {
  const s = readStats()
  const k = dayKey()
  s.days[k] = (s.days[k] ?? 0) + seconds
  s.hours[new Date().getHours()] += seconds
  if (channelId) {
    const c = s.channels[channelId] ?? { name: channelName || channelId, seconds: 0 }
    c.seconds += seconds
    if (channelName) c.name = channelName
    s.channels[channelId] = c
  }
  write(s)
}

export function addSponsorSaved(seconds: number): void {
  if (!(seconds > 0) || seconds > 3600) return
  const s = readStats()
  s.sbSaved += seconds
  s.sbSkips += 1
  write(s)
}

export function resetStats(): void {
  localStorage.removeItem(KEY)
}
