// ============================================================================
// TekilaTube — downloads (video / audio / thumbnail / subtitle).
// * Queue with max 2 concurrent jobs, 'downloads:update' events.
// * Media is fetched with net.fetch in ~10 MB Range chunks (googlevideo
//   throttles large single requests), with per-chunk retry/resume.
// * Video = best video ≤ maxHeight + best audio, muxed with ffmpeg-static
//   (-c copy). Without ffmpeg falls back to the muxed itag 18 stream.
// * Temp files live in <temp>/tubes-downloads/<id>; only finished files are
//   moved into the download folder, cancel removes everything.
// ============================================================================

import { app, dialog, ipcMain, net, shell, BrowserWindow } from 'electron'
import { spawn, type ChildProcess } from 'child_process'
import { existsSync, promises as fsp } from 'fs'
import { join, sep, dirname } from 'path'
import ffmpegStatic from 'ffmpeg-static'
import type { CaptionTrack, DownloadItem, DownloadRequest, StreamData, StreamFormat, VideoDetails } from '../shared/types'
import { atomicWrite, atomicWriteSync, broadcast, getSettings, readJsonSync, userDataPath } from './store'
import { getBackend } from './youtube'
import { forgetOfflineDetails, rememberOfflineDetails, setOfflineItemsProvider } from './offline'

const MAX_CONCURRENT = 2
const CHUNK_SIZE = 10 * 1024 * 1024
const MAX_ITEMS = 300
const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/

// ---------------------------------------------------------------------------
// Strings
// ---------------------------------------------------------------------------

const TEXT = {
  tr: {
    interrupted: 'İndirme yarıda kaldı (uygulama kapatıldı)',
    noFormats: 'İndirilebilir biçim bulunamadı',
    live: 'Canlı yayınlar indirilemez',
    noCaptions: 'Bu video için altyazı yok',
    noThumb: 'Küçük resim indirilemedi',
    ffmpegFailed: 'Birleştirme (ffmpeg) başarısız oldu',
    expired: 'Akış bağlantısının süresi doldu',
    incomplete: 'İndirme eksik tamamlandı',
    notFound: 'Dosya bulunamadı',
    chooseFolder: 'İndirme klasörünü seçin',
    noFfmpeg: 'Klip için ffmpeg gerekli',
    badRange: 'Geçersiz klip aralığı'
  },
  en: {
    interrupted: 'Download interrupted (app was closed)',
    noFormats: 'No downloadable format found',
    live: 'Live streams cannot be downloaded',
    noCaptions: 'No captions available for this video',
    noThumb: 'Could not download the thumbnail',
    ffmpegFailed: 'Muxing (ffmpeg) failed',
    expired: 'The stream link expired',
    incomplete: 'Download finished incomplete',
    notFound: 'File not found',
    noFfmpeg: 'ffmpeg is required for clips',
    badRange: 'Invalid clip range',
    chooseFolder: 'Choose download folder'
  }
} as const

function txt(key: keyof (typeof TEXT)['en']): string {
  return TEXT[getSettings().language === 'en' ? 'en' : 'tr'][key]
}

// ---------------------------------------------------------------------------
// Persistence
// ---------------------------------------------------------------------------

interface DownloadsFile {
  folder?: string
  items: DownloadItem[]
}

const dataFile = (): string => userDataPath('downloads.json')
let data: DownloadsFile = { items: [] }
let saveTimer: NodeJS.Timeout | null = null

function saveSoon(): void {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    saveTimer = null
    void atomicWrite(dataFile(), JSON.stringify({ folder: data.folder, items: data.items.slice(0, MAX_ITEMS) })).catch((err) =>
      console.error('[downloads] save failed', err)
    )
  }, 500)
}

/** synchronous flush, used while quitting (active items are marked interrupted on next start) */
export function flushDownloads(): void {
  if (saveTimer) {
    clearTimeout(saveTimer)
    saveTimer = null
  }
  try {
    atomicWriteSync(dataFile(), JSON.stringify({ folder: data.folder, items: data.items.slice(0, MAX_ITEMS) }))
  } catch {
    /* ignore */
  }
}

