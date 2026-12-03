import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { SponsorCategory, SponsorSegment, VideoDetails } from '@shared/types'
import { SPONSOR_CATEGORIES } from '@shared/settings'
import { api } from '../../lib/api'
import { useSettings } from '../../store/settings'
import { useT } from '../../i18n'
import { toast } from '../notify'
import { addSponsorSaved } from '../../lib/stats'
import { segmentDuration } from '../utils'

export interface SponsorApi {
  /** segments that should be drawn on the seek bar (mode !== 'off') */
  segments: SponsorSegment[]
  /** manual-skip segment the playhead is inside (shows the "Skip" button) */
  activeManual: SponsorSegment | null
  /** highlight (POI) segment and whether its jump button should be visible */
  poi: SponsorSegment | null
  showPoiButton: boolean
  /** whole-video label segment ('full' action type) */
  full: SponsorSegment | null
  skip(seg: SponsorSegment): void
  jumpToPoi(): void
}

/** SponsorBlock: fetch segments, auto/manual skip, mute segments, highlight jump, full-video labels. */
export function useSponsorBlock(video: HTMLVideoElement | null, details: VideoDetails | null, started: boolean): SponsorApi {
  const settings = useSettings()
  const t = useT()
  const [segments, setSegments] = useState<SponsorSegment[]>([])
  const [activeManual, setActiveManual] = useState<SponsorSegment | null>(null)
  const [showPoiButton, setShowPoiButton] = useState(false)

  const unskipped = useRef(new Set<string>())
  const sbMuted = useRef(false)
  const poiAutoDone = useRef(false)
  const settingsRef = useRef(settings)
  settingsRef.current = settings
  const tRef = useRef(t)
  tRef.current = t

  const videoId = details?.id
  const isLive = details?.isLive ?? false
  const excepted = !!details?.channelId && !!settings.sponsorBlockExceptions?.[details.channelId]
  const enabled = settings.sponsorBlockEnabled && !excepted
  const modes = settings.sponsorBlockCategories
  const activeCats = useMemo(() => SPONSOR_CATEGORIES.filter((c) => modes[c] && modes[c] !== 'off'), [modes])
  const catKey = activeCats.join(',')

  useEffect(() => {
    setSegments([])
    setActiveManual(null)
    setShowPoiButton(false)
    unskipped.current = new Set()
    poiAutoDone.current = false
    if (sbMuted.current && video) video.muted = false
    sbMuted.current = false
    if (!videoId || !enabled || isLive || activeCats.length === 0) return
    let alive = true
    api.sponsorblock
      .segments(videoId, activeCats)
      .then((segs) => {
        if (!alive) return
        const min = settingsRef.current.sponsorBlockMinDuration
        const clean = segs
          .filter((s) => s.actionType === 'poi' || s.actionType === 'full' || segmentDuration(s) >= Math.max(0.2, min))
          .filter((s) => s.actionType !== 'chapter')
          .sort((a, b) => a.start - b.start)
        setSegments(clean)
      })
      .catch((err) => {
        // 404 = no segments; network failures are not worth interrupting playback for.
        console.debug('[sponsorblock]', err)
      })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoId, enabled, isLive, catKey])

  const visible = useMemo(() => segments.filter((s) => modes[s.category] && modes[s.category] !== 'off'), [segments, modes])
  const poi = useMemo(() => visible.find((s) => s.actionType === 'poi') ?? null, [visible])
  const full = useMemo(() => visible.find((s) => s.actionType === 'full') ?? null, [visible])

  const categoryLabel = useCallback((c: SponsorCategory) => tRef.current(`player.sb.cat.${c}`), [])

  const skip = useCallback(
    (seg: SponsorSegment, auto = false): void => {
      if (!video) return
      const duration = Number.isFinite(video.duration) ? video.duration : seg.end
      const target = Math.min(seg.end, Math.max(0, duration - 0.05))
      addSponsorSaved(target - video.currentTime)
      video.currentTime = target
      setActiveManual(null)
      if (auto && settingsRef.current.sponsorBlockShowNotice) {
        toast(tRef.current('player.sb.skipped', { category: categoryLabel(seg.category) }), {
          duration: 5000,
          action: {
            label: tRef.current('player.sb.undo'),
            onClick: () => {
              unskipped.current.add(seg.uuid)
              video.currentTime = seg.start
            }
          }
        })
      }
    },
    [video, categoryLabel]
  )

  const jumpToPoi = useCallback((): void => {
    if (!video || !poi) return
    video.currentTime = poi.start
    setShowPoiButton(false)
  }, [video, poi])

  // Playhead watcher: timeupdate + a fast interval for accurate skips.
  useEffect(() => {
    if (!video || visible.length === 0) {
      setActiveManual(null)
      setShowPoiButton(false)
      return
    }
    const tick = (): void => {
      const now = video.currentTime
      const s = settingsRef.current
      let manual: SponsorSegment | null = null
      let shouldMute = false
      for (const seg of visible) {
        if (seg.actionType === 'poi' || seg.actionType === 'full') continue
        const mode = s.sponsorBlockCategories[seg.category]
        if (mode !== 'auto' && mode !== 'manual') continue
        if (now < seg.start || now >= seg.end - 0.15) continue
        const undone = unskipped.current.has(seg.uuid)
        if (mode === 'auto' && !undone) {
          if (seg.actionType === 'mute') {
            shouldMute = true
            continue
          }
          skip(seg, true)
          return
        }
        if (!manual) manual = seg
      }
      // mute segments
      if (shouldMute && !sbMuted.current && !video.muted) {
        sbMuted.current = true
        video.muted = true
      } else if (!shouldMute && sbMuted.current) {
        sbMuted.current = false
        video.muted = false
      }
      setActiveManual((prev) => (prev?.uuid === manual?.uuid ? prev : manual))

      if (poi) {
        const mode = s.sponsorBlockCategories[poi.category]
        if (mode === 'auto' && !poiAutoDone.current && now < poi.start && !video.paused) {
          poiAutoDone.current = true
          const from = now
          video.currentTime = poi.start
          if (s.sponsorBlockShowNotice) {
            toast(tRef.current('player.sb.jumpedHighlight'), {
              duration: 5000,
              action: { label: tRef.current('player.sb.undo'), onClick: () => (video.currentTime = from) }
            })
          }
        }
        setShowPoiButton(mode !== 'auto' && now < poi.start - 1 && now < 45)
      }
    }
    const id = window.setInterval(() => {
      if (!video.paused) tick()
    }, 200)
    video.addEventListener('timeupdate', tick)
    video.addEventListener('seeked', tick)
    tick()
    return () => {
      window.clearInterval(id)
      video.removeEventListener('timeupdate', tick)
      video.removeEventListener('seeked', tick)
    }
  }, [video, visible, poi, skip, started])

  return useMemo(
    () => ({ segments: visible, activeManual, poi, showPoiButton, full, skip: (s: SponsorSegment) => skip(s, false), jumpToPoi }),
    [visible, activeManual, poi, showPoiButton, full, skip, jumpToPoi]
  )
}
