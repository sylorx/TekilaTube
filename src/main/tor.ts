// ============================================================================
// TekilaTube — one-click Tor helpers: find a local Tor SOCKS port and verify
// through the Tor Project's check API that traffic actually exits via Tor.
// ============================================================================

import { ipcMain, session } from 'electron'
import { Socket } from 'node:net'
import type { TorStatus } from '../shared/types'

const TOR_PORTS = [9050, 9150]

function probe(port: number, timeoutMs = 1200): Promise<boolean> {
  return new Promise((resolve) => {
    const sock = new Socket()
    const done = (ok: boolean): void => {
      sock.destroy()
      resolve(ok)
    }
    sock.setTimeout(timeoutMs)
    sock.once('connect', () => done(true))
    sock.once('timeout', () => done(false))
    sock.once('error', () => done(false))
    sock.connect(port, '127.0.0.1')
  })
}

export async function torPorts(): Promise<number[]> {
  const res = await Promise.all(TOR_PORTS.map(async (p) => ((await probe(p)) ? p : 0)))
  return res.filter(Boolean)
}

export async function torCheck(): Promise<TorStatus> {
  try {
    const ses = session.fromPartition('persist:yt-api')
    const res = await ses.fetch('https://check.torproject.org/api/ip', { cache: 'no-store' })
    if (!res.ok) return { isTor: false, error: `HTTP ${res.status}` }
    const json = (await res.json()) as { IsTor?: boolean; IP?: string }
    return { isTor: !!json.IsTor, ip: json.IP }
  } catch (err) {
    return { isTor: false, error: err instanceof Error ? err.message : String(err) }
  }
}

export function registerTorIpc(): void {
  ipcMain.handle('app:torPorts', () => torPorts())
  ipcMain.handle('app:torCheck', () => torCheck())
}
