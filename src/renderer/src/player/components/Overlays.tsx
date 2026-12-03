import { useEffect, useState } from 'react'
import {
  CircleAlert,
  Clock,
  ExternalLink,
  FastForward,
  Pause,
  Play,
  RotateCcw,
  Rewind,
  SkipForward,
  Star,
  Volume1,
  Volume2,
  VolumeX
} from 'lucide-react'
import type { VideoDetails } from '@shared/types'
import { usePlayer } from '../context'
import { bestThumbnailUrl } from '../store'
import { cx } from '../utils'
import styles from './Overlays.module.css'

// ---------------------------------------------------------------------------
// Center feedback (play/pause/volume/speed) and double-tap seek ripples
// ---------------------------------------------------------------------------

export type FeedbackKind = 'play' | 'pause' | 'volume' | 'mute' | 'rate' | 'text'

export interface FeedbackEvent {
  key: number
  kind: FeedbackKind
  text?: string
  value?: number
}

export interface SeekFx {
  key: number
  side: 'left' | 'right'
  amount: number
}

export function CenterFeedback({ event }: { event: FeedbackEvent | null }) {
  if (!event) return null
  const big = event.kind === 'play' || event.kind === 'pause'
  let icon = null
  if (event.kind === 'play') icon = <Play size={34} fill="currentColor" />
  else if (event.kind === 'pause') icon = <Pause size={34} fill="currentColor" />
  if (big) {
    return (
      <div key={event.key} className={styles.centerFx} aria-hidden>
        <div className={styles.centerBubble}>{icon}</div>
      </div>
    )
  }
  const VolIcon = event.kind === 'mute' || event.value === 0 ? VolumeX : (event.value ?? 1) < 0.5 ? Volume1 : Volume2
  return (
    <div key={event.key} className={styles.pillFx} aria-live="polite">
      {(event.kind === 'volume' || event.kind === 'mute') && <VolIcon size={18} />}
      {event.kind === 'rate' && <FastForward size={18} />}
      <span>{event.text}</span>
      {event.kind === 'volume' && event.value !== undefined && (
        <span className={styles.pillBar}>
          <span style={{ width: `${Math.round(event.value * 100)}%` }} />
        </span>
      )}
    </div>
  )
}

export function SeekRipple({ fx, label }: { fx: SeekFx | null; label: string }) {
  if (!fx) return null
  return (
    <div key={fx.key} className={cx(styles.ripple, fx.side === 'left' ? styles.rippleLeft : styles.rippleRight)} aria-hidden>
      <div className={styles.rippleCircle} />
      <div className={styles.rippleContent}>
        <div className={styles.rippleArrows}>{fx.side === 'left' ? <Rewind size={22} fill="currentColor" /> : <FastForward size={22} fill="currentColor" />}</div>
        <span>{label}</span>
      </div>
    </div>
  )
}

