// ============================================================================
// TekilaTube — main process entry.
// App lifecycle, single-instance lock + deep links (tekilatube://, YouTube URLs),
// privileged stream scheme, network hooks, proxy, windows, tray and every
// non-yt IPC handler (yt:* are registered by ./youtube).
// ============================================================================

import { app, BrowserWindow, dialog, ipcMain, nativeTheme, protocol, session } from 'electron'
import { promises as fsp } from 'fs'
import { join } from 'path'
import { API_CHANNELS } from '../shared/ipc'
import type { AppInfo, UrlResolution } from '../shared/types'
import { STREAM_SCHEME_PRIVILEGE, registerStreamProtocol } from './youtube/streamProxy'
import { registerYoutubeIpc, getBackend, resetInnertube } from './youtube'
import {
  cacheClear,
  flushStoresSync,
  getSettings,
  onSettingsChanged,
  registerStoreIpc,
  setSettings,
  userDataPath
} from './store'
import { applyProxy, applyProxySafe, installNetworkHooks, PROXIED_PARTITIONS } from './network'
import { flushAdblockState, initAdblock, registerAdblockIpc } from './adblock'
import { clearSponsorBlockCache, registerSponsorBlockIpc } from './sponsorblock'
import { clearDeArrowCache, registerDeArrowIpc } from './dearrow'
import { clearRydCache, registerRydIpc } from './ryd'
import { cancelAllDownloads, flushDownloads, initDownloads, registerDownloadsIpc, sanitizeFileName } from './downloads'
import {
  applyThemeToWindows,
  confirmExit,
  createAppWindow,
  getAppWindows,
  isAppWindow,
  openExternalSafe
} from './window'
import { createTray, destroyTray, hasTray, refreshTrayMenu, setNowPlaying, showWindow } from './tray'
import { attachSmoke, initSmoke, isSmoke } from './smoke'
import { registerUpdater } from './updater'
import { registerTorIpc } from './tor'
import { registerBackupIpc, startAutoBackup } from './backup'
import { registerLiveChatIpc } from './youtube/livechat'
import { OFFLINE_SCHEME_PRIVILEGE, registerOfflineProtocol } from './offline'

// ---------------------------------------------------------------------------
// Pre-ready setup
// ---------------------------------------------------------------------------

if (process.env.TUBES_USER_DATA) app.setPath('userData', process.env.TUBES_USER_DATA)
initSmoke()

// must run before the app is ready
protocol.registerSchemesAsPrivileged([STREAM_SCHEME_PRIVILEGE, OFFLINE_SCHEME_PRIVILEGE])

if (process.platform === 'win32') app.setAppUserModelId('com.tekilatube.app')
// privacy: don't advertise Electron / app tokens in the user agent
app.userAgentFallback = app.userAgentFallback.replace(/\s(Electron|tubes|TekilaTube)\/\S+/g, '')

const DEEP_LINK_SCHEME = 'tekilatube'
const smoke = isSmoke()

let mainWindow: BrowserWindow | null = null
let isQuitting = false
let pendingLink: string | null = null
/** true while app:setProxy persists settings (it already applied the proxy) */
let proxyApplying = false

// ---------------------------------------------------------------------------
// Deep links
// ---------------------------------------------------------------------------

const YT_HOST_RE = /(^|\.)(youtube\.com|youtube-nocookie\.com|youtu\.be)$/i
const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/

function findLink(argv: string[]): string | null {
  for (const arg of argv) {
    if (typeof arg !== 'string') continue
    if (arg.toLowerCase().startsWith(`${DEEP_LINK_SCHEME}://`)) return arg
    if (/^https?:\/\//i.test(arg)) {
      try {
        if (YT_HOST_RE.test(new URL(arg).hostname)) return arg
      } catch {
        /* not a url */
      }
    }
  }
  return null
}

function parseTime(raw: string | null): number | undefined {
  if (!raw) return undefined
  if (/^\d+$/.test(raw)) return Number(raw)
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(raw)
  if (!m) return undefined
  const total = Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0)
  return total > 0 ? total : undefined
}

