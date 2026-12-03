import type { HistoryEntry, LibraryData, Profile, Subscription, UserPlaylist } from '@shared/types'
import { mergeSettings, type Settings } from '@shared/settings'
import type { TFunction } from '../i18n'
import { api, cleanIpcError } from './api'
import { emptyLibrary, FAVORITES_ID, useLibrary, WATCH_LATER_ID } from '../store/library'
import { toast } from '../store/ui'

// ============================================================================
// Import / export of subscriptions, watch history, playlists and full backups.
//
// The parsers and serializers are pure (no UI, no language): they throw
// ImportError with a machine readable `code` that the UI translates through
// `importErrorMessage(err, t)`. The `run*` / `apply*` helpers at the bottom
// connect them to the library store, the native file dialogs and toasts.
//
// Supported formats
//   subscriptions in : FreeTube (.db profiles NDJSON, legacy .db, JSON),
//                      NewPipe (.json), YouTube / Google Takeout (.csv, old
//                      .json), OPML (.opml / .xml), TekilaTube backup (.json)
//   subscriptions out: FreeTube .db, NewPipe .json, OPML, CSV (Takeout)
//   history in       : FreeTube history .db, Takeout watch-history.json,
//                      TekilaTube history .json, TekilaTube backup
//   history out      : FreeTube .db, TekilaTube .json
//   playlists in     : FreeTube playlists .db (+ JSON), TekilaTube playlists .json
//   playlists out    : FreeTube .db, TekilaTube .json
//   full backup      : settings + library JSON
// ============================================================================

const CHANNEL_ID_RE = /^UC[\w-]{22}$/
const CHANNEL_ID_ANY_RE = /UC[\w-]{22}/
const VIDEO_ID_RE = /^[\w-]{11}$/
const MAX_HISTORY = 5000

export type ImportErrorCode =
  | 'empty'
  | 'invalidJson'
  | 'unrecognized'
  | 'noEntries'
  | 'zip'
  | 'html'
  | 'binary'
  | 'invalidBackup'
  | 'newerBackup'

export class ImportError extends Error {
  readonly code: ImportErrorCode
  readonly detail?: string
  constructor(code: ImportErrorCode, detail?: string) {
    super(detail ? `${code}: ${detail}` : code)
    this.name = 'ImportError'
    this.code = code
    this.detail = detail
  }
}

// ---------------------------------------------------------------------------
// Generic helpers
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>

function isObj(v: unknown): v is Obj {
  return !!v && typeof v === 'object' && !Array.isArray(v)
}

function str(v: unknown): string {
  if (typeof v === 'string') return v.trim()
  if (typeof v === 'number' && Number.isFinite(v)) return String(v)
  return ''
}

function num(v: unknown): number | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string' && v.trim() && Number.isFinite(Number(v))) return Number(v)
  return undefined
}

function bool(v: unknown): boolean {
  return v === true || v === 'true' || v === 1
}

/** Accepts epoch seconds, epoch ms or a date string; returns epoch ms or undefined. */
function toMs(v: unknown): number | undefined {
  const n = num(v)
  if (n !== undefined) {
    if (n <= 0) return undefined
    return n < 1e11 ? Math.round(n * 1000) : Math.round(n)
  }
  if (typeof v === 'string' && v.trim()) {
    const parsed = Date.parse(v)
    return Number.isFinite(parsed) ? parsed : undefined
  }
  return undefined
}

function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
}

function precheck(content: string): string {
  const text = stripBom(content ?? '')
  if (!text.trim()) throw new ImportError('empty')
  // zip archives (e.g. a full NewPipe backup) start with the local file header "PK\x03\x04"
  if (text.startsWith('PK\u0003\u0004') || text.startsWith('PK\u0005\u0006')) throw new ImportError('zip')
  if (/[\u0000-\u0008\u000e-\u001a]/.test(text.slice(0, 512))) throw new ImportError('binary')
  return text
}

function tryJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown
  } catch {
    return undefined
  }
}

/** Parses newline-delimited JSON (NeDB .db files). Corrupt lines are counted and skipped. */
function parseNdjson(text: string): { rows: Obj[]; bad: number } {
  const rows: Obj[] = []
  let bad = 0
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    try {
      const v = JSON.parse(line) as unknown
      if (isObj(v)) {
        // NeDB marks deleted docs with $$deleted; index definitions with $$indexCreated
        if (v.$$deleted === true || '$$indexCreated' in v) continue
        rows.push(v)
      } else bad++
    } catch {
      bad++
    }
  }
  return { rows, bad }
}

/**
 * Parses either a JSON document or NDJSON. Returns the list of top level
 * objects (an array document yields its object elements).
 */
function parseJsonOrNdjson(text: string): { doc?: unknown; rows: Obj[]; bad: number } {
  const trimmed = text.trim()
  const doc = tryJson(trimmed)
  if (doc !== undefined) {
    if (Array.isArray(doc)) return { doc, rows: doc.filter(isObj), bad: 0 }
    if (isObj(doc)) return { doc, rows: [doc], bad: 0 }
    throw new ImportError('unrecognized')
  }
  if (trimmed.startsWith('{')) {
    const nd = parseNdjson(trimmed)
    if (nd.rows.length > 0) {
      // deduplicate NeDB docs with the same _id (later lines win, like NeDB itself)
      const byId = new Map<string, Obj>()
      const noId: Obj[] = []
      for (const r of nd.rows) {
        const id = str(r._id)
        if (id) byId.set(id, r)
        else noId.push(r)
      }
      return { rows: [...byId.values(), ...noId], bad: nd.bad }
    }
    throw new ImportError('invalidJson')
  }
  if (trimmed.startsWith('[')) throw new ImportError('invalidJson')
  if (/^\s*<(!doctype\s+html|html)/i.test(trimmed)) throw new ImportError('html')
  throw new ImportError('unrecognized')
}

function extractChannelId(value: string): string | undefined {
  if (!value) return undefined
  if (CHANNEL_ID_RE.test(value)) return value
  const m = value.match(/(?:channel\/|channel_id=|browse\/)(UC[\w-]{22})/)
  if (m) return m[1]
  const any = value.match(CHANNEL_ID_ANY_RE)
  return any && /youtube|youtu\.be|invidious|^UC/i.test(value) ? any[0] : undefined
}

function extractVideoId(value: string): string | undefined {
  if (!value) return undefined
  if (VIDEO_ID_RE.test(value)) return value
  try {
    const u = new URL(value.replace(/^\/\//, 'https://'))
    const v = u.searchParams.get('v')
    if (v && VIDEO_ID_RE.test(v)) return v
    const m = u.pathname.match(/\/(?:shorts|embed|live|v)\/([\w-]{11})/) ?? (u.hostname.endsWith('youtu.be') ? u.pathname.match(/^\/([\w-]{11})/) : null)
    if (m) return m[1]
  } catch {
    /* not a url */
  }
  const m = value.match(/[?&]v=([\w-]{11})/)
  return m?.[1]
}

function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function decodeXmlEntities(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}

function csvEscape(s: string): string {
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** Picks the delimiter that occurs most often (outside quotes) in the first line. */
function detectDelimiter(text: string): string {
  const counts: Record<string, number> = { ',': 0, ';': 0, '\t': 0 }
  let quoted = false
  for (const c of text) {
    if (c === '"') quoted = !quoted
    else if (!quoted && (c === '\n' || c === '\r')) break
    else if (!quoted && c in counts) counts[c]++
  }
  const [best, count] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]
  return count > 0 ? best : ','
}

/** RFC 4180 CSV parser (quoted fields, escaped quotes, CRLF/LF). The delimiter is auto-detected. */
export function parseCsv(text: string, delimiter = detectDelimiter(text)): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else quoted = false
      } else field += c
      continue
    }
    if (c === '"') quoted = true
    else if (c === delimiter) {
      row.push(field)
      field = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(field)
      if (row.some((f) => f.trim())) rows.push(row)
      row = []
      field = ''
    } else field += c
  }
  row.push(field)
  if (row.some((f) => f.trim())) rows.push(row)
  return rows
}

