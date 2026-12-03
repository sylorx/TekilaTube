import { memo, useEffect, useState, type MouseEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { EllipsisVertical, ImageOff, ListVideo, Play, Radio } from 'lucide-react'
import type { PlaylistSummary } from '@shared/types'
import { useT } from '../i18n'
import { useSetting } from '../store/settings'
import { openContextMenu, openContextMenuAt } from '../store/ui'
import { bestThumbnail, videoThumbnail } from '../lib/thumbnails'
import { playlistRoute, usePlaylistMenu } from '../lib/menus'
import { api } from '../lib/api'
import IconButton from './ui/IconButton'
import { openElsewhere } from '../store/tabs'
import styles from './PlaylistCard.module.css'

export interface PlaylistCardProps {
  playlist: PlaylistSummary
  layout?: 'grid' | 'list'
  className?: string
}

function PlaylistCard({ playlist, layout = 'grid', className }: PlaylistCardProps): ReactNode {
  const t = useT()
  const pref = useSetting('thumbnailPreference')
  const buildMenu = usePlaylistMenu()
  const route = playlistRoute(playlist)
  const channelRoute = playlist.channelId ? `/channel/${encodeURIComponent(playlist.channelId)}` : undefined

  const thumb =
    pref === 'hidden'
      ? undefined
      : (bestThumbnail(playlist.thumbnails, 320) ?? (playlist.firstVideoId ? videoThumbnail(playlist.firstVideoId, 'hq') : undefined))
  const [broken, setBroken] = useState(false)
  const [loaded, setLoaded] = useState(false)
  useEffect(() => {
    setBroken(false)
    setLoaded(false)
  }, [thumb])

  const countText =
    playlist.videoCountText ||
    (playlist.videoCount !== undefined ? t(playlist.videoCount === 1 ? 'card.videoCountOne' : 'card.videoCount', { count: playlist.videoCount }) : '')
  const shortCount = playlist.videoCount !== undefined ? String(playlist.videoCount) : (playlist.videoCountText?.match(/[\d.,]+/)?.[0] ?? '')

  const onContextMenu = (e: MouseEvent): void => openContextMenu(e, buildMenu(playlist))
  const onAux = (e: MouseEvent): void => {
    if (e.button === 1) {
      e.preventDefault()
      openElsewhere(route)
    }
  }

  return (
    <article
      className={[styles.card, styles[layout], pref === 'blur' ? styles.blurMode : '', className ?? ''].filter(Boolean).join(' ')}
      onContextMenu={onContextMenu}
    >
      <div className={styles.stack}>
        <span className={styles.layer2} aria-hidden="true" />
        <span className={styles.layer1} aria-hidden="true" />
        <Link to={route} className={styles.thumbWrap} tabIndex={-1} aria-hidden="true" onAuxClick={onAux}>
          {thumb && !broken ? (
            <img
              src={thumb}
              alt=""
              className={`${styles.thumb} ${loaded ? styles.loaded : ''}`}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              draggable={false}
              onLoad={() => setLoaded(true)}
              onError={() => setBroken(true)}
            />
          ) : (
            <span className={styles.placeholder}>{pref === 'hidden' ? <ListVideo size={30} /> : <ImageOff size={28} />}</span>
          )}
          <span className={styles.hoverPlay}>
            <Play size={18} fill="currentColor" />
            {t('menu.playAll')}
          </span>
          <span className={styles.countBadge}>
            {playlist.isMix ? <Radio size={13} /> : <ListVideo size={13} />}
            {playlist.isMix ? t('card.mix') : shortCount ? t('card.videosShort', { count: shortCount }) : t('card.playlist')}
          </span>
        </Link>
      </div>
      <div className={styles.meta}>
        <div className={styles.text}>
          <h3 className={styles.titleWrap}>
            <Link to={route} className={styles.title} title={playlist.title} onAuxClick={onAux}>
              {playlist.title}
            </Link>
          </h3>
          <div className={styles.sub}>
            {playlist.isMix && <span className={styles.mixTag}>{t('card.mixLong')}</span>}
            {playlist.channelName &&
              (channelRoute ? (
                <Link to={channelRoute} className={styles.channel} title={playlist.channelName}>
                  {playlist.channelName}
                </Link>
              ) : (
                <span className={styles.channel}>{playlist.channelName}</span>
              ))}
            {countText && !playlist.isMix && <span className={styles.count}>{countText}</span>}
          </div>
          <Link to={route} className={styles.viewFull} tabIndex={-1}>
            {playlist.isMix ? t('card.playMix') : t('card.viewFullPlaylist')}
          </Link>
        </div>
        <IconButton
          label={t('card.moreActions')}
          icon={<EllipsisVertical />}
          size="sm"
          tooltip={false}
          className={styles.menuBtn}
          aria-haspopup="menu"
          onClick={(e) => openContextMenuAt(e.currentTarget, buildMenu(playlist))}
        />
      </div>
    </article>
  )
}

export default memo(PlaylistCard)
