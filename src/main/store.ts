// ============================================================================
// TekilaTube — persistent storage (main process).
//   settings.json  — user settings (merged over DEFAULT_SETTINGS)
//   library.json   — local library (subscriptions, history, playlists...)
//   cache.json     — small generic key/value cache ({ value, savedAt } entries)
// All files live in app.getPath('userData'), are kept in memory and written
// with debounced atomic writes (tmp file + rename). Pending writes are flushed
// synchronously on quit.
// ============================================================================

import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import { promises as fsp, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, unlinkSync } from 'fs'
import { basename, dirname, join } from 'path'
import { DEFAULT_SETTINGS, mergeSettings, type Settings } from '../shared/settings'
import type { LibraryData } from '../shared/types'

// ---------------------------------------------------------------------------
// File helpers (exported for the other main modules)
// ---------------------------------------------------------------------------

export function userDataPath(...parts: string[]): string {
  return join(app.getPath('userData'), ...parts)
}

function tmpPathFor(file: string): string {
  return `${file}.${process.pid}.${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}.tmp`
}

/** Atomically write a file (tmp + rename). Creates the parent directory. */
export async function atomicWrite(file: string, data: string | Uint8Array): Promise<void> {
  await fsp.mkdir(dirname(file), { recursive: true })
  const tmp = tmpPathFor(file)
  try {
    await fsp.writeFile(tmp, data)
    try {
      await fsp.rename(tmp, file)
    } catch {
      // Windows: rename over a file locked by an AV scanner can fail transiently
      await new Promise((r) => setTimeout(r, 60))
      await fsp.rename(tmp, file)
    }
  } catch (err) {
    await fsp.unlink(tmp).catch(() => undefined)
    throw err
  }
}

/** Synchronous variant used while quitting. */
export function atomicWriteSync(file: string, data: string | Uint8Array): void {
  mkdirSync(dirname(file), { recursive: true })
  const tmp = tmpPathFor(file)
  try {
    writeFileSync(tmp, data)
    renameSync(tmp, file)
  } catch (err) {
    try {
      unlinkSync(tmp)
    } catch {
      /* ignore */
    }
    throw err
  }
}

/** Read and parse a JSON file; returns `fallback` when missing or corrupted. */
export function readJsonSync<T>(file: string, fallback: T): T {
  try {
    if (!existsSync(file)) return fallback
    const text = readFileSync(file, 'utf8')
    if (!text.trim()) return fallback
    return JSON.parse(text) as T
  } catch (err) {
    console.error(`[store] failed to read ${basename(file)}:`, err)
    // keep a copy of the corrupted file so the user can recover it manually
    try {
      if (existsSync(file)) renameSync(file, `${file}.corrupt-${Date.now()}`)
    } catch {
      /* ignore */
    }
    return fallback
  }
}

/**
 * A JSON document kept in memory and persisted with a debounced atomic write.
 */
class JsonDocument<T> {
  private data: T | undefined
  private timer: NodeJS.Timeout | null = null
  private dirty = false
  private writing: Promise<void> = Promise.resolve()

  constructor(
    private readonly fileName: string,
    private readonly fallback: () => T,
    private readonly delay = 500,
    private readonly pretty = true
  ) {}

  get path(): string {
    return userDataPath(this.fileName)
  }

  get(): T {
    if (this.data === undefined) this.data = readJsonSync<T>(this.path, this.fallback())
    return this.data
  }

  set(value: T, immediate = false): void {
    this.data = value
    this.dirty = true
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.flush(), immediate ? 0 : this.delay)
  }

  private serialize(): string {
    return this.pretty ? JSON.stringify(this.data, null, 2) : JSON.stringify(this.data)
  }

  async flush(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
    if (!this.dirty || this.data === undefined) return
    this.dirty = false
    const text = this.serialize()
    this.writing = this.writing
      .catch(() => undefined)
      .then(() => atomicWrite(this.path, text))
      .catch((err) => {
        console.error(`[store] failed to write ${this.fileName}:`, err)
        this.dirty = true
      })
    await this.writing
  }

  flushSync(): void {
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
    if (!this.dirty || this.data === undefined) return
    try {
      atomicWriteSync(this.path, this.serialize())
      this.dirty = false
    } catch (err) {
      console.error(`[store] failed to write ${this.fileName} on quit:`, err)
    }
  }
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