export function BufferSpinner({ show }: { show: boolean }) {
  if (!show) return null
  return (
    <div className={styles.spinnerWrap} aria-hidden>
      <div className={styles.spinner} />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Captions
// ---------------------------------------------------------------------------

export function CaptionOverlay({ lifted }: { lifted: boolean }) {
  const { captions, settings } = usePlayer()
  if (!captions.active || (captions.lines.length === 0 && captions.lines2.length === 0)) return null
  const style = {
    color: settings.captionColor || '#fff',
    background: `rgba(8, 8, 8, ${settings.captionBackgroundOpacity})`,
    fontSize: `calc(clamp(14px, 2.4cqw, 34px) * ${(settings.captionFontSize || 100) / 100})`
  }
  return (
    <div className={cx(styles.captions, lifted && styles.captionsLifted)} aria-live="polite">
      {captions.lines.map((line, i) => (
        <span key={`${i}-${line}`} className={styles.captionLine} style={style}>
          {line}
        </span>
      ))}
      {captions.lines2.map((line, i) => (
        <span key={`b${i}-${line}`} className={cx(styles.captionLine, styles.captionSecond)} style={{ ...style, fontSize: `calc(${style.fontSize} * 0.82)` }}>
          {line}
        </span>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------------------
// SponsorBlock skip / highlight buttons
// ---------------------------------------------------------------------------

export function SegmentButtons({ lifted }: { lifted: boolean }) {
  const { sponsor, t, settings } = usePlayer()
  const seg = sponsor.activeManual
  if (!seg && !sponsor.showPoiButton) return null
  return (
    <div className={cx(styles.segButtons, lifted && styles.segButtonsLifted)} onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      {seg && (
        <button type="button" className={styles.segBtn} onClick={() => sponsor.skip(seg)} style={{ ['--sb-color' as string]: settings.sponsorBlockColors[seg.category] }}>
          <span className={styles.segDot} />
          <span>{t('player.sb.skip', { category: t(`player.sb.cat.${seg.category}`) })}</span>
          <SkipForward size={16} fill="currentColor" />
          {settings.shortcuts.skipSegment && <kbd className={styles.kbd}>{settings.shortcuts.skipSegment === 'Enter' ? '↵' : settings.shortcuts.skipSegment}</kbd>}
        </button>
      )}
      {sponsor.showPoiButton && sponsor.poi && (
        <button
          type="button"
          className={styles.segBtn}
          onClick={sponsor.jumpToPoi}
          style={{ ['--sb-color' as string]: settings.sponsorBlockColors.poi_highlight }}
        >
          <Star size={15} fill="currentColor" />
          <span>{t('player.sb.jumpHighlight')}</span>
        </button>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Error / unplayable / upcoming
// ---------------------------------------------------------------------------

export function ErrorOverlay() {
  const { engine, t, actions, details } = usePlayer()
  if (engine.status !== 'error' && engine.status !== 'unplayable') return null
  const thumb = bestThumbnailUrl(details.thumbnails, 640)
  return (
    <div className={styles.blocker} onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      {thumb && <div className={styles.blockerBg} style={{ backgroundImage: `url("${thumb}")` }} />}
      <div className={styles.blockerCard} role="alert">
        <div className={styles.blockerIcon}>
          <CircleAlert size={30} />
        </div>
        <h3 className={styles.blockerTitle}>{engine.status === 'unplayable' ? t('player.error.unplayable') : t('player.error.title')}</h3>
        {engine.error && <p className={styles.blockerText}>{engine.error}</p>}
        <div className={styles.blockerActions}>
          <button type="button" className={styles.primaryBtn} onClick={engine.retry}>
            <RotateCcw size={16} />
            {t('player.error.retry')}
          </button>
          <button type="button" className={styles.ghostBtn} onClick={actions.openOnYouTube}>
            <ExternalLink size={16} />
            {t('player.openYoutube')}
          </button>
        </div>
      </div>
    </div>
  )
}

function useCountdown(target: number | undefined): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!target) return
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [target])
  return target ? Math.max(0, target - now) : 0
}

export function UpcomingOverlay() {
  const { engine, t, details, settings } = usePlayer()
  const remaining = useCountdown(details.premiereTimestamp)
  if (engine.status !== 'upcoming') return null
  const thumb = bestThumbnailUrl(details.thumbnails, 640)
  const date = details.premiereTimestamp
    ? new Date(details.premiereTimestamp).toLocaleString(settings.language === 'tr' ? 'tr-TR' : 'en-US', {
        dateStyle: 'full',
        timeStyle: 'short'
      })
    : null
  const s = Math.floor(remaining / 1000)
  const d = Math.floor(s / 86400)
  const h = Math.floor((s % 86400) / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  const countdown = d > 0 ? t('player.upcoming.days', { d, h }) : `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
  return (
    <div className={styles.blocker}>
      {thumb && <div className={styles.blockerBg} style={{ backgroundImage: `url("${thumb}")` }} />}
      <div className={styles.blockerCard}>
        <div className={styles.blockerIcon}>
          <Clock size={30} />
        </div>
        <h3 className={styles.blockerTitle}>{t('player.upcoming.title')}</h3>
        {date && <p className={styles.blockerText}>{t('player.upcoming.at', { date })}</p>}
        {remaining > 0 && <div className={styles.countdown}>{countdown}</div>}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Audio-only artwork
// ---------------------------------------------------------------------------

export function AudioArtwork({ details, playing }: { details: VideoDetails; playing: boolean }) {
  const thumb = bestThumbnailUrl(details.thumbnails, 480) ?? `https://i.ytimg.com/vi/${details.id}/hqdefault.jpg`
  return (
    <div className={styles.artwork} aria-hidden>
      <div className={styles.artworkBg} style={{ backgroundImage: `url("${thumb}")` }} />
      <div className={styles.artworkInner}>
        <div className={cx(styles.artworkCover, playing && styles.artworkPlaying)} style={{ backgroundImage: `url("${thumb}")` }} />
        <div className={styles.artworkMeta}>
          <div className={styles.artworkTitle}>{details.title}</div>
          <div className={styles.artworkChannel}>{details.channelName}</div>
          <div className={cx(styles.eq, playing && styles.eqOn)}>
            <span />
            <span />
            <span />
            <span />
            <span />
          </div>
        </div>
      </div>
    </div>
  )
}
