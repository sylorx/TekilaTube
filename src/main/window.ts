// ============================================================================
// TekilaTube — window management: app windows (remembered bounds, custom title bar,
// shortcuts, context menus, link handling) and the in-app browser window
// (persist:browser partition with full uBO-style filtering).
// ============================================================================

import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  Menu,
  nativeImage,
  nativeTheme,
  net,
  screen,
  session,
  shell,
  type MenuItemConstructorOptions,
  type WebContents
} from 'electron'
import { existsSync, promises as fsp } from 'fs'
import { join } from 'path'
import type { Settings } from '../shared/settings'
import { getSettings, readJsonSync, atomicWriteSync, userDataPath } from './store'
import { stripTrackingParams } from './network'
import { bindBrowserSession } from './adblock'

// ---------------------------------------------------------------------------
// Main-process strings (tr / en)
// ---------------------------------------------------------------------------

const STRINGS = {
  tr: {
    cut: 'Kes',
    copy: 'Kopyala',
    paste: 'Yapıştır',
    pastePlain: 'Düz metin olarak yapıştır',
    selectAll: 'Tümünü seç',
    undo: 'Geri al',
    redo: 'Yinele',
    copyImage: 'Görüntüyü kopyala',
    saveImage: 'Görüntüyü farklı kaydet…',
    copyImageAddress: 'Görüntü adresini kopyala',
    copyLink: 'Bağlantı adresini kopyala',
    openLinkExternal: 'Bağlantıyı tarayıcıda aç',
    back: 'Geri',
    forward: 'İleri',
    reload: 'Yenile',
    openInBrowser: 'Varsayılan tarayıcıda aç',
    inspect: 'Öğeyi incele',
    show: 'TekilaTube’u göster',
    quit: 'Çıkış',
    exitTitle: 'TekilaTube’tan çıkılsın mı?',
    exitMessage: 'Uygulamayı kapatmak istediğinize emin misiniz?',
    exitConfirm: 'Çık',
    cancel: 'İptal',
    images: 'Görüntüler',
    saveFailed: 'Görüntü kaydedilemedi',
    play: 'Oynat',
    pause: 'Duraklat',
    next: 'Sonraki video',
    previous: 'Önceki video',
    nothing: 'Şu anda oynatılan yok'
  },
  en: {
    cut: 'Cut',
    copy: 'Copy',
    paste: 'Paste',
    pastePlain: 'Paste as plain text',
    selectAll: 'Select all',
    undo: 'Undo',
    redo: 'Redo',
    copyImage: 'Copy image',
    saveImage: 'Save image as…',
    copyImageAddress: 'Copy image address',
    copyLink: 'Copy link address',
    openLinkExternal: 'Open link in browser',
    back: 'Back',
    forward: 'Forward',
    reload: 'Reload',
    openInBrowser: 'Open in default browser',
    inspect: 'Inspect element',
    show: 'Show TekilaTube',
    quit: 'Quit',
    exitTitle: 'Quit TekilaTube?',
    exitMessage: 'Are you sure you want to close the app?',
    exitConfirm: 'Quit',
    cancel: 'Cancel',
    images: 'Images',
    saveFailed: 'Could not save image',
    play: 'Play',
    pause: 'Pause',
    next: 'Next video',
    previous: 'Previous video',
    nothing: 'Nothing playing'
  }
} as const

export type StringKey = keyof (typeof STRINGS)['en']

export function mainText(key: StringKey): string {
  const lang = getSettings().language === 'en' ? 'en' : 'tr'
  return STRINGS[lang][key]
}

// ---------------------------------------------------------------------------
// Paths / theme helpers
// ---------------------------------------------------------------------------

const isDev = !app.isPackaged && !!process.env.ELECTRON_RENDERER_URL

export function iconPath(): string | undefined {
  const candidates = [
    join(app.getAppPath(), 'resources', 'icon.png'),
    join(process.resourcesPath ?? '', 'resources', 'icon.png'),
    join(__dirname, '../../resources/icon.png')
  ]
  return candidates.find((p) => p && existsSync(p))
}

