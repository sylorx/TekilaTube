import type { Chapter, StoryboardInfo, SponsorSegment } from '@shared/types'

export function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v))
}

const pad = (n: number): string => (n < 10 ? `0${n}` : String(n))

/** 65 → "1:05", 3723 → "1:02:03" */
export function formatTime(seconds: number): string {
  const s = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = s % 60
  return h > 0 ? `${h}:${pad(m)}:${pad(ss)}` : `${m}:${pad(ss)}`
}

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ')
}

/** True when keyboard input should go to a form control instead of the player. */
export function isTypingTarget(el: Element | null): boolean {
  if (!el) return false
  const tag = el.tagName
  if (tag === 'INPUT') {
    const type = (el as HTMLInputElement).type
    return !['button', 'checkbox', 'radio', 'range', 'submit', 'reset', 'color'].includes(type)
  }
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true
  return (el as HTMLElement).isContentEditable
}

/**
 * Match a KeyboardEvent against a combo such as "k", " ", "Shift+N", "Ctrl+,", "ArrowLeft", ">".
 * Symbols that need Shift on some layouts (">", "<", "?") ignore the Shift state unless the combo asks for it.
 */
export function matchShortcut(e: KeyboardEvent, combo: string | undefined): boolean {
  if (!combo) return false
  let parts: string[]
  if (combo === '+') parts = ['+']
  else if (combo.endsWith('++')) parts = [...combo.slice(0, -2).split('+'), '+']
  else parts = combo.split('+')
  const key = parts[parts.length - 1]
  if (key === undefined || key === '') return false
  const mods = new Set(parts.slice(0, -1).map((m) => m.trim().toLowerCase()))
  const wantCtrl = mods.has('ctrl') || mods.has('control')
  const wantAlt = mods.has('alt')
  const wantShift = mods.has('shift')
  const wantMeta = mods.has('meta') || mods.has('cmd')
  if (e.ctrlKey !== wantCtrl || e.altKey !== wantAlt || e.metaKey !== wantMeta) return false

  const isLetter = /^[a-z]$/i.test(key)
  if (key.length === 1 && !isLetter) {
    if (wantShift && !e.shiftKey) return false
    if (key === ' ') return e.key === ' ' || e.code === 'Space'
    return e.key === key
  }
  if (e.shiftKey !== wantShift) return false
  if (isLetter) return e.key.toLowerCase() === key.toLowerCase()
  if (key.toLowerCase() === 'space') return e.code === 'Space'
  return e.key.toLowerCase() === key.toLowerCase()
}

/** Human readable shortcut for tooltips: "Shift+N" → "Shift+N", " " → "Space". */
export function shortcutLabel(combo: string | undefined): string {
  if (!combo) return ''
  if (combo === ' ') return 'Space'
  return combo
    .replace('ArrowLeft', '←')
    .replace('ArrowRight', '→')
    .replace('ArrowUp', '↑')
    .replace('ArrowDown', '↓')
}

export interface StoryboardFrame {
  url: string
  /** background offset in source pixels */
  x: number
  y: number
  width: number
  height: number
  sheetWidth: number
  sheetHeight: number
}

export function storyboardFrame(sb: StoryboardInfo | undefined, time: number, duration: number): StoryboardFrame | null {
  if (!sb || !sb.templateUrl || sb.count <= 0 || sb.columns <= 0 || sb.rows <= 0) return null
  const interval = sb.interval > 0 ? sb.interval : duration > 0 ? (duration * 1000) / sb.count : 0
  if (interval <= 0) return null
  const index = clamp(Math.floor((time * 1000) / interval), 0, sb.count - 1)
  const perSheet = sb.columns * sb.rows
  const sheet = Math.min(Math.floor(index / perSheet), Math.max(0, sb.storyboardCount - 1))
  const inSheet = index - sheet * perSheet
  const col = inSheet % sb.columns
  const row = Math.floor(inSheet / sb.columns)
  return {
    url: sb.templateUrl.replace('$M', String(sheet)),
    x: col * sb.thumbnailWidth,
    y: row * sb.thumbnailHeight,
    width: sb.thumbnailWidth,
    height: sb.thumbnailHeight,
    sheetWidth: sb.columns * sb.thumbnailWidth,
    sheetHeight: sb.rows * sb.thumbnailHeight
  }
}

export interface ChapterRange extends Chapter {
  end: number
  index: number
}

export function chapterRanges(chapters: Chapter[], duration: number): ChapterRange[] {
  if (!chapters.length || duration <= 0) return []
  const sorted = [...chapters].filter((c) => c.start < duration).sort((a, b) => a.start - b.start)
  return sorted.map((c, i) => ({ ...c, index: i, end: i + 1 < sorted.length ? sorted[i + 1].start : duration }))
}

export function chapterAt(ranges: ChapterRange[], time: number): ChapterRange | undefined {
  for (let i = ranges.length - 1; i >= 0; i--) if (time >= ranges[i].start) return ranges[i]
  return undefined
}

/** Overlap of [a,b] with [segStart,segEnd] as left/width percentages of the segment. */
export function clipToSegment(a: number, b: number, segStart: number, segEnd: number): { left: number; width: number } | null {
  const len = segEnd - segStart
  if (len <= 0) return null
  const s = Math.max(a, segStart)
  const e = Math.min(b, segEnd)
  if (e <= s) return null
  return { left: ((s - segStart) / len) * 100, width: ((e - s) / len) * 100 }
}

export function segmentDuration(s: SponsorSegment): number {
  return Math.max(0, s.end - s.start)
}

export function codecName(codec: string | null | undefined): string {
  if (!codec) return ''
  const c = codec.toLowerCase()
  if (c.startsWith('av01')) return 'AV1'
  if (c.startsWith('vp09') || c.startsWith('vp9')) return 'VP9'
  if (c.startsWith('vp8')) return 'VP8'
  if (c.startsWith('avc1') || c.startsWith('avc3')) return 'H.264'
  if (c.startsWith('hev1') || c.startsWith('hvc1')) return 'HEVC'
  if (c.startsWith('mp4a')) return 'AAC'
  if (c.startsWith('opus')) return 'Opus'
  if (c.startsWith('ec-3')) return 'E-AC-3'
  if (c.startsWith('ac-3')) return 'AC-3'
  return codec
}

export function formatBitrate(bps: number | undefined): string {
  if (!bps || !Number.isFinite(bps) || bps <= 0) return '—'
  if (bps >= 1_000_000) return `${(bps / 1_000_000).toFixed(2)} Mbps`
  return `${Math.round(bps / 1000)} Kbps`
}

export function readLocal<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw === null ? fallback : (JSON.parse(raw) as T)
  } catch {
    return fallback
  }
}

export function writeLocal(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* storage unavailable — non critical */
  }
}

/** Wrap a URL in the main-process stream proxy (HLS host fallback). */
export function proxied(url: string): string {
  if (url.startsWith('tubes-stream:') || url.startsWith('blob:') || url.startsWith('data:')) return url
  return `tubes-stream://proxy/?u=${encodeURIComponent(url)}`
}

/** Base mime type of a full mime string: 'video/mp4; codecs="…"' → 'video/mp4'. */
export function baseMime(mime: string | undefined, fallback: string): string {
  if (!mime) return fallback
  const m = mime.split(';')[0].trim()
  return m || fallback
}
