import { memo, useState, type MouseEvent, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Ban, Captions, CircleAlert, CircleCheck, Clock, Copy, EllipsisVertical, ExternalLink, FileVideo, FolderOpen, Image as ImageIcon, Music, Play, RotateCcw, Trash2, X, Scissors, Film } from 'lucide-react'
import type { DownloadItem, DownloadKind } from '@shared/types'
import { useLibraryT } from './useLibraryT'
import { useSetting } from '../../store/settings'
import { openContextMenu, openContextMenuAt, type MenuItem } from '../../store/ui'
import { formatBytes, formatDuration, timeAgo } from '../../lib/format'
import { videoThumbnail } from '../../lib/thumbnails'
import { openExternal, watchRoute, youtubeVideoUrl } from '../../lib/links'
import IconButton from '../ui/IconButton'
import Button from '../ui/Button'
import { clampProgress, downloadEta, fileName, isActiveDownload } from './downloadUtils'
import styles from './DownloadRow.module.css'

export interface DownloadRowActions {
  onCancel(d: DownloadItem): void
  onRemove(d: DownloadItem): void
  onOpen(d: DownloadItem): void
  onShowInFolder(d: DownloadItem): void
  onRetry(d: DownloadItem): void
  onCopyLink(d: DownloadItem): void
  onCopyPath(d: DownloadItem): void
}

export interface DownloadRowProps extends DownloadRowActions {
  item: DownloadItem
}

const ICON = 16

export function kindIcon(kind: DownloadKind, size = 14): ReactNode {
  switch (kind) {
    case 'audio':
      return <Music size={size} />
    case 'thumbnail':
      return <ImageIcon size={size} />
    case 'subtitle':
      return <Captions size={size} />
    case 'clip':
      return <Scissors size={size} />
    case 'gif':
      return <Film size={size} />
    default:
      return <FileVideo size={size} />
  }
}

