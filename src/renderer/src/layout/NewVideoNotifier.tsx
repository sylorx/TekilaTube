import { useEffect, useRef, type ReactNode } from 'react'
import type { Subscription, VideoSummary } from '@shared/types'
import { useT } from '../i18n'
import { api } from '../lib/api'
import { runPool } from '../lib/importExport'
import { getSettings, useSetting } from '../store/settings'
import { useLibrary } from '../store/library'

// ============================================================================
// Background check for new uploads of subscribed channels → desktop
// notifications. A Web Lock makes sure only one window runs the loop.
// The first run per profile only records what exists (no notification flood).
// ============================================================================

interface SeenCache {
  init: boolean
  ids: string[]
}

const MAX_SEEN = 6000
const MAX_AGE_MS = 3 * 24 * 3600 * 1000
const FIRST_DELAY_MS = 45_000

const seenKey = (profileId: string): string => `notify.seen.${profileId}`

function targets(subs: Subscription[], onlyBell: boolean): Subscription[] {
  return subs.filter((s) => !s.muted && (onlyBell ? s.notify : true))
}

function open(route: string): void {
  void api.app.focusWindow().catch(() => undefined)
  window.location.hash = `#${route}`
}

export default function NewVideoNotifier(): ReactNode {
  const enabled = useSetting('notifyNewVideos')
  const t = useT()
  const tRef = useRef(t)
  tRef.current = t

  useEffect(() => {
    if (!enabled || !('locks' in navigator)) return
    const abort = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined

    const check = async (): Promise<void> => {
      const lib = useLibrary.getState()
      const profile = lib.activeProfile()
      const settings = getSettings()
      const list = targets(profile.subscriptions, settings.notifyOnlyBell)
      if (list.length === 0) return
      const found: Array<{ v: VideoSummary; sub: Subscription }> = []
      await runPool(
        list,
        4,
        async (sub) => {
          try {
            const vids = await api.yt.channelLatest(sub.id, settings.subscriptionsUseRss)
            for (const v of (vids ?? []).slice(0, 15)) if (v?.id) found.push({ v, sub })
          } catch {
            /* skip channel */
          }
        },
        () => abort.signal.aborted
      )
      if (abort.signal.aborted || found.length === 0) return

      const raw = (await api.store.cacheGet(seenKey(profile.id)).catch(() => null)) as SeenCache | null
      const seen = new Set(raw?.ids ?? [])
      const now = Date.now()
      const fresh = raw?.init
        ? found.filter(({ v }) => !seen.has(v.id) && !v.isUpcoming && (!v.published || now - v.published < MAX_AGE_MS))
        : []
      for (const { v } of found) seen.add(v.id)
      const ids = [...seen].slice(-MAX_SEEN)
      await api.store.cacheSet(seenKey(profile.id), { init: true, ids } satisfies SeenCache).catch(() => undefined)
      if (fresh.length === 0 || typeof Notification === 'undefined') return

      const tt = tRef.current
      if (fresh.length <= 3) {
        for (const { v, sub } of fresh) {
          const n = new Notification(tt('x.notify.newVideo', { channel: v.channelName || sub.name }), {
            body: v.title,
            icon: sub.avatar || v.thumbnails?.[0]?.url,
            tag: `tt-video-${v.id}`,
            silent: false
          })
          n.onclick = () => open(`/watch/${encodeURIComponent(v.id)}`)
        }
      } else {
        const channels = [...new Set(fresh.map(({ v, sub }) => v.channelName || sub.name))]
        const n = new Notification(tt('x.notify.many', { count: fresh.length }), {
          body: channels.length <= 3 ? channels.join(', ') : tt('x.notify.manyBody', { channels: channels.slice(0, 3).join(', ') }),
          tag: 'tt-videos'
        })
        n.onclick = () => open('/subscriptions')
      }
    }

    void navigator.locks
      .request('tekilatube-new-video-notifier', { signal: abort.signal }, async () => {
        // hold the lock for as long as this window keeps the loop running
        await new Promise<void>((resolve) => {
          const loop = async (): Promise<void> => {
            if (abort.signal.aborted) return resolve()
            try {
              await check()
            } catch {
              /* try again next round */
            }
            if (abort.signal.aborted) return resolve()
            const minutes = Math.max(5, getSettings().notifyCheckMinutes || 30)
            timer = setTimeout(() => void loop(), minutes * 60_000)
          }
          timer = setTimeout(() => void loop(), FIRST_DELAY_MS)
          abort.signal.addEventListener('abort', () => resolve(), { once: true })
        })
      })
      .catch(() => undefined)

    return () => {
      abort.abort()
      if (timer) clearTimeout(timer)
    }
  }, [enabled])

  return null
}
