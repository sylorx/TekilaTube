import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  AppWindow,
  BookmarkCheck,
  BookmarkPlus,
  Copy,
  EllipsisVertical,
  ExternalLink,
  ImageOff,
  Link as LinkIcon,
  ListVideo,
  Play,
  Shuffle
} from 'lucide-react'
import type { PlaylistDetails, VideoSummary } from '@shared/types'
import { useT } from '../../i18n'
import { useSetting } from '../../store/settings'
import { openContextMenuAt, type MenuItem } from '../../store/ui'
import { api } from '../../lib/api'
import { bestThumbnail, normalizeImageUrl, videoThumbnail } from '../../lib/thumbnails'
import { invidiousPlaylistUrl, youtubePlaylistUrl } from '../../lib/links'
import Avatar from '../Avatar'
import DescriptionText from '../DescriptionText'
import Button from '../ui/Button'
import IconButton from '../ui/IconButton'
import { countLabel } from './ChannelHeader'
import { copyWithToast } from './channelUtils'
import styles from './PlaylistHero.module.css'

export interface PlaylistHeroProps {
  details: PlaylistDetails
  videos: VideoSummary[]
  /** route used for "open in new window" */
  route: string
  saving: boolean
  savingCount: number
  savedLocalId?: string
  onPlayAll(): void
  onShuffle(): void
  onSave(): void
  onOpenSaved(): void
}

function thumbOf(v: VideoSummary): string {
  return normalizeImageUrl(bestThumbnail(v.thumbnails, 320)) ?? videoThumbnail(v.id, 'mq')
}

function Cover({ details, videos, onPlay }: { details: PlaylistDetails; videos: VideoSummary[]; onPlay(): void }): ReactNode {
  const t = useT()
  const pref = useSetting('thumbnailPreference')
  const [broken, setBroken] = useState(false)
  const mosaic = videos.length >= 4 ? videos.slice(0, 4).map(thumbOf) : null
  const single = normalizeImageUrl(bestThumbnail(details.thumbnails, 480)) ?? (videos[0] ? videoThumbnail(videos[0].id, 'hq') : undefined)
  const hidden = pref === 'hidden'

  return (
    <button
      type="button"
      className={`${styles.cover} ${pref === 'blur' ? styles.coverBlur : ''}`}
      onClick={onPlay}
      disabled={videos.length === 0}
      aria-label={t('channel.pl.playAll')}
    >
      {hidden || (!mosaic && (!single || broken)) ? (
        <span className={styles.coverPlaceholder}>
          {hidden ? <ListVideo size={40} /> : <ImageOff size={36} />}
        </span>
      ) : mosaic ? (
        <span className={styles.mosaic}>
          {mosaic.map((src, i) => (
            <img key={`${src}-${i}`} src={src} alt="" referrerPolicy="no-referrer" draggable={false} loading="lazy" />
          ))}
        </span>
      ) : (
        <img className={styles.coverImg} src={single} alt="" referrerPolicy="no-referrer" draggable={false} onError={() => setBroken(true)} />
      )}
      {videos.length > 0 && (
        <span className={styles.coverPlay} aria-hidden="true">
          <Play size={30} fill="currentColor" />
        </span>
      )}
    </button>
  )
}

