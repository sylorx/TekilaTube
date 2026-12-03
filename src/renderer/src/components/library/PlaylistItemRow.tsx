import { memo, useEffect, useMemo, useState, type DragEvent, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Check, EllipsisVertical, GripVertical, ImageOff, Volume2, X } from 'lucide-react'
import { useLibraryT } from './useLibraryT'
import { useSetting } from '../../store/settings'
import { useWatchProgress } from '../../store/library'
import { openContextMenu, openContextMenuAt, type MenuItem } from '../../store/ui'
import { useVideoThumbnail, useVideoTitle } from '../../lib/branding'
import { formatDuration, timeAgo } from '../../lib/format'
import { videoThumbnail } from '../../lib/thumbnails'
import { watchRoute } from '../../lib/links'
import { useVideoMenu } from '../../lib/menus'
import { api } from '../../lib/api'
import IconButton from '../ui/IconButton'
import { playlistVideoToSummary, type PlaylistVideo } from './libraryOps'
import { openElsewhere } from '../../store/tabs'
import styles from './PlaylistItemRow.module.css'

export type DropSide = 'before' | 'after'

export interface PlaylistItemRowProps {
  video: PlaylistVideo
  /** index inside the stored playlist order */
  index: number
  /** 1-based number shown in the row */
  position: number
  playlistId: string
  reorderable: boolean
  selectMode: boolean
  selected: boolean
  active: boolean
  dragging: boolean
  drop: DropSide | null
  extraMenu?: MenuItem[]
  onToggleSelect(id: string, index: number, range: boolean): void
  onRemove(video: PlaylistVideo, index: number): void
  onDragStart(index: number, e: DragEvent<HTMLElement>): void
  onDragOver(index: number, e: DragEvent<HTMLElement>): void
  onDragEnd(): void
  onDrop(e: DragEvent<HTMLElement>): void
  onKeyboardMove(index: number, delta: number): void
}