const settingsDoc = new JsonDocument<Partial<Settings>>('settings.json', () => ({}), 250)
let settingsCache: Settings | null = null
const settingsListeners = new Set<(s: Settings, prev: Settings) => void>()

export function getSettings(): Settings {
  if (!settingsCache) settingsCache = mergeSettings(settingsDoc.get())
  return settingsCache
}

/** Keep only keys that exist in the schema and whose value type matches the default. */
function sanitizePatch(patch: Partial<Settings>): Partial<Settings> {
  const out: Record<string, unknown> = {}
  if (!patch || typeof patch !== 'object') return out as Partial<Settings>
  const defaults = DEFAULT_SETTINGS as unknown as Record<string, unknown>
  for (const [key, value] of Object.entries(patch)) {
    if (!(key in defaults) || value === undefined) continue
    const def = defaults[key]
    if (def === null || value === null) continue
    if (Array.isArray(def)) {
      if (Array.isArray(value)) out[key] = value
      continue
    }
    if (typeof def !== typeof value) continue
    if (typeof def === 'number' && !Number.isFinite(value as number)) continue
    out[key] = value
  }
  return out as Partial<Settings>
}

function commitSettings(next: Settings, prev: Settings): Settings {
  settingsCache = next
  settingsDoc.set(next)
  broadcast('settings:changed', next)
  for (const cb of settingsListeners) {
    try {
      cb(next, prev)
    } catch (err) {
      console.error('[store] settings listener failed:', err)
    }
  }
  return next
}

export function setSettings(patch: Partial<Settings>): Settings {
  const prev = getSettings()
  const clean = sanitizePatch(patch)
  if (Object.keys(clean).length === 0) return prev
  const next = mergeSettings({ ...prev, ...clean })
  return commitSettings(next, prev)
}

export function resetSettings(): Settings {
  const prev = getSettings()
  // keep window chrome choice so a reset doesn't require a relaunch
  const next = mergeSettings({ titleBarStyle: prev.titleBarStyle })
  return commitSettings(next, prev)
}

export function onSettingsChanged(cb: (s: Settings, prev: Settings) => void): () => void {
  settingsListeners.add(cb)
  return () => settingsListeners.delete(cb)
}

// ---------------------------------------------------------------------------
// Library
// ---------------------------------------------------------------------------

const libraryDoc = new JsonDocument<LibraryData | null>('library.json', () => null, 400, false)

/** Returns the persisted library, or null when nothing was saved yet (renderer builds defaults). */
export function getLibrary(): LibraryData | null {
  const data = libraryDoc.get()
  return data && typeof data === 'object' ? data : null
}

export function setLibrary(data: LibraryData): void {
  if (!data || typeof data !== 'object' || !Array.isArray(data.profiles)) {
    throw new Error('Invalid library data')
  }
  libraryDoc.set(data)
}

// ---------------------------------------------------------------------------
// Generic cache
// ---------------------------------------------------------------------------

interface CacheEntry {
  value: unknown
  savedAt: number
}

const MAX_CACHE_ENTRIES = 800
const cacheDoc = new JsonDocument<Record<string, CacheEntry>>('cache.json', () => ({}), 1500, false)

export function cacheGetEntry(key: string): CacheEntry | undefined {
  const all = cacheDoc.get()
  const entry = all[key]
  if (!entry || typeof entry !== 'object' || !('savedAt' in entry)) return undefined
  return entry
}

export function cacheGet(key: string): unknown {
  return cacheGetEntry(key)?.value ?? null
}

export function cacheSet(key: string, value: unknown): void {
  if (typeof key !== 'string' || !key) throw new Error('Invalid cache key')
  const all = { ...cacheDoc.get() }
  if (value === undefined || value === null) {
    delete all[key]
  } else {
    // round-trip to guarantee JSON-safe content
    all[key] = { value: JSON.parse(JSON.stringify(value)) as unknown, savedAt: Date.now() }
  }
  const keys = Object.keys(all)
  if (keys.length > MAX_CACHE_ENTRIES) {
    keys
      .sort((a, b) => all[a].savedAt - all[b].savedAt)
      .slice(0, keys.length - MAX_CACHE_ENTRIES)
      .forEach((k) => delete all[k])
  }
  cacheDoc.set(all)
}