function watchRoute(id: string, time?: number, list?: string | null): string {
  const q = new URLSearchParams()
  if (time) q.set('t', String(Math.floor(time)))
  if (list) q.set('list', list)
  const qs = q.toString()
  return `/watch/${id}${qs ? `?${qs}` : ''}`
}

function routeFromResolution(r: UrlResolution): string | null {
  switch (r.type) {
    case 'video':
      return r.id ? watchRoute(r.id, r.time, r.playlistId) : null
    case 'channel':
      return r.id ? `/channel/${encodeURIComponent(r.id)}` : null
    case 'playlist':
      return r.id ? `/playlist/${encodeURIComponent(r.id)}` : null
    case 'search':
      return r.query ? `/search?q=${encodeURIComponent(r.query)}` : null
    case 'hashtag':
      return r.id ? `/hashtag/${encodeURIComponent(r.id)}` : null
    default:
      return null
  }
}

/** Synchronous YouTube URL → route mapping for the common URL shapes. */
function routeFromYoutubeUrl(raw: string): string | null {
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    return null
  }
  if (!YT_HOST_RE.test(u.hostname)) return null
  const parts = u.pathname.split('/').filter(Boolean)
  const t = parseTime(u.searchParams.get('t') ?? u.searchParams.get('start'))
  const list = u.searchParams.get('list')
  if (/youtu\.be$/i.test(u.hostname)) {
    return parts[0] && VIDEO_ID_RE.test(parts[0]) ? watchRoute(parts[0], t, list) : null
  }
  const v = u.searchParams.get('v')
  if ((parts[0] === 'watch' || parts.length === 0) && v && VIDEO_ID_RE.test(v)) return watchRoute(v, t, list)
  if (['shorts', 'live', 'embed', 'v', 'e'].includes(parts[0]) && parts[1] && VIDEO_ID_RE.test(parts[1])) {
    return watchRoute(parts[1], t, list)
  }
  if (parts[0] === 'playlist' && list) return `/playlist/${encodeURIComponent(list)}`
  if (parts[0] === 'channel' && parts[1]) return `/channel/${encodeURIComponent(parts[1])}`
  if (parts[0] === 'results') {
    const q = u.searchParams.get('search_query') ?? u.searchParams.get('q')
    return q ? `/search?q=${encodeURIComponent(q)}` : null
  }
  if (parts[0] === 'hashtag' && parts[1]) return `/hashtag/${encodeURIComponent(parts[1])}`
  if (parts[0] === 'feed' && parts[1] === 'trending') return '/trending'
  if (parts[0] === 'feed' && parts[1] === 'subscriptions') return '/subscriptions'
  return null // handles (/@x), /c/, /user/ need the backend
}

const APP_ROUTES = [
  'subscriptions',
  'channels',
  'trending',
  'popular',
  'search',
  'hashtag',
  'watch',
  'channel',
  'playlist',
  'library',
  'history',
  'downloads',
  'profiles',
  'settings',
  'about'
]

/** tekilatube://watch?v=ID, tekilatube://watch/ID, tekilatube://channel/ID, tekilatube://playlist?list=ID, tekilatube://search?q=, tekilatube://open?url=… */
function routeFromTubesUrl(raw: string): { route: string | null; youtubeUrl?: string } {
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    return { route: null }
  }
  const host = u.hostname.toLowerCase()
  const parts = u.pathname.split('/').filter(Boolean).map((p) => decodeURIComponent(p))
  const t = parseTime(u.searchParams.get('t'))
  const list = u.searchParams.get('list')
  switch (host) {
    case 'watch': {
      const id = u.searchParams.get('v') ?? parts[0]
      return { route: id && VIDEO_ID_RE.test(id) ? watchRoute(id, t, list) : null }
    }
    case 'channel':
      return { route: parts[0] ? `/channel/${encodeURIComponent(parts[0])}` : null }
    case 'playlist': {
      const id = list ?? parts[0]
      return { route: id ? `/playlist/${encodeURIComponent(id)}` : null }
    }
    case 'search': {
      const q = u.searchParams.get('q') ?? parts.join(' ')
      return { route: q ? `/search?q=${encodeURIComponent(q)}` : '/search' }
    }
    case 'hashtag':
      return { route: parts[0] ? `/hashtag/${encodeURIComponent(parts[0])}` : null }
    case 'open': {
      const target = u.searchParams.get('url')
      if (!target) return { route: null }
      return { route: routeFromYoutubeUrl(target), youtubeUrl: target }
    }
    default:
      if (APP_ROUTES.includes(host)) {
        return { route: `/${host}${parts.length ? '/' + parts.map(encodeURIComponent).join('/') : ''}${u.search}` }
      }
      // tekilatube://youtube.com/watch?v=... style
      if (YT_HOST_RE.test(host)) {
        const yt = `https://${host}${u.pathname}${u.search}`
        return { route: routeFromYoutubeUrl(yt), youtubeUrl: yt }
      }
      return { route: null }
  }
}

