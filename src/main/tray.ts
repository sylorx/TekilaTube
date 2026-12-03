// ============================================================================
// TekilaTube — system tray (used when settings.closeToTray is on).
// ============================================================================

import { Menu, nativeImage, Tray, type BrowserWindow } from 'electron'
import { appIcon, mainText } from './window'

let tray: Tray | null = null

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
  if (!tray || tray.isDestroyed()) return
  tray.setContextMenu(
    Menu.buildFromTemplate([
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
