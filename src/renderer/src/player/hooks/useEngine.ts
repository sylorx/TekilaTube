import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import type { StreamData, VideoDetails } from '@shared/types'
import type { Settings } from '@shared/settings'
import { api, cleanIpcError } from '../../lib/api'
import { useLibrary } from '../../store/library'
import { useSettings } from '../../store/settings'
import { useT } from '../../i18n'
import { toast } from '../notify'
import { playerBridge, type CurrentVideo } from '../store'
import { formatTime } from '../utils'
import {
  buildConfig,
  createShakaPlayer,
  describeShakaError,
  isInterrupted,
  qualityCap,
  resolveSource,
  SHAKA_SEVERITY_CRITICAL,
  type ResolvedSource,
  type ShakaAudioTrack,
  type ShakaPlayer,
  type ShakaVideoTrack,
  type ShakaErrorLike
} from '../engine'

export const MAX_RETRIES = 3

/** 'embed' = playing in YouTube's own embedded player (see EmbedPlayer) */
export type EngineStatus = 'idle' | 'loading' | 'ready' | 'error' | 'unplayable' | 'upcoming' | 'embed'

export interface QualityOption {
  key: string
  label: string
  height: number
  fps: number
  hdr: boolean
  badge?: string
}

export interface AudioOption {
  key: string
  label: string
  language: string
  active: boolean
}

export interface EngineState {
  status: EngineStatus
  error?: string
  attempt: number
  source: ResolvedSource | null
  isLive: boolean
  audioOnly: boolean
  qualities: QualityOption[]
  /** 'auto' or a QualityOption key */
  quality: string
  /** what is actually playing right now */
  activeQuality?: QualityOption
  audioTracks: AudioOption[]
  /** backend/client that produced the current streams (diagnostics) */
  backend?: string
  /** status 'embed': where the YouTube player starts and whether it autoplays */
  embedStart?: number
  embedAutoplay?: boolean
}

export interface EngineApi extends EngineState {
  playerRef: RefObject<ShakaPlayer | null>
  selectQuality(key: string): void
  selectAudio(key: string): void
  retry(): void
  /** leave the YouTube player and go back to the built-in one at `time` */
  exitEmbed(time: number): void
  goLive(): void
  /** live/DVR window, or [0, duration] for VOD */
  seekRange(): { start: number; end: number }
}

const IDLE: EngineState = {
  status: 'idle',
  attempt: 0,
  source: null,
  isLive: false,
  audioOnly: false,
  qualities: [],
  quality: 'auto',
  audioTracks: []
}

// Session-level preferences (survive video changes, reset on app restart).
let sessionCap: number | null = null
let sessionRate: number | null = null
let destroyChain: Promise<unknown> = Promise.resolve()

export function getSessionRate(settings: Settings): number {
  return sessionRate ?? settings.defaultSpeed ?? 1
}
export function setSessionRate(rate: number): void {
  sessionRate = rate
}

function hasPlayable(s: StreamData | undefined): boolean {
  if (!s) return false
  return !!(s.dashManifest || s.dashUrl || s.hlsUrl || s.formats.some((f) => !!f.url))
}

function qualityBadge(height: number): string | undefined {
  if (height >= 4320) return '8K'
  if (height >= 2160) return '4K'
  if (height >= 1440) return '2K'
  if (height >= 720) return 'HD'
  return undefined
}

function makeQuality(height: number, fps: number, hdr: boolean): QualityOption {
  const highFps = fps >= 48
  const key = `${height}p${highFps ? Math.round(fps) : ''}${hdr ? '-hdr' : ''}`
  const label = `${height}p${highFps ? Math.round(fps) : ''}${hdr ? ' HDR' : ''}`
  return { key, label, height, fps, hdr, badge: qualityBadge(height) }
}

function trackQuality(t: ShakaVideoTrack): QualityOption {
  const hdr = !!t.hdr && t.hdr !== 'SDR'
  return makeQuality(t.height ?? 0, t.frameRate ?? 30, hdr)
}

interface StartDecision {
  time: number | null
  resumed: boolean
}