function PlaylistItemRow({
  video,
  index,
  position,
  playlistId,
  reorderable,
  selectMode,
  selected,
  active,
  dragging,
  drop,
  extraMenu,
  onToggleSelect,
  onRemove,
  onDragStart,
  onDragOver,
  onDragEnd,
  onDrop,
  onKeyboardMove
}: PlaylistItemRowProps): ReactNode {
  const t = useLibraryT()
  const lang = useSetting('language')
  const hideViews = useSetting('hideViewCounts')
  const summary = useMemo(() => playlistVideoToSummary(video), [video])
  const title = useVideoTitle(summary)
  const thumb = useVideoThumbnail(summary)
  const progress = useWatchProgress(video.id, video.duration)
  const buildMenu = useVideoMenu()
  const route = watchRoute(video.id, { list: playlistId, index, local: true })

  const [src, setSrc] = useState(thumb)
  const [loaded, setLoaded] = useState(false)
  useEffect(() => {
    setSrc(thumb)
    setLoaded(false)
  }, [thumb])

  const menu = (): MenuItem[] =>
    buildMenu(summary, {
      onRemove: () => onRemove(video, index),
      removeLabel: t('library.removeFromThis'),
      playlist: { id: playlistId, index, local: true },
      extra: extraMenu
    })

  const onRowClick = (e: MouseEvent<HTMLElement>): void => {
    if (!selectMode) return
    e.preventDefault()
    onToggleSelect(video.id, index, e.shiftKey)
  }

  const onHandleKey = (e: KeyboardEvent<HTMLButtonElement>): void => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault()
      onKeyboardMove(index, e.key === 'ArrowUp' ? -1 : 1)
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault()
      onKeyboardMove(index, e.key === 'Home' ? -Infinity : Infinity)
    }
  }

  const onAux = (e: MouseEvent): void => {
    if (e.button === 1) {
      e.preventDefault()
      openElsewhere(route)
    }
  }

  const duration = video.duration && video.duration > 0 ? formatDuration(video.duration) : video.durationText ?? ''
  const watched = progress !== undefined && progress >= 0.9
  const meta: string[] = []
  if (!hideViews && video.viewCountText) meta.push(video.viewCountText)
  meta.push(t('library.addedAgo', { time: timeAgo(video.addedAt, lang) }))

  const cls = [
    styles.row,
    selectMode ? styles.selectable : '',
    selected ? styles.selected : '',
    active ? styles.active : '',
    dragging ? styles.dragging : '',
    drop === 'before' ? styles.dropBefore : '',
    drop === 'after' ? styles.dropAfter : '',
    watched ? styles.watched : ''
  ]
    .filter(Boolean)
    .join(' ')

  const linkProps = selectMode
    ? {
        onClick: (e: MouseEvent<HTMLAnchorElement>) => {
          e.stopPropagation()
          onRowClick(e)
        },
        tabIndex: -1
      }
    : { onAuxClick: onAux }

  return (
    <li
      className={cls}
      data-index={index}
      draggable={reorderable && !selectMode}
      onDragStart={(e) => onDragStart(index, e)}
      onDragOver={(e) => onDragOver(index, e)}
      onDragEnd={onDragEnd}
      onDrop={onDrop}
      onClick={onRowClick}
      onContextMenu={(e) => openContextMenu(e, menu())}
      aria-selected={selectMode ? selected : undefined}
    >
      <div className={styles.lead}>
        {selectMode ? (
          <button
            type="button"
            role="checkbox"
            aria-checked={selected}
            aria-label={t('library.selectVideo', { title })}
            className={`${styles.check} ${selected ? styles.checkOn : ''}`}
            onClick={(e) => {
              e.stopPropagation()
              onToggleSelect(video.id, index, e.shiftKey)
            }}
          >
            {selected && <Check size={14} strokeWidth={3} />}
          </button>
        ) : reorderable ? (
          <button
            type="button"
            className={styles.handle}
            aria-label={t('library.reorderHandle', { position })}
            title={t('library.reorderHint')}
            data-handle-index={index}
            onKeyDown={onHandleKey}
          >
            <GripVertical size={16} />
          </button>
        ) : null}
        <span className={`${styles.position} tabular-nums`} aria-hidden="true">
          {active ? <Volume2 size={14} /> : position}
        </span>
      </div>

      <Link to={route} className={styles.thumbWrap} draggable={false} aria-hidden="true" {...linkProps} tabIndex={-1}>
        {src ? (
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
              const fb = videoThumbnail(video.id, 'mq')
              if (src !== fb) setSrc(fb)
            }}
          />
        ) : (
          <span className={styles.placeholder}>
            <ImageOff size={20} />
          </span>
        )}
        {duration && <span className={`${styles.duration} tabular-nums`}>{duration}</span>}
        {progress !== undefined && progress > 0.01 && (
          <span className={styles.progress}>
            <span className={styles.progressFill} style={{ width: `${Math.max(3, progress * 100)}%` }} />
          </span>
        )}
      </Link>

      <div className={styles.text}>
        <Link to={route} className={styles.title} title={title} draggable={false} {...linkProps}>
          {title}
        </Link>
        <div className={styles.sub}>
          {video.channelName &&
            (video.channelId && !selectMode ? (
              <Link to={`/channel/${encodeURIComponent(video.channelId)}`} className={styles.channel} draggable={false}>
                {video.channelName}
              </Link>
            ) : (
              <span className={styles.channel}>{video.channelName}</span>
            ))}
          {meta.map((m, i) => (
            <span key={i} className={styles.metaPart}>
              {m}
            </span>
          ))}
        </div>
      </div>

      {!selectMode && (
        <div className={styles.actions}>
          <IconButton
            label={t('library.removeFromThis')}
            icon={<X />}
            size="sm"
            className={styles.hoverAction}
            onClick={(e) => {
              e.stopPropagation()
              onRemove(video, index)
            }}
          />
          <IconButton
            label={t('library.moreActions')}
            icon={<EllipsisVertical />}
            size="sm"
            tooltip={false}
            aria-haspopup="menu"
            className={styles.hoverAction}
            onClick={(e) => {
              e.stopPropagation()
              openContextMenuAt(e.currentTarget, menu())
            }}
          />
        </div>
      )}
    </li>
  )
}

export default memo(PlaylistItemRow)