async function resolveLink(link: string): Promise<string | null> {
  let youtubeUrl: string | undefined
  if (link.toLowerCase().startsWith(`${DEEP_LINK_SCHEME}://`)) {
    const res = routeFromTubesUrl(link)
    if (res.route) return res.route
    youtubeUrl = res.youtubeUrl
  } else {
    const route = routeFromYoutubeUrl(link)
    if (route) return route
    youtubeUrl = link
  }
  if (!youtubeUrl) return null
  try {
    const resolution: UrlResolution = await Promise.race([
      getBackend().resolveUrl(youtubeUrl),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 8000))
    ])
    return routeFromResolution(resolution)
  } catch (err) {
    console.warn('[deeplink] could not resolve', youtubeUrl, err instanceof Error ? err.message : err)
    return null
  }
}

function sendRoute(win: BrowserWindow, route: string): void {
  const deliver = (): void => {
    if (!win.isDestroyed()) win.webContents.send('app:navigate', route)
  }
  if (win.webContents.isLoading()) win.webContents.once('did-finish-load', () => setTimeout(deliver, 300))
  else deliver()
}

async function handleLink(link: string): Promise<void> {
  const win = mainWindow && !mainWindow.isDestroyed() ? mainWindow : null
  if (!win) {
    pendingLink = link
    return
  }
  showWindow(win)
  const route = await resolveLink(link)
  if (route) sendRoute(win, route)
}

// ---------------------------------------------------------------------------
// Windows
// ---------------------------------------------------------------------------

function createMainWindow(route?: string): BrowserWindow {
  const win = createAppWindow({ route, main: true, smoke })
  mainWindow = win
  if (smoke) attachSmoke(win)

  win.on('close', (event) => {
    if (isQuitting || smoke) return
    const s = getSettings()
    if (s.closeToTray && hasTray()) {
      event.preventDefault()
      win.hide()
      return
    }
    if (s.confirmOnExit && !confirmExit(win)) {
      event.preventDefault()
    }
  })
  win.on('closed', () => {
    if (mainWindow === win) {
      const others = getAppWindows().filter((w) => w !== win)
      mainWindow = others[0] ?? null
      if (!mainWindow && process.platform !== 'darwin') app.quit()
    }
  })
  return win
}

function getMainWindow(): BrowserWindow | null {
  if (mainWindow && !mainWindow.isDestroyed()) return mainWindow
  return getAppWindows()[0] ?? null
}

function quitApp(): void {
  isQuitting = true
  app.quit()
}

function syncTray(): void {
  if (smoke) return
  const s = getSettings()
  if (s.closeToTray || s.trayControls) createTray(getMainWindow, quitApp)
  else destroyTray()
}

// ---------------------------------------------------------------------------
// App IPC (app:*)
// ---------------------------------------------------------------------------

function senderWindow(e: Electron.IpcMainInvokeEvent): BrowserWindow | null {
  return BrowserWindow.fromWebContents(e.sender)
}