export function initDownloads(): void {
  const saved = readJsonSync<Partial<DownloadsFile>>(dataFile(), {})
  data = {
    folder: typeof saved.folder === 'string' ? saved.folder : undefined,
    items: Array.isArray(saved.items) ? saved.items : []
  }
  let changed = false
  for (const item of data.items) {
    if (item.status === 'queued' || item.status === 'downloading') {
      item.status = 'error'
      item.error = txt('interrupted')
      item.speed = undefined
      changed = true
    }
  }
  if (changed) saveSoon()
  setOfflineItemsProvider(() => data.items)
  // clean temp leftovers from a crash
  void fsp.rm(join(app.getPath('temp'), 'tubes-downloads'), { recursive: true, force: true }).catch(() => undefined)
}

// ---------------------------------------------------------------------------
// Folder
// ---------------------------------------------------------------------------

function defaultFolder(): string {
  return join(app.getPath('downloads'), 'TekilaTube')
}

export async function getFolder(): Promise<string> {
  const folder = data.folder && data.folder.trim() ? data.folder : defaultFolder()
  await fsp.mkdir(folder, { recursive: true }).catch(() => undefined)
  return folder
}

async function chooseFolder(win: BrowserWindow | null): Promise<string | null> {
  const opts: Electron.OpenDialogOptions = {
    title: txt('chooseFolder'),
    defaultPath: await getFolder(),
    properties: ['openDirectory', 'createDirectory']
  }
  const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
  if (res.canceled || !res.filePaths[0]) return null
  data.folder = res.filePaths[0]
  saveSoon()
  return data.folder
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const WIN_RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i

export function sanitizeFileName(name: string, fallback = 'video'): string {
  let out = String(name || '')
    .replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.\s]+|[.\s]+$/g, '')
  if (out.length > 150) out = out.slice(0, 150).trim()
  if (!out || WIN_RESERVED.test(out)) out = fallback
  return out
}

async function uniquePath(folder: string, base: string, ext: string): Promise<string> {
  let candidate = join(folder, `${base}${ext}`)
  let i = 1
  while (existsSync(candidate)) {
    candidate = join(folder, `${base} (${i})${ext}`)
    i++
  }
  return candidate
}

async function moveFile(from: string, to: string): Promise<void> {
  await fsp.mkdir(dirname(to), { recursive: true })
  try {
    await fsp.rename(from, to)
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EXDEV' && (err as NodeJS.ErrnoException).code !== 'EPERM') throw err
    await fsp.copyFile(from, to)
    await fsp.unlink(from).catch(() => undefined)
  }
}

