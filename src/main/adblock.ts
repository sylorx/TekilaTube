// ============================================================================
// TekilaTube — uBlock Origin filter lists via the Ghostery adblocker engine.
//
// * Raw list texts are cached per list in userData/adblock-lists/<id>.txt so
//   toggling lists / editing custom filters rebuilds without re-downloading.
// * The compiled engine is serialized to userData/adblock-engine.bin and
//   deserialized instantly at startup when it matches the current config.
// * Lists are refreshed in the background every settings.adblockAutoUpdateHours.
// * network.ts calls matchRequest(details) for the app's own sessions; the
//   in-app browser session gets full network + cosmetic filtering through
//   enableBlockingInSession (see bindBrowserSession).
// ============================================================================

import { ipcMain, net, type Session } from 'electron'
import { createHash } from 'crypto'
import { promises as fsp, existsSync, readFileSync } from 'fs'
import { ElectronBlocker, fromElectronDetails, fetchResources, ENGINE_VERSION } from '@ghostery/adblocker-electron'
import type { AdblockStats, FilterListInfo } from '../shared/types'
import { atomicWrite, atomicWriteSync, broadcast, getSettings, onSettingsChanged, readJsonSync, setSettings, userDataPath } from './store'

// ---------------------------------------------------------------------------
// Catalogue
// ---------------------------------------------------------------------------

export interface FilterListDef {
  id: string
  name: string
  url: string
}

const UASSETS = 'https://ublockorigin.github.io/uAssets/filters'

export const FILTER_LISTS: FilterListDef[] = [
  { id: 'ubo-filters', name: 'uBlock Origin – Filters', url: `${UASSETS}/filters.txt` },
  { id: 'ubo-privacy', name: 'uBlock Origin – Privacy', url: `${UASSETS}/privacy.txt` },
  { id: 'ubo-badware', name: 'uBlock Origin – Badware risks', url: `${UASSETS}/badware.txt` },
  { id: 'ubo-unbreak', name: 'uBlock Origin – Unbreak', url: `${UASSETS}/unbreak.txt` },
  { id: 'ubo-quick-fixes', name: 'uBlock Origin – Quick fixes', url: `${UASSETS}/quick-fixes.txt` },
  { id: 'ubo-annoyances', name: 'uBlock Origin – Annoyances', url: `${UASSETS}/annoyances.txt` },
  { id: 'easylist', name: 'EasyList', url: 'https://easylist.to/easylist/easylist.txt' },
  { id: 'easyprivacy', name: 'EasyPrivacy', url: 'https://easylist.to/easylist/easyprivacy.txt' },
  {
    id: 'peter-lowe',
    name: "Peter Lowe's Ad and tracking server list",
    url: 'https://pgl.yoyo.org/adservers/serverlist.php?hostformat=adblockplus&showintro=1&mimetype=plaintext'
  },
  { id: 'easylist-cookie', name: "EasyList Cookie (Fanboy's Cookiemonster)", url: 'https://secure.fanboy.co.nz/fanboy-cookiemonster.txt' },
  {
    id: 'adguard-base',
    name: 'AdGuard Base (without EasyList)',
    url: 'https://filters.adtidy.org/extension/ublock/filters/2_without_easylist.txt'
  },
  { id: 'adguard-turkish', name: 'AdGuard Turkish', url: 'https://filters.adtidy.org/extension/ublock/filters/13.txt' },
  {
    id: 'urlhaus',
    name: 'Online Malicious URL Blocklist (URLhaus)',
    url: 'https://malware-filter.gitlab.io/malware-filter/urlhaus-filter-online.txt'
  }
]

const LIST_BY_ID = new Map(FILTER_LISTS.map((l) => [l.id, l]))

// ---------------------------------------------------------------------------
// Persistence
// ---------------------------------------------------------------------------

interface ListMeta {
  updatedAt: number
  ruleCount: number
  bytes: number
}

interface AdblockState {
  blockedTotal: number
  lastUpdated?: number
  lists: Record<string, ListMeta>
  resourcesUpdatedAt?: number
}

