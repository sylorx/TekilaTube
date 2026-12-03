import { useEffect, type ReactNode } from 'react'
import { api } from '../lib/api'
import { runPool } from '../lib/importExport'
import { getSettings, useSettings } from '../store/settings'
import { useLibrary, WATCH_LATER_ID } from '../store/library'

// ============================================================================
// Background auto-download: new uploads of selected channels and everything in
// "Watch later". The first pass per channel only records what already exists.
// A Web Lock keeps it to one window.
// ============================================================================

interface SeenCache {
  init: string[] // channel ids already initialised
  ids: string[]
}

const MAX_SEEN = 4000
const MAX_AGE_MS = 3 * 24 * 3600 * 1000
const PER_ROUND = 6
const seenKey = (profileId: string): string => `autodl.seen.${profileId}`

async function round(): Promise<void> {
  const settings = getSettings()
  const channels = Object.keys(settings.autoDownloadChannels ?? {})
  if (channels.length === 0 && !settings.autoDownloadWatchLater) return
  const profile = useLibrary.getState().activeProfile()
  const existing = await api.downloads.list().catch(() => [])
  const have = new Set(existing.filter((d) => (d.kind === 'video' || d.kind === 'audio') && d.status !== 'cancelled' && d.status !== 'error').map((d) => d.videoId))
  const queue: Array<{ id: string; title: string }> = []

  if (settings.autoDownloadWatchLater) {
    const wl = useLibrary.getState().data.playlists.find((p) => p.id === WATCH_LATER_ID)
    for (const v of wl?.videos ?? []) if (!have.has(v.id)) queue.push({ id: v.id, title: v.title })
  }

  if (channels.length > 0) {
    const raw = (await api.store.cacheGet(seenKey(profile.id)).catch(() => null)) as SeenCache | null
    const init = new Set(raw?.init ?? [])
    const seen = new Set(raw?.ids ?? [])
    const now = Date.now()
    await runPool(channels, 3, async (cid) => {
      try {
        const vids = (await api.yt.channelLatest(cid, settings.subscriptionsUseRss)) ?? []
        for (const v of vids.slice(0, 10)) {
          if (!v?.id) continue
          const fresh = init.has(cid) && !seen.has(v.id) && !v.isUpcoming && !v.isLive && (!v.published || now - v.published < MAX_AGE_MS)
          if (fresh && !have.has(v.id)) queue.push({ id: v.id, title: v.title })
          seen.add(v.id)
        }
        init.add(cid)
      } catch {
        /* skip channel this round */
      }
    })
    await api.store.cacheSet(seenKey(profile.id), { init: [...init], ids: [...seen].slice(-MAX_SEEN) } satisfies SeenCache).catch(() => undefined)
  }

  const unique = [...new Map(queue.map((q) => [q.id, q])).values()].slice(0, PER_ROUND)
  for (const q of unique) {
    await api.downloads
      .start({ videoId: q.id, title: q.title || q.id, kind: 'video', maxHeight: settings.autoDownloadMaxHeight || 720 })
      .catch(() => undefined)
  }
}

export default function AutoDownloader(): ReactNode {
  const s = useSettings()
  const active = s.autoDownloadWatchLater || Object.keys(s.autoDownloadChannels ?? {}).length > 0

  useEffect(() => {
    if (!active || !('locks' in navigator)) return
    const abort = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    void navigator.locks
      .request('tekilatube-auto-downloader', { signal: abort.signal }, async () => {
        await new Promise<void>((resolve) => {
          const loop = async (): Promise<void> => {
            if (abort.signal.aborted) return resolve()
            await round().catch(() => undefined)
            if (abort.signal.aborted) return resolve()
            timer = setTimeout(() => void loop(), Math.max(15, getSettings().notifyCheckMinutes || 30) * 60_000)
          }
          timer = setTimeout(() => void loop(), 30_000)
          abort.signal.addEventListener('abort', () => resolve(), { once: true })
        })
      })
      .catch(() => undefined)
    return () => {
      abort.abort()
      if (timer) clearTimeout(timer)
    }
  }, [active])

  return null
}