async function saveScreenshot(win: BrowserWindow | null, dataUrl: string, suggestedName: string): Promise<string | null> {
  const m = /^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/s.exec(String(dataUrl || ''))
  if (!m) throw new Error('Invalid image data')
  const ext = m[1] === 'jpeg' || m[1] === 'jpg' ? 'jpg' : m[1]
  const buf = Buffer.from(m[2], 'base64')
  const base = sanitizeFileName(String(suggestedName || 'screenshot').replace(/\.(png|jpe?g|webp)$/i, ''), 'screenshot')
  const opts: Electron.SaveDialogOptions = {
    defaultPath: join(app.getPath('pictures'), `${base}.${ext}`),
    filters: [{ name: ext.toUpperCase(), extensions: ext === 'jpg' ? ['jpg', 'jpeg'] : [ext] }]
  }
  const res = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts)
  if (res.canceled || !res.filePath) return null
  await fsp.writeFile(res.filePath, buf)
  return res.filePath
}

async function clearCache(): Promise<void> {
  const sessions = [session.defaultSession, ...PROXIED_PARTITIONS.map((p) => session.fromPartition(p))]
  await Promise.all(
    sessions.map(async (ses) => {
      await ses.clearCache().catch(() => undefined)
      await ses.clearCodeCaches({}).catch(() => undefined)
    })
  )
  await fsp.rm(userDataPath('yt-cache'), { recursive: true, force: true }).catch(() => undefined)
  cacheClear()
  clearSponsorBlockCache()
  clearDeArrowCache()
  clearRydCache()
  await resetInnertube().catch((err: unknown) => console.warn('[app] resetInnertube failed', err))
}

function registerAppIpc(): void {
  ipcMain.handle('app:info', (): AppInfo => ({
    version: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    platform: `${process.platform} ${process.arch}`,
    userDataPath: app.getPath('userData')
  }))
  ipcMain.handle('app:openExternal', (_e, url: string) => openExternalSafe(String(url)))
  ipcMain.handle('app:minimize', (e) => {
    senderWindow(e)?.minimize()
  })
  ipcMain.handle('app:toggleMaximize', (e) => {
    const win = senderWindow(e)
    if (!win) return false
    if (win.isFullScreen()) {
      win.setFullScreen(false)
      return win.isMaximized()
    }
    if (win.isMaximized()) win.unmaximize()
    else win.maximize()
    return win.isMaximized()
  })
  ipcMain.handle('app:close', (e) => {
    senderWindow(e)?.close()
  })
  ipcMain.handle('app:isMaximized', (e) => senderWindow(e)?.isMaximized() ?? false)
  ipcMain.handle('app:setFullScreen', (e, on: boolean) => {
    senderWindow(e)?.setFullScreen(!!on)
  })
  ipcMain.handle('app:newWindow', (_e, route: string) => {
    createAppWindow({ route: String(route || '/') })
  })
  ipcMain.handle('app:saveScreenshot', (e, dataUrl: string, name: string) => saveScreenshot(senderWindow(e), dataUrl, name))
  ipcMain.handle('app:clearCache', () => clearCache())
  ipcMain.handle('app:setProxy', async (_e, enabled: boolean, url: string) => {
    await applyProxy(!!enabled, String(url ?? '')) // throws on invalid URL → shown by the UI
    proxyApplying = true
    try {
      setSettings({ proxyEnabled: !!enabled, proxyUrl: String(url ?? '') })
    } finally {
      proxyApplying = false
    }
    await resetInnertube().catch((err: unknown) => console.warn('[app] resetInnertube failed', err))
  })
  ipcMain.handle('app:focusWindow', (e) => showWindow(BrowserWindow.fromWebContents(e.sender)))
  ipcMain.handle('app:setNowPlaying', (e, info) => setNowPlaying(info ?? null, e.sender.id))
  ipcMain.handle('app:relaunch', () => {
    app.relaunch()
    quitApp()
  })
}

/** dev diagnostics: every API channel must have a handler */
function checkHandlers(): void {
  if (app.isPackaged) return
  const handlers = (ipcMain as unknown as { _invokeHandlers?: Map<string, unknown> })._invokeHandlers
  if (!handlers || typeof handlers.has !== 'function') return
  const missing = API_CHANNELS.filter((c) => !handlers.has(c))
  if (missing.length) console.warn('[ipc] channels without handler:', missing.join(', '))
}

// ---------------------------------------------------------------------------
// Settings side effects
// ---------------------------------------------------------------------------