function ffmpegBinary(): string | null {
  // CJS module exporting a string; tolerate either interop shape
  const raw = ffmpegStatic as unknown
  let p = typeof raw === 'string' ? raw : ((raw as { default?: unknown } | null)?.default as string | undefined) ?? null
  if (!p || typeof p !== 'string') return null
  p = p.replace(`app.asar${sep}`, `app.asar.unpacked${sep}`)
  return existsSync(p) ? p : null
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

class CancelledError extends Error {
  constructor() {
    super('cancelled')
  }
}
class ExpiredError extends Error {
  constructor() {
    super('expired')
  }
}

function isMp4(f: StreamFormat): boolean {
  return /mp4/i.test(f.mimeType)
}

function codecOf(f: StreamFormat): 'avc' | 'vp9' | 'av1' | 'other' {
  const c = `${f.codecs ?? ''} ${f.mimeType}`.toLowerCase()
  if (c.includes('avc1') || c.includes('h264')) return 'avc'
  if (c.includes('vp09') || c.includes('vp9') || c.includes('vp8')) return 'vp9'
  if (c.includes('av01')) return 'av1'
  return 'other'
}

// ---------------------------------------------------------------------------
// Progress
// ---------------------------------------------------------------------------

class Progress {
  done = 0
  total = 0
  private samples: Array<[number, number]> = []

  add(n: number): void {
    this.done += n
    const now = Date.now()
    this.samples.push([now, this.done])
    while (this.samples.length > 2 && now - this.samples[0][0] > 3000) this.samples.shift()
  }

  reset(total: number): void {
    this.done = 0
    this.total = total
    this.samples = []
  }

  speed(): number {
    if (this.samples.length < 2) return 0
    const [t0, b0] = this.samples[0]
    const [t1, b1] = this.samples[this.samples.length - 1]
    return t1 > t0 ? ((b1 - b0) * 1000) / (t1 - t0) : 0
  }
}

// ---------------------------------------------------------------------------
// Jobs
// ---------------------------------------------------------------------------

interface Job {
  item: DownloadItem
  req: DownloadRequest
  controller: AbortController
  progress: Progress
  tempDir: string
  child?: ChildProcess
  lastEmit: number
  /** best video height (≤ requested) any attempt offered */
  bestHeight?: number
}

const jobs = new Map<string, Job>()
const queue: string[] = []
let running = 0

function emit(item: DownloadItem): void {
  broadcast('downloads:update', { ...item })
}

function emitProgress(job: Job, force = false): void {
  const now = Date.now()
  if (!force && now - job.lastEmit < 250) return
  job.lastEmit = now
  const p = job.progress
  job.item.bytesDone = p.done
  job.item.bytesTotal = p.total || undefined
  job.item.progress = p.total ? Math.min(0.999, p.done / p.total) : 0
  job.item.speed = Math.round(p.speed())
  emit(job.item)
}

function checkAbort(signal: AbortSignal): void {
  if (signal.aborted) throw new CancelledError()
}

/** Download `url` to `dest` (Range chunks when the size is known). */
async function downloadUrl(job: Job, url: string, dest: string, knownSize?: number): Promise<void> {
  const signal = job.controller.signal
  checkAbort(signal)
  let total = knownSize && knownSize > 0 ? knownSize : 0

  if (!total) {
    // probe size with a 1-byte range request
    try {
      const probe = await net.fetch(url, { headers: { Range: 'bytes=0-0' }, signal })
      if (probe.status === 403 || probe.status === 410) throw new ExpiredError()
      const range = probe.headers.get('content-range')
      if (probe.status === 206 && range) {
        const m = /\/(\d+)\s*$/.exec(range)
        if (m) total = Number(m[1])
      } else if (probe.ok) {
        total = Number(probe.headers.get('content-length')) || 0
      }
      await probe.body?.cancel().catch(() => undefined)
    } catch (err) {
      if (err instanceof ExpiredError) throw err
      checkAbort(signal)
    }
    // size was not part of the job total yet
    if (total > 0) job.progress.total += total
  }

  const fh = await fsp.open(dest, 'w')
  try {
    if (total > 0) {
      for (let start = 0; start < total; start += CHUNK_SIZE) {
        const end = Math.min(start + CHUNK_SIZE, total) - 1
        const full = await fetchRange(job, url, start, end, fh)
        if (full) break // server ignored Range and sent everything
      }
      const stat = await fh.stat()
      if (stat.size < total) throw new Error(txt('incomplete'))
    } else {
      await fetchWhole(job, url, fh)
    }
  } finally {
    await fh.close().catch(() => undefined)
  }
}

/** returns true when the server answered 200 with the full body */
async function fetchRange(job: Job, url: string, start: number, end: number, fh: fsp.FileHandle): Promise<boolean> {
  const signal = job.controller.signal
  const cursor = { pos: start }
  let attempt = 0
  while (cursor.pos <= end) {
    checkAbort(signal)
    try {
      const res = await net.fetch(url, { headers: { Range: `bytes=${cursor.pos}-${end}` }, signal })
      if (res.status === 403 || res.status === 410) {
        await res.body?.cancel().catch(() => undefined)
        throw new ExpiredError()
      }
      if (res.status === 200 && cursor.pos === 0) {
        // no range support: stream the whole file
        await writeStream(job, res, fh, cursor)
        return true
      }
      if (res.status !== 206) {
        await res.body?.cancel().catch(() => undefined)
        throw new Error(`HTTP ${res.status}`)
      }
      await writeStream(job, res, fh, cursor, end)
      if (cursor.pos <= end) throw new Error('short read')
    } catch (err) {
      if (signal.aborted) throw new CancelledError()
      if (err instanceof ExpiredError) throw err
      attempt++
      if (attempt > 5) throw err
      await sleep(Math.min(8000, 700 * attempt * attempt))
    }
  }
  return false
}

async function fetchWhole(job: Job, url: string, fh: fsp.FileHandle): Promise<void> {
  const signal = job.controller.signal
  const doneBefore = job.progress.done
  const totalBefore = job.progress.total
  for (let attempt = 1; ; attempt++) {
    checkAbort(signal)
    try {
      const res = await net.fetch(url, { signal })
      if (res.status === 403 || res.status === 410) throw new ExpiredError()
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      await fh.truncate(0)
      const len = Number(res.headers.get('content-length')) || 0
      job.progress.total = totalBefore + len
      await writeStream(job, res, fh, { pos: 0 })
      return
    } catch (err) {
      // restart from scratch: undo the bytes counted by the failed attempt
      job.progress.done = doneBefore
      if (signal.aborted) throw new CancelledError()
      if (err instanceof ExpiredError || attempt >= 3) throw err
      await sleep(1000 * attempt)
    }
  }
}

/** write the response body starting at cursor.pos (advanced as bytes are written, also on failure) */
async function writeStream(job: Job, res: Response, fh: fsp.FileHandle, cursor: { pos: number }, end?: number): Promise<void> {
  if (!res.body) throw new Error('empty body')
  const reader = res.body.getReader()
  let finished = false
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) {
        finished = true
        break
      }
      if (!value || value.length === 0) continue
      let chunk = value
      if (end !== undefined && cursor.pos + chunk.length > end + 1) chunk = chunk.subarray(0, end + 1 - cursor.pos)
      await fh.write(chunk, 0, chunk.length, cursor.pos)
      cursor.pos += chunk.length
      job.progress.add(chunk.length)
      emitProgress(job)
      if (end !== undefined && cursor.pos > end) break
    }
  } finally {
    if (!finished) await reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
}

