import type { Language } from '@shared/settings'
import { getSettings } from '../store/settings'

// ============================================================================
// Formatting helpers — Turkish / English aware.
// ============================================================================

function currentLang(lang?: Language): Language {
  if (lang) return lang
  try {
    return getSettings().language
  } catch {
    return 'tr'
  }
}

export function localeOf(lang?: Language): string {
  return currentLang(lang) === 'tr' ? 'tr-TR' : 'en-US'
}

const compactCache = new Map<string, Intl.NumberFormat>()
const numberCache = new Map<string, Intl.NumberFormat>()
const dateCache = new Map<string, Intl.DateTimeFormat>()
const rtfCache = new Map<string, Intl.RelativeTimeFormat>()

function compactFormatter(locale: string): Intl.NumberFormat {
  let f = compactCache.get(locale)
  if (!f) {
    f = new Intl.NumberFormat(locale, { notation: 'compact', compactDisplay: 'short', maximumFractionDigits: 1 })
    compactCache.set(locale, f)
  }
  return f
}

/** 3:05, 1:02:03. Invalid / negative input → "0:00". */
export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) seconds = 0
  const total = Math.floor(seconds)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const ss = String(s).padStart(2, '0')
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${ss}`
  return `${m}:${ss}`
}

/** Compact, locale aware: tr → "1,2 B", "3,4 Mn"; en → "1.2K", "3.4M". */
export function formatCount(n?: number, lang?: Language): string {
  if (n === undefined || n === null || !Number.isFinite(n)) return ''
  const locale = localeOf(lang)
  if (Math.abs(n) < 1000) return String(Math.round(n))
  return compactFormatter(locale).format(n)
}

/** Full number with grouping separators: 1.234.567 (tr) / 1,234,567 (en). */
export function formatNumber(n?: number, lang?: Language): string {
  if (n === undefined || n === null || !Number.isFinite(n)) return ''
  const locale = localeOf(lang)
  let f = numberCache.get(locale)
  if (!f) {
    f = new Intl.NumberFormat(locale)
    numberCache.set(locale, f)
  }
  return f.format(n)
}

/** "2 Aralık 2026" / "December 2, 2026" */
export function formatDate(ms: number, lang?: Language): string {
  if (!Number.isFinite(ms)) return ''
  const locale = localeOf(lang)
  let f = dateCache.get(locale)
  if (!f) {
    f = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric' })
    dateCache.set(locale, f)
  }
  return f.format(new Date(ms))
}

/** "2 Aralık 2026 20:30" */
export function formatDateTime(ms: number, lang?: Language): string {
  if (!Number.isFinite(ms)) return ''
  const locale = localeOf(lang)
  const key = locale + ':dt'
  let f = dateCache.get(key)
  if (!f) {
    f = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    dateCache.set(key, f)
  }
  return f.format(new Date(ms))
}

const UNITS: Array<[Intl.RelativeTimeFormatUnit, number]> = [
  ['year', 365 * 24 * 3600 * 1000],
  ['month', 30 * 24 * 3600 * 1000],
  ['week', 7 * 24 * 3600 * 1000],
  ['day', 24 * 3600 * 1000],
  ['hour', 3600 * 1000],
  ['minute', 60 * 1000],
  ['second', 1000]
]

/** "3 gün önce" / "3 days ago"; future timestamps → "2 saat içinde" / "in 2 hours". */
export function timeAgo(ms: number, lang?: Language): string {
  if (!Number.isFinite(ms)) return ''
  const locale = localeOf(lang)
  let rtf = rtfCache.get(locale)
  if (!rtf) {
    rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto', style: 'long' })
    rtfCache.set(locale, rtf)
  }
  const diff = ms - Date.now()
  const abs = Math.abs(diff)
  if (abs < 45 * 1000) return rtf.format(0, 'second')
  for (const [unit, size] of UNITS) {
    if (abs >= size || unit === 'second') {
      const value = Math.round(diff / size)
      return rtf.format(value, unit)
    }
  }
  return rtf.format(0, 'second')
}

/** Human readable byte size (KB/MB/GB). */
export function formatBytes(bytes?: number, lang?: Language): string {
  if (bytes === undefined || !Number.isFinite(bytes) || bytes < 0) return ''
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let i = 0
  let v = bytes
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i++
  }
  const locale = localeOf(lang)
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: v < 10 && i > 0 ? 1 : 0 }).format(v)} ${units[i]}`
}

/**
 * Parses "1:23" → 83, "1:02:03" → 3723, "1h2m3s" / "2m" / "90s" / "90" → seconds.
 * Returns null when the text is not a timestamp.
 */
export function parseTimestamp(text: string): number | null {
  if (typeof text !== 'string') return null
  const t = text.trim()
  if (!t) return null
  const colon = /^(?:(\d{1,3}):)?(\d{1,2}):(\d{2})$/.exec(t)
  if (colon) {
    const h = colon[1] ? Number(colon[1]) : 0
    const m = Number(colon[2])
    const s = Number(colon[3])
    if (s > 59 || (colon[1] !== undefined && m > 59)) return null
    return h * 3600 + m * 60 + s
  }
  if (/^\d+$/.test(t)) return Number(t)
  const units = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/i.exec(t)
  if (units && (units[1] || units[2] || units[3])) {
    return Number(units[1] ?? 0) * 3600 + Number(units[2] ?? 0) * 60 + Number(units[3] ?? 0)
  }
  return null
}

export interface LinkifyToken {
  type: 'text' | 'link' | 'timestamp' | 'hashtag'
  value: string
  seconds?: number
}

