import { memo, useCallback, useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { BadgeCheck, Clock, EllipsisVertical, ImageOff, ListOrdered, Radio, CalendarClock, Check, Zap } from 'lucide-react'
import type { VideoSummary } from '@shared/types'
import { useT } from '../i18n'
import { useSetting } from '../store/settings'
import { WATCH_LATER_ID, useLibrary, useWatchProgress } from '../store/library'
import { openContextMenu, openContextMenuAt, toast, type MenuItem } from '../store/ui'
import { useVideoTitle, useVideoThumbnail } from '../lib/branding'
import { formatCount, formatDateTime, formatDuration, timeAgo } from '../lib/format'
import { previewFrames, videoThumbnail } from '../lib/thumbnails'
import { watchRoute } from '../lib/links'
import { isShortVideo } from '../lib/filters'
import { enqueueVideo, useVideoMenu } from '../lib/menus'
import { api } from '../lib/api'
import Avatar from './Avatar'
import IconButton from './ui/IconButton'
import { openElsewhere } from '../store/tabs'
import styles from './VideoCard.module.css'

export interface VideoCardProps {
  video: VideoSummary
  layout?: 'grid' | 'list' | 'compact'
  hideChannel?: boolean
  playlist?: { id: string; index: number; local?: boolean }
  onRemove?(): void
  /** label for the onRemove menu entry (defaults to "Remove from history" / "Remove from playlist") */
  removeLabel?: string
  menuExtra?: MenuItem[]
  /** highlight as the currently playing item */
  active?: boolean
  /** show the description snippet in list layout (default true) */
  showDescription?: boolean
  className?: string
}

function VideoCard({
  video,
  layout = 'grid',
  hideChannel,
  playlist,
  onRemove,
  removeLabel,
  menuExtra,
  active,
  showDescription = true,
  className
}: VideoCardProps): ReactNode {
  const t = useT()
  const lang = useSetting('language')
  const hideViews = useSetting('hideViewCounts')
  const showAvatars = useSetting('showChannelAvatarsInCards')
  const pref = useSetting('thumbnailPreference')
  const hoverPreview = useSetting('thumbnailHoverPreview')
  const title = useVideoTitle(video)
  const thumb = useVideoThumbnail(video)
  const progress = useWatchProgress(video.id, video.duration)
  const inWatchLater = useLibrary((s) => !!s.data.playlists.find((p) => p.id === WATCH_LATER_ID)?.videos.some((v) => v.id === video.id))
  const subAvatar = useLibrary((s) => {
    if (video.channelAvatar || !video.channelId) return undefined
    for (const p of s.data.profiles) {
      const sub = p.subscriptions.find((x) => x.id === video.channelId)
      if (sub?.avatar) return sub.avatar
    }
    return undefined
  })
  const buildMenu = useVideoMenu()

  const route = watchRoute(video.id, playlist ? { list: playlist.id, index: playlist.index, local: playlist.local } : undefined)
  const channelRoute = video.channelId ? `/channel/${encodeURIComponent(video.channelId)}` : undefined
  const isShort = isShortVideo(video)
  const watched = progress !== undefined && progress >= 0.9
  const hidden = pref === 'hidden' || !thumb
  const textOnly = pref === 'hidden'

  // ---- thumbnail loading / fallback -----------------------------------------
  const [src, setSrc] = useState(thumb)
  const [broken, setBroken] = useState(false)
  const [loaded, setLoaded] = useState(false)
  useEffect(() => {
    setSrc(thumb)
    setBroken(false)
    setLoaded(false)
  }, [thumb])
  const onImgError = (): void => {
    const fallback = videoThumbnail(video.id, 'hq')
    if (src !== fallback) setSrc(fallback)
    else setBroken(true)
  }

  // ---- hover preview -----------------------------------------------------------
  const [frame, setFrame] = useState(-1)
  const timers = useRef<{ start?: ReturnType<typeof setTimeout>; cycle?: ReturnType<typeof setInterval> }>({})
  const frames = useRef<string[] | null>(null)
  const previewEnabled = hoverPreview && !hidden && !video.isLive && !video.isUpcoming && pref !== 'blur'
  const stopPreview = useCallback(() => {
    clearTimeout(timers.current.start)
    clearInterval(timers.current.cycle)
    timers.current = {}
    setFrame(-1)
  }, [])
  const startPreview = useCallback(() => {
    if (!previewEnabled) return
    clearTimeout(timers.current.start)
    timers.current.start = setTimeout(() => {
      if (!frames.current) {
        frames.current = previewFrames(video.id)
        for (const f of frames.current) {
          const img = new Image()
          img.referrerPolicy = 'no-referrer'
          img.src = f
        }
      }
      setFrame(0)
      timers.current.cycle = setInterval(() => setFrame((f) => (f + 1) % 3), 850)
    }, 450)
  }, [previewEnabled, video.id])
  useEffect(() => stopPreview, [stopPreview])

  // ---- menus ------------------------------------------------------------------------
  const menuItems = (): MenuItem[] => buildMenu(video, { onRemove, removeLabel, playlist, hideChannel, extra: menuExtra })
  const onContextMenu = (e: MouseEvent): void => openContextMenu(e, menuItems())
  const onMiddleClick = (e: MouseEvent): void => {
    if (e.button === 1) {
      e.preventDefault()
      openElsewhere(route)
    }
  }
  const toggleWatchLater = (e: MouseEvent): void => {
    e.preventDefault()
    e.stopPropagation()
    const l = useLibrary.getState()
    if (l.isInPlaylist(WATCH_LATER_ID, video.id)) {
      l.removeFromPlaylist(WATCH_LATER_ID, video.id)
      toast(t('menu.removedWatchLater'), { duration: 2500 })
    } else {
      l.addToPlaylist(WATCH_LATER_ID, video)
      toast(t('menu.addedWatchLater'), { type: 'success', duration: 2500 })
    }
  }
  const addToQueue = (e: MouseEvent): void => {
    e.preventDefault()
    e.stopPropagation()
    enqueueVideo(video)
    toast(t('menu.addedToQueue'), { type: 'success', duration: 2500 })
  }

  // ---- meta text ------------------------------------------------------------------
  let viewsText = ''
  if (!hideViews) {
    if (video.isLive) viewsText = video.viewCountText || (video.viewCount ? t('card.watching', { count: formatCount(video.viewCount, lang) }) : '')
    else if (video.viewCount !== undefined && video.viewCount !== null && !Number.isNaN(video.viewCount))
      viewsText = t(video.viewCount === 1 ? 'card.viewOne' : 'card.views', { count: formatCount(video.viewCount, lang) })
    else viewsText = video.viewCountText ?? ''
  }
  let timeText = ''
  if (video.isUpcoming) {
    timeText = video.premiereTimestamp ? t('card.premieresAt', { time: formatDateTime(video.premiereTimestamp, lang) }) : t('card.upcoming')
  } else if (!video.isLive) {
    timeText = video.published ? timeAgo(video.published, lang) : (video.publishedText ?? '')
  }
  const durationText = !video.isLive && !video.isUpcoming ? video.durationText || (video.duration ? formatDuration(video.duration) : '') : ''
  const statParts = [viewsText, timeText].filter(Boolean)
  const extraBadges = (video.badges ?? []).filter((b) => b.label && !/shorts|live|canlı/i.test(b.label)).slice(0, layout === 'grid' ? 2 : 4)

  const avatarSrc = video.channelAvatar ?? subAvatar
  const showAvatar = showAvatars && !hideChannel && layout === 'grid' && !!video.channelName
  const showListAvatar = showAvatars && !hideChannel && layout === 'list' && !!video.channelName

  const statusBadge = video.isLive ? (
    <span className={`${styles.badge} ${styles.badgeLive}`}>
      <Radio size={12} />
      {t('card.live')}
    </span>
  ) : video.isUpcoming ? (
    <span className={`${styles.badge} ${styles.badgeUpcoming}`}>
      <CalendarClock size={12} />
      {t('card.upcomingBadge')}
    </span>
  ) : durationText ? (
    <span className={styles.badge}>{durationText}</span>
  ) : null

  const cardCls = [
    styles.card,
    styles[layout],
    textOnly ? styles.noThumb : '',
    pref === 'blur' ? styles.blurMode : '',
    active ? styles.active : '',
    watched ? styles.watched : '',
    className ?? ''
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <article className={cardCls} onContextMenu={onContextMenu} data-video-id={video.id}>
      {playlist && layout !== 'grid' && (
        <div className={styles.index} aria-hidden="true">
          {active ? <Zap size={14} /> : playlist.index + 1}
        </div>
      )}

      {!textOnly && (
        <div className={styles.thumbWrap} onMouseEnter={startPreview} onMouseLeave={stopPreview}>
          <Link to={route} className={styles.thumbLink} tabIndex={-1} aria-hidden="true" onAuxClick={onMiddleClick} draggable={false}>
            {hidden || broken ? (
              <span className={styles.thumbPlaceholder}>
                <ImageOff size={28} />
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
                onError={onImgError}
              />
            )}
            {frame >= 0 && frames.current && (
              <>
                <img key={frame} src={frames.current[frame]} alt="" className={styles.previewFrame} referrerPolicy="no-referrer" draggable={false} />
                <span className={styles.previewDots}>
                  {frames.current.map((_, i) => (
                    <span key={i} className={i === frame ? styles.dotOn : styles.dot} />
                  ))}
                </span>
              </>
            )}
            <span className={styles.badgesTL}>
              {watched && (
                <span className={`${styles.badge} ${styles.badgeWatched}`}>
                  <Check size={12} />
                  {t('card.watched')}
                </span>
              )}
              {isShort && !video.isLive && <span className={`${styles.badge} ${styles.badgeShorts}`}>{t('card.shorts')}</span>}
            </span>
            <span className={styles.badgesBR}>{statusBadge}</span>
            {progress !== undefined && progress > 0.01 && (
              <span className={styles.progress} aria-hidden="true">
                <span className={styles.progressFill} style={{ width: `${Math.max(3, progress * 100)}%` }} />
              </span>
            )}
          </Link>
          {!video.isLive && (
            <div className={styles.quick}>
              <IconButton
                label={inWatchLater ? t('menu.removeWatchLater') : t('menu.watchLater')}
                icon={inWatchLater ? <Check /> : <Clock />}
                variant="overlay"
                size="sm"
                tooltipPlacement="left"
                onClick={toggleWatchLater}
              />
              <IconButton label={t('menu.addToQueue')} icon={<ListOrdered />} variant="overlay" size="sm" tooltipPlacement="left" onClick={addToQueue} />
            </div>
          )}
        </div>
      )}

      <div className={styles.meta}>
        {showAvatar &&
          (channelRoute ? (
            <Link to={channelRoute} className={styles.avatarLink} tabIndex={-1} aria-hidden="true">
              <Avatar src={avatarSrc} name={video.channelName ?? ''} size={36} />
            </Link>
          ) : (
            <Avatar src={avatarSrc} name={video.channelName ?? ''} size={36} />
          ))}
        <div className={styles.text}>
          <h3 className={styles.titleWrap}>
            <Link to={route} className={styles.title} title={title} onAuxClick={onMiddleClick}>
              {title}
            </Link>
          </h3>
          {!hideChannel && video.channelName && (
            <div className={styles.channelRow}>
              {showListAvatar && <Avatar src={avatarSrc} name={video.channelName} size={22} />}
              {channelRoute ? (
                <Link to={channelRoute} className={styles.channel} title={video.channelName}>
                  {video.channelName}
                </Link>
              ) : (
                <span className={styles.channel}>{video.channelName}</span>
              )}
              {video.channelVerified && <BadgeCheck size={13} className={styles.verified} aria-label={t('card.verified')} />}
            </div>
          )}
          {(statParts.length > 0 || (textOnly && (statusBadge || isShort)) || extraBadges.length > 0) && (
            <div className={styles.stats}>
              {textOnly && statusBadge && <span className={styles.inlineBadge}>{statusBadge}</span>}
              {textOnly && isShort && <span className={`${styles.badge} ${styles.badgeShorts} ${styles.inlineBadge}`}>{t('card.shorts')}</span>}
              {statParts.map((p, i) => (
                <span key={i} className={styles.stat}>
                  {p}
                </span>
              ))}
              {extraBadges.map((b) => (
                <span key={b.label} className={styles.metaBadge}>
                  {b.label}
                </span>
              ))}
            </div>
          )}
          {layout === 'list' && showDescription && video.description && <p className={styles.description}>{video.description}</p>}
          {textOnly && progress !== undefined && progress > 0.01 && (
            <span className={styles.progressInline} aria-hidden="true">
              <span className={styles.progressFill} style={{ width: `${Math.max(3, progress * 100)}%` }} />
            </span>
          )}
        </div>
        <IconButton
          label={t('card.moreActions')}
          icon={<EllipsisVertical />}
          size="sm"
          className={styles.menuBtn}
          tooltip={false}
          aria-haspopup="menu"
          onClick={(e) => {
            e.stopPropagation()
            openContextMenuAt(e.currentTarget, menuItems())
          }}
        />
      </div>
    </article>
  )
}

export default memo(VideoCard)
