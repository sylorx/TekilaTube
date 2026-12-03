// ============================================================================
// TekilaTube — update checker (GitHub Releases).
// Checks `https://api.github.com/repos/<settings.updateRepo>/releases/latest`,
// compares with app.getVersion() and tells the renderer when a newer build exists.
// Installing stays a user action (the release page / setup asset opens in the browser):
// the builds are unsigned, so silent auto-install would trip SmartScreen anyway.
// ============================================================================

import { app, ipcMain, net } from 'electron'
import type { UpdateInfo } from '../shared/types'
import { broadcast, getSettings } from './store'

const REPO_RE = /^[\w.-]+\/[\w.-]+$/

function parseVersion(v: string): number[] {
  return v
    .replace(/^v/i, '')
    .split(/[.+-]/)
    .slice(0, 3)
    .map((p) => parseInt(p, 10) || 0)
}

export function isNewer(remote: string, local: string): boolean {
  const a = parseVersion(remote)
  const b = parseVersion(local)
  for (let i = 0; i < 3; i++) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0)
  }
  return false
}

export async function checkForUpdates(): Promise<UpdateInfo> {
  const repo = getSettings().updateRepo.trim()
  const current = app.getVersion()
  if (!REPO_RE.test(repo)) {
    return { current, available: false, error: 'Güncelleme deposu ayarlanmamış (Ayarlar → Gelişmiş).' }
  }
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 12_000)
  try {
    const res = await net.fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'TekilaTube-Updater' },
      signal: ctrl.signal
    })
    if (res.status === 404) return { current, available: false, error: 'Bu depoda yayımlanmış sürüm yok.' }
    if (!res.ok) return { current, available: false, error: `GitHub HTTP ${res.status}` }
    const rel = (await res.json()) as {
      tag_name?: string
      name?: string
      body?: string
      html_url?: string
      published_at?: string
      assets?: Array<{ name: string; browser_download_url: string }>
    }
    const latest = (rel.tag_name ?? '').replace(/^v/i, '')
    const setup = rel.assets?.find((a) => /setup.*\.exe$/i.test(a.name)) ?? rel.assets?.find((a) => /\.exe$/i.test(a.name))
    return {
      current,
      latest,
      available: !!latest && isNewer(latest, current),
      name: rel.name || rel.tag_name,
      notes: (rel.body ?? '').slice(0, 4000),
      url: setup?.browser_download_url ?? rel.html_url,
      pageUrl: rel.html_url,
      publishedAt: rel.published_at ? Date.parse(rel.published_at) : undefined
    }
  } catch (err) {
    return { current, available: false, error: (err as Error).name === 'AbortError' ? 'Zaman aşımı' : (err as Error).message }
  } finally {
    clearTimeout(timer)
  }
}

let timer: ReturnType<typeof setInterval> | undefined

async function backgroundCheck(): Promise<void> {
  const s = getSettings()
  if (!s.checkForUpdates || !REPO_RE.test(s.updateRepo.trim())) return
  const info = await checkForUpdates()
  if (info.available) broadcast('app:updateAvailable', info)
}

export function registerUpdater(): void {
  ipcMain.handle('app:checkUpdates', () => checkForUpdates())
  // first check shortly after start, then every 6 hours
  setTimeout(() => void backgroundCheck(), 15_000)
  if (timer) clearInterval(timer)
  timer = setInterval(() => void backgroundCheck(), 6 * 60 * 60 * 1000)
}