/** YouTube playlist header: blurred backdrop, cover mosaic, metadata and primary actions. */
export default function PlaylistHero({
  details,
  videos,
  route,
  saving,
  savingCount,
  savedLocalId,
  onPlayAll,
  onShuffle,
  onSave,
  onOpenSaved
}: PlaylistHeroProps): ReactNode {
  const t = useT()
  const hideViews = useSetting('hideViewCounts')
  const pref = useSetting('thumbnailPreference')
  const instance = useSetting('invidiousInstance')
  const backdrop = pref === 'hidden' ? undefined : videos[0] ? thumbOf(videos[0]) : normalizeImageUrl(bestThumbnail(details.thumbnails, 320))
  const channelRoute = details.channelId ? `/channel/${encodeURIComponent(details.channelId)}` : undefined

  const count =
    countLabel(details.videoCountText, 'channel.pl.videoCount', t) ??
    (details.videoCount !== undefined ? t('channel.pl.videoCount', { count: details.videoCount }) : undefined)
  const stats = [count, hideViews ? undefined : details.viewCountText, details.lastUpdatedText].filter((s): s is string => !!s)
  const empty = videos.length === 0

  const moreMenu = (): MenuItem[] => [
    { label: t('channel.pl.openInNewWindow'), icon: <AppWindow size={16} />, onClick: () => void api.app.newWindow(route) },
    { label: t('channel.pl.openOnYoutube'), icon: <ExternalLink size={16} />, onClick: () => void api.app.openExternal(youtubePlaylistUrl(details.id)) },
    {
      label: t('channel.pl.copyLink'),
      icon: <LinkIcon size={16} />,
      divider: true,
      onClick: () => void copyWithToast(youtubePlaylistUrl(details.id), t('channel.linkCopied'), t)
    },
    {
      label: t('channel.pl.copyInvidious'),
      icon: <Copy size={16} />,
      onClick: () => void copyWithToast(invidiousPlaylistUrl(instance, details.id), t('channel.linkCopied'), t)
    }
  ]

  return (
    <header className={styles.hero}>
      <div className={styles.backdrop} aria-hidden="true">
        {backdrop && <img src={backdrop} alt="" referrerPolicy="no-referrer" draggable={false} />}
      </div>

      <div className={styles.inner}>
        <Cover details={details} videos={videos} onPlay={onPlayAll} />

        <div className={styles.info}>
          <span className={styles.kicker}>
            <ListVideo size={14} aria-hidden="true" />
            {t('channel.pl.label')}
          </span>
          <h1 className={styles.title} title={details.title}>
            {details.title}
          </h1>

          {details.channelName && (
            <div className={styles.channel}>
              <Avatar src={details.channelAvatar} name={details.channelName} size={26} />
              {channelRoute ? (
                <Link to={channelRoute} className={styles.channelLink} title={details.channelName}>
                  {details.channelName}
                </Link>
              ) : (
                <span className={styles.channelName}>{details.channelName}</span>
              )}
            </div>
          )}

          {stats.length > 0 && (
            <div className={styles.stats}>
              {stats.map((s, i) => (
                <span key={i}>{s}</span>
              ))}
            </div>
          )}

          {details.description?.trim() && <DescriptionText text={details.description} collapsedLines={3} className={styles.description} />}

          <div className={styles.actions}>
            <Button variant="primary" icon={<Play size={16} fill="currentColor" />} onClick={onPlayAll} disabled={empty} title={empty ? t('channel.pl.noVideos') : undefined}>
              {t('channel.pl.playAll')}
            </Button>
            <Button variant="secondary" icon={<Shuffle size={16} />} onClick={onShuffle} disabled={empty}>
              {t('channel.pl.shuffle')}
            </Button>
            {savedLocalId ? (
              <Button variant="soft" icon={<BookmarkCheck size={16} />} onClick={onOpenSaved}>
                {t('channel.pl.openInLibrary')}
              </Button>
            ) : (
              <Button variant="secondary" icon={<BookmarkPlus size={16} />} onClick={onSave} loading={saving} disabled={empty}>
                {saving ? t('channel.pl.savingProgress', { count: savingCount }) : t('channel.pl.save')}
              </Button>
            )}
            <IconButton
              label={t('channel.pl.copyLink')}
              icon={<LinkIcon />}
              variant="solid"
              onClick={() => void copyWithToast(youtubePlaylistUrl(details.id), t('channel.linkCopied'), t)}
            />
            <IconButton
              label={t('channel.pl.moreActions')}
              icon={<EllipsisVertical />}
              variant="solid"
              aria-haspopup="menu"
              onClick={(e) => openContextMenuAt(e.currentTarget, moreMenu())}
            />
          </div>
        </div>
      </div>
    </header>
  )
}

export function PlaylistHeroSkeleton(): ReactNode {
  const t = useT()
  return (
    <div className={styles.hero} aria-busy="true" aria-label={t('common.loading')}>
      <div className={styles.inner}>
        <div className={`skeleton ${styles.cover}`} />
        <div className={styles.info}>
          <div className="skeleton" style={{ width: 110, height: 12 }} />
          <div className="skeleton" style={{ width: 'min(460px, 90%)', height: 34 }} />
          <div className="skeleton" style={{ width: 180, height: 16 }} />
          <div className="skeleton" style={{ width: 'min(300px, 70%)', height: 14 }} />
          <div className={styles.actions}>
            <div className="skeleton" style={{ width: 140, height: 38, borderRadius: 'var(--radius-pill)' }} />
            <div className="skeleton" style={{ width: 120, height: 38, borderRadius: 'var(--radius-pill)' }} />
          </div>
        </div>
      </div>
    </div>
  )
}
