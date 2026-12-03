import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { createPortal } from 'react-dom'
import { Volume2, VolumeX } from 'lucide-react'
import type { StreamFormat } from '@shared/types'
import { useT } from '../i18n'
import { api } from '../lib/api'
import { previewFrames } from '../lib/thumbnails'
import { getSettings } from '../store/settings'
import styles from './LongPressPreview.module.css'

// ============================================================================
// Press and hold a video thumbnail → a floating preview plays (muted by default).
// Click it to open the video; click outside or press Esc to close. Works on any card that renders
// <article data-video-id> with the thumbnail link inside.
// ============================================================================

const HOLD_MS = 420
const MOVE_TOLERANCE = 8

interface PreviewState {
  id: string
  title: string
  rect: DOMRect
}

function pickMuxed(formats: StreamFormat[]): StreamFormat | undefined {
  const muxed = formats.filter((f) => f.type === 'muxed' && f.url).sort((a, b) => (a.height ?? 0) - (b.height ?? 0))
  return muxed.find((f) => (f.height ?? 0) >= 360) ?? muxed[muxed.length - 1]
}

let mutedPref = true

function Preview({ state, onOpen }: { state: PreviewState; onOpen(): void }): ReactNode {
  const t = useT()
  const [src, setSrc] = useState<string | null>(null)
  const [frames, setFrames] = useState<string[] | null>(null)
  const [frame, setFrame] = useState(0)
  const [muted, setMuted] = useState(mutedPref)
  const [progress, setProgress] = useState(0)
  const videoRef = useRef<HTMLVideoElement>(null)

  useEffect(() => {
    let alive = true
    api.yt
      .streams(state.id)
      .then((s) => {
        if (!alive) return
        const f = pickMuxed(s.formats ?? [])
        if (f) setSrc(f.url)
        else setFrames(previewFrames(state.id))
      })
      .catch(() => alive && setFrames(previewFrames(state.id)))
    return () => {
      alive = false
    }
  }, [state.id])

  useEffect(() => {
    if (!frames) return
    const id = setInterval(() => setFrame((f) => (f + 1) % frames.length), 700)
    return () => clearInterval(id)
  }, [frames])

  const width = Math.min(560, window.innerWidth - 32)
  const height = (width * 9) / 16 + 44
  const cx = state.rect.left + state.rect.width / 2
  const cy = state.rect.top + state.rect.height / 2
  const left = Math.max(16, Math.min(window.innerWidth - width - 16, cx - width / 2))
  const top = Math.max(16, Math.min(window.innerHeight - height - 16, cy - height / 2))

  return createPortal(
    <div className={styles.preview} data-lp-keep style={{ left, top, width }} role="dialog" aria-label={t('x.lp.title')}>
      <div className={styles.media} onClick={onOpen}>
        {src ? (
          <video
            ref={videoRef}
            src={src}
            autoPlay
            muted={muted}
            playsInline
            onLoadedMetadata={(e) => {
              const v = e.currentTarget
              if (Number.isFinite(v.duration) && v.duration > 60) v.currentTime = v.duration * 0.15
              v.volume = Math.min(1, getSettings().defaultVolume ?? 1)
            }}
            onTimeUpdate={(e) => {
              const v = e.currentTarget
              if (v.duration) setProgress(v.currentTime / v.duration)
            }}
          />
        ) : frames ? (
          <img src={frames[frame]} alt="" referrerPolicy="no-referrer" />
        ) : (
          <span className={styles.loading} />
        )}
        {src && <span className={styles.progress} style={{ width: `${progress * 100}%` }} />}
      </div>
      <div className={styles.bar}>
        <span className={styles.title}>{state.title}</span>
        {src && (
          <button
            type="button"
            className={styles.mute}
            data-lp-keep
            onClick={() => {
              mutedPref = !muted
              setMuted(!muted)
            }}
            aria-label={muted ? t('x.lp.unmute') : t('x.lp.mute')}
          >
            {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>
        )}
        <span className={styles.hint}>{t('x.lp.hint')}</span>
      </div>
    </div>,
    document.body
  )
}

export default function LongPressPreview(): ReactNode {
  const navigate = useNavigate()
  const location = useLocation()
  const [state, setState] = useState<PreviewState | null>(null)
  const stateRef = useRef<PreviewState | null>(null)
  stateRef.current = state

  // any navigation closes the preview
  useEffect(() => setState(null), [location.pathname, location.search])

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    let start: { x: number; y: number } | null = null
    let suppressClick = false

    const cancel = (): void => {
      if (timer) clearTimeout(timer)
      timer = undefined
      start = null
    }
    const onDown = (e: PointerEvent): void => {
      const target = e.target as HTMLElement | null
      if (stateRef.current && !target?.closest('[data-lp-keep]')) {
        setState(null)
        suppressClick = true
        return
      }
      if (e.button !== 0 || !getSettings().longPressPreview) return
      const card = target?.closest<HTMLElement>('article[data-video-id]')
      const thumb = target?.closest<HTMLElement>('a')
      if (!card || !thumb || !thumb.querySelector('img')) return
      const id = card.dataset.videoId
      if (!id) return
      start = { x: e.clientX, y: e.clientY }
      timer = setTimeout(() => {
        timer = undefined
        suppressClick = true
        const title = card.querySelector<HTMLElement>('a[title]')?.getAttribute('title') ?? ''
        setState({ id, title, rect: thumb.getBoundingClientRect() })
      }, HOLD_MS)
    }
    const onMove = (e: PointerEvent): void => {
      if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > MOVE_TOLERANCE) cancel()
    }
    const onUp = (): void => cancel()
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && stateRef.current) {
        e.preventDefault()
        e.stopPropagation()
        setState(null)
      }
    }
    const onClick = (e: MouseEvent): void => {
      if (suppressClick) {
        suppressClick = false
        e.preventDefault()
        e.stopPropagation()
      }
    }
    const onDrag = (e: DragEvent): void => {
      if (timer || stateRef.current) e.preventDefault()
    }
    document.addEventListener('pointerdown', onDown, true)
    document.addEventListener('pointermove', onMove, true)
    document.addEventListener('pointerup', onUp, true)
    document.addEventListener('pointercancel', onUp, true)
    document.addEventListener('click', onClick, true)
    document.addEventListener('dragstart', onDrag, true)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('blur', () => setState(null))
    return () => {
      cancel()
      document.removeEventListener('pointerdown', onDown, true)
      document.removeEventListener('pointermove', onMove, true)
      document.removeEventListener('pointerup', onUp, true)
      document.removeEventListener('pointercancel', onUp, true)
      document.removeEventListener('click', onClick, true)
      document.removeEventListener('dragstart', onDrag, true)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [])

  return state ? (
    <Preview
      key={state.id}
      state={state}
      onOpen={() => {
        setState(null)
        navigate(`/watch/${encodeURIComponent(state.id)}`)
      }}
    />
  ) : null
}