function runFfmpeg(job: Job, args: string[]): Promise<void> {
  const bin = ffmpegBinary()
  if (!bin) return Promise.reject(new Error(txt('ffmpegFailed')))
  return new Promise((resolve, reject) => {
    const child = spawn(bin, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { windowsHide: true })
    job.child = child
    let stderr = ''
    child.stderr?.on('data', (d: Buffer) => {
      stderr = (stderr + d.toString()).slice(-4000)
    })
    child.on('error', (err) => {
      job.child = undefined
      reject(err)
    })
    child.on('close', (code) => {
      job.child = undefined
      if (job.controller.signal.aborted) return reject(new CancelledError())
      if (code === 0) resolve()
      else reject(new Error(`${txt('ffmpegFailed')}: ${stderr.trim().split('\n').pop() || `exit ${code}`}`))
    })
  })
}

// ---------------------------------------------------------------------------
// Format selection
// ---------------------------------------------------------------------------

function usable(streams: StreamData): StreamFormat[] {
  return (streams.formats ?? []).filter((f) => f && typeof f.url === 'string' && f.url.length > 0)
}

function pickAudio(formats: StreamFormat[], preferMp4: boolean): StreamFormat | undefined {
  const audio = formats.filter((f) => f.type === 'audio')
  if (!audio.length) return undefined
  let pool = audio
  const pref = (getSettings().preferredAudioLanguage || '').toLowerCase()
  if (pref) {
    const lang = audio.filter((f) => {
      const id = (f.audioTrackId || '').toLowerCase()
      return id === pref || id.startsWith(pref + '.') || id.startsWith(pref + '-')
    })
    if (lang.length) pool = lang
  }
  if (pool === audio) {
    const defaults = audio.filter((f) => f.isDefaultAudio)
    if (defaults.length) pool = defaults
  }
  const byBitrate = [...pool].sort((a, b) => (b.bitrate ?? 0) - (a.bitrate ?? 0))
  if (preferMp4) {
    const mp4 = byBitrate.find(isMp4)
    if (mp4) return mp4
  }
  return byBitrate[0]
}

function pickVideo(formats: StreamFormat[], maxHeight: number): StreamFormat | undefined {
  const s = getSettings()
  let video = formats.filter((f) => f.type === 'video')
  if (!s.preferHdr) {
    const sdr = video.filter((f) => !f.hdr)
    if (sdr.length) video = sdr
  }
  if (!video.length) return undefined
  const fitting = video.filter((f) => (f.height ?? 0) <= maxHeight)
  const pool = fitting.length ? fitting : [...video].sort((a, b) => (a.height ?? 0) - (b.height ?? 0)).slice(0, 1)
  // at equal resolution prefer H.264 (widest player compatibility) unless AV1 is preferred
  const rank: Record<string, number> = s.preferAv1 ? { av1: 0, vp9: 1, avc: 2, other: 3 } : { avc: 0, vp9: 1, av1: 2, other: 3 }
  return [...pool].sort(
    (a, b) =>
      (b.height ?? 0) - (a.height ?? 0) ||
      (b.fps ?? 0) - (a.fps ?? 0) ||
      rank[codecOf(a)] - rank[codecOf(b)] ||
      (b.bitrate ?? 0) - (a.bitrate ?? 0)
  )[0]
}