export function appIcon(): Electron.NativeImage | undefined {
  const p = iconPath()
  if (!p) return undefined
  const img = nativeImage.createFromPath(p)
  return img.isEmpty() ? undefined : img
}

function preloadPath(): string {
  const js = join(__dirname, '../preload/index.js')
  if (existsSync(js)) return js
  const mjs = join(__dirname, '../preload/index.mjs')
  if (existsSync(mjs)) return mjs
  const cjs = join(__dirname, '../preload/index.cjs')
  if (existsSync(cjs)) return cjs
  return js
}

const THEME_BG: Record<string, string> = {
  dark: '#0f0f12',
  light: '#f6f6f8',
  black: '#000000',
  dracula: '#282a36',
  nord: '#2e3440',
  solarized: '#002b36',
  catppuccin: '#1e1e2e'
}

export function themeBackground(s: Settings = getSettings()): string {
  if (s.theme === 'custom') return s.customTheme?.background || THEME_BG.dark
  if (s.theme === 'system') return nativeTheme.shouldUseDarkColors ? THEME_BG.dark : THEME_BG.light
  return THEME_BG[s.theme] ?? THEME_BG.dark
}

// ---------------------------------------------------------------------------
// Window state (bounds / maximized) — main window only
// ---------------------------------------------------------------------------

interface WindowState {
  x?: number
  y?: number
  width: number
  height: number
  maximized: boolean
}

const MIN_W = 940
const MIN_H = 600
const stateFile = (): string => userDataPath('window-state.json')

function loadWindowState(): WindowState {
  const def: WindowState = { width: 1360, height: 860, maximized: false }
  const saved = readJsonSync<Partial<WindowState>>(stateFile(), {})
  const st: WindowState = {
    ...def,
    ...saved,
    width: Math.max(MIN_W, Number(saved.width) || def.width),
    height: Math.max(MIN_H, Number(saved.height) || def.height),
    maximized: !!saved.maximized
  }
  // make sure the window is visible on one of the current displays
  if (typeof st.x === 'number' && typeof st.y === 'number') {
    const visible = screen.getAllDisplays().some((d) => {
      const a = d.workArea
      return st.x! + 100 < a.x + a.width && st.x! + st.width - 100 > a.x && st.y! >= a.y - 20 && st.y! + 60 < a.y + a.height
    })
    if (!visible) {
      delete st.x
      delete st.y
    }
  } else {
    delete st.x
    delete st.y
  }
  return st
}

function trackWindowState(win: BrowserWindow): void {
  let timer: NodeJS.Timeout | null = null
  let last: WindowState | null = null
  const capture = (): void => {
    if (win.isDestroyed()) return
    const maximized = win.isMaximized()
    if (win.isMinimized() || win.isFullScreen()) {
      if (last) last.maximized = maximized
      return
    }
    const b = win.getNormalBounds()
    last = { x: b.x, y: b.y, width: b.width, height: b.height, maximized }
  }
  const save = (): void => {
    capture()
    if (!last) return
    try {
      atomicWriteSync(stateFile(), JSON.stringify(last))
    } catch (err) {
      console.error('[window] state save failed', err)
    }
  }
  const schedule = (): void => {
    capture()
    if (timer) clearTimeout(timer)
    timer = setTimeout(save, 800)
  }
  win.on('resize', schedule)
  win.on('move', schedule)
  win.on('maximize', schedule)
  win.on('unmaximize', schedule)
  win.on('close', () => {
    if (timer) clearTimeout(timer)
    save()
  })
}

// ---------------------------------------------------------------------------
// App URL helpers
// ---------------------------------------------------------------------------

function rendererIndexPath(): string {
  return join(__dirname, '../renderer/index.html')
}