function ndjson(rows: unknown[]): string {
  return rows.map((r) => JSON.stringify(r)).join('\n') + '\n'
}

function randomId(len = 16): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
  const bytes = new Uint8Array(len)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => chars[b % chars.length]).join('')
}

function uuid(): string {
  return typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `${randomId(8)}-${randomId(4)}-${randomId(4)}-${randomId(4)}-${randomId(12)}`
}

function contrastText(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return '#FFFFFF'
  const n = parseInt(m[1], 16)
  const lin = (c: number): number => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
  }
  const l = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255)
  return l > 0.4 ? '#000000' : '#FFFFFF'
}

/** "2026-12-03" for file names. */
export function dateStamp(d = new Date()): string {
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

// ---------------------------------------------------------------------------
// Subscriptions — import
// ---------------------------------------------------------------------------

export type SubscriptionFormat = 'freetube' | 'freetube-legacy' | 'newpipe' | 'takeout-csv' | 'takeout-json' | 'opml' | 'tubes' | 'generic'

export interface ImportedSubscription {
  id: string
  name: string
  avatar?: string
}

export interface ImportedProfile {
  name: string
  color?: string
  subscriptions: ImportedSubscription[]
}

export interface SubscriptionImport {
  format: SubscriptionFormat
  /** union of every subscription found (deduplicated) */
  subscriptions: ImportedSubscription[]
  /** named profiles (FreeTube profiles / TekilaTube backup), excluding FreeTube's "All Channels" */
  profiles: ImportedProfile[]
  /** channel URLs without a UC id (custom /c/ or @handle urls) — resolve before importing */
  unresolved: Array<{ url: string; name: string }>
  /** entries that could not be understood (non-YouTube services, broken lines…) */
  skipped: number
}

function dedupeSubs(list: ImportedSubscription[]): ImportedSubscription[] {
  const map = new Map<string, ImportedSubscription>()
  for (const s of list) {
    if (!s.id) continue
    const prev = map.get(s.id)
    if (!prev) map.set(s.id, s)
    else map.set(s.id, { id: s.id, name: prev.name || s.name, avatar: prev.avatar || s.avatar })
  }
  return [...map.values()]
}

function subFromObj(o: Obj): ImportedSubscription | null {
  // FreeTube profile sub {id,name,thumbnail}; legacy {channelId,channelName,channelThumbnail};
  // generic {channelId|id|url, name|title|channelName}
  const snippet = isObj(o.snippet) ? o.snippet : undefined
  const resource = snippet && isObj(snippet.resourceId) ? snippet.resourceId : undefined
  const id =
    extractChannelId(str(o.id)) ??
    extractChannelId(str(o.channelId)) ??
    extractChannelId(str(o.authorId)) ??
    extractChannelId(str(resource?.channelId)) ??
    extractChannelId(str(o.url)) ??
    extractChannelId(str(o.channelUrl))
  if (!id) return null
  const name = str(o.name) || str(o.channelName) || str(o.title) || str(o.author) || str(snippet?.title) || id
  let avatar = str(o.thumbnail) || str(o.channelThumbnail) || str(o.avatar)
  if (!avatar && snippet && isObj(snippet.thumbnails)) {
    const th = snippet.thumbnails
    const pick = (isObj(th.high) && th.high) || (isObj(th.medium) && th.medium) || (isObj(th.default) && th.default)
    if (pick) avatar = str((pick as Obj).url)
  }
  return { id, name, avatar: avatar || undefined }
}

function parseOpml(text: string): SubscriptionImport {
  const subs: ImportedSubscription[] = []
  let skipped = 0
  const add = (xmlUrl: string, title: string): void => {
    const id = extractChannelId(xmlUrl)
    if (id) subs.push({ id, name: title || id })
    else skipped++
  }
  let parsedWithDom = false
  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(text, 'text/xml')
    if (!doc.querySelector('parsererror')) {
      parsedWithDom = true
      for (const el of Array.from(doc.getElementsByTagName('outline'))) {
        const xmlUrl = el.getAttribute('xmlUrl') ?? el.getAttribute('xmlurl') ?? el.getAttribute('url') ?? ''
        if (!xmlUrl) continue
        add(xmlUrl, (el.getAttribute('title') ?? el.getAttribute('text') ?? '').trim())
      }
    }
  }
  if (!parsedWithDom) {
    // tolerant fallback for slightly malformed XML
    const re = /<outline\b([^>]*)>/gi
    let m: RegExpExecArray | null
    while ((m = re.exec(text))) {
      const attrs = m[1]
      const get = (name: string): string => {
        const a = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i').exec(attrs)
        return a ? decodeXmlEntities(a[2] ?? a[3] ?? '').trim() : ''
      }
      const xmlUrl = get('xmlUrl') || get('url')
      if (xmlUrl) add(xmlUrl, get('title') || get('text'))
    }
  }
  return { format: 'opml', subscriptions: dedupeSubs(subs), profiles: [], unresolved: [], skipped }
}