function pickMuxed(formats: StreamFormat[], maxHeight: number): StreamFormat | undefined {
  const muxed = formats.filter((f) => f.type === 'muxed')
  if (!muxed.length) return undefined
  const fitting = muxed.filter((f) => (f.height ?? 0) <= maxHeight)
  const pool = fitting.length ? fitting : muxed
  return [...pool].sort((a, b) => (b.height ?? 0) - (a.height ?? 0))[0] ?? muxed.find((f) => f.itag === 18)
}

function maxHeightFor(req: DownloadRequest): number {
  if (req.maxHeight && req.maxHeight > 0) return req.maxHeight
  const q = getSettings().defaultQuality
  const n = Number(q)
  return Number.isFinite(n) && n > 0 ? n : 1080
}

// ---------------------------------------------------------------------------
// Kind handlers
// ---------------------------------------------------------------------------

async function loadStreams(videoId: string, attempt: number): Promise<StreamFormat[]> {
  const streams: StreamData = await getBackend().streams(videoId, attempt)
  const formats = usable(streams)
  if (!formats.length) {
    if (streams.hlsUrl || streams.dashUrl) throw new Error(txt('live'))
    throw new Error(txt('noFormats'))
  }
  return formats
}

async function doVideo(job: Job, folder: string, base: string, attempt: number): Promise<string> {
  const { req } = job
  const formats = await loadStreams(req.videoId, attempt)
  const maxH = maxHeightFor(req)
  const hasFfmpeg = !!ffmpegBinary()
  for (const f of formats) {
    if (f.type !== 'muxed' && f.height && f.height <= maxH) job.bestHeight = Math.max(job.bestHeight ?? 0, f.height)
  }

  let video: StreamFormat | undefined
  let audio: StreamFormat | undefined
  let muxed: StreamFormat | undefined

  if (req.itag) {
    const chosen = formats.find((f) => f.itag === req.itag)
    if (chosen?.type === 'muxed') muxed = chosen
    else if (chosen?.type === 'video') video = chosen
  }
  if (!muxed && !video && hasFfmpeg) video = pickVideo(formats, maxH)
  if (video && hasFfmpeg) {
    audio = pickAudio(formats, isMp4(video))
    if (!audio) {
      video = undefined
    }
  } else {
    video = undefined
  }
  if (!video) muxed = muxed ?? pickMuxed(formats, maxH)

  if (video && audio) {
    const mp4 = isMp4(video) && isMp4(audio)
    const ext = mp4 ? '.mp4' : '.mkv'
    job.progress.reset((video.contentLength ?? 0) + (audio.contentLength ?? 0))
    emitProgress(job, true)
    const vPath = join(job.tempDir, `video.${isMp4(video) ? 'mp4' : 'webm'}`)
    const aPath = join(job.tempDir, `audio.${isMp4(audio) ? 'm4a' : 'webm'}`)
    await downloadUrl(job, video.url, vPath, video.contentLength)
    await downloadUrl(job, audio.url, aPath, audio.contentLength)
    const outTemp = join(job.tempDir, `out${ext}`)
    await runFfmpeg(job, [
      '-i',
      vPath,
      '-i',
      aPath,
      '-map',
      '0:v:0',
      '-map',
      '1:a:0',
      '-c',
      'copy',
      ...(mp4 ? ['-movflags', '+faststart'] : []),
      outTemp
    ])
    const final = await uniquePath(folder, base, ext)
    await moveFile(outTemp, final)
    return final
  }

  if (!muxed) throw new Error(txt('noFormats'))
  // e.g. the 1440p stream was refused (HTTP 403) and only the 360p muxed file was left
  if (hasFfmpeg && (job.bestHeight ?? 0) > (muxed.height ?? 0)) {
    job.item.wantedHeight = job.bestHeight
    job.item.gotHeight = muxed.height
  }
  job.progress.reset(muxed.contentLength ?? 0)
  emitProgress(job, true)
  const ext = isMp4(muxed) ? '.mp4' : '.webm'
  const tmp = join(job.tempDir, `muxed${ext}`)
  await downloadUrl(job, muxed.url, tmp, muxed.contentLength)
  const final = await uniquePath(folder, base, ext)
  await moveFile(tmp, final)
  return final
}

