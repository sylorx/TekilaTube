import type { ReactNode } from 'react'
import {
  ChevronRight,
  Captions,
  ListVideo,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  RectangleHorizontal,
  RotateCcw,
  Settings as SettingsIcon,
  SkipBack,
  SkipForward,
  SquareStack
} from 'lucide-react'
import { usePlayer } from '../context'
import { cx, formatTime, shortcutLabel } from '../utils'
import SeekBar from './SeekBar'
import VolumeControl from './VolumeControl'
import styles from './ControlBar.module.css'

interface CtrlProps {
  label: string
  shortcut?: string
  onClick(): void
  active?: boolean
  disabled?: boolean
  children: ReactNode
  className?: string
  pressed?: boolean
  expanded?: boolean
}

export function CtrlButton({ label, shortcut, onClick, active, disabled, children, className, pressed, expanded }: CtrlProps) {
  const tip = shortcut ? `${label} (${shortcutLabel(shortcut)})` : label
  return (
    <button
      type="button"
      className={cx(styles.btn, active && styles.btnActive, className)}
      onPointerDown={(e) => e.preventDefault()}
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      aria-pressed={pressed}
      aria-expanded={expanded}
      data-tip={tip}
    >
      {children}
    </button>
  )
}

export default function ControlBar() {
  const p = usePlayer()
  const { media, actions, t, settings, engine, ui, captions, details, sponsor, currentChapter, nextItem, hasPrev, queue } = p
  const sc = settings.shortcuts
  const live = engine.isLive
  const range = engine.seekRange()
  const duration = range.end - range.start
  const position = media.currentTime - range.start
  const atLiveEdge = live && range.end - media.currentTime < 12
  const ended = media.ended
  const playLabel = ended ? t('player.replay') : media.paused ? t('player.play') : t('player.pause')
  const fullLabel = sponsor.full ? t(`player.sb.full.${sponsor.full.category}`) : null

  return (
    <div className={styles.bar} onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <SeekBar />
      <div className={styles.row}>
        <div className={styles.group}>
          {hasPrev && (
            <CtrlButton label={t('player.prev')} shortcut={sc.prevVideo} onClick={actions.prevVideo}>
              <SkipBack size={20} fill="currentColor" />
            </CtrlButton>
          )}
          <CtrlButton label={playLabel} shortcut={sc.playPause} onClick={actions.togglePlay} className={styles.playBtn}>
            {ended ? <RotateCcw size={24} /> : media.paused ? <Play size={26} fill="currentColor" /> : <Pause size={26} fill="currentColor" />}
          </CtrlButton>
          {nextItem && (
            <CtrlButton label={t('player.nextNamed', { title: nextItem.title })} shortcut={sc.nextVideo} onClick={actions.nextVideo}>
              <SkipForward size={20} fill="currentColor" />
            </CtrlButton>
          )}
          <VolumeControl />

          {live ? (
            <button
              type="button"
              className={cx(styles.liveBadge, atLiveEdge && styles.liveBadgeEdge)}
              onPointerDown={(e) => e.preventDefault()}
              onClick={actions.goLive}
              data-tip={atLiveEdge ? t('player.live') : t('player.goLive')}
            >
              <span className={styles.liveDot} />
              {t('player.live')}
              {!atLiveEdge && <span className={styles.liveBehind}>-{formatTime(range.end - media.currentTime)}</span>}
            </button>
          ) : (
            <button
              type="button"
              className={styles.time}
              onPointerDown={(e) => e.preventDefault()}
              onClick={ui.toggleRemaining}
              data-tip={ui.showRemaining ? t('player.showElapsed') : t('player.showRemaining')}
            >
              <span>{ui.showRemaining ? `-${formatTime(Math.max(0, duration - position))}` : formatTime(position)}</span>
              <span className={styles.timeSep}>/</span>
              <span className={styles.timeTotal}>{formatTime(duration || details.duration)}</span>
            </button>
          )}

          {currentChapter && (
            <button
              type="button"
              className={styles.chapter}
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => ui.setMenu(ui.menu === 'chapters' ? null : 'chapters')}
              aria-expanded={ui.menu === 'chapters'}
              title={currentChapter.title}
            >
              <span className={styles.chapterDot}>•</span>
              <span className={styles.chapterTitle}>{currentChapter.title}</span>
              <ChevronRight size={16} />
            </button>
          )}
          {fullLabel && sponsor.full && (
            <span className={styles.fullBadge} style={{ ['--sb-color' as string]: settings.sponsorBlockColors[sponsor.full.category] }}>
              {fullLabel}
            </span>
          )}
        </div>

        <div className={styles.group}>
          <button
            type="button"
            role="switch"
            aria-checked={p.autoplayNext}
            className={cx(styles.autoplay, p.autoplayNext && styles.autoplayOn)}
            onPointerDown={(e) => e.preventDefault()}
            onClick={actions.toggleAutoplay}
            aria-label={t('player.autoplay')}
            data-tip={p.autoplayNext ? t('player.autoplayOn') : t('player.autoplayOff')}
          >
            <span className={styles.autoplayKnob}>{p.autoplayNext ? <Play size={10} fill="currentColor" /> : <Pause size={10} fill="currentColor" />}</span>
          </button>

          {queue && queue.items.length > 0 && (
            <CtrlButton
              label={t('player.queue.title')}
              onClick={() => ui.setQueueOpen(!ui.queueOpen)}
              active={ui.queueOpen}
              expanded={ui.queueOpen}
            >
              <ListVideo size={21} />
            </CtrlButton>
          )}

          {captions.tracks.length > 0 && (
            <CtrlButton
              label={captions.active ? t('player.captions.off') : t('player.captions.on')}
              shortcut={sc.captions}
              onClick={captions.toggle}
              className={cx(styles.ccBtn, captions.active && styles.ccOn)}
              pressed={!!captions.active}
            >
              <Captions size={22} />
            </CtrlButton>
          )}

          <CtrlButton
            label={t('player.settings')}
            onClick={() => ui.setMenu(ui.menu ? null : 'main')}
            active={!!ui.menu}
            expanded={!!ui.menu}
            className={cx(styles.gear, ui.menu && styles.gearOpen)}
          >
            <SettingsIcon size={21} />
            {engine.activeQuality?.badge && !engine.audioOnly && <span className={styles.qualityBadge}>{engine.activeQuality.badge}</span>}
          </CtrlButton>

          {!ui.fullscreen && (
            <CtrlButton label={t('player.mini')} shortcut={sc.miniPlayer} onClick={actions.toggleMini}>
              <SquareStack size={20} />
            </CtrlButton>
          )}
          {!ui.fullscreen && (
            <CtrlButton
              label={p.theater ? t('player.theaterOff') : t('player.theater')}
              shortcut={sc.theater}
              onClick={actions.toggleTheater}
              pressed={p.theater}
            >
              <RectangleHorizontal size={22} strokeWidth={p.theater ? 2.6 : 2} />
            </CtrlButton>
          )}
          {!engine.audioOnly && typeof document.exitPictureInPicture === 'function' && (
            <CtrlButton label={t('player.pip')} shortcut={sc.pip} onClick={actions.togglePip} pressed={media.pip}>
              <PictureInPicture2 size={20} />
            </CtrlButton>
          )}
          <CtrlButton
            label={ui.fullscreen ? t('player.exitFullscreen') : t('player.fullscreen')}
            shortcut={sc.fullscreen}
            onClick={actions.toggleFullscreen}
          >
            {ui.fullscreen ? <Minimize size={22} /> : <Maximize size={22} />}
          </CtrlButton>
        </div>
      </div>
    </div>
  )
}
