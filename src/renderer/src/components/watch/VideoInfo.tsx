import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { BadgeCheck, CalendarClock, EyeOff, Radio, ShieldAlert, Sparkles } from 'lucide-react'
import type { VideoDetails } from '@shared/types'
import { useT } from '../../i18n'
import { useSettings } from '../../store/settings'
import { formatDateTime, formatNumber } from '../../lib/format'
import Avatar from '../Avatar'
import SubscribeButton from '../SubscribeButton'
import Tooltip from '../ui/Tooltip'
import VideoActions from './VideoActions'
import styles from './VideoInfo.module.css'

export interface VideoInfoProps {
  details: VideoDetails
  /** display title (DeArrow / de-clickbait aware) */
  title: string
  playlistId?: string
  localPlaylist?: boolean
}

function normalizeTag(tag: string): string {
  return tag.replace(/^#/, '').trim()
}

export default function VideoInfo({ details, title, playlistId, localPlaylist }: VideoInfoProps): ReactNode {
  const t = useT()
  const settings = useSettings()
  const lang = settings.language
  const channelRoute = details.channelId ? `/channel/${encodeURIComponent(details.channelId)}` : undefined
  const hashtags = (details.hashtags ?? []).map(normalizeTag).filter(Boolean).slice(0, 6)

  // views · date
  const meta: ReactNode[] = []
  if (!settings.hideViewCounts) {
    if (details.isLive && (details.viewCountText || details.viewCount !== undefined)) {
      meta.push(
        details.viewCount !== undefined
          ? t('watch.meta.watching', { count: formatNumber(details.viewCount, lang) })
          : details.viewCountText
      )
    } else if (details.viewCount !== undefined) {
      meta.push(t('watch.meta.views', { count: formatNumber(details.viewCount, lang) }))
    } else if (details.viewCountText) {
      meta.push(details.viewCountText)
    }
  }
  if (details.isUpcoming && details.premiereTimestamp) {
    meta.push(t('watch.meta.premieres', { time: formatDateTime(details.premiereTimestamp, lang) }))
  } else if (details.publishedText || details.publishDate) {
    meta.push(
      <Tooltip key="date" label={details.publishDate ?? details.publishedText} placement="bottom" disabled={!details.publishDate}>
        <span>{details.publishedText ?? details.publishDate}</span>
      </Tooltip>
    )
  }

  const deArrowed = title !== details.title

  return (
    <section className={styles.info} aria-labelledby="watch-title">
      {(hashtags.length > 0 || details.isLive || details.isUpcoming || details.isPostLiveDvr || details.ageRestricted || details.isUnlisted) && (
        <div className={styles.topRow}>
          {details.isLive && (
            <span className={`${styles.status} ${styles.live}`}>
              <Radio size={13} aria-hidden />
              {t('watch.status.live')}
            </span>
          )}
          {details.isPostLiveDvr && !details.isLive && (
            <span className={`${styles.status} ${styles.dvr}`}>
              <Radio size={13} aria-hidden />
              {t('watch.status.dvr')}
            </span>
          )}
          {details.isUpcoming && (
            <span className={`${styles.status} ${styles.upcoming}`}>
              <CalendarClock size={13} aria-hidden />
              {details.premiereTimestamp ? t('watch.status.premiere') : t('watch.status.upcoming')}
            </span>
          )}
          {details.ageRestricted && (
            <span className={`${styles.status} ${styles.warn}`}>
              <ShieldAlert size={13} aria-hidden />
              {t('watch.status.ageRestricted')}
            </span>
          )}
          {details.isUnlisted && (
            <span className={`${styles.status} ${styles.neutral}`}>
              <EyeOff size={13} aria-hidden />
              {t('watch.status.unlisted')}
            </span>
          )}
          {hashtags.map((tag) => (
            <Link key={tag} to={`/hashtag/${encodeURIComponent(tag)}`} className={styles.hashtag}>
              #{tag}
            </Link>
          ))}
        </div>
      )}

      <h1 id="watch-title" className={styles.title}>
        {title}
        {deArrowed && (
          <Tooltip label={t('watch.title.original', { title: details.title })} placement="bottom">
            <span className={styles.deArrow} tabIndex={0} aria-label={t('watch.title.original', { title: details.title })}>
              <Sparkles size={14} aria-hidden />
            </span>
          </Tooltip>
        )}
      </h1>

      {meta.length > 0 && (
        <div className={styles.meta}>
          {meta.map((m, i) => (
            <span key={i} className={styles.metaItem}>
              {m}
            </span>
          ))}
        </div>
      )}

      <div className={styles.bar}>
        <div className={styles.channel}>
          {channelRoute ? (
            <Link to={channelRoute} className={styles.avatarLink} aria-label={details.channelName}>
              <Avatar src={details.channelAvatar} name={details.channelName} size={44} />
            </Link>
          ) : (
            <Avatar src={details.channelAvatar} name={details.channelName} size={44} />
          )}
          <div className={styles.channelText}>
            <div className={styles.channelNameRow}>
              {channelRoute ? (
                <Link to={channelRoute} className={styles.channelName} title={details.channelName}>
                  {details.channelName}
                </Link>
              ) : (
                <span className={styles.channelName}>{details.channelName}</span>
              )}
              {details.channelVerified && (
                <Tooltip label={t('watch.channel.verified')}>
                  <BadgeCheck size={15} className={styles.verified} aria-label={t('watch.channel.verified')} />
                </Tooltip>
              )}
            </div>
            {!settings.hideSubscriberCounts && details.subscriberCountText && (
              <span className={styles.subs}>{details.subscriberCountText}</span>
            )}
            {details.channelHandle && (settings.hideSubscriberCounts || !details.subscriberCountText) && (
              <span className={styles.subs}>{details.channelHandle}</span>
            )}
          </div>
          {details.channelId && (
            <SubscribeButton
              channelId={details.channelId}
              channelName={details.channelName}
              channelAvatar={details.channelAvatar}
              className={styles.subscribe}
            />
          )}
        </div>
        <VideoActions details={details} title={title} playlistId={playlistId} localPlaylist={localPlaylist} />
      </div>
    </section>
  )
}