/** If `url` points to the app itself, return its hash route ("/watch/x"), else null. */
export function appRouteFromUrl(url: string): string | null {
  try {
    const dev = process.env.ELECTRON_RENDERER_URL
    const u = new URL(url)
    const isApp =
      (dev && u.origin === new URL(dev).origin) ||
      (u.protocol === 'file:' && decodeURIComponent(u.pathname).replace(/\\/g, '/').endsWith('/renderer/index.html'))
    if (!isApp) return null
    const hash = u.hash.replace(/^#/, '')
    return hash.startsWith('/') ? hash : '/'
  } catch {
    return null
  }
}

function normalizeRoute(route?: string): string | undefined {
  if (!route) return undefined
  let r = String(route).trim()
  if (r.startsWith('#')) r = r.slice(1)
  if (!r.startsWith('/')) r = '/' + r
  return r
}

export function loadRoute(win: BrowserWindow, route?: string): Promise<void> {
  const r = normalizeRoute(route)
  const dev = process.env.ELECTRON_RENDERER_URL
  if (dev) return win.loadURL(r ? `${dev.replace(/\/$/, '')}/#${r}` : dev)
  return win.loadFile(rendererIndexPath(), r ? { hash: r } : undefined)
}

// ---------------------------------------------------------------------------
// Link handling
// ---------------------------------------------------------------------------

export function isSafeExternalUrl(url: string): boolean {
  try {
    const u = new URL(url)
    return ['http:', 'https:', 'mailto:'].includes(u.protocol)
  } catch {
    return false
  }
}

export async function openExternalSafe(url: string): Promise<void> {
  if (!isSafeExternalUrl(url)) throw new Error('Blocked unsafe URL')
  const target = getSettings().removeTrackingParams ? stripTrackingParams(url) : url
  await shell.openExternal(target)
}

/** Route an http(s) link according to settings.openLinksExternally. */
export function openWebLink(url: string, parent?: BrowserWindow | null): void {
  if (!/^https?:/i.test(url)) {
    if (url.startsWith('mailto:')) void openExternalSafe(url).catch(() => undefined)
    return
  }
  if (getSettings().openLinksExternally) void openExternalSafe(url).catch((err) => console.error(err))
  else createBrowserWindow(url, parent ?? undefined)
}

// ---------------------------------------------------------------------------
// Context menus
// ---------------------------------------------------------------------------

async function saveImageFrom(win: BrowserWindow | null, srcUrl: string): Promise<void> {
  try {
    let buf: Buffer
    let ext = 'png'
    if (srcUrl.startsWith('data:')) {
      const m = /^data:image\/(\w+);base64,(.*)$/s.exec(srcUrl)
      if (!m) throw new Error('Unsupported image data')
      ext = m[1] === 'jpeg' ? 'jpg' : m[1]
      buf = Buffer.from(m[2], 'base64')
    } else {
      const res = await net.fetch(srcUrl)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const type = res.headers.get('content-type') || ''
      ext = /jpe?g/.test(type) ? 'jpg' : /webp/.test(type) ? 'webp' : /gif/.test(type) ? 'gif' : /png/.test(type) ? 'png' : 'jpg'
      buf = Buffer.from(await res.arrayBuffer())
    }
    let base = 'image'
    try {
      const u = new URL(srcUrl)
      const last = u.pathname.split('/').filter(Boolean)
      // i.ytimg.com/vi/<id>/maxresdefault.jpg → <id>
      base = (u.hostname.endsWith('ytimg.com') && last.length >= 2 ? last[last.length - 2] : last.pop()?.replace(/\.\w+$/, '')) || base
    } catch {
      /* data url */
    }
    const opts: Electron.SaveDialogOptions = {
      defaultPath: join(app.getPath('pictures'), `${base.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')}.${ext}`),
      filters: [{ name: mainText('images'), extensions: [ext] }]
    }
    const res = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts)
    if (res.canceled || !res.filePath) return
    await fsp.writeFile(res.filePath, buf)
  } catch (err) {
    console.error('[window] save image failed', err)
    dialog.showErrorBox(mainText('saveFailed'), err instanceof Error ? err.message : String(err))
  }
}