async function doAudio(job: Job, folder: string, base: string, attempt: number): Promise<string> {
  const { req } = job
  const formats = await loadStreams(req.videoId, attempt)
  let audio: StreamFormat | undefined
  if (req.itag) audio = formats.find((f) => f.itag === req.itag && f.type === 'audio')
  audio = audio ?? pickAudio(formats, false)

  if (audio) {
    const ext = isMp4(audio) ? '.m4a' : '.webm'
    job.progress.reset(audio.contentLength ?? 0)
    emitProgress(job, true)
    const tmp = join(job.tempDir, `audio${ext}`)
    await downloadUrl(job, audio.url, tmp, audio.contentLength)
    const final = await uniquePath(folder, base, ext)
    await moveFile(tmp, final)
    return final
  }

  // no audio-only stream: extract the audio track of the muxed stream
  const muxed = pickMuxed(formats, 360)
  if (!muxed) throw new Error(txt('noFormats'))
  job.progress.reset(muxed.contentLength ?? 0)
  emitProgress(job, true)
  const src = join(job.tempDir, 'muxed.mp4')
  await downloadUrl(job, muxed.url, src, muxed.contentLength)
  if (ffmpegBinary()) {
    const out = join(job.tempDir, 'audio.m4a')
    await runFfmpeg(job, ['-i', src, '-vn', '-c:a', 'copy', out])
    const final = await uniquePath(folder, base, '.m4a')
    await moveFile(out, final)
    return final
  }
  const final = await uniquePath(folder, base, '.mp4')
  await moveFile(src, final)
  return final
}

async function doThumbnail(job: Job, folder: string, base: string): Promise<string> {
  const id = job.req.videoId
  const candidates = ['maxresdefault', 'sddefault', 'hqdefault', 'mqdefault'].map((q) => `https://i.ytimg.com/vi/${id}/${q}.jpg`)
  for (const url of candidates) {
    checkAbort(job.controller.signal)
    try {
      const res = await net.fetch(url, { signal: job.controller.signal })
      if (!res.ok) {
        await res.body?.cancel().catch(() => undefined)
        continue
      }
      const buf = Buffer.from(await res.arrayBuffer())
      if (buf.length < 2000) continue // YouTube's 120x90 placeholder
      job.progress.reset(buf.length)
      job.progress.add(buf.length)
      const final = await uniquePath(folder, base, '.jpg')
      await fsp.writeFile(final, buf)
      return final
    } catch (err) {
      if (job.controller.signal.aborted) throw new CancelledError()
      console.warn('[downloads] thumbnail candidate failed', url, err)
    }
  }
  throw new Error(txt('noThumb'))
}

async function doSubtitle(job: Job, folder: string, base: string): Promise<string> {
  const backend = getBackend()
  const details: VideoDetails = await backend.video(job.req.videoId)
  checkAbort(job.controller.signal)
  const tracks: CaptionTrack[] = details.captions ?? []
  if (!tracks.length) throw new Error(txt('noCaptions'))
  const want = (job.req.languageCode || getSettings().preferredCaptionLanguage || getSettings().contentLanguage || '').toLowerCase()
  const track =
    tracks.find((t) => t.languageCode.toLowerCase() === want && !t.isAutoGenerated) ??
    tracks.find((t) => t.languageCode.toLowerCase() === want) ??
    (want ? tracks.find((t) => t.languageCode.toLowerCase().split('-')[0] === want.split('-')[0]) : undefined) ??
    tracks.find((t) => !t.isAutoGenerated) ??
    tracks[0]
  const vtt: string = await backend.captionVtt(track.url)
  checkAbort(job.controller.signal)
  const bytes = Buffer.byteLength(vtt, 'utf8')
  job.progress.reset(bytes)
  job.progress.add(bytes)
  const lang = sanitizeFileName(track.languageCode, 'sub') + (track.isAutoGenerated ? '.auto' : '')
  const final = await uniquePath(folder, base, `.${lang}.vtt`)
  await fsp.writeFile(final, vtt.startsWith('WEBVTT') ? vtt : `WEBVTT\n\n${vtt}`, 'utf8')
  return final
}

const MAX_CLIP_SECONDS = 600
const MAX_GIF_SECONDS = 30

function stamp(sec: number): string {
  const s = Math.max(0, Math.floor(sec))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = s % 60
  return `${h ? `${h}-` : ''}${String(m).padStart(h ? 2 : 1, '0')}-${String(r).padStart(2, '0')}`
}

