import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { useLocation } from 'react-router-dom'
import { Camera, ChartBar, Clock, ExternalLink, Link2, PictureInPicture2, Play, Repeat } from 'lucide-react'
import { api, cleanIpcError } from '../lib/api'
import { copyText } from '../lib/clipboard'
import { youtubeVideoUrl } from '../lib/links'
import { useSettings } from '../store/settings'
import { openContextMenu, type MenuItem } from '../store/ui'
import { useT } from '../i18n'
import { ADHOC_QUEUE_ID, bestThumbnailUrl, playerBridge, usePlayerStore, type QueueItem } from './store'
import { PlayerContext, type MenuPage, type PlayerActions, type PlayerContextValue, type PlayerUi } from './context'
import { setSessionRate, useEngine } from './hooks/useEngine'
import { useMediaState } from './hooks/useMediaState'
import { useSponsorBlock } from './hooks/useSponsorBlock'
import { useCaptions } from './hooks/useCaptions'
import { useWatchHistory } from './hooks/useWatchHistory'
import { EmbedPlayer } from './components/EmbedPlayer'
import { useSleepTimer } from './hooks/useSleepTimer'
import { useTools } from './tools'
import { applyAudioFx } from './audio'
import { useMediaSession } from './hooks/useMediaSession'
import { usePlayerShortcuts, type ShortcutHandlers } from './hooks/useShortcuts'
import { useLatest } from './hooks/useLatest'
import { startPagePath, useTubesNavigate, watchIdFromPath, watchPath } from './navigation'
import { setNoticeRoot, toast } from './notify'
import { chapterAt, chapterRanges, clamp, cx, formatTime, readLocal, writeLocal } from './utils'
import ControlBar from './components/ControlBar'
import SettingsMenu from './components/SettingsMenu'
import {
  AudioArtwork,
  BufferSpinner,
  CaptionOverlay,
  CenterFeedback,
  ErrorOverlay,
  SeekRipple,
  SegmentButtons,
  UpcomingOverlay,
  type FeedbackEvent,
  type FeedbackKind,
  type SeekFx
} from './components/Overlays'
import AmbientGlow from './components/AmbientGlow'
import StatsOverlay from './components/StatsOverlay'
import UpNextCard from './components/UpNextCard'
import QueuePanel from './components/QueuePanel'
import MiniControls from './components/MiniControls'
import NoticeStack from './components/NoticeStack'
import styles from './PlayerSurface.module.css'

// ============================================================================
// PlayerSurface — the single <video> + shaka instance and everything drawn on
// top of it. Rendered once (through a portal) by PlayerHost; never remounted.
// ============================================================================

const VOLUME_KEY = 'tubes.player.volume'
const REMAINING_KEY = 'tubes.player.showRemaining'
const HIDE_DELAY = 2800

/** Last non-watch route, so the mini player shortcut can send the user back there. */
let lastNonWatchPath: string | null = null

function formatRate(rate: number): string {
  return String(Number(rate.toFixed(2)))
}

function sanitizeFileName(name: string): string {
  return (
    name
      .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 120) || 'tubes'
  )
}

function saveVolume(el: HTMLVideoElement, remember: boolean): void {
  if (remember) writeLocal(VOLUME_KEY, { volume: el.volume, muted: el.muted })
}

type UpNextState = { item: QueueItem; countdown: boolean } | null