function attachContextMenu(contents: WebContents, opts: { browser?: boolean } = {}): void {
  contents.on('context-menu', (_event, params) => {
    const win = BrowserWindow.fromWebContents(contents)
    const items: MenuItemConstructorOptions[] = []

    if (opts.browser) {
      items.push(
        { label: mainText('back'), enabled: contents.navigationHistory.canGoBack(), click: () => contents.navigationHistory.goBack() },
        { label: mainText('forward'), enabled: contents.navigationHistory.canGoForward(), click: () => contents.navigationHistory.goForward() },
        { label: mainText('reload'), click: () => contents.reload() },
        { label: mainText('openInBrowser'), click: () => void openExternalSafe(contents.getURL()).catch(() => undefined) },
        { type: 'separator' }
      )
    }

    if (params.isEditable) {
      const f = params.editFlags
      if (params.misspelledWord && params.dictionarySuggestions.length) {
        for (const s of params.dictionarySuggestions.slice(0, 5)) {
          items.push({ label: s, click: () => contents.replaceMisspelling(s) })
        }
        items.push({ type: 'separator' })
      }
      items.push(
        { label: mainText('undo'), role: 'undo', enabled: f.canUndo },
        { label: mainText('redo'), role: 'redo', enabled: f.canRedo },
        { type: 'separator' },
        { label: mainText('cut'), role: 'cut', enabled: f.canCut },
        { label: mainText('copy'), role: 'copy', enabled: f.canCopy },
        { label: mainText('paste'), role: 'paste', enabled: f.canPaste },
        { label: mainText('pastePlain'), role: 'pasteAndMatchStyle', enabled: f.canPaste },
        { type: 'separator' },
        { label: mainText('selectAll'), role: 'selectAll', enabled: f.canSelectAll }
      )
    } else {
      if (params.mediaType === 'image' && params.srcURL) {
        items.push(
          { label: mainText('copyImage'), click: () => contents.copyImageAt(params.x, params.y) },
          { label: mainText('saveImage'), click: () => void saveImageFrom(win, params.srcURL) },
          ...(params.srcURL.startsWith('data:')
            ? []
            : [{ label: mainText('copyImageAddress'), click: () => clipboard.writeText(params.srcURL) }])
        )
      }
      if (params.linkURL && /^https?:/i.test(params.linkURL) && !appRouteFromUrl(params.linkURL)) {
        if (items.length) items.push({ type: 'separator' })
        items.push(
          { label: mainText('copyLink'), click: () => clipboard.writeText(stripTrackingParams(params.linkURL)) },
          { label: mainText('openLinkExternal'), click: () => void openExternalSafe(params.linkURL).catch(() => undefined) }
        )
      }
      if (params.selectionText && params.selectionText.trim()) {
        if (items.length) items.push({ type: 'separator' })
        items.push({ label: mainText('copy'), role: 'copy' })
      }
    }

    if (isDev || opts.browser) {
      if (items.length) items.push({ type: 'separator' })
      items.push({ label: mainText('inspect'), click: () => contents.inspectElement(params.x, params.y) })
    }

    // trim leading/trailing separators
    while (items.length && items[0].type === 'separator') items.shift()
    while (items.length && items[items.length - 1].type === 'separator') items.pop()
    if (!items.length) return
    Menu.buildFromTemplate(items).popup({ window: win ?? undefined })
  })
}

// ---------------------------------------------------------------------------
// Keyboard shortcuts (menu is removed)
// ---------------------------------------------------------------------------

function attachShortcuts(win: BrowserWindow, opts: { browser?: boolean } = {}): void {
  const contents = win.webContents
  contents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return
    const ctrl = input.control || input.meta
    const key = input.key
    const lower = key.toLowerCase()

    if (key === 'F12' || (ctrl && input.shift && lower === 'i')) {
      contents.toggleDevTools()
      event.preventDefault()
      return
    }
    if ((ctrl && lower === 'r' && !input.shift) || key === 'F5') {
      if (isDev || opts.browser) {
        contents.reload()
        event.preventDefault()
      }
      return
    }
    if (ctrl && input.shift && lower === 'r' && (isDev || opts.browser)) {
      contents.reloadIgnoringCache()
      event.preventDefault()
      return
    }
    if (ctrl && (key === '=' || key === '+' || input.code === 'NumpadAdd')) {
      contents.setZoomLevel(Math.min(contents.getZoomLevel() + 0.5, 5))
      event.preventDefault()
      return
    }
    if (ctrl && (key === '-' || input.code === 'NumpadSubtract')) {
      contents.setZoomLevel(Math.max(contents.getZoomLevel() - 0.5, -4))
      event.preventDefault()
      return
    }
    if (ctrl && (key === '0' || input.code === 'Numpad0')) {
      contents.setZoomLevel(0)
      event.preventDefault()
      return
    }
    if (key === 'F11' && !opts.browser) {
      win.setFullScreen(!win.isFullScreen())
      event.preventDefault()
      return
    }
    if (opts.browser) {
      if (input.alt && key === 'ArrowLeft' && contents.navigationHistory.canGoBack()) {
        contents.navigationHistory.goBack()
        event.preventDefault()
      } else if (input.alt && key === 'ArrowRight' && contents.navigationHistory.canGoForward()) {
        contents.navigationHistory.goForward()
        event.preventDefault()
      } else if (ctrl && lower === 'w') {
        win.close()
        event.preventDefault()
      }
    }
  })
}