interface EngineMeta {
  key: string
  engineVersion: number
  builtAt: number
}

const listsDir = (): string => userDataPath('adblock-lists')
const listFile = (id: string): string => userDataPath('adblock-lists', `${id}.txt`)
const resourcesFile = (): string => userDataPath('adblock-lists', '_resources.json')
const engineFile = (): string => userDataPath('adblock-engine.bin')
const engineMetaFile = (): string => userDataPath('adblock-engine.json')
const stateFile = (): string => userDataPath('adblock-state.json')

let state: AdblockState = { blockedTotal: 0, lists: {} }
let stateTimer: NodeJS.Timeout | null = null

function saveStateSoon(delay = 4000): void {
  if (stateTimer) return
  stateTimer = setTimeout(() => {
    stateTimer = null
    void atomicWrite(stateFile(), JSON.stringify(state)).catch((err) => console.error('[adblock] state write failed', err))
  }, delay)
}

/** synchronous flush, used while quitting */
export function flushAdblockState(): void {
  if (stateTimer) {
    clearTimeout(stateTimer)
    stateTimer = null
  }
  try {
    atomicWriteSync(stateFile(), JSON.stringify(state))
  } catch {
    /* ignore */
  }
}

// ---------------------------------------------------------------------------
// Engine state
// ---------------------------------------------------------------------------

let blocker: ElectronBlocker | null = null
let blockerKey = ''
let lastBuildError: string | undefined
const browserSessions = new Set<Session>()

let blockedSession = 0
const recentBlocked: AdblockStats['recentBlocked'] = []
const MAX_RECENT = 100

function engineConfig(): Partial<ElectronBlocker['config']> {
  return {
    loadNetworkFilters: true,
    loadCosmeticFilters: true,
    loadGenericCosmeticsFilters: true,
    loadExtendedSelectors: true,
    loadCSPFilters: true,
    loadExceptionFilters: true,
    loadPreprocessors: true,
    enableHtmlFiltering: false,
    enableMutationObserver: true,
    enableCompression: true,
    enableOptimizations: true,
    guessRequestTypeFromUrl: true
  }
}

function enabledListIds(): string[] {
  const ids = getSettings().adblockLists ?? []
  return [...new Set(ids)].filter((id) => LIST_BY_ID.has(id)).sort()
}

function computeKey(ids: string[], custom: string): string {
  const h = createHash('sha1')
  h.update(String(ENGINE_VERSION))
  for (const id of ids) h.update(`|${id}:${state.lists[id]?.updatedAt ?? 0}`)
  h.update(`|res:${state.resourcesUpdatedAt ?? 0}`)
  h.update(`|custom:${custom}`)
  return h.digest('hex')
}

/** best-effort count of filter rules in a list */
function countRules(text: string): number {
  let n = 0
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (!line || line.startsWith('!') || line.startsWith('[')) continue
    if (line.startsWith('#') && !/^#[#@?$%]/.test(line)) continue
    n++
  }
  return n
}

// ---------------------------------------------------------------------------
// Download helpers
// ---------------------------------------------------------------------------

async function download(url: string, timeoutMs = 45_000): Promise<string> {
  const res = await net.fetch(url, { signal: AbortSignal.timeout(timeoutMs), cache: 'no-store' })
  if (!res.ok) {
    await res.arrayBuffer().catch(() => undefined)
    throw new Error(`HTTP ${res.status} for ${url}`)
  }
  const text = await res.text()
  if (/^\s*<(!doctype|html)/i.test(text)) throw new Error(`Unexpected HTML response for ${url}`)
  return text
}

async function readCachedList(id: string): Promise<string | null> {
  try {
    return await fsp.readFile(listFile(id), 'utf8')
  } catch {
    return null
  }
}

async function fetchList(def: FilterListDef): Promise<string> {
  const text = await download(def.url)
  await atomicWrite(listFile(def.id), text)
  state.lists[def.id] = { updatedAt: Date.now(), ruleCount: countRules(text), bytes: text.length }
  return text
}