export default function PlayerSurface() {
  const current = usePlayerStore((s) => s.current)
  const mode = usePlayerStore((s) => s.mode)
  const theater = usePlayerStore((s) => s.theater)
  const loop = usePlayerStore((s) => s.loop)
  const autoplayNext = usePlayerStore((s) => s.autoplayNext)
  const queue = usePlayerStore((s) => s.queue)
  const shuffle = usePlayerStore((s) => s.shuffle)
  const slot = usePlayerStore((s) => s.slot)
  const settings = useSettings()
  const t = useT()
  const navigate = useTubesNavigate()
  const location = useLocation()

  // ------------------------------------------------------------------ media element
  const videoRef = useRef<HTMLVideoElement>(null)
  const [video, setVideo] = useState<HTMLVideoElement | null>(null)
  const setVideoEl = useCallback((el: HTMLVideoElement | null) => {
    videoRef.current = el
    setVideo(el)
  }, [])
  const surfaceRef = useRef<HTMLDivElement>(null)
  const [stageEl, setStageEl] = useState<HTMLDivElement | null>(null)

  const details = current?.details ?? null
  const autoplayRef = useLatest(settings.autoplay)
  const engine = useEngine(videoRef, current, { autoplayRef })
  const media = useMediaState(video)
  const sponsor = useSponsorBlock(video, details, media.started)
  const captions = useCaptions(video, details)
  useWatchHistory(video, details)
  const onSleepFired = useCallback(
    (kind: 'time' | 'video') => toast(t(kind === 'time' ? 'x.sleep.firedTime' : 'x.sleep.firedVideo'), { type: 'info', duration: 6000 }),
    [t]
  )
  const sleepRemaining = useSleepTimer(video, onSleepFired)

  // ------------------------------------------------------------------ UI state
  const [fullscreen, setFullscreen] = useState(false)
  const [menu, setMenuState] = useState<MenuPage | null>(null)
  const [statsOpen, setStatsOpen] = useState(false)
  const [queueOpen, setQueueOpenState] = useState(false)
  const [showRemaining, setShowRemaining] = useState<boolean>(() => readLocal(REMAINING_KEY, false))
  const [active, setActive] = useState(true)
  const [locked, setLocked] = useState(false)
  const [feedback, setFeedback] = useState<FeedbackEvent | null>(null)
  const [seekFx, setSeekFx] = useState<SeekFx | null>(null)
  const [upNext, setUpNext] = useState<UpNextState>(null)

  const duration = media.duration || details?.duration || 0
  const chapters = useMemo(() => chapterRanges(details?.chapters ?? [], duration), [details?.chapters, duration])
  const currentChapter = useMemo(() => chapterAt(chapters, media.currentTime), [chapters, media.currentTime])
  const nextItem = useMemo(
    () => (current ? usePlayerStore.getState().peekNext() : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [queue, current, shuffle]
  )
  const hasPrev = !!queue && queue.index > 0

  const controlsVisible =
    mode === 'page' &&
    (active || locked || !!menu || queueOpen || media.paused || media.ended || !media.started || engine.status !== 'ready')

  const S = useLatest({ video, engine, settings, details, mode, fullscreen, chapters, media, t, menu, queueOpen, controlsVisible, sponsor, captions })

  // ------------------------------------------------------------------ auto-hide
  const hideTimer = useRef(0)
  const poke = useCallback(() => {
    setActive(true)
    window.clearTimeout(hideTimer.current)
    hideTimer.current = window.setTimeout(() => setActive(false), HIDE_DELAY)
  }, [])
  useEffect(() => () => window.clearTimeout(hideTimer.current), [])

  // ------------------------------------------------------------------ feedback
  const fxSeq = useRef(0)
  const fbTimer = useRef(0)
  const seekTimer = useRef(0)
  const seekAcc = useRef<{ side: 'left' | 'right'; amount: number; at: number } | null>(null)
  const showFeedback = useCallback((kind: FeedbackKind, text?: string, value?: number) => {
    setFeedback({ key: ++fxSeq.current, kind, text, value })
    window.clearTimeout(fbTimer.current)
    fbTimer.current = window.setTimeout(() => setFeedback(null), kind === 'play' || kind === 'pause' ? 700 : 1200)
  }, [])
  const showSeekFx = useCallback((delta: number) => {
    const side = delta < 0 ? 'left' : 'right'
    const now = performance.now()
    const prev = seekAcc.current
    const amount = prev && prev.side === side && now - prev.at < 900 ? prev.amount + Math.abs(delta) : Math.abs(delta)
    seekAcc.current = { side, amount, at: now }
    setSeekFx({ key: ++fxSeq.current, side, amount })
    window.clearTimeout(seekTimer.current)
    seekTimer.current = window.setTimeout(() => setSeekFx(null), 800)
  }, [])
  useEffect(
    () => () => {
      window.clearTimeout(fbTimer.current)
      window.clearTimeout(seekTimer.current)
    },
    []
  )

  // ------------------------------------------------------------------ fullscreen
  const enteredFs = useRef(false)
  const exitFullscreen = useCallback(async (): Promise<void> => {
    if (document.fullscreenElement) {
      try {
        await document.exitFullscreen()
      } catch {
        /* already left */
      }
    }
    if (enteredFs.current) {
      enteredFs.current = false
      void api.app.setFullScreen(false).catch(() => undefined)
    }
  }, [])

  useEffect(() => {
    setNoticeRoot(surfaceRef.current)
    const onFs = (): void => {
      const el = surfaceRef.current
      setFullscreen(!!el && document.fullscreenElement === el)
      if (!document.fullscreenElement && enteredFs.current) {
        enteredFs.current = false
        void api.app.setFullScreen(false).catch(() => undefined)
      }
    }
    document.addEventListener('fullscreenchange', onFs)
    return () => {
      document.removeEventListener('fullscreenchange', onFs)
      setNoticeRoot(null)
    }
  }, [])

  // ------------------------------------------------------------------ navigation helpers
  const goToVideo = useCallback(
    (id: string) => {
      setUpNext(null)
      playerBridge.forceAutoplay = true
      const st = usePlayerStore.getState()
      if (st.mode === 'mini') {
        // Stay in the mini player: fetch the next video in place.
        api.yt
          .video(id)
          .then((d) => usePlayerStore.getState().load(d, { keepMode: true }))
          .catch((err: unknown) => {
            playerBridge.forceAutoplay = false
            toast(S.current.t('player.error.nextFailed', { error: cleanIpcError(err) }), { type: 'error' })
          })
        return
      }
      navigate(watchPath(id, st.queue))
    },
    [navigate, S]
  )

  const menuClosedAt = useRef(0)

  // ------------------------------------------------------------------ actions
  const actions: PlayerActions = useMemo(() => {
    const el = (): HTMLVideoElement | null => videoRef.current
    const blocked = (): boolean => {
      const st = S.current.engine.status
      return st === 'error' || st === 'unplayable' || st === 'upcoming'
    }
    const a: PlayerActions = {
      play() {
        const v = el()
        if (v && !blocked()) void v.play().catch(() => undefined)
      },
      pause() {
        el()?.pause()
      },
      togglePlay() {
        const v = el()
        if (!v || blocked()) return
        if (v.paused || v.ended) {
          void v.play().catch(() => undefined)
          showFeedback('play')
        } else {
          v.pause()
          showFeedback('pause')
        }
        poke()
      },
      seek(time) {
        const v = el()
        if (!v || !Number.isFinite(time)) return
        const r = S.current.engine.seekRange()
        if (r.end > r.start) v.currentTime = clamp(time, r.start, Math.max(r.start, r.end - (S.current.engine.isLive ? 0 : 0.05)))
        else v.currentTime = Math.max(0, time)
        poke()
      },
      seekBy(delta, fb) {
        const v = el()
        if (!v) return
        a.seek(v.currentTime + delta)
        if (fb) showSeekFx(delta)
      },
      setVolume(value, fb) {
        const v = el()
        if (!v) return
        const nv = clamp(value, 0, 1)
        v.volume = nv
        if (nv > 0 && v.muted) v.muted = false
        saveVolume(v, S.current.settings.rememberVolume)
        if (fb) showFeedback(nv === 0 ? 'mute' : 'volume', S.current.t('player.feedback.volume', { n: Math.round(nv * 100) }), nv)
        poke()
      },
      toggleMute() {
        const v = el()
        if (!v) return
        v.muted = !v.muted
        if (!v.muted && v.volume === 0) v.volume = 0.5
        saveVolume(v, S.current.settings.rememberVolume)
        const tt = S.current.t
        if (v.muted) showFeedback('mute', tt('player.feedback.muted'), 0)
        else showFeedback('volume', tt('player.feedback.volume', { n: Math.round(v.volume * 100) }), v.volume)
      },
      setRate(r, fb) {
        const v = el()
        if (!v || !Number.isFinite(r)) return
        const rate = clamp(Math.round(r * 100) / 100, 0.07, 16)
        v.playbackRate = rate
        setSessionRate(rate)
        if (fb) showFeedback('rate', S.current.t('player.feedback.speed', { rate: formatRate(rate) }))
      },
      toggleFullscreen() {
        const root = surfaceRef.current
        if (!root) return
        if (document.fullscreenElement) {
          void exitFullscreen()
          return
        }
        if (S.current.mode !== 'page') return
        enteredFs.current = true
        root
          .requestFullscreen({ navigationUI: 'hide' })
          .then(() => api.app.setFullScreen(true))
          .catch(() => {
            enteredFs.current = false
          })
      },
      toggleTheater() {
        const st = usePlayerStore.getState()
        st.setTheater(!st.theater)
      },
      toggleMini() {
        const st = usePlayerStore.getState()
        if (!st.current) return
        if (st.mode === 'mini') {
          a.expand()
          return
        }
        if (st.mode !== 'page') return
        void exitFullscreen()
        st.setMode('mini')
        if (watchIdFromPath(window.location.hash.replace(/^#/, '').split('?')[0])) {
          navigate(lastNonWatchPath ?? startPagePath(S.current.settings.startPage))
        }
      },
      togglePip() {
        const v = el()
        if (!v) return
        if (document.pictureInPictureElement) {
          void document.exitPictureInPicture().catch(() => undefined)
          return
        }
        v.requestPictureInPicture().catch(() => toast(S.current.t('player.pip.failed'), { type: 'error' }))
      },
      screenshot() {
        const v = el()
        const d = S.current.details
        const tt = S.current.t
        if (!v || !d || !v.videoWidth || S.current.engine.audioOnly) {
          toast(tt('player.screenshot.notReady'), { type: 'warning' })
          return
        }
        try {
          const canvas = document.createElement('canvas')
          canvas.width = v.videoWidth
          canvas.height = v.videoHeight
          const ctx = canvas.getContext('2d')
          if (!ctx) throw new Error('canvas 2d context unavailable')
          ctx.drawImage(v, 0, 0, canvas.width, canvas.height)
          const jpeg = S.current.settings.screenshotFormat === 'jpeg'
          const dataUrl = canvas.toDataURL(jpeg ? 'image/jpeg' : 'image/png', 0.92)
          const name = `${sanitizeFileName(d.title)} - ${formatTime(v.currentTime).replace(/:/g, '-')}.${jpeg ? 'jpg' : 'png'}`
          api.app
            .saveScreenshot(dataUrl, name)
            .then((path) => {
              if (path) toast(tt('player.screenshot.saved'), { type: 'success', duration: 3000 })
            })
            .catch((err: unknown) => toast(tt('player.screenshot.failed', { error: cleanIpcError(err) }), { type: 'error' }))
        } catch (err) {
          toast(tt('player.screenshot.failed', { error: cleanIpcError(err) }), { type: 'error' })
        }
      },
      toggleLoop() {
        const st = usePlayerStore.getState()
        const next = !st.loop
        st.setLoop(next)
        showFeedback('text', S.current.t(next ? 'player.feedback.loopOn' : 'player.feedback.loopOff'))
      },
      toggleStats() {
        setStatsOpen((o) => !o)
      },
      toggleAutoplay() {
        const st = usePlayerStore.getState()
        const next = !st.autoplayNext
        st.setAutoplayNext(next)
        if (!next) setUpNext((u) => (u ? { ...u, countdown: false } : u))
      },
      nextVideo() {
        const id = usePlayerStore.getState().next()
        if (id) goToVideo(id)
      },
      prevVideo() {
        const v = el()
        if (v && !S.current.engine.isLive && v.currentTime > 3) {
          a.seek(0)
          return
        }
        const id = usePlayerStore.getState().prev()
        if (id) goToVideo(id)
        else if (v && !S.current.engine.isLive) a.seek(0)
      },
      playQueueIndex(index) {
        const st = usePlayerStore.getState()
        const item = st.queue?.items[index]
        if (!item) return
        if (item.id === S.current.details?.id) {
          st.jumpTo(index)
          return
        }
        const id = st.jumpTo(index)
        if (id) goToVideo(id)
      },
      nextChapter() {
        const ch = S.current.chapters
        const v = el()
        if (!ch.length || !v) return false
        const n = ch.find((c) => c.start > v.currentTime + 0.5)
        if (!n) return false
        a.seek(n.start)
        showFeedback('text', n.title)
        return true
      },
      prevChapter() {
        const ch = S.current.chapters
        const v = el()
        if (!ch.length || !v) return false
        const now = v.currentTime
        const cur = chapterAt(ch, now)
        if (cur && now - cur.start > 3) {
          a.seek(cur.start)
          showFeedback('text', cur.title)
        } else {
          const prev = cur ? ch[cur.index - 1] : undefined
          a.seek(prev ? prev.start : 0)
          if (prev) showFeedback('text', prev.title)
        }
        return true
      },
      frameStep(dir) {
        const v = el()
        if (!v || !v.paused) return
        const fps = S.current.engine.activeQuality?.fps || 30
        const end = Number.isFinite(v.duration) ? v.duration : Infinity
        v.currentTime = clamp(v.currentTime + dir / fps, 0, end)
      },
      goLive() {
        S.current.engine.goLive()
      },
      expand() {
        const st = usePlayerStore.getState()
        if (!st.current) return
        // The mini player stays visible until the watch page registers its slot.
        navigate(watchPath(st.current.details.id, st.queue))
      },
      closePlayer() {
        void exitFullscreen()
        usePlayerStore.getState().close()
      },
      openOnYouTube() {
        const d = S.current.details
        if (!d) return
        const time = S.current.engine.isLive ? 0 : (el()?.currentTime ?? 0)
        void api.app.openExternal(youtubeVideoUrl(d.id, time > 1 ? time : undefined))
      },
      setControlsLocked(l) {
        setLocked(l)
        if (!l) poke()
      }
    }
    return a
  }, [S, poke, showFeedback, showSeekFx, exitFullscreen, goToVideo, navigate])

  // ------------------------------------------------------------------ volume init / remember
  useEffect(() => {
    if (!video) return
    const s = S.current.settings
    const saved = readLocal<{ volume: number; muted: boolean } | null>(VOLUME_KEY, null)
    if (s.rememberVolume && saved && Number.isFinite(saved.volume)) {
      video.volume = clamp(saved.volume, 0, 1)
      video.muted = !!saved.muted
    } else {
      video.volume = clamp(s.defaultVolume ?? 1, 0, 1)
    }
  }, [video, S])

  useEffect(() => {
    if (!video || settings.rememberVolume) return
    video.volume = clamp(settings.defaultVolume ?? 1, 0, 1)
  }, [video, settings.rememberVolume, settings.defaultVolume])

  // ------------------------------------------------------------------ loop / playing flag / hidden mode
  useEffect(() => {
    if (video) video.loop = loop && !engine.isLive
  }, [video, loop, engine.isLive])

  useEffect(() => {
    usePlayerStore.getState().setPlaying(!!details && !media.paused)
  }, [media.paused, details])

  useEffect(() => {
    if (mode === 'hidden' && video && !video.paused) video.pause()
    if (mode !== 'page') {
      setMenuState(null)
      setQueueOpenState(false)
      if (document.fullscreenElement) void exitFullscreen()
    }
  }, [mode, video, exitFullscreen])

  // ------------------------------------------------------------------ per-video reset
  const loadId = current?.loadId
  const pendingSeekRef = useRef<number | null>(null)
  useEffect(() => {
    setUpNext(null)
    setMenuState(null)
    pendingSeekRef.current = null
    poke()
  }, [loadId, poke])

  // ------------------------------------------------------------------ external seeks (chapters, timestamps…)
  useEffect(() => {
    playerBridge.seek = (sec: number) => {
      if (playerBridge.embedSeek) return playerBridge.embedSeek(sec)
      const v = videoRef.current
      if (!v || !S.current.details) {
        playerBridge.pendingSeek = sec
        return
      }
      if (v.readyState >= 1 && S.current.engine.status === 'ready') actions.seek(sec)
      else pendingSeekRef.current = sec
    }
    return () => {
      playerBridge.seek = null
    }
  }, [actions, S])

  useEffect(() => {
    if (engine.status !== 'ready' || pendingSeekRef.current === null) return
    const sec = pendingSeekRef.current
    pendingSeekRef.current = null
    actions.seek(sec)
  }, [engine.status, actions])

  // ------------------------------------------------------------------ route ↔ mode
  useEffect(() => {
    const id = watchIdFromPath(location.pathname)
    if (!id) lastNonWatchPath = location.pathname + location.search
    const st = usePlayerStore.getState()
    if (!st.current || id) return
    if (st.mode === 'page') {
      const status = S.current.engine.status
      const playable = status === 'ready' || status === 'loading'
      if (S.current.settings.miniPlayerOnNavigate && playable) st.setMode('mini')
      else st.close()
    }
  }, [location.pathname, location.search, S])

  // Expanding from the mini player: switch to page mode once the watch page's slot exists.
  useEffect(() => {
    const id = watchIdFromPath(location.pathname)
    const st = usePlayerStore.getState()
    if (st.current && st.mode === 'mini' && slot && id === st.current.details.id) st.setMode('page')
  }, [slot, location.pathname])

  // ------------------------------------------------------------------ pause on minimize
  useEffect(() => {
    const onVis = (): void => {
      const v = videoRef.current
      if (document.hidden && S.current.settings.pauseOnMinimize && v && !v.paused && !document.pictureInPictureElement) v.pause()
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [S])

  // ------------------------------------------------------------------ ended → up next
  useEffect(() => {
    if (!video) return
    const onEnded = (): void => {
      const st = usePlayerStore.getState()
      if (st.loop || !st.current) return
      const next = st.peekNext()
      if (!next) return
      const q = st.queue
      const inQueue = !!q && q.items.some((it) => it.id === next.id)
      const auto = inQueue ? (q?.id === ADHOC_QUEUE_ID ? true : S.current.settings.autoplayPlaylists) : st.autoplayNext
      setUpNext({ item: next, countdown: auto })
    }
    const onResume = (): void => setUpNext(null)
    video.addEventListener('ended', onEnded)
    video.addEventListener('play', onResume)
    video.addEventListener('emptied', onResume)
    return () => {
      video.removeEventListener('ended', onEnded)
      video.removeEventListener('play', onResume)
      video.removeEventListener('emptied', onResume)
    }
  }, [video, S])

  // ------------------------------------------------------------------ visibility (for arrow-key volume)
  const visibleRef = useRef(true)
  useEffect(() => {
    const el = surfaceRef.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) visibleRef.current = e.intersectionRatio >= 0.35
      },
      { threshold: [0, 0.35, 1] }
    )
    io.observe(el)
    return () => io.disconnect()
  }, [])

  // ------------------------------------------------------------------ wheel volume
  useEffect(() => {
    if (!stageEl) return
    const onWheel = (e: WheelEvent): void => {
      if (!S.current.settings.scrollVolume || e.deltaY === 0 || e.ctrlKey) return
      const v = videoRef.current
      if (!v) return
      e.preventDefault()
      const level = v.muted ? 0 : v.volume
      actions.setVolume(level + (e.deltaY < 0 ? 0.05 : -0.05), true)
    }
    stageEl.addEventListener('wheel', onWheel, { passive: false })
    return () => stageEl.removeEventListener('wheel', onWheel)
  }, [stageEl, actions, S])

  // ------------------------------------------------------------------ keyboard shortcuts
  const onWatchRoute = watchIdFromPath(location.pathname) !== null
  const step = (): number => S.current.settings.seekStepSeconds || 5
  const longStep = (): number => Math.max(10, step() * 2)
  const volumeLevel = (): number => {
    const v = videoRef.current
    return v ? (v.muted ? 0 : v.volume) : 0
  }
  const volumeKeysAllowed = (): boolean => S.current.fullscreen || visibleRef.current
  const shortcutHandlers: ShortcutHandlers = {
    playPause: () => actions.togglePlay(),
    playPauseAlt: () => actions.togglePlay(),
    seekBack: () => actions.seekBy(-step(), true),
    seekForward: () => actions.seekBy(step(), true),
    seekBackLong: () => actions.seekBy(-longStep(), true),
    seekForwardLong: () => actions.seekBy(longStep(), true),
    volumeUp: () => {
      if (!volumeKeysAllowed()) return false
      actions.setVolume(volumeLevel() + 0.05, true)
    },
    volumeDown: () => {
      if (!volumeKeysAllowed()) return false
      actions.setVolume(volumeLevel() - 0.05, true)
    },
    mute: () => actions.toggleMute(),
    fullscreen: () => {
      if (S.current.mode !== 'page') return false
      actions.toggleFullscreen()
    },
    theater: () => {
      if (S.current.mode !== 'page' || S.current.fullscreen) return false
      actions.toggleTheater()
    },
    miniPlayer: () => actions.toggleMini(),
    pip: () => {
      if (S.current.engine.audioOnly) return false
      actions.togglePip()
    },
    captions: () => S.current.captions.toggle(),
    speedUp: () => {
      const s = S.current.settings
      const v = videoRef.current
      if (!v) return
      actions.setRate(Math.min(Math.max(1, s.maxSpeed || 2), v.playbackRate + (s.speedStep || 0.25)), true)
    },
    speedDown: () => {
      const s = S.current.settings
      const v = videoRef.current
      if (!v) return
      const stepSize = s.speedStep || 0.25
      actions.setRate(Math.max(Math.min(0.25, stepSize), v.playbackRate - stepSize), true)
    },
    nextVideo: () => {
      if (!usePlayerStore.getState().peekNext()) return false
      actions.nextVideo()
    },
    prevVideo: () => actions.prevVideo(),
    nextChapter: () => actions.nextChapter(),
    prevChapter: () => actions.prevChapter(),
    abMarkA: () => {
      const v = videoRef.current
      if (!v) return false
      useTools.getState().markA(v.currentTime)
      showFeedback('rate', `A ${formatTime(v.currentTime)}`)
    },
    abMarkB: () => {
      const v = videoRef.current
      if (!v) return false
      const tools = useTools.getState()
      if (tools.ab.a === null) tools.markA(0)
      tools.markB(v.currentTime)
      showFeedback('rate', `B ${formatTime(v.currentTime)}`)
    },
    abClear: () => {
      if (useTools.getState().ab.a === null) return false
      useTools.getState().clearAb()
      showFeedback('rate', S.current.t('x.ab.clear'))
    },
    frameForward: () => {
      if (!videoRef.current?.paused) return false
      actions.frameStep(1)
    },
    frameBack: () => {
      if (!videoRef.current?.paused) return false
      actions.frameStep(-1)
    },
    screenshot: () => {
      if (S.current.engine.audioOnly) return false
      actions.screenshot()
    },
    loop: () => actions.toggleLoop(),
    stats: () => {
      if (S.current.mode !== 'page') return false
      actions.toggleStats()
    },
    skipSegment: () => {
      const sb = S.current.sponsor
      if (sb.activeManual) {
        sb.skip(sb.activeManual)
        return
      }
      if (sb.showPoiButton) {
        sb.jumpToPoi()
        return
      }
      return false
    }
  }
  usePlayerShortcuts(shortcutHandlers, {
    enabled: !!details && (mode === 'mini' || (mode === 'page' && onWatchRoute)),
    mini: mode === 'mini',
    onDigit: (d) => {
      if (S.current.engine.isLive) return
      const v = videoRef.current
      const dur = v && Number.isFinite(v.duration) && v.duration > 0 ? v.duration : (S.current.details?.duration ?? 0)
      if (dur > 0) actions.seek((dur * d) / 10)
    }
  })

  // ------------------------------------------------------------------ media session (OS media keys)
  useMediaSession(
    video,
    details,
    {
      play: actions.play,
      pause: actions.pause,
      next: actions.nextVideo,
      prev: actions.prevVideo,
      seekBy: (d) => actions.seekBy(d),
      seekTo: (time) => actions.seek(time)
    },
    { hasNext: !!nextItem, hasPrev: !!details, seekStep: settings.seekStepSeconds || 5 }
  )

  // ------------------------------------------------------------------ audio fx (EQ / leveler)
  const eqGainsKey = (settings.audioEqGains ?? []).join(',')
  useEffect(() => {
    applyAudioFx(video, {
      eqEnabled: settings.audioEqEnabled,
      gains: eqGainsKey ? eqGainsKey.split(',').map(Number) : [],
      normalize: settings.audioNormalize
    })
  }, [video, settings.audioEqEnabled, eqGainsKey, settings.audioNormalize])

  // ------------------------------------------------------------------ A-B repeat
  useEffect(() => {
    useTools.getState().clearAb()
  }, [details?.id])
  useEffect(() => {
    if (!video) return
    const onTime = (): void => {
      const { a, b } = useTools.getState().ab
      if (a === null || b === null) return
      if (video.currentTime >= b || video.currentTime < a - 1) video.currentTime = a
    }
    video.addEventListener('timeupdate', onTime)
    return () => video.removeEventListener('timeupdate', onTime)
  }, [video])

  // ------------------------------------------------------------------ per-channel speed
  const channelSpeed = details?.channelId ? settings.channelSpeeds?.[details.channelId] : undefined
  const speedAppliedFor = useRef<string | null>(null)
  useEffect(() => {
    if (!video || !details || engine.status !== 'ready' || !channelSpeed) return
    if (speedAppliedFor.current === details.id) return
    speedAppliedFor.current = details.id
    video.playbackRate = channelSpeed
  }, [video, details, engine.status, channelSpeed])

  // ------------------------------------------------------------------ tray now-playing + controls
  const trayInfo = details
    ? { videoId: details.id, title: details.title, channel: details.channelName, playing: !media.paused && !media.ended, hasNext: !!nextItem }
    : null
  const trayKey = trayInfo ? JSON.stringify(trayInfo) : ''
  useEffect(() => {
    void api.app.setNowPlaying(trayKey ? JSON.parse(trayKey) : null).catch(() => undefined)
  }, [trayKey])
  useEffect(() => () => void api.app.setNowPlaying(null).catch(() => undefined), [])
  const actionsRef = useLatest(actions)
  useEffect(
    () =>
      api.on('player:command', (cmd) => {
        const a = actionsRef.current
        if (cmd === 'toggle') a.togglePlay()
        else if (cmd === 'next') a.nextVideo()
        else if (cmd === 'prev') a.prevVideo()
      }),
    [actionsRef]
  )

  // ------------------------------------------------------------------ stage gestures
  const pointerTypeRef = useRef('mouse')
  const tapRef = useRef<{ at: number; timer: number } | null>(null)
  useEffect(() => () => window.clearTimeout(tapRef.current?.timer), [])

  const zoneOf = (clientX: number): 'left' | 'center' | 'right' => {
    const r = surfaceRef.current?.getBoundingClientRect()
    if (!r || r.width === 0) return 'center'
    const x = (clientX - r.left) / r.width
    return x < 0.3 ? 'left' : x > 0.7 ? 'right' : 'center'
  }

  const setMenu = useCallback((page: MenuPage | null) => {
    if (page === null) menuClosedAt.current = performance.now()
    else setQueueOpenState(false)
    setMenuState(page)
  }, [])

  const onStagePointerDown = (e: ReactPointerEvent<HTMLDivElement>): void => {
    pointerTypeRef.current = e.pointerType || 'mouse'
  }

  const onStageClick = (e: ReactMouseEvent<HTMLDivElement>): void => {
    const s = S.current
    if (s.mode === 'mini') {
      actions.togglePlay()
      return
    }
    if (performance.now() - menuClosedAt.current < 350) return
    if (s.menu) {
      setMenu(null)
      return
    }
    if (s.queueOpen) {
      setQueueOpenState(false)
      return
    }
    if (pointerTypeRef.current === 'touch') {
      const now = performance.now()
      const tap = tapRef.current
      if (tap && now - tap.at < 320) {
        window.clearTimeout(tap.timer)
        tapRef.current = null
        const zone = zoneOf(e.clientX)
        if (zone === 'left') actions.seekBy(-step(), true)
        else if (zone === 'right') actions.seekBy(step(), true)
        else actions.togglePlay()
        return
      }
      const timer = window.setTimeout(() => {
        tapRef.current = null
        if (S.current.controlsVisible && !S.current.media.paused) {
          window.clearTimeout(hideTimer.current)
          setActive(false)
        } else poke()
      }, 320)
      tapRef.current = { at: now, timer }
      return
    }
    actions.togglePlay()
  }

  const onStageDoubleClick = (e: ReactMouseEvent<HTMLDivElement>): void => {
    const s = S.current
    if (s.mode === 'mini') {
      actions.expand()
      return
    }
    if (pointerTypeRef.current === 'touch') return
    if (s.settings.doubleClickFullscreen) {
      actions.toggleFullscreen()
      return
    }
    const zone = zoneOf(e.clientX)
    if (zone === 'left') actions.seekBy(-step(), true)
    else if (zone === 'right') actions.seekBy(step(), true)
  }

  const onContextMenu = (e: ReactMouseEvent<HTMLDivElement>): void => {
    const s = S.current
    const d = s.details
    // The app context menu is not painted inside element fullscreen.
    if (!d || s.fullscreen || s.mode !== 'page') {
      e.preventDefault()
      return
    }
    const tt = s.t
    const copy = (url: string): void => {
      copyText(url)
        .then(() => toast(tt('player.ctx.copied'), { type: 'success', duration: 2500 }))
        .catch(() => toast(tt('player.ctx.copyFailed'), { type: 'error' }))
    }
    const now = videoRef.current?.currentTime ?? 0
    const live = s.engine.isLive
    const items: MenuItem[] = [
      { label: tt('player.loop'), icon: <Repeat size={16} />, checked: usePlayerStore.getState().loop, onClick: actions.toggleLoop, disabled: live },
      { label: tt('player.ctx.copyLink'), icon: <Link2 size={16} />, onClick: () => copy(youtubeVideoUrl(d.id)), divider: true },
      { label: tt('player.ctx.copyLinkTime'), icon: <Clock size={16} />, onClick: () => copy(youtubeVideoUrl(d.id, now)), disabled: live },
      { label: tt('player.screenshot'), icon: <Camera size={16} />, onClick: actions.screenshot, disabled: s.engine.audioOnly, divider: true },
      { label: tt('player.pip'), icon: <PictureInPicture2 size={16} />, onClick: actions.togglePip, disabled: s.engine.audioOnly },
      { label: tt('player.stats'), icon: <ChartBar size={16} />, checked: statsOpen, onClick: actions.toggleStats },
      { label: tt('player.openYoutube'), icon: <ExternalLink size={16} />, onClick: actions.openOnYouTube, divider: true }
    ]
    openContextMenu(e, items)
  }

  // ------------------------------------------------------------------ context value
  const ui: PlayerUi = useMemo(
    () => ({
      fullscreen,
      controlsVisible,
      statsOpen,
      menu,
      setMenu,
      queueOpen,
      setQueueOpen: (open: boolean) => {
        setQueueOpenState(open)
        if (open) setMenuState(null)
      },
      showRemaining,
      toggleRemaining: () =>
        setShowRemaining((v) => {
          writeLocal(REMAINING_KEY, !v)
          return !v
        })
    }),
    [fullscreen, controlsVisible, statsOpen, menu, setMenu, queueOpen, showRemaining]
  )

  const ctx: PlayerContextValue | null = details
    ? {
        video,
        details,
        media,
        engine,
        sponsor,
        captions,
        actions,
        ui,
        settings,
        t,
        mode,
        theater,
        loop,
        autoplayNext,
        queue,
        nextItem,
        hasPrev,
        chapters,
        currentChapter,
        sleepRemaining
      }
    : null

  const status = engine.status
  const embedded = status === 'embed'
  const blockedStatus = status === 'error' || status === 'unplayable' || status === 'upcoming' || embedded
  const showSpinner = !blockedStatus && (status === 'loading' || media.waiting || (media.seeking && !media.paused))
  const showBigPlay = mode === 'page' && status === 'ready' && media.paused && !media.started && !media.waiting && !upNext
  const ambientActive = settings.ambientMode && mode === 'page' && !fullscreen && !engine.audioOnly && !!details && media.started
  const poster = details && !engine.audioOnly ? bestThumbnailUrl(details.thumbnails, 1280) : undefined
  const seekLabel = seekFx ? `${seekFx.side === 'left' ? '−' : '+'}${t('player.seconds', { n: Math.round(seekFx.amount) })}` : ''

  return (
    <div className={styles.frame} data-player-root>
      <AmbientGlow video={video} active={ambientActive} />
      <div
        ref={surfaceRef}
        className={cx(
          styles.surface,
          mode === 'mini' && styles.mini,
          mode === 'page' && theater && styles.theater,
          fullscreen && styles.fullscreen,
          mode === 'page' && !controlsVisible && styles.hideCursor
        )}
        onPointerMove={(e) => {
          if (e.pointerType === 'mouse' && mode === 'page') poke()
        }}
        onPointerLeave={() => {
          if (mode !== 'page' || !videoRef.current || videoRef.current.paused) return
          window.clearTimeout(hideTimer.current)
          hideTimer.current = window.setTimeout(() => setActive(false), 500)
        }}
        onContextMenu={onContextMenu}
      >
        <video
          ref={setVideoEl}
          className={cx(styles.video, engine.audioOnly && styles.videoHidden)}
          playsInline
          preload="auto"
          crossOrigin="anonymous"
          poster={poster}
          disableRemotePlayback
        />

        {details && ctx && (
          <PlayerContext.Provider value={ctx}>
            {engine.audioOnly && !embedded && <AudioArtwork details={details} playing={!media.paused} />}
            {embedded && (
              <EmbedPlayer
                details={details}
                start={engine.embedStart ?? 0}
                autoplay={engine.embedAutoplay !== false}
                compact={mode === 'mini'}
                loop={loop}
                segments={sponsor.segments}
                onEnded={() => {
                  if (autoplayNext && nextItem) actions.nextVideo()
                }}
                onExit={engine.exitEmbed}
              />
            )}

            <div
              ref={setStageEl}
              className={styles.stage}
              style={embedded ? { display: 'none' } : undefined}
              onPointerDown={onStagePointerDown}
              onClick={onStageClick}
              onDoubleClick={onStageDoubleClick}
              aria-hidden
            />

            {!embedded && <CaptionOverlay lifted={mode === 'page' && controlsVisible} />}
            <BufferSpinner show={showSpinner} />
            <CenterFeedback event={feedback} />
            <SeekRipple fx={seekFx} label={seekLabel} />

            {showBigPlay && (
              <button type="button" className={styles.bigPlay} onClick={actions.togglePlay} aria-label={t('player.play')}>
                <Play size={34} fill="currentColor" />
              </button>
            )}

            {mode === 'page' && fullscreen && (
              <div className={cx(styles.topBar, !controlsVisible && styles.topBarHidden)}>
                <div className={styles.topTitle} title={details.title}>
                  {details.title}
                </div>
                <div className={styles.topChannel}>{details.channelName}</div>
              </div>
            )}

            {mode === 'page' && !blockedStatus && <SegmentButtons lifted={controlsVisible} />}
            {mode === 'page' && !blockedStatus && (
              <div className={cx(styles.chrome, !controlsVisible && styles.chromeHidden)}>
                <ControlBar />
              </div>
            )}
            {mode === 'page' && !embedded && <SettingsMenu />}
            {mode === 'page' && statsOpen && <StatsOverlay />}
            {mode === 'page' && <QueuePanel />}
            {mode === 'mini' && <MiniControls />}

            {upNext && !loop && (
              <UpNextCard
                key={upNext.item.id}
                item={upNext.item}
                countdown={upNext.countdown}
                compact={mode === 'mini'}
                t={t}
                onPlay={actions.nextVideo}
                onCancel={() => setUpNext(null)}
              />
            )}

            {mode === 'page' && <UpcomingOverlay />}
            {mode === 'page' && !embedded && <ErrorOverlay />}
            <NoticeStack label={t('player.notice.dismiss')} />
          </PlayerContext.Provider>
        )}
      </div>
    </div>
  )
}