function watchSettings(): void {
  onSettingsChanged((s, prev) => {
    if (!proxyApplying && (s.proxyEnabled !== prev.proxyEnabled || s.proxyUrl !== prev.proxyUrl)) {
      void applyProxySafe(s.proxyEnabled, s.proxyUrl).then(() => resetInnertube().catch(() => undefined))
    } else if (s.region !== prev.region || s.contentLanguage !== prev.contentLanguage) {
      void resetInnertube().catch(() => undefined)
    }
    if (s.theme !== prev.theme || JSON.stringify(s.customTheme) !== JSON.stringify(prev.customTheme)) {
      applyThemeToWindows(s)
    }
    if (s.closeToTray !== prev.closeToTray || s.trayControls !== prev.trayControls) syncTray()
    if (s.language !== prev.language) refreshTrayMenu(getMainWindow, quitApp)
  })
  nativeTheme.on('updated', () => {
    if (getSettings().theme === 'system') applyThemeToWindows(getSettings())
  })
}

function setupPermissions(): void {
  const allowed = new Set([
    'fullscreen',
    'clipboard-sanitized-write',
    'clipboard-read',
    'notifications',
    'pointerLock',
    'keyboardLock',
    'media'
  ])
  const ses = session.defaultSession
  ses.setPermissionRequestHandler((wc, permission, callback) => {
    const win = BrowserWindow.fromWebContents(wc)
    callback(isAppWindow(win) && allowed.has(permission))
  })
  ses.setPermissionCheckHandler((wc, permission) => {
    const win = wc ? BrowserWindow.fromWebContents(wc) : null
    return (!wc || isAppWindow(win)) && allowed.has(permission)
  })
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

function registerAllIpc(): void {
  registerStoreIpc()
  registerUpdater()
  registerTorIpc()
  registerBackupIpc()
  registerLiveChatIpc()
  ipcMain.handle('app:setZoomFactor', (e, f: number) => {
    const v = Number(f)
    if (Number.isFinite(v)) e.sender.setZoomFactor(Math.min(2, Math.max(0.5, v)))
  })
  registerAppIpc()
  registerAdblockIpc()
  registerSponsorBlockIpc()
  registerDeArrowIpc()
  registerRydIpc()
  registerDownloadsIpc()
  registerYoutubeIpc()
  checkHandlers()
}

async function boot(): Promise<void> {
  await app.whenReady()

  registerStreamProtocol()
  registerOfflineProtocol()
  installNetworkHooks(session.defaultSession)
  setupPermissions()

  const settings = getSettings()
  await applyProxySafe(settings.proxyEnabled, settings.proxyUrl)

  initAdblock()
  initDownloads()
  registerAllIpc()
  watchSettings()
  if (!smoke) startAutoBackup()

  if (!smoke && app.isPackaged) {
    try {
      app.setAsDefaultProtocolClient(DEEP_LINK_SCHEME)
    } catch (err) {
      console.warn('[deeplink] could not register protocol', err)
    }
  }

  const link = pendingLink ?? findLink(process.argv.slice(1))
  pendingLink = null
  const route = link ? await resolveLink(link) : null
  createMainWindow(route ?? undefined)
  syncTray()

  app.on('activate', () => {
    if (getAppWindows().length === 0) createMainWindow()
    else showWindow(getMainWindow())
  })
}

if (!smoke && !app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', (_event, argv) => {
    const win = getMainWindow()
    showWindow(win)
    const link = findLink(argv.slice(1))
    if (link) void handleLink(link)
  })

  // macOS deep links
  app.on('open-url', (event, url) => {
    event.preventDefault()
    if (app.isReady()) void handleLink(url)
    else pendingLink = url
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin' || smoke) app.quit()
  })

  app.on('before-quit', () => {
    isQuitting = true
    cancelAllDownloads()
    flushStoresSync()
    flushAdblockState()
    flushDownloads()
  })

  boot().catch((err) => {
    console.error('[main] startup failed:', err)
    dialog.showErrorBox('TekilaTube', `Startup failed:\n${err instanceof Error ? err.stack || err.message : String(err)}`)
    app.exit(1)
  })
}