function parseSubscriptionCsv(text: string): SubscriptionImport {
  const rows = parseCsv(text)
  if (rows.length === 0) throw new ImportError('noEntries')
  // find the columns: id column = first column whose cells look like UC ids
  const header = rows[0].map((h) => h.trim().toLowerCase())
  const hasHeader = !rows[0].some((c) => CHANNEL_ID_RE.test(c.trim()))
  const body = hasHeader ? rows.slice(1) : rows
  const width = Math.max(...rows.map((r) => r.length))
  let idCol = -1
  let urlCol = -1
  let nameCol = -1
  for (let c = 0; c < width; c++) {
    const sample = body.slice(0, 20).map((r) => (r[c] ?? '').trim())
    if (idCol < 0 && sample.some((v) => CHANNEL_ID_RE.test(v))) idCol = c
    else if (urlCol < 0 && sample.some((v) => /^https?:\/\//i.test(v))) urlCol = c
  }
  if (hasHeader) {
    const titleIdx = header.findIndex((h, i) => i !== idCol && i !== urlCol && /(title|name|başlı|ad[ıi]|nom|titel|nombre)/i.test(h))
    if (titleIdx >= 0) nameCol = titleIdx
  }
  if (nameCol < 0) {
    for (let c = 0; c < width; c++) {
      if (c !== idCol && c !== urlCol) {
        nameCol = c
        break
      }
    }
  }
  if (idCol < 0 && urlCol < 0) throw new ImportError('unrecognized')
  const subs: ImportedSubscription[] = []
  const unresolved: Array<{ url: string; name: string }> = []
  let skipped = 0
  for (const r of body) {
    const idCell = idCol >= 0 ? (r[idCol] ?? '').trim() : ''
    const urlCell = urlCol >= 0 ? (r[urlCol] ?? '').trim() : ''
    const name = nameCol >= 0 ? (r[nameCol] ?? '').trim() : ''
    const id = extractChannelId(idCell) ?? extractChannelId(urlCell)
    if (id) subs.push({ id, name: name || id })
    else if (/^https?:\/\/(www\.|m\.)?youtube\.com\//i.test(urlCell)) unresolved.push({ url: urlCell, name })
    else skipped++
  }
  return { format: 'takeout-csv', subscriptions: dedupeSubs(subs), profiles: [], unresolved, skipped }
}

function parseNewPipe(doc: Obj): SubscriptionImport {
  const list = Array.isArray(doc.subscriptions) ? doc.subscriptions : []
  const subs: ImportedSubscription[] = []
  const unresolved: Array<{ url: string; name: string }> = []
  let skipped = 0
  for (const item of list) {
    if (!isObj(item)) {
      skipped++
      continue
    }
    const service = num(item.service_id)
    if (service !== undefined && service !== 0) {
      skipped++ // 0 = YouTube; others are SoundCloud, PeerTube…
      continue
    }
    const url = str(item.url)
    const name = str(item.name)
    const id = extractChannelId(url)
    if (id) subs.push({ id, name: name || id })
    else if (/youtube\.com\//i.test(url)) unresolved.push({ url, name })
    else skipped++
  }
  return { format: 'newpipe', subscriptions: dedupeSubs(subs), profiles: [], unresolved, skipped }
}

/** Detects the format of a subscription export and parses it. Throws ImportError. */
export function parseSubscriptions(content: string, fileName = ''): SubscriptionImport {
  const text = precheck(content)
  const trimmed = text.trim()
  const lower = fileName.toLowerCase()

  // OPML / XML
  if (trimmed.startsWith('<') || lower.endsWith('.opml') || lower.endsWith('.xml')) {
    if (/^\s*<(!doctype\s+html|html)/i.test(trimmed)) throw new ImportError('html')
    const res = parseOpml(trimmed)
    if (res.subscriptions.length === 0) throw new ImportError('noEntries')
    return res
  }

  // JSON / NDJSON
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const { doc, rows, bad } = parseJsonOrNdjson(trimmed)

    // TekilaTube full backup
    if (isObj(doc) && doc.format === 'tubes-backup' && isObj(doc.library)) {
      const lib = normalizeLibrary(doc.library)
      const profiles = lib.profiles.map((p) => ({ name: p.name, color: p.color, subscriptions: p.subscriptions.map(({ id, name, avatar }) => ({ id, name, avatar })) }))
      const all = dedupeSubs(profiles.flatMap((p) => p.subscriptions))
      if (all.length === 0) throw new ImportError('noEntries')
      return { format: 'tubes', subscriptions: all, profiles: profiles.length > 1 ? profiles : [], unresolved: [], skipped: 0 }
    }
    // TekilaTube subscription export {format:'tubes-subscriptions', profiles:[...]}
    if (isObj(doc) && doc.format === 'tubes-subscriptions' && Array.isArray(doc.profiles)) {
      const profiles: ImportedProfile[] = []
      for (const p of doc.profiles) {
        if (!isObj(p) || !Array.isArray(p.subscriptions)) continue
        const subs = p.subscriptions.filter(isObj).map(subFromObj).filter((s): s is ImportedSubscription => !!s)
        profiles.push({ name: str(p.name) || 'Profile', color: str(p.color) || undefined, subscriptions: dedupeSubs(subs) })
      }
      const all = dedupeSubs(profiles.flatMap((p) => p.subscriptions))
      if (all.length === 0) throw new ImportError('noEntries')
      return { format: 'tubes', subscriptions: all, profiles: profiles.length > 1 ? profiles : [], unresolved: [], skipped: 0 }
    }
    // NewPipe
    if (isObj(doc) && Array.isArray(doc.subscriptions) && ('app_version' in doc || 'app_version_int' in doc || doc.subscriptions.some((s) => isObj(s) && 'service_id' in s))) {
      const res = parseNewPipe(doc)
      if (res.subscriptions.length === 0 && res.unresolved.length === 0) throw new ImportError('noEntries')
      return res
    }

    // FreeTube profiles (.db NDJSON or JSON array of profiles)
    const profileRows = rows.filter((r) => Array.isArray(r.subscriptions))
    if (profileRows.length > 0) {
      const profiles: ImportedProfile[] = []
      let all: ImportedSubscription[] = []
      let skipped = bad
      for (const r of profileRows) {
        const subs: ImportedSubscription[] = []
        for (const s of r.subscriptions as unknown[]) {
          const parsed = isObj(s) ? subFromObj(s) : null
          if (parsed) subs.push(parsed)
          else skipped++
        }
        const deduped = dedupeSubs(subs)
        all = all.concat(deduped)
        const isAll = str(r._id) === 'allChannels'
        if (!isAll) profiles.push({ name: str(r.name) || 'Profile', color: str(r.bgColor) || undefined, subscriptions: deduped })
      }
      const union = dedupeSubs(all)
      if (union.length === 0) throw new ImportError('noEntries')
      return { format: 'freetube', subscriptions: union, profiles: profiles.filter((p) => p.subscriptions.length > 0), unresolved: [], skipped }
    }

    // Legacy FreeTube (one channel per line), Takeout JSON, generic arrays
    const subs: ImportedSubscription[] = []
    let skipped = bad
    let takeout = false
    let legacy = false
    for (const r of rows) {
      if (isObj(r.snippet)) takeout = true
      if ('channelId' in r && 'channelName' in r) legacy = true
      const s = subFromObj(r)
      if (s) subs.push(s)
      else skipped++
    }
    if (subs.length === 0) throw new ImportError(rows.length === 0 ? 'noEntries' : 'unrecognized')
    return {
      format: takeout ? 'takeout-json' : legacy ? 'freetube-legacy' : 'generic',
      subscriptions: dedupeSubs(subs),
      profiles: [],
      unresolved: [],
      skipped
    }
  }

  if (/^\s*<(!doctype\s+html|html)/i.test(trimmed)) throw new ImportError('html')

  // CSV (Takeout subscriptions.csv) or a plain list of channel URLs / ids
  if (lower.endsWith('.csv') || /,|;|\t/.test(trimmed.split(/\r?\n/)[0] ?? '')) return parseSubscriptionCsv(trimmed)
  const subs: ImportedSubscription[] = []
  const unresolved: Array<{ url: string; name: string }> = []
  let skipped = 0
  for (const raw of trimmed.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const id = extractChannelId(line)
    if (id) subs.push({ id, name: id })
    else if (/youtube\.com\/(@|c\/|user\/)/i.test(line) || /^@[\w.-]+$/.test(line)) unresolved.push({ url: line, name: '' })
    else skipped++
  }
  if (subs.length === 0 && unresolved.length === 0) throw new ImportError('unrecognized')
  return { format: 'generic', subscriptions: dedupeSubs(subs), profiles: [], unresolved, skipped }
}

// ---------------------------------------------------------------------------
// Subscriptions — export
// ---------------------------------------------------------------------------

export type SubscriptionExportFormat = 'freetube' | 'newpipe' | 'opml' | 'csv'

export const SUBSCRIPTION_EXPORT_EXT: Record<SubscriptionExportFormat, string> = {
  freetube: 'db',
  newpipe: 'json',
  opml: 'opml',
  csv: 'csv'
}

const channelUrl = (id: string): string => `https://www.youtube.com/channel/${id}`
const channelFeedUrl = (id: string): string => `https://www.youtube.com/feeds/videos.xml?channel_id=${id}`

function sortSubs<T extends { name: string }>(subs: T[]): T[] {
  return [...subs].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
}

/** FreeTube profiles.db: first line is "All Channels" with every subscription, then one line per extra profile. */
export function exportSubscriptionsFreeTube(profiles: Profile[]): string {
  const toFt = (s: Subscription): Obj => ({ id: s.id, name: s.name, thumbnail: s.avatar ?? '' })
  const union = new Map<string, Subscription>()
  for (const p of profiles) for (const s of p.subscriptions) if (!union.has(s.id)) union.set(s.id, s)
  const rows: Obj[] = [
    {
      name: 'All Channels',
      bgColor: '#000000',
      textColor: '#FFFFFF',
      subscriptions: sortSubs([...union.values()]).map(toFt),
      _id: 'allChannels'
    }
  ]
  if (profiles.length > 1) {
    for (const p of profiles) {
      rows.push({
        name: p.name,
        bgColor: p.color,
        textColor: contrastText(p.color),
        subscriptions: sortSubs(p.subscriptions).map(toFt),
        _id: p.id === 'allChannels' ? `tubes-${p.id}` : p.id
      })
    }
  }
  return ndjson(rows)
}

export function exportSubscriptionsNewPipe(subs: Subscription[]): string {
  return JSON.stringify(
    {
      app_version: '0.27.6',
      app_version_int: 1005,
      subscriptions: sortSubs(subs).map((s) => ({ service_id: 0, url: channelUrl(s.id), name: s.name }))
    },
    null,
    2
  )
}

export function exportSubscriptionsOpml(subs: Subscription[], title = 'YouTube Subscriptions'): string {
  const lines = sortSubs(subs).map(
    (s) => `      <outline text="${escapeXml(s.name)}" title="${escapeXml(s.name)}" type="rss" xmlUrl="${escapeXml(channelFeedUrl(s.id))}" htmlUrl="${escapeXml(channelUrl(s.id))}"/>`
  )
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<opml version="1.1">',
    '  <head>',
    `    <title>${escapeXml(title)}</title>`,
    `    <dateCreated>${new Date().toUTCString()}</dateCreated>`,
    '  </head>',
    '  <body>',
    `    <outline text="${escapeXml(title)}" title="${escapeXml(title)}">`,
    ...lines,
    '    </outline>',
    '  </body>',
    '</opml>',
    ''
  ].join('\n')
}

/** Google Takeout compatible subscriptions.csv. */
export function exportSubscriptionsCsv(subs: Subscription[]): string {
  const rows = ['Channel Id,Channel Url,Channel Title', ...sortSubs(subs).map((s) => [s.id, channelUrl(s.id), s.name].map(csvEscape).join(','))]
  return rows.join('\r\n') + '\r\n'
}

export function exportSubscriptions(format: SubscriptionExportFormat, profiles: Profile[]): string {
  const union = new Map<string, Subscription>()
  for (const p of profiles) for (const s of p.subscriptions) if (!union.has(s.id)) union.set(s.id, s)
  const subs = [...union.values()]
  switch (format) {
    case 'freetube':
      return exportSubscriptionsFreeTube(profiles)
    case 'newpipe':
      return exportSubscriptionsNewPipe(subs)
    case 'opml':
      return exportSubscriptionsOpml(subs)
    case 'csv':
      return exportSubscriptionsCsv(subs)
  }
}

export function subscriptionExportName(format: SubscriptionExportFormat): string {
  const base = format === 'freetube' ? 'freetube-subscriptions' : format === 'newpipe' ? 'newpipe-subscriptions' : format === 'csv' ? 'subscriptions' : 'tubes-subscriptions'
  return `${base}-${dateStamp()}.${SUBSCRIPTION_EXPORT_EXT[format]}`
}

// ---------------------------------------------------------------------------
// History — import / export
// ---------------------------------------------------------------------------

export type HistoryFormat = 'freetube' | 'takeout' | 'tubes'

export interface HistoryImport {
  format: HistoryFormat
  entries: HistoryEntry[]
  skipped: number
}

const TAKEOUT_TITLE_PREFIX = [
  /^Watched\s+/i,
  /^Visto\s+/i,
  /^Vu\s+/i,
  /^Angesehen:\s*/i,
  /^Assistiu a\s+/i,
  /^Şunu izlediniz:\s*/i,
  /^İzlendi:\s*/i,
  /^İzlediniz:\s*/i
]
const TAKEOUT_TITLE_SUFFIX = [/\s+(videosunu\s+)?izlediniz\.?$/i, /\s+izlendi\.?$/i, /\s+angesehen$/i]

function cleanTakeoutTitle(title: string): string {
  let t = title.trim()
  for (const re of TAKEOUT_TITLE_PREFIX) t = t.replace(re, '')
  for (const re of TAKEOUT_TITLE_SUFFIX) t = t.replace(re, '')
  return t.trim()
}

function historyFromFreeTube(o: Obj): HistoryEntry | null {
  const videoId = str(o.videoId)
  if (!VIDEO_ID_RE.test(videoId)) return null
  const watchedAt = toMs(o.timeWatched) ?? toMs(o.watchedAt) ?? Date.now()
  const duration = num(o.lengthSeconds) ?? num(o.duration)
  const position = num(o.watchProgress) ?? num(o.position) ?? 0
  const thumb = str(o.thumbnail) || (Array.isArray(o.videoThumbnails) && isObj(o.videoThumbnails[0]) ? str(o.videoThumbnails[0].url) : '')
  return {
    videoId,
    title: str(o.title) || videoId,
    channelId: str(o.authorId) || str(o.channelId) || undefined,
    channelName: str(o.author) || str(o.channelName) || undefined,
    thumbnail: thumb || undefined,
    duration: duration && duration > 0 ? duration : undefined,
    position: Math.max(0, position),
    watchedAt
  }
}

function historyFromTakeout(o: Obj): HistoryEntry | null {
  const url = str(o.titleUrl)
  const videoId = extractVideoId(url)
  if (!videoId) return null
  // ads watched through Google Ads are listed too
  if (Array.isArray(o.details) && o.details.some((d) => isObj(d) && /ads/i.test(str(d.name)))) return null
  const sub = Array.isArray(o.subtitles) && isObj(o.subtitles[0]) ? o.subtitles[0] : undefined
  const watchedAt = toMs(o.time) ?? Date.now()
  const title = cleanTakeoutTitle(str(o.title)) || videoId
  return {
    videoId,
    title: title === url ? videoId : title,
    channelId: extractChannelId(str(sub?.url)),
    channelName: str(sub?.name) || undefined,
    position: 0,
    watchedAt
  }
}

function sanitizeHistoryEntry(o: unknown): HistoryEntry | null {
  if (!isObj(o)) return null
  const videoId = str(o.videoId)
  if (!VIDEO_ID_RE.test(videoId)) return null
  return {
    videoId,
    title: str(o.title) || videoId,
    channelId: str(o.channelId) || undefined,
    channelName: str(o.channelName) || undefined,
    thumbnail: str(o.thumbnail) || undefined,
    duration: num(o.duration),
    position: Math.max(0, num(o.position) ?? 0),
    watchedAt: toMs(o.watchedAt) ?? Date.now()
  }
}

export function parseHistory(content: string, fileName = ''): HistoryImport {
  const text = precheck(content)
  const trimmed = text.trim()
  if (/^\s*<(!doctype\s+html|html)/i.test(trimmed) || fileName.toLowerCase().endsWith('.html')) throw new ImportError('html')
  const { doc, rows, bad } = parseJsonOrNdjson(trimmed)

  if (isObj(doc) && (doc.format === 'tubes-history' || doc.format === 'tubes-backup')) {
    const list = doc.format === 'tubes-backup' && isObj(doc.library) ? doc.library.history : doc.history
    if (!Array.isArray(list)) throw new ImportError('noEntries')
    const entries = list.map(sanitizeHistoryEntry).filter((e): e is HistoryEntry => !!e)
    if (entries.length === 0) throw new ImportError('noEntries')
    return { format: 'tubes', entries, skipped: list.length - entries.length }
  }

  const takeout = rows.some((r) => 'titleUrl' in r || ('header' in r && 'time' in r))
  const freetube = rows.some((r) => 'videoId' in r && ('timeWatched' in r || 'watchProgress' in r || 'lengthSeconds' in r))
  if (!takeout && !freetube) {
    // maybe a plain array of TekilaTube history entries
    const entries = rows.map(sanitizeHistoryEntry).filter((e): e is HistoryEntry => !!e)
    if (entries.length > 0) return { format: 'tubes', entries, skipped: rows.length - entries.length + bad }
    throw new ImportError(rows.length === 0 ? 'noEntries' : 'unrecognized')
  }
  const entries: HistoryEntry[] = []
  let skipped = bad
  for (const r of rows) {
    const e = takeout ? historyFromTakeout(r) : historyFromFreeTube(r)
    if (e) entries.push(e)
    else skipped++
  }
  if (entries.length === 0) throw new ImportError('noEntries')
  return { format: takeout ? 'takeout' : 'freetube', entries, skipped }
}

/** Merges imported entries into history: one entry per video, newest watch wins, keeps the larger position. */
export function mergeHistory(current: HistoryEntry[], incoming: HistoryEntry[]): { history: HistoryEntry[]; added: number } {
  const map = new Map<string, HistoryEntry>()
  for (const h of current) map.set(h.videoId, h)
  let added = 0
  for (const h of incoming) {
    const prev = map.get(h.videoId)
    if (!prev) {
      map.set(h.videoId, h)
      added++
      continue
    }
    const newer = h.watchedAt > prev.watchedAt ? h : prev
    const older = newer === h ? prev : h
    map.set(h.videoId, {
      ...older,
      ...Object.fromEntries(Object.entries(newer).filter(([, v]) => v !== undefined && v !== '')),
      position: Math.max(prev.position || 0, h.position || 0),
      watchedAt: Math.max(prev.watchedAt, h.watchedAt)
    } as HistoryEntry)
  }
  const history = [...map.values()].sort((a, b) => b.watchedAt - a.watchedAt).slice(0, MAX_HISTORY)
  return { history, added }
}

export function exportHistoryFreeTube(history: HistoryEntry[]): string {
  return ndjson(
    history.map((h) => ({
      videoId: h.videoId,
      title: h.title,
      author: h.channelName ?? '',
      authorId: h.channelId ?? '',
      published: '',
      description: '',
      viewCount: 0,
      lengthSeconds: h.duration ?? 0,
      watchProgress: h.position ?? 0,
      timeWatched: h.watchedAt,
      isLive: false,
      type: 'video',
      _id: randomId()
    }))
  )
}

export function exportHistoryJson(history: HistoryEntry[]): string {
  return JSON.stringify({ format: 'tubes-history', version: 1, exportedAt: Date.now(), history }, null, 2)
}

// ---------------------------------------------------------------------------
// Playlists — import / export
// ---------------------------------------------------------------------------

type PlaylistVideo = UserPlaylist['videos'][number]

export interface ImportedPlaylist {
  title: string
  description?: string
  /** maps FreeTube's built-ins onto ours */
  builtin?: typeof FAVORITES_ID | typeof WATCH_LATER_ID
  videos: PlaylistVideo[]
  createdAt?: number
}

export interface PlaylistImport {
  format: 'freetube' | 'tubes'
  playlists: ImportedPlaylist[]
  skipped: number
}

function playlistVideoFromObj(o: Obj): PlaylistVideo | null {
  const id = str(o.videoId) || str(o.id)
  if (!VIDEO_ID_RE.test(id)) return null
  const duration = num(o.lengthSeconds) ?? num(o.duration)
  const thumbnails = Array.isArray(o.thumbnails)
    ? o.thumbnails.filter(isObj).map((t) => ({ url: str(t.url), width: num(t.width), height: num(t.height) })).filter((t) => t.url)
    : []
  return {
    id,
    title: str(o.title) || id,
    thumbnails,
    duration: duration && duration > 0 ? duration : undefined,
    channelId: str(o.authorId) || str(o.channelId) || undefined,
    channelName: str(o.author) || str(o.channelName) || undefined,
    published: toMs(o.published),
    viewCount: num(o.viewCount),
    isLive: bool(o.isLive) || undefined,
    addedAt: toMs(o.timeAdded) ?? toMs(o.addedAt) ?? Date.now()
  }
}

function builtinFor(id: string, title: string): ImportedPlaylist['builtin'] {
  const t = title.trim().toLowerCase()
  if (id === 'favorites' || t === 'favorites' || t === 'favoriler') return FAVORITES_ID
  if (id === 'watchLater' || id === 'watch-later' || t === 'watch later' || t === 'daha sonra izle') return WATCH_LATER_ID
  return undefined
}

export function parsePlaylists(content: string): PlaylistImport {
  const text = precheck(content)
  const { doc, rows, bad } = parseJsonOrNdjson(text.trim())

  // TekilaTube export / backup
  if (isObj(doc) && (doc.format === 'tubes-playlists' || doc.format === 'tubes-backup')) {
    const list = doc.format === 'tubes-backup' && isObj(doc.library) ? doc.library.playlists : doc.playlists
    if (!Array.isArray(list)) throw new ImportError('noEntries')
    const playlists: ImportedPlaylist[] = []
    let skipped = 0
    for (const p of list) {
      if (!isObj(p) || !Array.isArray(p.videos)) {
        skipped++
        continue
      }
      const videos = p.videos.filter(isObj).map(playlistVideoFromObj).filter((v): v is PlaylistVideo => !!v)
      const title = str(p.title) || 'Playlist'
      playlists.push({ title, description: str(p.description) || undefined, builtin: builtinFor(str(p.id), title), videos, createdAt: toMs(p.createdAt) })
    }
    if (playlists.length === 0) throw new ImportError('noEntries')
    return { format: 'tubes', playlists, skipped }
  }

  const candidates = rows.filter((r) => Array.isArray(r.videos))
  if (candidates.length === 0) throw new ImportError(rows.length === 0 ? 'noEntries' : 'unrecognized')
  const playlists: ImportedPlaylist[] = []
  let skipped = bad + rows.length - candidates.length
  for (const r of candidates) {
    const title = str(r.playlistName) || str(r.title) || 'Playlist'
    const videos: PlaylistVideo[] = []
    for (const v of r.videos as unknown[]) {
      const pv = isObj(v) ? playlistVideoFromObj(v) : null
      if (pv) videos.push(pv)
      else skipped++
    }
    playlists.push({
      title,
      description: str(r.description) || undefined,
      builtin: builtinFor(str(r._id), title),
      videos,
      createdAt: toMs(r.createdAt)
    })
  }
  return { format: 'freetube', playlists, skipped }
}

/** Merges imported playlists: built-ins and same-titled playlists receive the new videos, others are created. */
export function mergePlaylists(current: UserPlaylist[], incoming: ImportedPlaylist[]): { playlists: UserPlaylist[]; created: number; videosAdded: number } {
  const playlists = current.map((p) => ({ ...p, videos: [...p.videos] }))
  let created = 0
  let videosAdded = 0
  const now = Date.now()
  for (const inc of incoming) {
    const target =
      (inc.builtin && playlists.find((p) => p.id === inc.builtin)) ||
      playlists.find((p) => !p.protected && p.title.trim().toLocaleLowerCase() === inc.title.trim().toLocaleLowerCase())
    if (target) {
      const have = new Set(target.videos.map((v) => v.id))
      const fresh = inc.videos.filter((v) => !have.has(v.id) && (have.add(v.id), true))
      if (fresh.length) {
        target.videos.push(...fresh)
        target.updatedAt = now
        videosAdded += fresh.length
      }
      continue
    }
    const seen = new Set<string>()
    const videos = inc.videos.filter((v) => !seen.has(v.id) && (seen.add(v.id), true))
    playlists.push({
      id: randomId(10).toLowerCase() + now.toString(36),
      title: inc.title,
      description: inc.description,
      createdAt: inc.createdAt ?? now,
      updatedAt: now,
      protected: false,
      videos
    })
    created++
    videosAdded += videos.length
  }
  return { playlists, created, videosAdded }
}

export function exportPlaylistsFreeTube(playlists: UserPlaylist[]): string {
  return ndjson(
    playlists.map((p) => ({
      playlistName: p.title,
      protected: !!p.protected,
      description: p.description ?? '',
      videos: p.videos.map((v) => ({
        videoId: v.id,
        title: v.title,
        author: v.channelName ?? '',
        authorId: v.channelId ?? '',
        lengthSeconds: v.duration ?? 0,
        published: v.published,
        timeAdded: v.addedAt,
        playlistItemId: uuid(),
        type: 'video'
      })),
      _id: p.id === FAVORITES_ID ? 'favorites' : p.id === WATCH_LATER_ID ? 'watchLater' : `ft-playlist--${p.id}`,
      createdAt: p.createdAt,
      lastUpdatedAt: p.updatedAt
    }))
  )
}

export function exportPlaylistsJson(playlists: UserPlaylist[]): string {
  return JSON.stringify({ format: 'tubes-playlists', version: 1, exportedAt: Date.now(), playlists }, null, 2)
}

// ---------------------------------------------------------------------------
// Full backup
// ---------------------------------------------------------------------------

export const BACKUP_VERSION = 1

export interface TubesBackup {
  format: 'tubes-backup'
  version: number
  exportedAt: number
  appVersion?: string
  settings: Settings
  library: LibraryData
}

export function createBackup(settings: Settings, library: LibraryData, appVersion?: string): string {
  const backup: TubesBackup = { format: 'tubes-backup', version: BACKUP_VERSION, exportedAt: Date.now(), appVersion, settings, library }
  return JSON.stringify(backup, null, 2)
}

/** Validates and repairs a library object coming from an untrusted file. */
export function normalizeLibrary(raw: unknown): LibraryData {
  const base = emptyLibrary()
  if (!isObj(raw)) throw new ImportError('invalidBackup')
  const profiles: Profile[] = []
  if (Array.isArray(raw.profiles)) {
    for (const p of raw.profiles) {
      if (!isObj(p)) continue
      const subs: Subscription[] = []
      const seen = new Set<string>()
      if (Array.isArray(p.subscriptions)) {
        for (const s of p.subscriptions) {
          if (!isObj(s)) continue
          const id = extractChannelId(str(s.id))
          if (!id || seen.has(id)) continue
          seen.add(id)
          subs.push({ id, name: str(s.name) || id, avatar: str(s.avatar) || undefined, subscribedAt: toMs(s.subscribedAt) ?? Date.now() })
        }
      }
      profiles.push({ id: str(p.id) || randomId(10), name: str(p.name) || base.profiles[0].name, color: /^#[0-9a-f]{3,8}$/i.test(str(p.color)) ? str(p.color) : '#ff4e45', subscriptions: subs })
    }
  }
  if (profiles.length === 0) profiles.push(base.profiles[0])
  const history = Array.isArray(raw.history) ? raw.history.map(sanitizeHistoryEntry).filter((e): e is HistoryEntry => !!e).slice(0, MAX_HISTORY) : []
  const playlists: UserPlaylist[] = []
  if (Array.isArray(raw.playlists)) {
    for (const p of raw.playlists) {
      if (!isObj(p)) continue
      const videos = Array.isArray(p.videos) ? p.videos.filter(isObj).map(playlistVideoFromObj).filter((v): v is PlaylistVideo => !!v) : []
      const id = str(p.id) || randomId(10)
      playlists.push({
        id,
        title: str(p.title) || 'Playlist',
        description: str(p.description) || undefined,
        createdAt: toMs(p.createdAt) ?? Date.now(),
        updatedAt: toMs(p.updatedAt) ?? Date.now(),
        protected: id === FAVORITES_ID || id === WATCH_LATER_ID,
        videos
      })
    }
  }
  for (const builtin of base.playlists) if (!playlists.some((p) => p.id === builtin.id)) playlists.unshift(builtin)
  const searchHistory = Array.isArray(raw.searchHistory) ? raw.searchHistory.map(str).filter(Boolean).slice(0, 50) : []
  const blockedChannels = Array.isArray(raw.blockedChannels)
    ? raw.blockedChannels.filter(isObj).map((b) => ({ id: str(b.id), name: str(b.name) || str(b.id) })).filter((b) => b.id)
    : []
  const activeId = str(raw.activeProfileId)
  return {
    version: num(raw.version) ?? base.version,
    activeProfileId: profiles.some((p) => p.id === activeId) ? activeId : profiles[0].id,
    profiles,
    history,
    playlists,
    searchHistory,
    blockedChannels
  }
}

export function parseBackup(content: string): { settings: Settings; library: LibraryData; exportedAt?: number; appVersion?: string } {
  const text = precheck(content)
  const doc = tryJson(text.trim())
  if (doc === undefined) throw new ImportError('invalidJson')
  if (!isObj(doc)) throw new ImportError('invalidBackup')
  // accept a bare library.json / settings.json pair inside {settings, library}
  if (doc.format !== undefined && doc.format !== 'tubes-backup') throw new ImportError('invalidBackup')
  const version = num(doc.version) ?? 1
  if (doc.format === 'tubes-backup' && version > BACKUP_VERSION) throw new ImportError('newerBackup')
  if (!isObj(doc.library) && !isObj(doc.settings)) throw new ImportError('invalidBackup')
  const library = isObj(doc.library) ? normalizeLibrary(doc.library) : useLibrary.getState().data
  const settings = mergeSettings(isObj(doc.settings) ? (doc.settings as Partial<Settings>) : undefined)
  return { settings, library, exportedAt: toMs(doc.exportedAt), appVersion: str(doc.appVersion) || undefined }
}

// ---------------------------------------------------------------------------
// UI glue: dialogs, store updates, toasts
// ---------------------------------------------------------------------------

export const SUBSCRIPTION_FILE_FILTERS = [
  { name: 'FreeTube / NewPipe / YouTube / OPML', extensions: ['db', 'json', 'csv', 'opml', 'xml', 'txt'] }
]
export const HISTORY_FILE_FILTERS = [{ name: 'FreeTube / YouTube Takeout / TekilaTube', extensions: ['db', 'json'] }]
export const PLAYLIST_FILE_FILTERS = [{ name: 'FreeTube / TekilaTube', extensions: ['db', 'json'] }]
export const BACKUP_FILE_FILTERS = [{ name: 'TekilaTube', extensions: ['json'] }]

/** Translated, user friendly message for any import failure. */
export function importErrorMessage(err: unknown, t: TFunction): string {
  if (err instanceof ImportError) return t(`subscriptions.importError.${err.code}`)
  return t('subscriptions.importError.generic', { error: cleanIpcError(err) })
}

export function subscriptionFormatLabel(format: SubscriptionFormat, t: TFunction): string {
  return t(`subscriptions.format.${format}`)
}

/** Resolves custom channel URLs / handles to UC ids (best effort, limited concurrency). */
export async function resolveChannelUrls(
  list: Array<{ url: string; name: string }>,
  onProgress?: (done: number, total: number) => void
): Promise<{ resolved: ImportedSubscription[]; failed: number }> {
  const resolved: ImportedSubscription[] = []
  let failed = 0
  let done = 0
  await runPool(list, 4, async (item) => {
    try {
      const url = item.url.startsWith('@') ? `https://www.youtube.com/${item.url}` : item.url
      const r = await api.yt.resolveUrl(url)
      if (r.type === 'channel' && r.id && CHANNEL_ID_RE.test(r.id)) resolved.push({ id: r.id, name: item.name || r.id })
      else failed++
    } catch {
      failed++
    }
    done++
    onProgress?.(done, list.length)
  })
  return { resolved, failed }
}

/** Runs `worker` over `items` with at most `limit` in flight. `shouldStop` aborts scheduling. */
export async function runPool<T>(items: T[], limit: number, worker: (item: T, index: number) => Promise<void>, shouldStop?: () => boolean): Promise<void> {
  let next = 0
  const lanes = Math.max(1, Math.min(limit, items.length))
  await Promise.all(
    Array.from({ length: lanes }, async () => {
      while (next < items.length) {
        if (shouldStop?.()) return
        const i = next++
        await worker(items[i], i)
      }
    })
  )
}

export interface SubscriptionImportOutcome {
  added: number
  total: number
  profilesCreated: number
  skipped: number
  format: SubscriptionFormat
}

/**
 * Applies a parsed subscription import. With `asProfiles`, FreeTube / TekilaTube
 * profiles are recreated (merged into existing profiles with the same name);
 * otherwise everything goes into `profileId` (default: active profile).
 */
export function applySubscriptionImport(parsed: SubscriptionImport, opts: { profileId?: string; asProfiles?: boolean } = {}): SubscriptionImportOutcome {
  const lib = useLibrary.getState()
  let profilesCreated = 0
  let added = 0
  if (opts.asProfiles && parsed.profiles.length > 0) {
    const covered = new Set<string>()
    for (const p of parsed.profiles) {
      const existing = useLibrary.getState().data.profiles.find((x) => x.name.trim().toLocaleLowerCase() === p.name.trim().toLocaleLowerCase())
      const pid = existing ? existing.id : (profilesCreated++, useLibrary.getState().addProfile(p.name, p.color && /^#[0-9a-f]{6}$/i.test(p.color) ? p.color : '#6366f1'))
      added += useLibrary.getState().importSubscriptions(p.subscriptions, pid)
      for (const s of p.subscriptions) covered.add(s.id)
    }
    // channels that only existed in FreeTube's "All Channels" go to the target profile
    const rest = parsed.subscriptions.filter((s) => !covered.has(s.id))
    if (rest.length) added += useLibrary.getState().importSubscriptions(rest, opts.profileId)
  } else {
    added = lib.importSubscriptions(parsed.subscriptions, opts.profileId)
  }
  return { added, total: parsed.subscriptions.length, profilesCreated, skipped: parsed.skipped, format: parsed.format }
}

/**
 * Full interactive subscription import: file dialog → parse → resolve custom
 * URLs → optionally ask about profiles → import → toast. Returns null when
 * cancelled or failed (the error is already shown).
 */
export async function runSubscriptionImport(
  t: TFunction,
  opts: { profileId?: string; askProfiles?: (count: number) => Promise<boolean> } = {}
): Promise<SubscriptionImportOutcome | null> {
  let file: { name: string; content: string } | null
  try {
    file = await api.store.importFile(SUBSCRIPTION_FILE_FILTERS)
  } catch (err) {
    toast(t('subscriptions.importError.generic', { error: cleanIpcError(err) }), { type: 'error' })
    return null
  }
  if (!file) return null
  try {
    const parsed = parseSubscriptions(file.content, file.name)
    if (parsed.unresolved.length > 0) {
      toast(t('subscriptions.import.resolving', { count: parsed.unresolved.length }), { duration: 3000 })
      const { resolved, failed } = await resolveChannelUrls(parsed.unresolved)
      parsed.subscriptions = dedupeSubs([...parsed.subscriptions, ...resolved])
      parsed.skipped += failed
      parsed.unresolved = []
    }
    if (parsed.subscriptions.length === 0) throw new ImportError('noEntries')
    const asProfiles = parsed.profiles.length > 1 && opts.askProfiles ? await opts.askProfiles(parsed.profiles.length) : false
    const outcome = applySubscriptionImport(parsed, { profileId: opts.profileId, asProfiles })
    const fmt = subscriptionFormatLabel(outcome.format, t)
    const msg =
      outcome.added > 0
        ? t('subscriptions.import.done', { added: outcome.added, total: outcome.total, format: fmt })
        : t('subscriptions.import.nothingNew', { total: outcome.total, format: fmt })
    const extra = [
      outcome.profilesCreated > 0 ? t('subscriptions.import.profilesCreated', { count: outcome.profilesCreated }) : '',
      outcome.skipped > 0 ? t('subscriptions.import.skipped', { count: outcome.skipped }) : ''
    ]
      .filter(Boolean)
      .join(' · ')
    toast(extra ? `${msg} · ${extra}` : msg, { type: outcome.added > 0 ? 'success' : 'info', duration: 6000 })
    return outcome
  } catch (err) {
    toast(importErrorMessage(err, t), { type: 'error', duration: 8000 })
    return null
  }
}

/** Opens the save dialog for a subscription export. Returns true when written. */
export async function runSubscriptionExport(t: TFunction, format: SubscriptionExportFormat, profiles: Profile[]): Promise<boolean> {
  const count = new Set(profiles.flatMap((p) => p.subscriptions.map((s) => s.id))).size
  if (count === 0) {
    toast(t('subscriptions.export.nothing'), { type: 'warning' })
    return false
  }
  try {
    const ok = await api.store.exportFile(subscriptionExportName(format), exportSubscriptions(format, profiles))
    if (ok) toast(t('subscriptions.export.done', { count }), { type: 'success' })
    return ok
  } catch (err) {
    toast(t('subscriptions.export.failed', { error: cleanIpcError(err) }), { type: 'error' })
    return false
  }
}

/** Cache key of the merged subscription feed of a profile (shared by the feed page and data reset). */
export function subscriptionFeedCacheKey(profileId: string): string {
  return `subscriptions-feed:${profileId}`
}

// ---------------------------------------------------------------------------
// UI glue: history, playlists, backup, reset
// ---------------------------------------------------------------------------

export type HistoryExportFormat = 'freetube' | 'tubes'
export type PlaylistExportFormat = 'freetube' | 'tubes'

/** Opens the native open dialog; shows a toast and returns null on failure / cancel. */
async function pickFile(t: TFunction, filters: Array<{ name: string; extensions: string[] }>): Promise<{ name: string; content: string } | null> {
  try {
    return await api.store.importFile(filters)
  } catch (err) {
    toast(t('subscriptions.importError.generic', { error: cleanIpcError(err) }), { type: 'error', duration: 8000 })
    return null
  }
}

async function saveFile(t: TFunction, name: string, content: string, doneMessage: string): Promise<boolean> {
  try {
    const ok = await api.store.exportFile(name, content)
    if (ok) toast(doneMessage, { type: 'success' })
    return ok
  } catch (err) {
    toast(t('subscriptions.export.failed', { error: cleanIpcError(err) }), { type: 'error', duration: 8000 })
    return false
  }
}

function withSkipped(t: TFunction, msg: string, skipped: number): string {
  return skipped > 0 ? `${msg} · ${t('subscriptions.import.skipped', { count: skipped })}` : msg
}

export interface HistoryImportOutcome {
  added: number
  total: number
  format: HistoryFormat
}

/** File dialog → parse → merge into watch history → toast. */
export async function runHistoryImport(t: TFunction): Promise<HistoryImportOutcome | null> {
  const file = await pickFile(t, HISTORY_FILE_FILTERS)
  if (!file) return null
  try {
    const parsed = parseHistory(file.content, file.name)
    const lib = useLibrary.getState()
    const { history, added } = mergeHistory(lib.data.history, parsed.entries)
    lib.replace({ ...useLibrary.getState().data, history })
    const format = t(`subscriptions.historyFormat.${parsed.format}`)
    const msg =
      added > 0
        ? t('subscriptions.history.importDone', { added, total: parsed.entries.length, format })
        : t('subscriptions.history.importNothingNew', { total: parsed.entries.length, format })
    toast(withSkipped(t, msg, parsed.skipped), { type: added > 0 ? 'success' : 'info', duration: 6000 })
    return { added, total: parsed.entries.length, format: parsed.format }
  } catch (err) {
    toast(importErrorMessage(err, t), { type: 'error', duration: 8000 })
    return null
  }
}

export async function runHistoryExport(t: TFunction, format: HistoryExportFormat): Promise<boolean> {
  const history = useLibrary.getState().data.history
  if (history.length === 0) {
    toast(t('subscriptions.history.exportNothing'), { type: 'warning' })
    return false
  }
  const content = format === 'freetube' ? exportHistoryFreeTube(history) : exportHistoryJson(history)
  const name = format === 'freetube' ? `freetube-history-${dateStamp()}.db` : `tubes-history-${dateStamp()}.json`
  return saveFile(t, name, content, t('subscriptions.history.exportDone', { count: history.length }))
}

export interface PlaylistImportOutcome {
  created: number
  videosAdded: number
  total: number
}

/** File dialog → parse → merge playlists (built-ins / same titles receive new videos) → toast. */
export async function runPlaylistImport(t: TFunction): Promise<PlaylistImportOutcome | null> {
  const file = await pickFile(t, PLAYLIST_FILE_FILTERS)
  if (!file) return null
  try {
    const parsed = parsePlaylists(file.content)
    const lib = useLibrary.getState()
    const { playlists, created, videosAdded } = mergePlaylists(lib.data.playlists, parsed.playlists)
    lib.replace({ ...useLibrary.getState().data, playlists })
    const msg =
      created > 0 || videosAdded > 0
        ? t('subscriptions.playlists.importDone', { total: parsed.playlists.length, created, videos: videosAdded })
        : t('subscriptions.playlists.importNothingNew', { total: parsed.playlists.length })
    toast(withSkipped(t, msg, parsed.skipped), { type: created > 0 || videosAdded > 0 ? 'success' : 'info', duration: 6000 })
    return { created, videosAdded, total: parsed.playlists.length }
  } catch (err) {
    toast(importErrorMessage(err, t), { type: 'error', duration: 8000 })
    return null
  }
}

export async function runPlaylistExport(t: TFunction, format: PlaylistExportFormat): Promise<boolean> {
  const playlists = useLibrary.getState().data.playlists
  const nonEmpty = playlists.filter((p) => p.videos.length > 0 || !p.protected)
  if (nonEmpty.length === 0) {
    toast(t('subscriptions.playlists.exportNothing'), { type: 'warning' })
    return false
  }
  const content = format === 'freetube' ? exportPlaylistsFreeTube(playlists) : exportPlaylistsJson(playlists)
  const name = format === 'freetube' ? `freetube-playlists-${dateStamp()}.db` : `tubes-playlists-${dateStamp()}.json`
  return saveFile(t, name, content, t('subscriptions.playlists.exportDone', { count: playlists.length }))
}

export async function runBackupExport(t: TFunction, settings: Settings): Promise<boolean> {
  let appVersion: string | undefined
  try {
    appVersion = (await api.app.info()).version
  } catch {
    appVersion = undefined
  }
  const content = createBackup(settings, useLibrary.getState().data, appVersion)
  return saveFile(t, `tubes-backup-${dateStamp()}.json`, content, t('subscriptions.backup.exportDone'))
}

export interface BackupSummary {
  profiles: number
  subscriptions: number
  history: number
  playlists: number
  exportedAt?: number
  appVersion?: string
}

export function summarizeLibrary(lib: LibraryData): Omit<BackupSummary, 'exportedAt' | 'appVersion'> {
  return {
    profiles: lib.profiles.length,
    subscriptions: new Set(lib.profiles.flatMap((p) => p.subscriptions.map((s) => s.id))).size,
    history: lib.history.length,
    playlists: lib.playlists.filter((p) => !p.protected || p.videos.length > 0).length
  }
}

/**
 * Restore flow: file dialog → validate → `confirm(summary)` → replace settings
 * and library. Returns true when restored.
 */
export async function runBackupRestore(
  t: TFunction,
  confirm: (summary: BackupSummary) => Promise<boolean>,
  applySettings: (settings: Settings) => Promise<void>
): Promise<boolean> {
  const file = await pickFile(t, BACKUP_FILE_FILTERS)
  if (!file) return false
  let parsed: ReturnType<typeof parseBackup>
  try {
    parsed = parseBackup(file.content)
  } catch (err) {
    toast(importErrorMessage(err, t), { type: 'error', duration: 8000 })
    return false
  }
  const ok = await confirm({ ...summarizeLibrary(parsed.library), exportedAt: parsed.exportedAt, appVersion: parsed.appVersion })
  if (!ok) return false
  try {
    const oldProfiles = useLibrary.getState().data.profiles.map((p) => p.id)
    useLibrary.getState().replace(parsed.library)
    await clearFeedCaches([...oldProfiles, ...parsed.library.profiles.map((p) => p.id)])
    await applySettings(parsed.settings)
    toast(t('subscriptions.backup.restoreDone'), { type: 'success', duration: 6000 })
    return true
  } catch (err) {
    toast(t('subscriptions.backup.restoreFailed', { error: cleanIpcError(err) }), { type: 'error', duration: 8000 })
    return false
  }
}

/** Drops the cached subscription feeds of the given profiles. */
export async function clearFeedCaches(profileIds: string[]): Promise<void> {
  await Promise.all([...new Set(profileIds)].map((id) => api.store.cacheSet(subscriptionFeedCacheKey(id), null).catch(() => undefined)))
}

/** Wipes the library (profiles, subscriptions, history, playlists…) and feed caches. Settings are reset by the caller. */
export async function resetLibraryData(): Promise<void> {
  const ids = useLibrary.getState().data.profiles.map((p) => p.id)
  useLibrary.getState().replace(emptyLibrary())
  await clearFeedCaches(ids)
}