// url | timestamp | hashtag
const TOKEN_RE =
  /(https?:\/\/[^\s<>"'`]+|www\.[a-z0-9-]+\.[^\s<>"'`]+)|((?:\d{1,2}:)?\d{1,2}:\d{2})|(#[\p{L}\p{N}_]+)/giu

function trimUrl(url: string): { url: string; rest: string } {
  let end = url.length
  // strip trailing punctuation that is very likely not part of the url
  while (end > 0) {
    const ch = url[end - 1]
    if ('.,;:!?\'"»”’'.includes(ch)) {
      end--
      continue
    }
    if (ch === ')') {
      const slice = url.slice(0, end)
      const open = (slice.match(/\(/g) ?? []).length
      const close = (slice.match(/\)/g) ?? []).length
      if (close > open) {
        end--
        continue
      }
    }
    if (ch === ']') {
      const slice = url.slice(0, end)
      if ((slice.match(/\]/g) ?? []).length > (slice.match(/\[/g) ?? []).length) {
        end--
        continue
      }
    }
    break
  }
  return { url: url.slice(0, end), rest: url.slice(end) }
}

/** Splits text into plain text, links, timestamps (h:mm:ss / m:ss) and #hashtags. */
export function linkify(text: string): LinkifyToken[] {
  const out: LinkifyToken[] = []
  if (!text) return out
  const push = (tok: LinkifyToken): void => {
    const last = out[out.length - 1]
    if (tok.type === 'text' && last && last.type === 'text') last.value += tok.value
    else if (tok.value) out.push(tok)
  }
  let last = 0
  TOKEN_RE.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = TOKEN_RE.exec(text))) {
    const start = m.index
    const before = start > 0 ? text[start - 1] : ''
    if (m[1]) {
      // links
      if (before && /[\p{L}\p{N}@/]/u.test(before)) continue
      const { url, rest } = trimUrl(m[1])
      if (!url) continue
      push({ type: 'text', value: text.slice(last, start) })
      push({ type: 'link', value: url.startsWith('www.') ? `https://${url}` : url })
      if (rest) push({ type: 'text', value: rest })
      last = start + m[0].length
    } else if (m[2]) {
      const after = text[start + m[0].length] ?? ''
      if ((before && /[\p{N}:.,/]/u.test(before)) || (after && /[\p{N}:]/u.test(after))) continue
      const seconds = parseTimestamp(m[2])
      if (seconds === null) continue
      push({ type: 'text', value: text.slice(last, start) })
      push({ type: 'timestamp', value: m[2], seconds })
      last = start + m[0].length
    } else if (m[3]) {
      if (before && !/[\s([{,.;!?"'«“]/u.test(before)) continue
      // pure-number hashtags (#1) are usually rankings, not tags
      if (/^#\d+$/.test(m[3])) continue
      push({ type: 'text', value: text.slice(last, start) })
      push({ type: 'hashtag', value: m[3] })
      last = start + m[0].length
    }
  }
  push({ type: 'text', value: text.slice(last) })
  return out
}

const TR_CHARS = /[çğıİöşüÇĞÖŞÜ]/

function lower(word: string, turkish: boolean): string {
  return turkish ? word.toLocaleLowerCase('tr-TR') : word.toLowerCase()
}

function upperFirst(word: string, turkish: boolean): string {
  const idx = word.search(/\p{L}/u)
  if (idx < 0) return word
  const ch = word[idx]
  return word.slice(0, idx) + (turkish ? ch.toLocaleUpperCase('tr-TR') : ch.toUpperCase()) + word.slice(idx + 1)
}

/**
 * De-clickbait titles: converts SHOUTING words to sentence case, tames "!!!" / "???".
 * Short all-caps tokens (≤3 letters, e.g. "USA", "GTA") and tokens with digits ("4K", "PS5")
 * are kept unless the whole title is shouted.
 */
export function sentenceCase(title: string): string {
  if (!title) return title
  const turkish = TR_CHARS.test(title)
  const letters = title.match(/\p{L}/gu) ?? []
  const uppers = title.match(/\p{Lu}/gu) ?? []
  const shouted = letters.length >= 6 && uppers.length / letters.length > 0.7

  const tamed = title.replace(/([!?])\1+/g, '$1').replace(/(!\?|\?!)+/g, '?!')
  const parts = tamed.split(/(\s+)/)
  let sentenceStart = true
  const out: string[] = []
  for (const part of parts) {
    if (!part || /^\s+$/.test(part)) {
      out.push(part)
      continue
    }
    const wordLetters = part.match(/\p{L}/gu) ?? []
    const isUpper = wordLetters.length > 0 && wordLetters.every((c) => c !== lower(c, turkish) && c === c.toUpperCase())
    const hasDigit = /\d/.test(part)
    let w = part
    if (isUpper) {
      const keep = !shouted && (wordLetters.length <= 3 || hasDigit)
      const keepShouted = shouted && hasDigit
      if (!keep && !keepShouted) w = lower(part, turkish)
    } else if (shouted) {
      w = lower(part, turkish)
    }
    if (sentenceStart) w = upperFirst(w, turkish)
    out.push(w)
    if (/\p{L}|\p{N}/u.test(part)) sentenceStart = /[.!?:|]["')\]]*$/.test(part)
    else if (/[|•\-–—]/.test(part)) sentenceStart = true
  }
  return out.join('')
}

/** Truncate with an ellipsis. */
export function truncate(text: string, max: number): string {
  if (text.length <= max) return text
  return text.slice(0, Math.max(0, max - 1)).trimEnd() + '…'
}
