// ============================================================================
// EmbedPlayer — YouTube's own embedded player (youtube-nocookie) inside the
// player surface. Used when settings.playerEngine === 'youtube', or as a
// fallback when googlevideo refuses our stream requests (HTTP 403).
//
// Talks to the iframe with the documented IFrame API postMessage protocol
// (no external script): 'listening' → 'infoDelivery' events, 'command' calls.
// Keeps the app features that don't need the <video> element working: watch
// history / resume position, SponsorBlock auto-skip, timestamp seeks, loop,
// autoplay-next.
// ============================================================================

import { useEffect, useRef } from 'react'
import type { SponsorSegment, VideoDetails } from '@shared/types'
import { useLibrary } from '../../store/library'
import { useSettings } from '../../store/settings'
import { addSponsorSaved } from '../../lib/stats'
import { toast } from '../notify'
import { useT } from '../../i18n'
import { bestThumbnailUrl, playerBridge } from '../store'
import styles from './EmbedPlayer.module.css'

const ORIGIN = 'https://www.youtube-nocookie.com'

interface Props {
  details: VideoDetails
  start: number
  autoplay: boolean
  compact: boolean
  loop: boolean
  segments: SponsorSegment[]
  onEnded(): void
  onExit(time: number): void
}

export function EmbedPlayer({ details, start, autoplay, compact, loop, segments, onEnded, onExit }: Props): React.JSX.Element {
  const settings = useSettings()
  const t = useT()
  const frameRef = useRef<HTMLIFrameElement>(null)
  const timeRef = useRef(start)
  const stateRef = useRef(-1)
  const recorded = useRef(false)
  const skipped = useRef(new Set<string>())
  const kicked = useRef(false)
  const live = useRef({ loop, segments, onEnded, settings, t })
  live.current = { loop, segments, onEnded, settings, t }

  const id = details.id
  const lang = (settings.language || 'tr').slice(0, 2)
  const src =
    `${ORIGIN}/embed/${encodeURIComponent(id)}?enablejsapi=1&rel=0&playsinline=1&iv_load_policy=3&modestbranding=1` +
    `&autoplay=${autoplay ? 1 : 0}&start=${Math.floor(start)}&hl=${lang}`

  useEffect(() => {
    const frame = frameRef.current
    if (!frame) return
    let ready = false
    const send = (func: string, args: unknown[] = []): void => {
      frame.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args, id: 1, channel: 'widget' }), ORIGIN)
    }
    const listen = (): void => {
      frame.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), ORIGIN)
    }
    const listenTimer = window.setInterval(() => {
      if (!ready) listen()
    }, 500)

    const save = (): void => {
      if (!recorded.current || details.isLive) return
      const pos = Math.floor(timeRef.current)
      if (pos > 0) useLibrary.getState().updatePosition(id, pos)
    }
    const record = (): void => {
      if (recorded.current) return
      recorded.current = true
      useLibrary.getState().recordWatch({
        videoId: id,
        title: details.title,
        channelId: details.channelId,
        channelName: details.channelName,
        thumbnail: bestThumbnailUrl(details.thumbnails) ?? `https://i.ytimg.com/vi/${id}/mqdefault.jpg`,
        duration: details.duration,
        position: Math.floor(timeRef.current)
      })
    }

    const sponsorCheck = (now: number): void => {
      const { segments: segs, settings: s, t: tr } = live.current
      for (const seg of segs) {
        if (seg.actionType !== 'skip' || s.sponsorBlockCategories[seg.category] !== 'auto') continue
        if (skipped.current.has(seg.uuid)) continue
        if (now >= seg.start && now < seg.end - 0.3) {
          skipped.current.add(seg.uuid)
          addSponsorSaved(seg.end - now)
          send('seekTo', [seg.end, true])
          timeRef.current = seg.end
          if (s.sponsorBlockShowNotice) toast(tr('player.sb.skipped', { category: tr(`player.sb.cat.${seg.category}`) }), { duration: 4000 })
          return
        }
      }
    }

    const onMessage = (e: MessageEvent): void => {
      if (e.origin !== ORIGIN || e.source !== frame.contentWindow) return
      let msg: { event?: string; info?: Record<string, unknown> | null }
      try {
        msg = typeof e.data === 'string' ? JSON.parse(e.data) : e.data
      } catch {
        return
      }
      if (msg.event === 'onReady' || msg.event === 'initialDelivery') {
        ready = true
        const v = live.current.settings.defaultVolume
        if (typeof v === 'number') send('setVolume', [Math.round(v * 100)])
      }
      const info = msg.info
      if (!info || typeof info !== 'object') return
      ready = true
      // the autoplay URL flag is not always honoured: start it explicitly once
      if (autoplay && !kicked.current && (info.playerState === -1 || info.playerState === 5 || msg.event === 'initialDelivery')) {
        kicked.current = true
        send('seekTo', [start, true])
        send('playVideo')
      }
      if (typeof info.currentTime === 'number') {
        timeRef.current = info.currentTime
        playerBridge.embedTime = info.currentTime
        sponsorCheck(info.currentTime)
      }
      if (typeof info.playerState === 'number' && info.playerState !== stateRef.current) {
        stateRef.current = info.playerState
        if (info.playerState === 1) record()
        if (info.playerState === 2) save()
        if (info.playerState === 0) {
          save()
          if (live.current.loop) {
            send('seekTo', [0, true])
            send('playVideo')
          } else live.current.onEnded()
        }
      }
    }

    window.addEventListener('message', onMessage)
    frame.addEventListener('load', listen)
    const saveTimer = window.setInterval(() => {
      if (stateRef.current === 1) save()
    }, 5000)
    playerBridge.embedTime = start
    playerBridge.embedSeek = (sec: number) => {
      skipped.current.clear()
      send('seekTo', [Math.max(0, sec), true])
      send('playVideo')
      timeRef.current = sec
    }
    window.addEventListener('beforeunload', save)
    return () => {
      save()
      window.clearInterval(listenTimer)
      window.clearInterval(saveTimer)
      window.removeEventListener('message', onMessage)
      window.removeEventListener('beforeunload', save)
      frame.removeEventListener('load', listen)
      playerBridge.embedSeek = null
      playerBridge.embedTime = null
    }
    // remount per video; start/autoplay only matter for the initial src
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  return (
    <div className={styles.wrap}>
      <iframe
        ref={frameRef}
        key={id}
        className={styles.frame}
        src={src}
        title={details.title}
        allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
      />
    </div>
  )
}