function DownloadRow({ item, onCancel, onRemove, onOpen, onShowInFolder, onRetry, onCopyLink, onCopyPath }: DownloadRowProps): ReactNode {
  const t = useLibraryT()
  const navigate = useNavigate()
  const lang = useSetting('language')
  const pref = useSetting('thumbnailPreference')
  const [thumbOk, setThumbOk] = useState(true)
  const [thumbLoaded, setThumbLoaded] = useState(false)

  const active = isActiveDownload(item)
  const progress = clampProgress(item.progress)
  const pct = Math.round(progress * 100)
  const eta = downloadEta(item)
  const route = watchRoute(item.videoId)
  const name = fileName(item.filePath)

  const menu = (): MenuItem[] => {
    const items: MenuItem[] = []
    if (item.status === 'done') {
      items.push(
        { label: t('library.downloads.openFile'), icon: <Play size={ICON} />, onClick: () => onOpen(item) },
        { label: t('library.downloads.showInFolder'), icon: <FolderOpen size={ICON} />, onClick: () => onShowInFolder(item) }
      )
      if (item.filePath) items.push({ label: t('library.downloads.copyPath'), icon: <Copy size={ICON} />, onClick: () => onCopyPath(item) })
    }
    if (item.status === 'error' || item.status === 'cancelled') {
      items.push({ label: t('library.downloads.retry'), icon: <RotateCcw size={ICON} />, onClick: () => onRetry(item) })
    }
    if (active) items.push({ label: t('library.downloads.cancel'), icon: <Ban size={ICON} />, onClick: () => onCancel(item) })
    items.push(
      { label: t('library.downloads.watch'), icon: <Play size={ICON} />, divider: true, onClick: () => navigate(route) },
      { label: t('library.downloads.copyLink'), icon: <Copy size={ICON} />, onClick: () => onCopyLink(item) },
      { label: t('library.downloads.openOnYoutube'), icon: <ExternalLink size={ICON} />, onClick: () => openExternal(youtubeVideoUrl(item.videoId)) }
    )
    if (!active) {
      items.push({ label: t('library.downloads.removeFromList'), icon: <Trash2 size={ICON} />, danger: true, divider: true, onClick: () => onRemove(item) })
    }
    return items
  }

  // ---- status line ----------------------------------------------------------
  let status: ReactNode
  switch (item.status) {
    case 'queued':
      status = (
        <span className={`${styles.status} ${styles.queued}`}>
          <Clock size={13} />
          {t('library.downloads.status.queued')}
        </span>
      )
      break
    case 'downloading': {
      const parts: string[] = [`${pct}%`]
      if (item.bytesTotal) parts.push(`${formatBytes(item.bytesDone ?? item.bytesTotal * progress, lang)} / ${formatBytes(item.bytesTotal, lang)}`)
      if (item.speed && item.speed > 0) parts.push(t('library.downloads.speed', { speed: formatBytes(item.speed, lang) }))
      if (eta !== undefined && Number.isFinite(eta)) parts.push(t('library.downloads.eta', { time: formatDuration(Math.ceil(eta)) }))
      status = <span className={`${styles.status} ${styles.downloading} tabular-nums`}>{parts.join(' · ')}</span>
      break
    }
    case 'done':
      status = (
        <span className={`${styles.status} ${styles.done}`}>
          <CircleCheck size={13} />
          {t('library.downloads.status.done')}
          {item.bytesTotal ? <span className={styles.dim}>· {formatBytes(item.bytesTotal, lang)}</span> : null}
          <span className={styles.dim}>· {timeAgo(item.createdAt, lang)}</span>
        </span>
      )
      break
    case 'cancelled':
      status = (
        <span className={`${styles.status} ${styles.cancelled}`}>
          <Ban size={13} />
          {t('library.downloads.status.cancelled')}
          <span className={styles.dim}>· {timeAgo(item.createdAt, lang)}</span>
        </span>
      )
      break
    default:
      status = (
        <span className={`${styles.status} ${styles.error}`} title={item.error}>
          <CircleAlert size={13} />
          <span className={styles.errorText}>{item.error || t('library.downloads.status.error')}</span>
        </span>
      )
  }

  const stop = (e: MouseEvent, fn: () => void): void => {
    e.stopPropagation()
    fn()
  }

  return (
    <li
      className={`${styles.row} ${styles[`s_${item.status}`] ?? ''}`}
      onContextMenu={(e) => openContextMenu(e, menu())}
      onDoubleClick={() => {
        if (item.status === 'done') onOpen(item)
      }}
    >
      <Link to={route} className={styles.thumbWrap} tabIndex={-1} aria-hidden="true" draggable={false}>
        {pref !== 'hidden' && thumbOk ? (
          <img
            src={videoThumbnail(item.videoId, 'mq')}
            alt=""
            className={`${styles.thumb} ${thumbLoaded ? styles.thumbLoaded : ''} ${pref === 'blur' ? styles.thumbBlur : ''}`}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            draggable={false}
            onLoad={() => setThumbLoaded(true)}
            onError={() => setThumbOk(false)}
          />
        ) : (
          <span className={styles.thumbFallback}>{kindIcon(item.kind, 22)}</span>
        )}
        <span className={styles.kind}>
          {kindIcon(item.kind, 12)}
          {t(`library.downloads.kind.${item.kind}`)}
        </span>
      </Link>

      <div className={styles.body}>
        <Link to={route} className={styles.title} title={item.title} draggable={false}>
          {item.title}
        </Link>
        {status}
        {active && (
          <div
            className={`${styles.bar} ${item.status === 'queued' || progress === 0 ? styles.barIndeterminate : ''}`}
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={item.status === 'queued' ? undefined : pct}
            aria-label={t('library.downloads.progressLabel', { title: item.title })}
          >
            <span className={styles.barFill} style={{ width: `${item.status === 'queued' ? 0 : Math.max(2, pct)}%` }} />
          </div>
        )}
        {item.status === 'done' && name && (
          <span className={styles.file} title={item.filePath}>
            {name}
          </span>
        )}
      </div>

      <div className={styles.actions}>
        {item.status === 'done' && (
          <>
            <Button size="sm" variant="soft" icon={<Play size={14} />} onClick={(e) => stop(e, () => onOpen(item))}>
              {t('library.downloads.open')}
            </Button>
            <IconButton label={t('library.downloads.showInFolder')} icon={<FolderOpen />} size="sm" onClick={(e) => stop(e, () => onShowInFolder(item))} />
          </>
        )}
        {(item.status === 'error' || item.status === 'cancelled') && (
          <Button size="sm" variant="soft" icon={<RotateCcw size={14} />} onClick={(e) => stop(e, () => onRetry(item))}>
            {t('library.downloads.retry')}
          </Button>
        )}
        {active ? (
          <IconButton label={t('library.downloads.cancel')} icon={<X />} size="sm" onClick={(e) => stop(e, () => onCancel(item))} />
        ) : (
          <IconButton label={t('library.downloads.removeFromList')} icon={<Trash2 />} size="sm" className={styles.hoverOnly} onClick={(e) => stop(e, () => onRemove(item))} />
        )}
        <IconButton
          label={t('library.moreActions')}
          icon={<EllipsisVertical />}
          size="sm"
          tooltip={false}
          aria-haspopup="menu"
          onClick={(e) => {
            e.stopPropagation()
            openContextMenuAt(e.currentTarget, menu())
          }}
        />
      </div>
    </li>
  )
}

export default memo(DownloadRow)