// ---------------------------------------------------------------------------
// App windows
// ---------------------------------------------------------------------------

export interface AppWindowOptions {
  route?: string
  /** the first window: remembers bounds */
  main?: boolean
  /** smoke-test mode: fixed size, always shown */
  smoke?: boolean
  /** called when ready-to-show fires (before show) */
  onReady?: (win: BrowserWindow) => void
}

const appWindows = new Set<BrowserWindow>()

export function getAppWindows(): BrowserWindow[] {
  return [...appWindows].filter((w) => !w.isDestroyed())
}

export function isAppWindow(win: BrowserWindow | null | undefined): boolean {
  return !!win && appWindows.has(win)
}

export function createAppWindow(opts: AppWindowOptions = {}): BrowserWindow {
  const settings = getSettings()
  const custom = settings.titleBarStyle === 'custom'
  const state = opts.main && !opts.smoke ? loadWindowState() : null

  let bounds: Partial<Electron.Rectangle> = state
    ? { x: state.x, y: state.y, width: state.width, height: state.height }
    : { width: 1280, height: 820 }
  if (opts.smoke) bounds = { width: 1440, height: 900 }
  if (!opts.main && !opts.smoke) {
    const ref = BrowserWindow.getFocusedWindow() ?? getAppWindows()[0]
    if (ref && !ref.isDestroyed()) {
      const b = ref.getBounds()
      bounds = { x: b.x + 32, y: b.y + 32, width: Math.max(MIN_W, Math.min(b.width, 1280)), height: Math.max(MIN_H, Math.min(b.height, 820)) }
    }
  }

  const win = new BrowserWindow({
    ...bounds,
    minWidth: MIN_W,
    minHeight: MIN_H,
    show: false,
    title: 'TekilaTube',
    backgroundColor: themeBackground(settings),
    frame: !custom,
    icon: appIcon(),
    autoHideMenuBar: true,
    webPreferences: {
      preload: preloadPath(),
      contextIsolation: true,
      sandbox: false,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false,
      backgroundThrottling: false,
      autoplayPolicy: 'no-user-gesture-required'
    }
  })
  appWindows.add(win)
  win.on('closed', () => appWindows.delete(win))
  if (process.platform !== 'darwin') win.removeMenu()

  if (opts.main && !opts.smoke) trackWindowState(win)

  win.once('ready-to-show', () => {
    opts.onReady?.(win)
    if (state?.maximized) win.maximize()
    win.show()
    win.focus()
  })
  // safety net: never stay invisible if ready-to-show doesn't fire (e.g. renderer crash)
  setTimeout(() => {
    if (!win.isDestroyed() && !win.isVisible()) win.show()
  }, 8000)

  const send = (channel: string, payload: unknown): void => {
    if (!win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send(channel, payload)
  }
  win.on('maximize', () => send('window:maximized', true))
  win.on('unmaximize', () => send('window:maximized', false))
  win.on('enter-full-screen', () => send('window:fullscreen', true))
  win.on('leave-full-screen', () => send('window:fullscreen', false))
  win.on('enter-html-full-screen', () => send('window:fullscreen', true))
  win.on('leave-html-full-screen', () => send('window:fullscreen', false))

  const contents = win.webContents
  contents.setWindowOpenHandler(({ url }) => {
    const route = appRouteFromUrl(url)
    if (route) {
      createAppWindow({ route })
    } else {
      openWebLink(url, win)
    }
    return { action: 'deny' }
  })
  // never navigate the app window away from the app
  contents.on('will-navigate', (event, url) => {
    if (appRouteFromUrl(url)) return
    event.preventDefault()
    openWebLink(url, win)
  })
  contents.on('will-redirect', (event, url) => {
    if (appRouteFromUrl(url)) return
    event.preventDefault()
  })
  contents.on('render-process-gone', (_e, details) => {
    console.error('[window] renderer gone:', details.reason)
    if (details.reason !== 'clean-exit' && details.reason !== 'killed' && !win.isDestroyed()) {
      setTimeout(() => !win.isDestroyed() && contents.reload(), 1000)
    }
  })

  attachShortcuts(win)
  attachContextMenu(contents)

  void loadRoute(win, opts.route).catch((err) => console.error('[window] load failed:', err))
  return win
}

// ---------------------------------------------------------------------------
// In-app browser window
// ---------------------------------------------------------------------------

let browserSessionReady = false

function browserSession(): Electron.Session {
  const ses = session.fromPartition('persist:browser')
  if (!browserSessionReady) {
    browserSessionReady = true
    bindBrowserSession(ses)
    ses.setPermissionRequestHandler((_wc, permission, cb) => {
      cb(permission === 'fullscreen' || permission === 'clipboard-sanitized-write')
    })
    ses.setPermissionCheckHandler((_wc, permission) => permission === 'fullscreen' || permission === 'clipboard-sanitized-write')
    // strip Electron/app tokens from the UA
    ses.setUserAgent(ses.getUserAgent().replace(/\s(Electron|tubes|TekilaTube)\/\S+/g, ''))
  }
  return ses
}

export function createBrowserWindow(url: string, parent?: BrowserWindow): BrowserWindow {
  const s = getSettings()
  const target = s.removeTrackingParams ? stripTrackingParams(url) : url
  let bounds: Partial<Electron.Rectangle> = { width: 1180, height: 820 }
  if (parent && !parent.isDestroyed()) {
    const b = parent.getBounds()
    bounds = { x: b.x + 40, y: b.y + 40, width: Math.min(b.width, 1180), height: Math.min(b.height, 820) }
  }
  const win = new BrowserWindow({
    ...bounds,
    minWidth: 480,
    minHeight: 360,
    show: false,
    title: target,
    backgroundColor: themeBackground(s),
    icon: appIcon(),
    autoHideMenuBar: true,
    webPreferences: {
      session: browserSession(),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false
    }
  })
  win.removeMenu()
  win.once('ready-to-show', () => win.show())
  setTimeout(() => !win.isDestroyed() && !win.isVisible() && win.show(), 5000)

  const contents = win.webContents
  contents.setWindowOpenHandler(({ url: next }) => {
    if (/^https?:/i.test(next)) createBrowserWindow(next, win)
    return { action: 'deny' }
  })
  contents.on('will-navigate', (event, next) => {
    if (!/^https?:/i.test(next)) {
      event.preventDefault()
      return
    }
    if (getSettings().removeTrackingParams) {
      const cleaned = stripTrackingParams(next)
      if (cleaned !== next) {
        event.preventDefault()
        void contents.loadURL(cleaned)
      }
    }
  })
  contents.on('page-title-updated', (_e, title) => win.setTitle(title ? `${title} — TekilaTube` : 'TekilaTube'))
  attachShortcuts(win, { browser: true })
  attachContextMenu(contents, { browser: true })
  void contents.loadURL(target).catch((err) => console.error('[browser] load failed:', err))
  return win
}

// ---------------------------------------------------------------------------
// Settings → windows
// ---------------------------------------------------------------------------

export function applyThemeToWindows(s: Settings): void {
  const bg = themeBackground(s)
  for (const w of getAppWindows()) w.setBackgroundColor(bg)
}

export function confirmExit(win: BrowserWindow): boolean {
  const choice = dialog.showMessageBoxSync(win, {
    type: 'question',
    buttons: [mainText('exitConfirm'), mainText('cancel')],
    defaultId: 0,
    cancelId: 1,
    title: mainText('exitTitle'),
    message: mainText('exitTitle'),
    detail: mainText('exitMessage')
  })
  return choice === 0
}
