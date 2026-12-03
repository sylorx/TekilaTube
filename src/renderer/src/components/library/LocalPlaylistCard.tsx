import { memo, type MouseEvent, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { AppWindow, Copy, Download, EllipsisVertical, ListVideo, Pencil, Pin, Play, Shuffle, Trash2 } from 'lucide-react'
import type { UserPlaylist } from '@shared/types'
import { useLibraryT } from './useLibraryT'
import { useSetting } from '../../store/settings'
import { openContextMenu, openContextMenuAt, type MenuItem } from '../../store/ui'
import { formatDuration, timeAgo } from '../../lib/format'
import { api } from '../../lib/api'
import IconButton from '../ui/IconButton'
import PlaylistCover from './PlaylistCover'
import { playlistName, totalDuration } from './libraryOps'
import { deletePlaylistWithConfirm, duplicatePlaylistWithToast, exportPlaylist, libraryRoute, playPlaylist } from './actions'
import { openElsewhere } from '../../store/tabs'
import styles from './LocalPlaylistCard.module.css'

export interface LocalPlaylistCardProps {
  playlist: UserPlaylist
  onEdit(p: UserPlaylist): void
}

const ICON = 16

function LocalPlaylistCard({ playlist, onEdit }: LocalPlaylistCardProps): ReactNode {
  const t = useLibraryT()
  const lang = useSetting('language')
  const navigate = useNavigate()
  const name = playlistName(playlist, t)
  const route = libraryRoute(playlist.id)
  const count = playlist.videos.length
  const duration = totalDuration(playlist.videos)
  const open = (id: string): void => {
    void navigate(libraryRoute(id))
  }

  const menu = (): MenuItem[] => {
    const items: MenuItem[] = [
      { label: t('library.playAll'), icon: <Play size={ICON} />, disabled: !count, onClick: () => playPlaylist(navigate, playlist) },
      { label: t('library.shuffle'), icon: <Shuffle size={ICON} />, disabled: count < 2, onClick: () => playPlaylist(navigate, playlist, { shuffle: true }) },
      { label: t('library.openInNewWindow'), icon: <AppWindow size={ICON} />, onClick: () => void api.app.newWindow(route) },
      { label: playlist.protected ? t('library.editDescription') : t('library.edit'), icon: <Pencil size={ICON} />, divider: true, onClick: () => onEdit(playlist) },
      { label: t('library.duplicate'), icon: <Copy size={ICON} />, onClick: () => duplicatePlaylistWithToast(playlist, t, open) },
      { label: t('library.exportJson'), icon: <Download size={ICON} />, onClick: () => void exportPlaylist(playlist, t) }
    ]
    if (!playlist.protected) {
      items.push({ label: t('common.delete'), icon: <Trash2 size={ICON} />, danger: true, divider: true, onClick: () => void deletePlaylistWithConfirm(playlist, t) })
    }
    return items
  }

  const play = (e: MouseEvent): void => {
    e.preventDefault()
    e.stopPropagation()
    playPlaylist(navigate, playlist)
  }

  return (
    <article className={styles.card} onContextMenu={(e) => openContextMenu(e, menu())}>
      <Link
        to={route}
        className={styles.coverLink}
        aria-label={name}
        tabIndex={-1}
        draggable={false}
        onAuxClick={(e) => {
          if (e.button === 1) {
            e.preventDefault()
            openElsewhere(route)
          }
        }}
      >
        <PlaylistCover playlist={playlist} className={styles.cover}>
          <span className={styles.shade} aria-hidden="true" />
          <span className={styles.countBadge}>
            <ListVideo size={13} />
            {t('library.videoCount', { count })}
          </span>
          {duration > 0 && <span className={`${styles.durationBadge} tabular-nums`}>{formatDuration(duration)}</span>}
        </PlaylistCover>
      </Link>
      {count > 0 && (
        <button type="button" className={styles.playBtn} onClick={play} aria-label={t('library.playAllNamed', { name })}>
          <Play size={20} fill="currentColor" />
        </button>
      )}
      <div className={styles.body}>
        <div className={styles.text}>
          <h3 className={styles.titleWrap}>
            <Link to={route} className={styles.title} title={name}>
              {playlist.protected && <Pin size={13} className={styles.pin} aria-label={t('library.pinned')} />}
              {name}
            </Link>
          </h3>
          <p className={styles.meta}>
            {count > 0 ? t('library.updated', { time: timeAgo(playlist.updatedAt, lang) }) : t('library.emptyPlaylistShort')}
          </p>
          {playlist.description && <p className={styles.description}>{playlist.description}</p>}
        </div>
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

export default memo(LocalPlaylistCard)
