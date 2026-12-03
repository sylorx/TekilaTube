import { memo, useEffect, useMemo, useState, type MouseEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Check, Clock, EllipsisVertical, ImageOff, Play, RotateCcw, X } from 'lucide-react'
import type { HistoryEntry } from '@shared/types'
import { useLibraryT } from './useLibraryT'
import { useSetting } from '../../store/settings'
import { openContextMenu, openContextMenuAt } from '../../store/ui'
import { useVideoThumbnail, useVideoTitle } from '../../lib/branding'
import { formatDuration } from '../../lib/format'
import { videoThumbnail } from '../../lib/thumbnails'
import { watchRoute } from '../../lib/links'
import { useVideoMenu } from '../../lib/menus'
import { api } from '../../lib/api'
import IconButton from '../ui/IconButton'
import { formatClock, historyToSummary } from './libraryOps'
import { openElsewhere } from '../../store/tabs'
import styles from './HistoryItem.module.css'

export interface HistoryItemProps {
  entry: HistoryEntry
  layout: 'grid' | 'list'
  onRemove(entry: HistoryEntry): void
}

const RESUME_MIN = 5

function HistoryItem({ entry, layout, onRemove }: HistoryItemProps): ReactNode {
  const t = useLibraryT()
  const lang = useSetting('language')
  const pref = useSetting('thumbnailPreference')
  const video = useMemo(() => historyToSummary(entry), [entry])
  const title = useVideoTitle(video)
  const thumb = useVideoThumbnail(video)
  const buildMenu = useVideoMenu()

  const [src, setSrc] = useState(thumb)
  const [loaded, setLoaded] = useState(false)
  const [broken, setBroken] = useState(false)
  useEffect(() => {
    setSrc(thumb)
    setLoaded(false)
    setBroken(false)
  }, [thumb])

  const duration = entry.duration && entry.duration > 0 ? entry.duration : 0
  const position = Math.max(0, entry.position || 0)
  const fraction = duration ? Math.min(1, position / duration) : 0
  const watched = duration > 0 && fraction >= 0.9
  const resumable = position >= RESUME_MIN && (!duration || fraction < 0.95)
  const route = watchRoute(entry.videoId)
  const resumeRoute = watchRoute(entry.videoId, { time: position })
  const channelRoute = entry.channelId ? `/channel/${encodeURIComponent(entry.channelId)}` : undefined
  const textOnly = pref === 'hidden'

  const remove = (e?: MouseEvent): void => {
    e?.preventDefault()
    e?.stopPropagation()
    onRemove(entry)
  }
  const menu = (): ReturnType<typeof buildMenu> => buildMenu(video, { onRemove: () => onRemove(entry), removeLabel: t('library.history.remove') })
  const onAux = (e: MouseEvent, to: string): void => {
    if (e.button === 1) {
      e.preventDefault()
      openElsewhere(to)
    }
  }

  const progressLabel = duration
    ? t('library.history.progressOf', { position: formatDuration(Math.min(position, duration)), duration: formatDuration(duration) })
    : position > 0
      ? formatDuration(position)
      : ''

  return (
    <article
      className={`${styles.item} ${styles[layout]} ${watched ? styles.watched : ''} ${textOnly ? styles.textOnly : ''} ${pref === 'blur' ? styles.blurMode : ''}`}
      onContextMenu={(e) => openContextMenu(e, menu())}
      data-video-id={entry.videoId}
    >
      {!textOnly && (
        <div className={styles.thumbWrap}>
          <Link to={route} className={styles.thumbLink} tabIndex={-1} aria-hidden="true" draggable={false} onAuxClick={(e) => onAux(e, route)}>
            {broken || !src ? (
              <span className={styles.placeholder}>
                <ImageOff size={26} />
              </span>
            ) : (
              <img
                src={src}
                alt=""
                className={`${styles.thumb} ${loaded ? styles.thumbLoaded : ''}`}
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                draggable={false}
                onLoad={() => setLoaded(true)}
                onError={() => {
                  const fb = videoThumbnail(entry.videoId, 'mq')
                  if (src !== fb) setSrc(fb)
                  else setBroken(true)
                }}
              />
            )}
            {watched && (
              <span className={`${styles.badge} ${styles.badgeWatched}`}>
                <Check size={12} />
                {t('library.history.watched')}
              </span>
            )}
            {duration > 0 && <span className={`${styles.badge} ${styles.badgeDuration}`}>{formatDuration(duration)}</span>}
            {fraction > 0.01 && (
              <span className={styles.progress} aria-hidden="true">
                <span className={styles.progressFill} style={{ width: `${Math.max(3, fraction * 100)}%` }} />
              </span>
            )}
            <span className={styles.playHint} aria-hidden="true">
              <Play size={22} fill="currentColor" />
            </span>
          </Link>
          <span className={styles.removeBtn}>
            <IconButton label={t('library.history.remove')} icon={<X />} variant="overlay" size="sm" tooltipPlacement="left" onClick={remove} />
          </span>
        </div>
      )}

      <div className={styles.body}>
        <h3 className={styles.titleWrap}>
          <Link to={route} className={styles.title} title={title} onAuxClick={(e) => onAux(e, route)}>
            {title}
          </Link>
        </h3>
        {entry.channelName &&
          (channelRoute ? (
            <Link to={channelRoute} className={styles.channel} title={entry.channelName}>
              {entry.channelName}
            </Link>
          ) : (
            <span className={styles.channel}>{entry.channelName}</span>
          ))}
        <div className={styles.meta}>
          <span className={styles.metaPart}>
            <Clock size={12} />
            <span className="tabular-nums">{formatClock(entry.watchedAt, lang)}</span>
          </span>
          {progressLabel && <span className={`${styles.metaPart} tabular-nums`}>{progressLabel}</span>}
        </div>
        {textOnly && fraction > 0.01 && (
          <span className={styles.progressInline} aria-hidden="true">
            <span className={styles.progressFill} style={{ width: `${Math.max(3, fraction * 100)}%` }} />
          </span>
        )}
        <div className={styles.actions}>
          {resumable ? (
            <Link to={resumeRoute} className={styles.resume} onAuxClick={(e) => onAux(e, resumeRoute)}>
              <Play size={13} fill="currentColor" />
              {t('library.history.resume')}
              <span className={`${styles.resumeTime} tabular-nums`}>{formatDuration(position)}</span>
            </Link>
          ) : watched ? (
            <Link to={route} className={`${styles.resume} ${styles.rewatch}`} onAuxClick={(e) => onAux(e, route)}>
              <RotateCcw size={13} />
              {t('library.history.rewatch')}
            </Link>
          ) : null}
        </div>
      </div>

      <div className={styles.side}>
        {(textOnly || layout === 'list') && (
          <IconButton label={t('library.history.remove')} icon={<X />} size="sm" className={styles.sideRemove} onClick={remove} />
        )}
        <IconButton
          label={t('library.moreActions')}
          icon={<EllipsisVertical />}
          size="sm"
          tooltip={false}
          aria-haspopup="menu"
          className={styles.menuBtn}
          onClick={(e) => {
            e.stopPropagation()
            openContextMenuAt(e.currentTarget, menu())
          }}
        />
      </div>
    </article>
  )
}

export default memo(HistoryItem)
