// ============================================================================
// Automatic backups: periodically snapshots settings.json + library.json into
// userData/backups/tekilatube-backup-<stamp>.json and keeps the newest N.
// ============================================================================

import { ipcMain, shell } from 'electron'
import { promises as fsp, existsSync, mkdirSync } from 'fs'
import { join } from 'path'
import type { BackupInfo } from '../shared/types'
import { atomicWrite, broadcast, getLibrary, getSettings, setLibrary, setSettings, userDataPath } from './store'

const PREFIX = 'tekilatube-backup-'
const DAY_MS = 24 * 3600 * 1000
let timer: ReturnType<typeof setInterval> | undefined

function dir(): string {
  const d = userDataPath('backups')
  if (!existsSync(d)) mkdirSync(d, { recursive: true })
  return d
}

function stamp(d = new Date()): string {
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
}

export async function listBackups(): Promise<BackupInfo[]> {
  const d = dir()
  const names = (await fsp.readdir(d)).filter((n) => n.startsWith(PREFIX) && n.endsWith('.json'))
  const out: BackupInfo[] = []
  for (const name of names) {
    try {
      const st = await fsp.stat(join(d, name))
      out.push({ name, size: st.size, createdAt: st.mtimeMs })
    } catch {
      /* vanished */
    }
  }
  return out.sort((a, b) => b.createdAt - a.createdAt)
}

async function prune(keep: number): Promise<void> {
  const list = await listBackups()
  for (const b of list.slice(Math.max(1, keep))) await fsp.unlink(join(dir(), b.name)).catch(() => undefined)
}

export async function backupNow(): Promise<BackupInfo> {
  const library = getLibrary()
  const { parentalPinHash: _pin, ...settings } = getSettings()
  const payload = { app: 'TekilaTube', kind: 'backup', version: 1, createdAt: Date.now(), settings, library }
  const name = `${PREFIX}${stamp()}.json`
  const file = join(dir(), name)
  await atomicWrite(file, JSON.stringify(payload))
  await prune(getSettings().autoBackupKeep || 10)
  const st = await fsp.stat(file)
  return { name, size: st.size, createdAt: st.mtimeMs }
}

export async function restoreBackup(name: string): Promise<void> {
  if (!/^[\w.-]+$/.test(name) || !name.startsWith(PREFIX)) throw new Error('Invalid backup name')
  const raw = JSON.parse(await fsp.readFile(join(dir(), name), 'utf8')) as { settings?: Record<string, unknown>; library?: unknown }
  // safety net: snapshot the current state before overwriting it
  await backupNow().catch(() => undefined)
  if (raw.library && typeof raw.library === 'object') {
    setLibrary(raw.library as never)
    broadcast('library:changed', raw.library)
  }
  if (raw.settings && typeof raw.settings === 'object') {
    const { parentalPinHash: _p, parentalEnabled: _e, ...rest } = raw.settings
    setSettings(rest as never)
  }
}

async function maybeBackup(): Promise<void> {
  if (!getSettings().autoBackup) return
  const latest = (await listBackups())[0]
  if (latest && Date.now() - latest.createdAt < DAY_MS) return
  if (!getLibrary()) return
  await backupNow()
}

export function startAutoBackup(): void {
  setTimeout(() => void maybeBackup().catch(() => undefined), 60_000)
  if (timer) clearInterval(timer)
  timer = setInterval(() => void maybeBackup().catch(() => undefined), 3 * 3600 * 1000)
}

export function registerBackupIpc(): void {
  ipcMain.handle('app:listBackups', () => listBackups())
  ipcMain.handle('app:backupNow', () => backupNow())
  ipcMain.handle('app:restoreBackup', (_e, name: string) => restoreBackup(String(name)))
  ipcMain.handle('app:openBackups', () => shell.openPath(dir()).then(() => undefined))
}
