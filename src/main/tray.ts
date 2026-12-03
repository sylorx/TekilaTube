// ============================================================================
// TekilaTube — system tray (closeToTray and/or trayControls).
// Shows now-playing info reported by the player and sends 'player:command'
// back to the window that reported it.
// ============================================================================

import { Menu, nativeImage, Tray, webContents, type BrowserWindow } from 'electron'
import type { NowPlaying, PlayerCommand } from '../shared/types'
import { appIcon, mainText } from './window'

let tray: Tray | null = null
let nowPlaying: NowPlaying | null = null
let playerWebContentsId: number | null = null
let lastArgs: { getWindow: () => BrowserWindow | null; quit: () => void } | null = null

function truncate(s: string, n: number): string {
  return s.length > n ? s.slice(0, n - 1) + '…' : s
}

function sendCommand(cmd: PlayerCommand): void {
  if (playerWebContentsId == null) return
  const wc = webContents.fromId(playerWebContentsId)
  if (wc && !wc.isDestroyed()) wc.send('player:command', cmd)
}

/** called from the 'app:setNowPlaying' IPC */
export function setNowPlaying(info: NowPlaying | null, senderId: number): void {
  // ignore "stopped" from a window that isn't the current player owner
  if (!info && playerWebContentsId !== null && senderId !== playerWebContentsId) return
  const changed = JSON.stringify(info) !== JSON.stringify(nowPlaying)
  nowPlaying = info
  playerWebContentsId = info ? senderId : null
  if (changed && lastArgs) refreshTrayMenu(lastArgs.getWindow, lastArgs.quit)
}

function trayImage(): Electron.NativeImage {
  const icon = appIcon()
  if (icon) return icon.resize({ width: process.platform === 'win32' ? 16 : 22, quality: 'best' })
  // 16x16 solid accent square fallback (raw BGRA bitmap)
  const size = 16
  const buf = Buffer.alloc(size * size * 4)
  for (let i = 0; i < size * size; i++) {
    buf[i * 4] = 0x45 // B
    buf[i * 4 + 1] = 0x4e // G
    buf[i * 4 + 2] = 0xff // R
    buf[i * 4 + 3] = 0xff // A
  }
  return nativeImage.createFromBitmap(buf, { width: size, height: size })
}

export function showWindow(win: BrowserWindow | null): void {
  if (!win || win.isDestroyed()) return
  if (win.isMinimized()) win.restore()
  if (!win.isVisible()) win.show()
  win.focus()
}

export function createTray(getWindow: () => BrowserWindow | null, quit: () => void): void {
  if (tray && !tray.isDestroyed()) {
    refreshTrayMenu(getWindow, quit)
    return
  }
  tray = new Tray(trayImage())
  tray.setToolTip('TekilaTube')
  tray.on('click', () => {
    const win = getWindow()
    if (win && win.isVisible() && win.isFocused()) win.hide()
    else showWindow(win)
  })
  tray.on('double-click', () => showWindow(getWindow()))
  refreshTrayMenu(getWindow, quit)
}

/** rebuild the menu (e.g. after a language change) */
export function refreshTrayMenu(getWindow: () => BrowserWindow | null, quit: () => void): void {
  lastArgs = { getWindow, quit }
  if (!tray || tray.isDestroyed()) return
  const np = nowPlaying
  tray.setToolTip(np ? truncate(`${np.title} — ${np.channel}`, 120) : 'TekilaTube')
  const items: Electron.MenuItemConstructorOptions[] = np
    ? [
        { label: truncate(np.title, 60), enabled: false },
        { label: truncate(np.channel, 60), enabled: false },
        { type: 'separator' },
        { label: np.playing ? mainText('pause') : mainText('play'), click: () => sendCommand('toggle') },
        { label: mainText('next'), enabled: np.hasNext, click: () => sendCommand('next') },
        { label: mainText('previous'), click: () => sendCommand('prev') }
      ]
    : [{ label: mainText('nothing'), enabled: false }]
  tray.setContextMenu(
    Menu.buildFromTemplate([
      ...items,
      { type: 'separator' },
      { label: mainText('show'), click: () => showWindow(getWindow()) },
      { type: 'separator' },
      { label: mainText('quit'), click: quit }
    ])
  )
}

export function destroyTray(): void {
  if (tray && !tray.isDestroyed()) tray.destroy()
  tray = null
}

export function hasTray(): boolean {
  return !!tray && !tray.isDestroyed()
}
