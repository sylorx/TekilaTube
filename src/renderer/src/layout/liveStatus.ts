import { useEffect } from 'react'
import { create } from 'zustand'
import type { AdblockStats, DownloadItem } from '@shared/types'
import { api } from '../lib/api'
import { toast } from '../store/ui'
import { translate } from '../i18n'
import { getSettings } from '../store/settings'

// ============================================================================
// Live shell status fed by main-process events: downloads and ad-block counter.
// Each store binds its IPC listeners once, the first time a component uses it.
// ============================================================================

interface DownloadsState {
  items: Record<string, DownloadItem>
  ready: boolean
  /** id of the most recently finished download, with its final status */
  lastFinished?: { id: string; status: 'done' | 'error'; at: number }
}

const useDownloadsStore = create<DownloadsState>(() => ({ items: {}, ready: false }))
let downloadsBound = false

function bindDownloads(): void {
  if (downloadsBound) return
  downloadsBound = true
  api.downloads
    .list()
    .then((list) => {
      const items: Record<string, DownloadItem> = {}
      for (const d of list) items[d.id] = d
      useDownloadsStore.setState((s) => ({ items: { ...items, ...s.items }, ready: true }))
    })
    .catch(() => useDownloadsStore.setState({ ready: true }))
  api.on('downloads:update', (d) => {
    useDownloadsStore.setState((s) => {
      const prev = s.items[d.id]
      const items = { ...s.items, [d.id]: d }
      const wasActive = !prev || prev.status === 'queued' || prev.status === 'downloading'
      const finished = wasActive && (d.status === 'done' || d.status === 'error')
      if (finished && d.status === 'done' && d.wantedHeight && d.gotHeight) {
        const lang = getSettings().language
        queueMicrotask(() =>
          toast(translate(lang, 'x.dl.downgraded', { title: d.title, want: `${d.wantedHeight}p`, got: `${d.gotHeight}p` }), {
            type: 'warning',
            duration: 8000
          })
        )
      }
      return {
        items,
        lastFinished: finished ? { id: d.id, status: d.status as 'done' | 'error', at: Date.now() } : s.lastFinished
      }
    })
  })
}

export interface DownloadsSummary {
  active: number
  /** 0..1 averaged over active downloads */
  progress: number
  lastFinished?: DownloadsState['lastFinished']
}

const isActive = (d: DownloadItem): boolean => d.status === 'queued' || d.status === 'downloading'

export function useDownloadsSummary(): DownloadsSummary {
  useEffect(bindDownloads, [])
  const active = useDownloadsStore((s) => Object.values(s.items).filter(isActive).length)
  const progress = useDownloadsStore((s) => {
    const list = Object.values(s.items).filter(isActive)
    if (!list.length) return 0
    return list.reduce((sum, d) => sum + (Number.isFinite(d.progress) ? d.progress : 0), 0) / list.length
  })
  const lastFinished = useDownloadsStore((s) => s.lastFinished)
  return { active, progress, lastFinished }
}

// ---------------------------------------------------------------------------

interface AdblockState {
  enabled: boolean
  total: number
  session: number
  ready: boolean
  refresh(): void
}

const useAdblockStore = create<AdblockState>((set) => ({
  enabled: true,
  total: 0,
  session: 0,
  ready: false,
  refresh() {
    api.adblock
      .stats()
      .then((st: AdblockStats) => set({ enabled: st.enabled, total: st.blockedTotal, session: st.blockedSession, ready: true }))
      .catch(() => set({ ready: true }))
  }
}))
let adblockBound = false

function bindAdblock(): void {
  if (adblockBound) return
  adblockBound = true
  useAdblockStore.getState().refresh()
  api.on('adblock:blocked', (p) => {
    useAdblockStore.setState((s) => ({
      total: typeof p.total === 'number' && Number.isFinite(p.total) ? p.total : s.total + 1,
      session: s.session + 1
    }))
  })
}

export function useAdblockStatus(): Pick<AdblockState, 'enabled' | 'total' | 'session' | 'ready' | 'refresh'> {
  useEffect(bindAdblock, [])
  const enabled = useAdblockStore((s) => s.enabled)
  const total = useAdblockStore((s) => s.total)
  const session = useAdblockStore((s) => s.session)
  const ready = useAdblockStore((s) => s.ready)
  const refresh = useAdblockStore((s) => s.refresh)
  return { enabled, total, session, ready, refresh }
}