/** Cut [clipStart, clipEnd] into an mp4 (re-encoded, frame accurate) or an animated gif. */
async function doClip(job: Job, folder: string, base: string, attempt: number, gif: boolean): Promise<string> {
  const { req } = job
  if (!ffmpegBinary()) throw new Error(txt('noFfmpeg'))
  const start = Math.max(0, Number(req.clipStart) || 0)
  let end = Number(req.clipEnd) || 0
  if (!(end > start + 0.2)) throw new Error(txt('badRange'))
  end = Math.min(end, start + (gif ? MAX_GIF_SECONDS : MAX_CLIP_SECONDS))
  const duration = (end - start).toFixed(3)
  const formats = await loadStreams(req.videoId, attempt)
  const video = pickVideo(formats, gif ? 480 : 720) ?? undefined
  const audio = gif ? undefined : pickAudio(formats, true)
  const muxed = !video ? pickMuxed(formats, 720) : undefined
  const vSrc = video ?? muxed
  if (!vSrc) throw new Error(txt('noFormats'))
  job.progress.reset((vSrc.contentLength ?? 0) + (audio?.contentLength ?? 0))
  emitProgress(job, true)
  const vPath = join(job.tempDir, `v.${isMp4(vSrc) ? 'mp4' : 'webm'}`)
  await downloadUrl(job, vSrc.url, vPath, vSrc.contentLength)
  let aPath: string | undefined
  if (audio && video) {
    aPath = join(job.tempDir, `a.${isMp4(audio) ? 'm4a' : 'webm'}`)
    await downloadUrl(job, audio.url, aPath, audio.contentLength)
  }
  const name = `${base} [${stamp(start)} – ${stamp(end)}]`
  if (gif) {
    const out = join(job.tempDir, 'clip.gif')
    await runFfmpeg(job, [
      '-ss', start.toFixed(3), '-t', duration, '-i', vPath,
      '-vf', 'fps=12,scale=480:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128[p];[b][p]paletteuse=dither=bayer:bayer_scale=4',
      '-loop', '0', out
    ])
    const final = await uniquePath(folder, name, '.gif')
    await moveFile(out, final)
    return final
  }
  const out = join(job.tempDir, 'clip.mp4')
  const inputs = ['-ss', start.toFixed(3), '-t', duration, '-i', vPath]
  if (aPath) inputs.push('-ss', start.toFixed(3), '-t', duration, '-i', aPath)
  await runFfmpeg(job, [
    ...inputs,
    '-map', '0:v:0',
    ...(aPath ? ['-map', '1:a:0'] : ['-map', '0:a:0?']),
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '160k',
    '-movflags', '+faststart',
    out
  ])
  const final = await uniquePath(folder, name, '.mp4')
  await moveFile(out, final)
  return final
}

async function runJob(job: Job): Promise<void> {
  const { item, req } = job
  item.status = 'downloading'
  item.error = undefined
  emit(item)
  saveSoon()
  try {
    await fsp.mkdir(job.tempDir, { recursive: true })
    const folder = await getFolder()
    const base = sanitizeFileName(req.title || item.title, req.videoId)
    let final: string | undefined
    for (let attempt = 0; attempt < 3 && !final; attempt++) {
      try {
        switch (req.kind) {
          case 'video':
            final = await doVideo(job, folder, base, attempt)
            break
          case 'audio':
            final = await doAudio(job, folder, base, attempt)
            break
          case 'thumbnail':
            final = await doThumbnail(job, folder, base)
            break
          case 'subtitle':
            final = await doSubtitle(job, folder, base)
            break
          case 'clip':
          case 'gif':
            final = await doClip(job, folder, base, attempt, req.kind === 'gif')
            break
        }
      } catch (err) {
        // stream URLs expired / forbidden: fetch fresh ones from the next client
        if (err instanceof ExpiredError && attempt < 2) continue
        if (err instanceof ExpiredError) throw new Error(txt('expired'))
        throw err
      }
    }
    if (!final) throw new Error(txt('noFormats'))
    item.filePath = final
    item.status = 'done'
    if (req.kind === 'video' || req.kind === 'audio') {
      void getBackend()
        .video(req.videoId)
        .then((d) => rememberOfflineDetails(d))
        .catch(() => undefined)
    }
    item.progress = 1
    item.speed = undefined
    try {
      const st = await fsp.stat(final)
      item.bytesTotal = st.size
      item.bytesDone = st.size
    } catch {
      /* ignore */
    }
  } catch (err) {
    if (err instanceof CancelledError || job.controller.signal.aborted) {
      item.status = 'cancelled'
      item.error = undefined
    } else {
      item.status = 'error'
      item.error = err instanceof Error ? err.message : String(err)
      console.error(`[downloads] ${item.id} failed:`, err)
    }
    item.speed = undefined
  } finally {
    job.child?.kill('SIGKILL')
    await fsp.rm(job.tempDir, { recursive: true, force: true }).catch(() => undefined)
    emit(item)
    saveSoon()
  }
}

