import { useState, type ReactNode } from 'react'
import { Clock, Heart, ListVideo } from 'lucide-react'
import type { UserPlaylist } from '@shared/types'
import { FAVORITES_ID, WATCH_LATER_ID } from '../../store/library'
import { useSetting } from '../../store/settings'
import { bestThumbnail, videoThumbnail } from '../../lib/thumbnails'
import styles from './PlaylistCover.module.css'

export interface PlaylistCoverProps {
  playlist: Pick<UserPlaylist, 'id' | 'videos'>
  /** 'card' = grid card cover, 'hero' = big header cover */
  variant?: 'card' | 'hero'
  className?: string
  children?: ReactNode
}

export function playlistIcon(id: string, size = 28): ReactNode {
  if (id === FAVORITES_ID) return <Heart size={size} />
  if (id === WATCH_LATER_ID) return <Clock size={size} />
  return <ListVideo size={size} />
}

function CoverImg({ id, src }: { id: string; src?: string }): ReactNode {
  const [url, setUrl] = useState(src ?? videoThumbnail(id, 'mq'))
  const [loaded, setLoaded] = useState(false)
  return (
    <img
      src={url}
      alt=""
      className={`${styles.img} ${loaded ? styles.loaded : ''}`}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      draggable={false}
      onLoad={() => setLoaded(true)}
      onError={() => {
        const fb = videoThumbnail(id, 'mq')
        if (url !== fb) setUrl(fb)
      }}
    />
  )
}

/** Mosaic cover: 2×2 grid for 4+ videos, the first thumbnail otherwise, an icon tile when empty. */
export default function PlaylistCover({ playlist, variant = 'card', className, children }: PlaylistCoverProps): ReactNode {
  const pref = useSetting('thumbnailPreference')
  const videos = playlist.videos
  const tone = playlist.id === FAVORITES_ID ? styles.toneFav : playlist.id === WATCH_LATER_ID ? styles.toneLater : ''
  const showImages = pref !== 'hidden' && videos.length > 0
  const mosaic = showImages && videos.length >= 4
  const picks = mosaic ? videos.slice(0, 4) : videos.slice(0, 1)

  return (
    <div className={`${styles.cover} ${styles[variant] ?? ''} ${tone} ${pref === 'blur' ? styles.blur : ''} ${className ?? ''}`}>
      {showImages ? (
        <div className={mosaic ? styles.mosaic : styles.single}>
          {picks.map((v) => (
            <CoverImg key={v.id} id={v.id} src={bestThumbnail(v.thumbnails, mosaic ? 160 : 320)} />
          ))}
        </div>
      ) : (
        <div className={styles.empty}>
          <span className={styles.emptyIcon}>{playlistIcon(playlist.id, variant === 'hero' ? 44 : 30)}</span>
        </div>
      )}
      {children}
    </div>
  )
}