async function loadResources(refresh: boolean): Promise<string | undefined> {
  if (!refresh) {
    try {
      return await fsp.readFile(resourcesFile(), 'utf8')
    } catch {
      /* fall through to download */
    }
  }
  try {
    const text = await fetchResources(async (url: string) => {
      const res = await net.fetch(url, { signal: AbortSignal.timeout(45_000) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return res
    })
    await atomicWrite(resourcesFile(), text)
    state.resourcesUpdatedAt = Date.now()
    return text
  } catch (err) {
    console.warn('[adblock] resources download failed:', err instanceof Error ? err.message : err)
    try {
      return await fsp.readFile(resourcesFile(), 'utf8')
    } catch {
      return undefined
    }
  }
}

// ---------------------------------------------------------------------------
// Build
// ---------------------------------------------------------------------------

let buildChain: Promise<void> = Promise.resolve()
let building = false

/**
 * (Re)build the engine for the current settings.
 * refresh=true re-downloads every enabled list; otherwise cached texts are used
 * and only missing lists are downloaded.
 */
function rebuild(refresh: boolean): Promise<void> {
  const run = async (): Promise<void> => {
    building = true
    try {
      await doBuild(refresh)
      lastBuildError = undefined
    } catch (err) {
      lastBuildError = err instanceof Error ? err.message : String(err)
      console.error('[adblock] build failed:', err)
      throw err
    } finally {
      building = false
    }
  }
  const next = buildChain.catch(() => undefined).then(run)
  buildChain = next.catch(() => undefined)
  return next
}

async function doBuild(refresh: boolean): Promise<void> {
  const settings = getSettings()
  const ids = enabledListIds()
  const custom = settings.adblockCustomFilters ?? ''

  if (!refresh && blocker && blockerKey === computeKey(ids, custom)) return

  await fsp.mkdir(listsDir(), { recursive: true })
  const texts: string[] = []
  const failures: string[] = []

  await Promise.all(
    ids.map(async (id) => {
      const def = LIST_BY_ID.get(id)!
      let text: string | null = refresh ? null : await readCachedList(id)
      if (text !== null && !state.lists[id]) {
        state.lists[id] = { updatedAt: Date.now(), ruleCount: countRules(text), bytes: text.length }
      }
      if (text === null) {
        try {
          text = await fetchList(def)
        } catch (err) {
          console.warn(`[adblock] ${id} download failed:`, err instanceof Error ? err.message : err)
          failures.push(def.name)
          text = await readCachedList(id)
        }
      }
      if (text !== null) texts[ids.indexOf(id)] = text
    })
  )

  const resources = await loadResources(refresh || !existsSync(resourcesFile()))
  const key = computeKey(ids, custom)

  // yield once so pending IPC replies go out before the CPU-heavy parse
  await new Promise((r) => setImmediate(r))
  const combined = [...texts.filter((t): t is string => typeof t === 'string'), custom].join('\n')
  const engine = ElectronBlocker.parse(combined, engineConfig())
  if (resources) engine.updateResources(resources, String(resources.length))

  try {
    const bin = engine.serialize()
    await atomicWrite(engineFile(), bin)
    const meta: EngineMeta = { key, engineVersion: ENGINE_VERSION, builtAt: Date.now() }
    await atomicWrite(engineMetaFile(), JSON.stringify(meta))
  } catch (err) {
    console.warn('[adblock] could not cache engine:', err)
  }

  swapEngine(engine, key)
  if (refresh) state.lastUpdated = Date.now()
  else if (!state.lastUpdated) state.lastUpdated = Math.max(0, ...ids.map((id) => state.lists[id]?.updatedAt ?? 0)) || undefined
  saveStateSoon(0)

  if (failures.length && texts.filter(Boolean).length === 0 && ids.length > 0) {
    throw new Error(`Filter lists could not be downloaded: ${failures.join(', ')}`)
  }
}

function swapEngine(engine: ElectronBlocker, key: string): void {
  const old = blocker
  // re-bind the in-app browser sessions to the new engine
  if (old) {
    for (const ses of browserSessions) {
      try {
        if (old.isBlockingEnabled(ses)) old.disableBlockingInSession(ses)
      } catch {
        /* not enabled */
      }
    }
  }
  blocker = engine
  blockerKey = key
  instrument(engine)
  if (getSettings().adblockEnabled) for (const ses of browserSessions) enableIn(ses)
}

function tryLoadSerialized(): boolean {
  try {
    if (!existsSync(engineFile()) || !existsSync(engineMetaFile())) return false
    const meta = readJsonSync<EngineMeta | null>(engineMetaFile(), null)
    if (!meta || meta.engineVersion !== ENGINE_VERSION) return false
    const bin = readFileSync(engineFile())
    const engine = ElectronBlocker.deserialize(new Uint8Array(bin.buffer, bin.byteOffset, bin.byteLength))
    swapEngine(engine, meta.key)
    return true
  } catch (err) {
    console.warn('[adblock] cached engine unusable, rebuilding:', err)
    return false
  }
}

// ---------------------------------------------------------------------------
// Stats / events
// ---------------------------------------------------------------------------

let pendingEvent: { url: string; filter?: string } | null = null
let eventTimer: NodeJS.Timeout | null = null

function recordBlocked(url: string, filter?: string): void {
  state.blockedTotal++
  blockedSession++
  recentBlocked.unshift({ url, filter, time: Date.now() })
  if (recentBlocked.length > MAX_RECENT) recentBlocked.length = MAX_RECENT
  saveStateSoon()
  pendingEvent = { url, filter }
  if (!eventTimer) {
    eventTimer = setTimeout(() => {
      eventTimer = null
      if (pendingEvent) broadcast('adblock:blocked', { ...pendingEvent, total: state.blockedTotal })
      pendingEvent = null
    }, 750)
  }
}

/** wrap the engine's own onBeforeRequest (used by enableBlockingInSession) to count blocks */
function instrument(engine: ElectronBlocker): void {
  const original = engine.onBeforeRequest
  engine.onBeforeRequest = (details, callback) => {
    original(details, (response) => {
      if (response.cancel || response.redirectURL) recordBlocked(details.url)
      callback(response)
    })
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/** Used by network.ts for the app's own sessions. Returns a webRequest verdict or null. */
export function matchRequest(
  details: Electron.OnBeforeRequestListenerDetails
): { cancel: true } | { redirectURL: string } | null {
  if (!blocker) return null
  try {
    const request = fromElectronDetails(details)
    if (request.type === 'other') request.guessTypeOfRequest()
    if (request.isMainFrame()) return null
    const result = blocker.match(request)
    if (result.redirect) {
      recordBlocked(details.url, result.filter?.toString())
      return { redirectURL: result.redirect.dataUrl }
    }
    if (result.match) {
      recordBlocked(details.url, result.filter?.toString())
      return { cancel: true }
    }
  } catch (err) {
    console.error('[adblock] match failed:', err)
  }
  return null
}

/** The current engine (null until loaded). */
export function getBlocker(): ElectronBlocker | null {
  return blocker
}

function enableIn(ses: Session): void {
  if (!blocker) return
  try {
    if (!blocker.isBlockingEnabled(ses)) blocker.enableBlockingInSession(ses)
  } catch (err) {
    console.error('[adblock] enableBlockingInSession failed:', err)
  }
}

function disableIn(ses: Session): void {
  if (!blocker) return
  try {
    if (blocker.isBlockingEnabled(ses)) blocker.disableBlockingInSession(ses)
  } catch {
    /* not enabled */
  }
}

/**
 * Full uBO-style filtering (network + cosmetic + scriptlets) for the in-app
 * browser partition. Do not install network.ts hooks on that session.
 */
export function bindBrowserSession(ses: Session): void {
  browserSessions.add(ses)
  if (getSettings().adblockEnabled) enableIn(ses)
}

export function getStats(): AdblockStats {
  const settings = getSettings()
  const enabled = new Set(settings.adblockLists ?? [])
  const lists: FilterListInfo[] = FILTER_LISTS.map((l) => ({
    id: l.id,
    name: l.name,
    url: l.url,
    enabled: enabled.has(l.id),
    ruleCount: state.lists[l.id]?.ruleCount
  }))
  return {
    enabled: settings.adblockEnabled,
    blockedTotal: state.blockedTotal,
    blockedSession,
    lists,
    lastUpdated: state.lastUpdated,
    customFilters: settings.adblockCustomFilters ?? '',
    recentBlocked: recentBlocked.slice()
  }
}

export async function setEnabled(enabled: boolean): Promise<AdblockStats> {
  setSettings({ adblockEnabled: !!enabled })
  applyEnabled(!!enabled)
  if (enabled && !blocker) await rebuild(false)
  return getStats()
}

export async function setLists(listIds: string[]): Promise<AdblockStats> {
  const ids = [...new Set((Array.isArray(listIds) ? listIds : []).map(String))].filter((id) => LIST_BY_ID.has(id))
  setSettings({ adblockLists: ids })
  await rebuild(false)
  return getStats()
}

export async function setCustomFilters(text: string): Promise<AdblockStats> {
  setSettings({ adblockCustomFilters: String(text ?? '') })
  await rebuild(false)
  return getStats()
}

export async function updateLists(): Promise<AdblockStats> {
  await rebuild(true)
  return getStats()
}

function applyEnabled(enabled: boolean): void {
  for (const ses of browserSessions) {
    if (enabled) enableIn(ses)
    else disableIn(ses)
  }
}

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

let updateTimer: NodeJS.Timeout | null = null
let settingsTimer: NodeJS.Timeout | null = null

function isStale(): boolean {
  const hours = Math.max(1, getSettings().adblockAutoUpdateHours || 24)
  const last = state.lastUpdated ?? 0
  return Date.now() - last > hours * 3600_000
}

/** Load the cached engine immediately and refresh in the background. Call after app ready. */
export function initAdblock(): void {
  state = { blockedTotal: 0, lists: {}, ...readJsonSync<Partial<AdblockState>>(stateFile(), {}) }
  if (!state.lists || typeof state.lists !== 'object') state.lists = {}

  const settings = getSettings()
  const loaded = tryLoadSerialized()
  const wantKey = computeKey(enabledListIds(), settings.adblockCustomFilters ?? '')

  if (!loaded || blockerKey !== wantKey) {
    void rebuild(false).catch(() => undefined)
  }
  // background refresh when the lists are older than the configured interval
  setTimeout(() => {
    if (getSettings().adblockEnabled && isStale()) void rebuild(true).catch(() => undefined)
  }, 20_000)
  updateTimer = setInterval(() => {
    if (getSettings().adblockEnabled && isStale() && !building) void rebuild(true).catch(() => undefined)
  }, 3600_000)
  updateTimer.unref?.()

  // keep in sync when settings are changed directly via store:setSettings
  onSettingsChanged((next, prev) => {
    if (next.adblockEnabled !== prev.adblockEnabled) {
      applyEnabled(next.adblockEnabled)
      if (next.adblockEnabled && !blocker) void rebuild(false).catch(() => undefined)
    }
    const listsChanged = (next.adblockLists ?? []).slice().sort().join(',') !== (prev.adblockLists ?? []).slice().sort().join(',')
    if (listsChanged || next.adblockCustomFilters !== prev.adblockCustomFilters) {
      if (settingsTimer) clearTimeout(settingsTimer)
      settingsTimer = setTimeout(() => {
        settingsTimer = null
        void rebuild(false).catch(() => undefined)
      }, 800)
    }
  })
}

export function registerAdblockIpc(): void {
  ipcMain.handle('adblock:stats', () => {
    const stats = getStats()
    return stats
  })
  ipcMain.handle('adblock:setEnabled', (_e, enabled: boolean) => setEnabled(enabled))
  ipcMain.handle('adblock:setLists', (_e, ids: string[]) => setLists(ids))
  ipcMain.handle('adblock:setCustomFilters', (_e, text: string) => setCustomFilters(text))
  ipcMain.handle('adblock:updateLists', () => updateLists())
}

/** Last build error, if any (diagnostics). */
export function adblockError(): string | undefined {
  return lastBuildError
}