export function cacheClear(): void {
  cacheDoc.set({}, true)
}

// ---------------------------------------------------------------------------
// Broadcast + flush
// ---------------------------------------------------------------------------

export function broadcast(channel: string, payload: unknown, exceptWebContentsId?: number): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (win.isDestroyed() || win.webContents.isDestroyed()) continue
    if (exceptWebContentsId !== undefined && win.webContents.id === exceptWebContentsId) continue
    // only app windows have the preload bridge; the in-app browser ignores these
    try {
      win.webContents.send(channel, payload)
    } catch {
      /* window closing */
    }
  }
}

export async function flushStores(): Promise<void> {
  await Promise.all([settingsDoc.flush(), libraryDoc.flush(), cacheDoc.flush()])
}

export function flushStoresSync(): void {
  settingsDoc.flushSync()
  libraryDoc.flushSync()
  cacheDoc.flushSync()
}

// ---------------------------------------------------------------------------
// Import / export dialogs
// ---------------------------------------------------------------------------

const MAX_IMPORT_BYTES = 256 * 1024 * 1024

async function importFile(
  win: BrowserWindow | null,
  filters: Array<{ name: string; extensions: string[] }>
): Promise<{ name: string; content: string } | null> {
  const safeFilters = Array.isArray(filters)
    ? filters
        .filter((f) => f && typeof f.name === 'string' && Array.isArray(f.extensions))
        .map((f) => ({ name: f.name, extensions: f.extensions.map((e) => String(e).replace(/^\./, '')) }))
    : []
  const opts: Electron.OpenDialogOptions = {
    properties: ['openFile'],
    filters: safeFilters.length ? [...safeFilters, { name: '*', extensions: ['*'] }] : undefined
  }
  const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
  if (res.canceled || res.filePaths.length === 0) return null
  const file = res.filePaths[0]
  const stat = await fsp.stat(file)
  if (stat.size > MAX_IMPORT_BYTES) throw new Error('File is too large')
  const buf = await fsp.readFile(file)
  // strip UTF-8 BOM
  let content = buf.toString('utf8')
  if (content.charCodeAt(0) === 0xfeff) content = content.slice(1)
  return { name: basename(file), content }
}

async function exportFile(win: BrowserWindow | null, defaultName: string, content: string): Promise<boolean> {
  const name = String(defaultName || 'tubes-export.json').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
  const ext = name.includes('.') ? name.split('.').pop()! : ''
  const opts: Electron.SaveDialogOptions = {
    defaultPath: join(app.getPath('documents'), name),
    filters: ext ? [{ name: ext.toUpperCase(), extensions: [ext] }, { name: '*', extensions: ['*'] }] : undefined
  }
  const res = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts)
  if (res.canceled || !res.filePath) return false
  await atomicWrite(res.filePath, typeof content === 'string' ? content : JSON.stringify(content))
  return true
}

// ---------------------------------------------------------------------------
// IPC
// ---------------------------------------------------------------------------

export function registerStoreIpc(): void {
  ipcMain.handle('store:getSettings', () => getSettings())
  ipcMain.handle('store:setSettings', (_e, patch: Partial<Settings>) => setSettings(patch))
  ipcMain.handle('store:resetSettings', () => resetSettings())
  ipcMain.handle('store:getLibrary', () => getLibrary())
  ipcMain.handle('store:setLibrary', (e, data: LibraryData) => {
    setLibrary(data)
    // keep other app windows ("open in new window") in sync
    broadcast('library:changed', data, e.sender.id)
  })
  ipcMain.handle('store:cacheGet', (_e, key: string) => cacheGet(String(key)))
  ipcMain.handle('store:cacheSet', (_e, key: string, value: unknown) => cacheSet(String(key), value))
  ipcMain.handle('store:importFile', (e, filters: Array<{ name: string; extensions: string[] }>) =>
    importFile(BrowserWindow.fromWebContents(e.sender), filters)
  )
  ipcMain.handle('store:exportFile', (e, defaultName: string, content: string) =>
    exportFile(BrowserWindow.fromWebContents(e.sender), defaultName, content)
  )
}