function pump(): void {
  while (running < MAX_CONCURRENT && queue.length) {
    const id = queue.shift()!
    const job = jobs.get(id)
    if (!job || job.item.status !== 'queued') continue
    running++
    void runJob(job).finally(() => {
      running--
      jobs.delete(id)
      pump()
    })
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export function listDownloads(): DownloadItem[] {
  return data.items.map((i) => ({ ...i }))
}

export function startDownload(req: DownloadRequest): DownloadItem {
  if (!req || !VIDEO_ID_RE.test(String(req.videoId))) throw new Error('Invalid video id')
  if (!['video', 'audio', 'thumbnail', 'subtitle', 'clip', 'gif'].includes(req.kind)) throw new Error('Invalid download kind')
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
  const item: DownloadItem = {
    id,
    videoId: req.videoId,
    title: String(req.title || req.videoId),
    kind: req.kind,
    status: 'queued',
    progress: 0,
    createdAt: Date.now()
  }
  data.items.unshift(item)
  if (data.items.length > MAX_ITEMS) {
    // drop the oldest finished entries
    data.items = data.items.filter((i, idx) => idx < MAX_ITEMS || i.status === 'queued' || i.status === 'downloading')
  }
  const job: Job = {
    item,
    req: { ...req },
    controller: new AbortController(),
    progress: new Progress(),
    tempDir: join(app.getPath('temp'), 'tubes-downloads', id),
    lastEmit: 0
  }
  jobs.set(id, job)
  queue.push(id)
  emit(item)
  saveSoon()
  pump()
  return { ...item }
}

export function cancelDownload(id: string): void {
  const job = jobs.get(id)
  if (!job) return
  if (job.item.status === 'queued') {
    const idx = queue.indexOf(id)
    if (idx >= 0) queue.splice(idx, 1)
    jobs.delete(id)
    job.item.status = 'cancelled'
    emit(job.item)
    saveSoon()
    return
  }
  job.controller.abort()
  job.child?.kill('SIGKILL')
}

export function removeDownload(id: string): void {
  cancelDownload(id)
  const videoId = data.items.find((i) => i.id === id)?.videoId
  data.items = data.items.filter((i) => i.id !== id)
  saveSoon()
  if (videoId) forgetOfflineDetails(videoId)
}

function findItem(id: string): DownloadItem {
  const item = data.items.find((i) => i.id === id)
  if (!item) throw new Error(txt('notFound'))
  return item
}

async function openFile(id: string): Promise<void> {
  const item = findItem(id)
  if (!item.filePath || !existsSync(item.filePath)) throw new Error(txt('notFound'))
  const err = await shell.openPath(item.filePath)
  if (err) throw new Error(err)
}

async function showInFolder(id: string): Promise<void> {
  const item = findItem(id)
  if (item.filePath && existsSync(item.filePath)) shell.showItemInFolder(item.filePath)
  else {
    const err = await shell.openPath(await getFolder())
    if (err) throw new Error(err)
  }
}

/** abort everything (app quit) */
export function cancelAllDownloads(): void {
  for (const id of [...jobs.keys()]) cancelDownload(id)
}

export function registerDownloadsIpc(): void {
  ipcMain.handle('downloads:list', () => listDownloads())
  ipcMain.handle('downloads:start', (_e, req: DownloadRequest) => startDownload(req))
  ipcMain.handle('downloads:cancel', (_e, id: string) => cancelDownload(String(id)))
  ipcMain.handle('downloads:remove', (_e, id: string) => removeDownload(String(id)))
  ipcMain.handle('downloads:openFile', (_e, id: string) => openFile(String(id)))
  ipcMain.handle('downloads:showInFolder', (_e, id: string) => showInFolder(String(id)))
  ipcMain.handle('downloads:chooseFolder', (e) => chooseFolder(BrowserWindow.fromWebContents(e.sender)))
  ipcMain.handle('downloads:getFolder', () => getFolder())
}