function resolveStart(details: VideoDetails, startTime: number | undefined, settings: Settings): StartDecision {
  if (details.isLive) return { time: null, resumed: false }
  const pending = playerBridge.pendingSeek
  playerBridge.pendingSeek = null
  if (startTime !== undefined && startTime > 0) return { time: startTime, resumed: false }
  if (pending !== null) return { time: pending, resumed: false }
  if (settings.rememberPosition) {
    const h = useLibrary.getState().getHistory(details.id)
    const duration = details.duration || h?.duration || 0
    if (h && h.position > settings.resumeThresholdSeconds && (duration === 0 || h.position < duration - 15)) {
      return { time: h.position, resumed: true }
    }
  }
  if (settings.skipIntroSeconds > 0 && details.duration > settings.skipIntroSeconds + 5) {
    return { time: settings.skipIntroSeconds, resumed: false }
  }
  return { time: null, resumed: false }
}

/** Owns the shaka instance: source choice, quality/audio tracks, errors & the retry chain. */
export function useEngine(
  videoRef: RefObject<HTMLVideoElement | null>,
  current: CurrentVideo | null,
  opts: { autoplayRef: RefObject<boolean> }
): EngineApi {
  const settings = useSettings()
  const t = useT()
  const [state, setState] = useState<EngineState>(IDLE)

  const playerRef = useRef<ShakaPlayer | null>(null)
  const attachRef = useRef<Promise<unknown>>(Promise.resolve())
  const loadSeq = useRef(0)
  const attemptRef = useRef(0)
  const streamsRef = useRef<StreamData | null>(null)
  const sourceRef = useRef<ResolvedSource | null>(null)
  const legacyItagRef = useRef<number | undefined>(undefined)
  const recoveringRef = useRef(false)
  const lastStartRef = useRef<number | null>(null)
  const loadedIdRef = useRef<number | undefined>(undefined)
  const videoTracksRef = useRef<Map<string, ShakaVideoTrack>>(new Map())
  const audioTracksRef = useRef<Map<string, ShakaAudioTrack>>(new Map())
  const legacyItagMap = useRef<Map<string, number>>(new Map())
  // DASH heights offered while on the muxed fallback, so picking one goes back to DASH
  const dashHeightMap = useRef<Map<string, number>>(new Map())
  // DASH played fine for this video: later errors are network hiccups, not a broken manifest
  const dashOkRef = useRef(false)
  const lastErrorAtRef = useRef(0)
  // loadId for which the user chose the built-in player over the YouTube one
  const nativeForLoadRef = useRef<number | undefined>(undefined)
  // video that already fell back to the YouTube player: reloads go straight there
  const embedForVideoRef = useRef<string | undefined>(undefined)

  const detailsRef = useRef<VideoDetails | null>(null)
  detailsRef.current = current?.details ?? null
  const settingsRef = useRef(settings)
  settingsRef.current = settings
  const tRef = useRef(t)
  tRef.current = t

  // ---------------------------------------------------------------- tracks
  const refreshTracks = useCallback((): void => {
    const p = playerRef.current
    const src = sourceRef.current
    if (!p || !src) return
    if (src.kind === 'legacy') {
      const streams = streamsRef.current
      const muxed = (streams?.formats ?? []).filter((f) => f.type === 'muxed' && f.url && f.height)
      const byKey = new Map<string, QualityOption>()
      const itags = new Map<string, number>()
      for (const f of muxed.sort((a, b) => (b.height ?? 0) - (a.height ?? 0))) {
        const q = makeQuality(f.height ?? 0, f.fps ?? 30, !!f.hdr)
        if (!byKey.has(q.key)) {
          byKey.set(q.key, q)
          itags.set(q.key, f.itag)
        }
      }
      const activeFormat = src.format
      const active = activeFormat ? makeQuality(activeFormat.height ?? 0, activeFormat.fps ?? 30, !!activeFormat.hdr) : undefined
      videoTracksRef.current = new Map()
      legacyItagMap.current = itags
      const dashHeights = new Map<string, number>()
      if (settingsRef.current.playerFormat !== 'legacy') {
        for (const f of streams?.formats ?? []) {
          if (f.type === 'muxed' || !f.height || f.type === 'audio') continue
          const q = makeQuality(f.height, f.fps ?? 30, !!f.hdr)
          if (byKey.has(q.key)) continue
          byKey.set(q.key, q)
          dashHeights.set(q.key, f.height)
        }
      }
      dashHeightMap.current = dashHeights
      setState((s) => ({
        ...s,
        qualities: [...byKey.values()].sort((a, b) => b.height - a.height || b.fps - a.fps),
        // on the muxed fallback 'Auto' stays unchecked so clicking it returns to DASH
        quality: legacyItagRef.current || settingsRef.current.playerFormat !== 'legacy' ? (active?.key ?? 'auto') : 'auto',
        activeQuality: active,
        audioTracks: []
      }))
      return
    }

    const map = new Map<string, ShakaVideoTrack>()
    let active: QualityOption | undefined
    if (!src.audioOnly) {
      for (const vt of p.getVideoTracks()) {
        if (!vt.height) continue
        const q = trackQuality(vt)
        const prev = map.get(q.key)
        if (!prev || vt.bandwidth > prev.bandwidth) map.set(q.key, vt)
        if (vt.active) active = q
      }
    }
    videoTracksRef.current = map
    const qualities = [...map.values()]
      .map(trackQuality)
      .sort((a, b) => b.height - a.height || b.fps - a.fps || Number(b.hdr) - Number(a.hdr))

    const audioMap = new Map<string, ShakaAudioTrack>()
    const audioTracks: AudioOption[] = []
    for (const at of p.getAudioTracks()) {
      const key = `${at.language}|${at.label ?? ''}|${at.roles.join(',')}`
      if (audioMap.has(key)) {
        if (at.active) {
          const existing = audioTracks.find((a) => a.key === key)
          if (existing) existing.active = true
        }
        continue
      }
      audioMap.set(key, at)
      audioTracks.push({ key, label: at.label || at.language || 'und', language: at.language, active: at.active })
    }
    audioTracksRef.current = audioMap
    const abr = p.getConfiguration().abr.enabled
    setState((s) => ({
      ...s,
      qualities,
      quality: abr ? 'auto' : (active?.key ?? s.quality),
      activeQuality: active,
      audioTracks
    }))
  }, [])

  // ---------------------------------------------------------------- loading
  const loadSourceRef = useRef<(seq: number, start: number | null, autoplay: boolean) => Promise<void>>(async () => {})
  const handleErrorRef = useRef<(err: unknown) => Promise<void>>(async () => {})

  loadSourceRef.current = async (seq, start, autoplay) => {
    const p = playerRef.current
    const video = videoRef.current
    const details = detailsRef.current
    const streams = streamsRef.current
    if (!p || !video || !details || !streams) return
    await attachRef.current
    if (seq !== loadSeq.current) return
    const s = settingsRef.current
    // Once DASH has played, never escalate to the 360p muxed fallback on retries
    const attempt = dashOkRef.current && s.playerFormat !== 'legacy' ? Math.min(attemptRef.current, 2) : attemptRef.current
    const src = resolveSource(details, streams, s, attempt, legacyItagRef.current)
    if (!src) {
      setState({ ...IDLE, status: 'unplayable', error: details.playabilityError || tRef.current('player.error.noStreams') })
      return
    }
    lastStartRef.current = start
    setState((st) => ({
      ...st,
      status: 'loading',
      source: src,
      audioOnly: src.audioOnly,
      error: undefined,
      attempt: attemptRef.current,
      backend: streams.source
    }))
    const live = details.isLive
    p.configure(buildConfig(s, { audioOnly: src.audioOnly, cap: qualityCap(s, sessionCap), live }))
    try {
      await p.load(src.uri, start ?? null, src.mime)
    } catch (err) {
      if (src.blobUrl) URL.revokeObjectURL(src.blobUrl)
      if (seq !== loadSeq.current || isInterrupted(err)) return
      await handleErrorRef.current(err)
      return
    }
    if (src.blobUrl) URL.revokeObjectURL(src.blobUrl)
    if (seq !== loadSeq.current) return
    sourceRef.current = src
    if (src.kind !== 'legacy') dashOkRef.current = true
    setState((st) => ({ ...st, status: 'ready', isLive: p.isLive(), source: src, audioOnly: src.audioOnly }))
    refreshTracks()
    video.playbackRate = getSessionRate(s)
    if (autoplay) void video.play().catch(() => undefined)
  }

  const enterEmbedRef = useRef<(start: number, autoplay: boolean) => void>(() => {})
  enterEmbedRef.current = (start, autoplay) => {
    ++loadSeq.current
    recoveringRef.current = false
    const p = playerRef.current
    videoRef.current?.pause()
    if (p) void attachRef.current.then(() => p.unload().catch(() => undefined))
    sourceRef.current = null
    setState({ ...IDLE, status: 'embed', embedStart: Math.max(0, start), embedAutoplay: autoplay })
  }

  handleErrorRef.current = async (err) => {
    if (isInterrupted(err)) return
    const e = err as ShakaErrorLike | undefined
    // HTTP 403/416 from googlevideo: YouTube refuses the rest of the stream
    // (retrying with other clients doesn't help) — hand over to YouTube's player.
    const httpStatus = e?.code === 1001 ? Number((e.data ?? [])[1]) : 0
    if ((httpStatus === 403 || httpStatus === 416) && settingsRef.current.youtubeFallback && !detailsRef.current?.isLive) {
      const video = videoRef.current
      const at = video && video.currentTime > 0.5 ? video.currentTime : (lastStartRef.current ?? 0)
      // keep playing unless the user had paused mid-video
      const playing = !video || !video.paused || video.currentTime < 0.5 || opts.autoplayRef.current === true
      embedForVideoRef.current = detailsRef.current?.id
      enterEmbedRef.current(at, playing)
      toast(tRef.current('x.embed.switched'), { duration: 3500 })
      return
    }
    if (e && typeof e.severity === 'number' && e.severity !== SHAKA_SEVERITY_CRITICAL) return
    if (recoveringRef.current) return
    const details = detailsRef.current
    const video = videoRef.current
    if (!details || !video) return
    const seq = loadSeq.current
    const message = describeShakaError(err)
    if (attemptRef.current >= MAX_RETRIES) {
      setState((st) => ({ ...st, status: 'error', error: message || tRef.current('player.error.generic') }))
      toast(tRef.current('player.error.failed'), { type: 'error' })
      return
    }
    const wasPlaying = !video.paused || opts.autoplayRef.current === true
    const resumeAt = details.isLive ? null : video.currentTime > 0.5 ? video.currentTime : lastStartRef.current
    recoveringRef.current = true
    lastErrorAtRef.current = Date.now()
    attemptRef.current += 1
    setState((st) => ({ ...st, status: 'loading', attempt: attemptRef.current }))
    toast(tRef.current('player.error.retrying', { n: attemptRef.current, max: MAX_RETRIES }), { type: 'warning', duration: 3000 })
    try {
      // Rotating clients (attempt 1 = ANDROID) yields only muxed 360p; once DASH has
      // played, just refresh the URLs from the first client instead.
      const hasAdaptive = (d: StreamData): boolean => d.formats.some((f) => f.type === 'video' && !!f.url) || !!d.dashManifest
      let streams = await api.yt.streams(details.id, dashOkRef.current ? 0 : attemptRef.current)
      if (dashOkRef.current && !hasAdaptive(streams)) streams = await api.yt.streams(details.id, 2)
      if (seq !== loadSeq.current) return
      if (!dashOkRef.current || hasAdaptive(streams) || !streamsRef.current) streamsRef.current = streams
    } catch (fetchErr) {
      if (seq !== loadSeq.current) return
      console.warn('[player] stream refresh failed:', cleanIpcError(fetchErr))
    } finally {
      recoveringRef.current = false
    }
    if (seq !== loadSeq.current) return
    await loadSourceRef.current(seq, resumeAt, wasPlaying)
  }

  // ---------------------------------------------------------------- shaka lifecycle
  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    const p = createShakaPlayer()
    playerRef.current = p
    attachRef.current = destroyChain.then(() => p.attach(video)).catch((err) => console.error('[player] attach failed', err))
    const onError = (ev: Event): void => {
      void handleErrorRef.current((ev as unknown as { detail?: unknown }).detail)
    }
    const onTracks = (): void => refreshTracks()
    const trackEvents = ['trackschanged', 'variantchanged', 'adaptation', 'abrstatuschanged', 'audiotrackschanged']
    // after a while of smooth playback, forget earlier failures
    const onTime = (): void => {
      if (attemptRef.current > 0 && !video.paused && Date.now() - lastErrorAtRef.current > 30_000) attemptRef.current = 0
    }
    video.addEventListener('timeupdate', onTime)
    p.addEventListener('error', onError)
    for (const ev of trackEvents) p.addEventListener(ev, onTracks)
    playerBridge.video = video
    return () => {
      video.removeEventListener('timeupdate', onTime)
      p.removeEventListener('error', onError)
      for (const ev of trackEvents) p.removeEventListener(ev, onTracks)
      playerRef.current = null
      destroyChain = p.destroy().catch(() => undefined)
      if (playerBridge.video === video) playerBridge.video = null
    }
  }, [videoRef, refreshTracks])

  // ---------------------------------------------------------------- (re)load on video / format change
  const loadId = current?.loadId
  const format = settings.playerFormat
  useEffect(() => {
    const details = detailsRef.current
    const video = videoRef.current
    const seq = ++loadSeq.current
    if (!details || !current) {
      loadedIdRef.current = undefined
      sourceRef.current = null
      setState(IDLE)
      const p = playerRef.current
      if (p) void attachRef.current.then(() => p.unload().catch(() => undefined))
      return
    }
    const sameVideo = loadedIdRef.current === loadId
    loadedIdRef.current = loadId
    attemptRef.current = 0
    recoveringRef.current = false
    if (!sameVideo) {
      streamsRef.current = details.streams
      legacyItagRef.current = undefined
      dashOkRef.current = false
    }

    const wantEmbed = settingsRef.current.playerEngine === 'youtube' || embedForVideoRef.current === details.id
    if (wantEmbed && !details.isUpcoming && nativeForLoadRef.current !== loadId) {
      let at = 0
      let auto = true
      if (sameVideo && video) {
        at = video.currentTime
        auto = !video.paused
      } else {
        const decision = resolveStart(details, current.startTime, settingsRef.current)
        at = decision.time ?? 0
        auto = opts.autoplayRef.current === true || playerBridge.forceAutoplay
        playerBridge.forceAutoplay = false
      }
      enterEmbedRef.current(at, auto)
      return
    }

    if (!hasPlayable(streamsRef.current ?? undefined)) {
      const p = playerRef.current
      if (p) void attachRef.current.then(() => p.unload().catch(() => undefined))
      sourceRef.current = null
      if (details.isUpcoming) setState({ ...IDLE, status: 'upcoming' })
      else setState({ ...IDLE, status: 'unplayable', error: details.playabilityError || tRef.current('player.error.noStreams') })
      return
    }

    let start: number | null
    let autoplay: boolean
    if (sameVideo && video) {
      // format switch mid-video: keep position & play state
      start = details.isLive ? null : video.currentTime
      autoplay = !video.paused
    } else {
      const decision = resolveStart(details, current.startTime, settingsRef.current)
      start = decision.time
      autoplay = opts.autoplayRef.current === true || playerBridge.forceAutoplay
      playerBridge.forceAutoplay = false
      if (decision.resumed && decision.time !== null) {
        toast(tRef.current('player.resumed', { time: formatTime(decision.time) }), { duration: 3500 })
      }
    }
    setState({ ...IDLE, status: 'loading' })
    void loadSourceRef.current(seq, start, autoplay)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadId, format, settings.playerEngine])

  // ---------------------------------------------------------------- actions
  const selectQuality = useCallback(
    (key: string): void => {
      const p = playerRef.current
      const src = sourceRef.current
      const video = videoRef.current
      if (!p || !src || !video) return
      if (src.kind === 'legacy') {
        const dashHeight = settingsRef.current.playerFormat === 'legacy' ? undefined : key === 'auto' ? null : (dashHeightMap.current.get(key) ?? (legacyItagMap.current.has(key) ? undefined : null))
        if (dashHeight !== undefined) {
          // leave the muxed fallback and reload DASH at the chosen quality
          sessionCap = dashHeight
          attemptRef.current = 0
          legacyItagRef.current = undefined
          const seq = ++loadSeq.current
          const at = video.currentTime
          const playing = !video.paused
          const id = detailsRef.current?.id
          setState((st) => ({ ...st, status: 'loading' }))
          // fetch fresh streams from the first client (the one with DASH formats)
          void (id ? api.yt.streams(id, 0) : Promise.reject(new Error('no video')))
            .then((streams) => {
              if (seq === loadSeq.current) streamsRef.current = streams
            })
            .catch(() => undefined)
            .then(() => (seq === loadSeq.current ? loadSourceRef.current(seq, at, playing) : undefined))
          return
        }
        const itag = key === 'auto' ? undefined : legacyItagMap.current.get(key)
        if (itag === legacyItagRef.current) return
        legacyItagRef.current = itag
        const seq = ++loadSeq.current
        void loadSourceRef.current(seq, video.currentTime, !video.paused)
        return
      }
      if (key === 'auto') {
        sessionCap = null
        p.configure({ abr: { enabled: true, restrictions: { maxHeight: qualityCap(settingsRef.current, null) } } })
        setState((s) => ({ ...s, quality: 'auto' }))
        return
      }
      const track = videoTracksRef.current.get(key)
      if (!track) return
      sessionCap = track.height ?? null
      p.configure({ abr: { enabled: false } })
      p.selectVideoTrack(track, true)
      setState((s) => ({ ...s, quality: key }))
    },
    [videoRef]
  )

  const selectAudio = useCallback((key: string): void => {
    const p = playerRef.current
    const track = audioTracksRef.current.get(key)
    if (!p || !track) return
    p.selectAudioTrack(track)
    setState((s) => ({ ...s, audioTracks: s.audioTracks.map((a) => ({ ...a, active: a.key === key })) }))
  }, [])

  const retry = useCallback((): void => {
    const details = detailsRef.current
    const video = videoRef.current
    if (!details || !video) return
    const seq = ++loadSeq.current
    attemptRef.current = 0
    recoveringRef.current = false
    const resumeAt = details.isLive ? null : video.currentTime > 0.5 ? video.currentTime : lastStartRef.current
    setState((s) => ({ ...s, status: 'loading', error: undefined, attempt: 0 }))
    api.yt
      .streams(details.id, 0)
      .then((streams) => {
        if (seq !== loadSeq.current) return
        streamsRef.current = streams
        return loadSourceRef.current(seq, resumeAt, true)
      })
      .catch((err) => {
        if (seq !== loadSeq.current) return
        setState((s) => ({ ...s, status: 'error', error: cleanIpcError(err) }))
      })
  }, [videoRef])

  const exitEmbed = useCallback(
    (time: number): void => {
      const details = detailsRef.current
      if (!details) return
      nativeForLoadRef.current = loadedIdRef.current
      embedForVideoRef.current = undefined
      attemptRef.current = 0
      const seq = ++loadSeq.current
      setState({ ...IDLE, status: 'loading' })
      void loadSourceRef.current(seq, details.isLive ? null : time, true)
    },
    []
  )

  const goLive = useCallback((): void => {
    const p = playerRef.current
    if (p && p.isLive()) p.goToLive()
  }, [])

  const seekRange = useCallback((): { start: number; end: number } => {
    const p = playerRef.current
    const video = videoRef.current
    if (p && state.isLive) {
      const r = p.seekRange()
      return { start: r.start, end: r.end }
    }
    const d = video && Number.isFinite(video.duration) && video.duration > 0 ? video.duration : (detailsRef.current?.duration ?? 0)
    return { start: 0, end: d }
  }, [videoRef, state.isLive])

  return useMemo(
    () => ({ ...state, playerRef, selectQuality, selectAudio, retry, exitEmbed, goLive, seekRange }),
    [state, selectQuality, selectAudio, retry, exitEmbed, goLive, seekRange]
  )
}
