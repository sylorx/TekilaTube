import { memo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { BarChart3, Copy, EllipsisVertical, ExternalLink, Link as LinkIcon, MessageSquare, ThumbsUp } from 'lucide-react'
import type { CommunityPost } from '@shared/types'
import { useT } from '../../i18n'
import { useSetting } from '../../store/settings'
import { openContextMenu, openContextMenuAt, type MenuItem } from '../../store/ui'
import { api } from '../../lib/api'
import { normalizeImageUrl } from '../../lib/thumbnails'
import Avatar from '../Avatar'
import DescriptionText from '../DescriptionText'
import VideoCard from '../VideoCard'
import IconButton from '../ui/IconButton'
import ImageLightbox from './ImageLightbox'
import { countLabel } from './ChannelHeader'
import { copyWithToast, parsePercent } from './channelUtils'
import styles from './Community.module.css'

const MAX_TILES = 4

function postUrl(id: string): string {
  return `https://www.youtube.com/post/${encodeURIComponent(id)}`
}

export interface CommunityPostCardProps {
  post: CommunityPost
  channelId?: string
}

function CommunityPostCard({ post, channelId }: CommunityPostCardProps): ReactNode {
  const t = useT()
  const hideLikes = useSetting('hideLikeCounts')
  const hideComments = useSetting('hideComments')
  const [lightbox, setLightbox] = useState<number | null>(null)
  const channelRoute = channelId ? `/channel/${encodeURIComponent(channelId)}` : undefined

  const menu = (): MenuItem[] => {
    const items: MenuItem[] = []
    if (post.content) {
      items.push({ label: t('channel.community.copyText'), icon: <Copy size={16} />, onClick: () => void copyWithToast(post.content, t('channel.textCopied'), t) })
    }
    items.push(
      { label: t('channel.copyLink'), icon: <LinkIcon size={16} />, onClick: () => void copyWithToast(postUrl(post.id), t('channel.linkCopied'), t) },
      { label: t('channel.openOnYoutube'), icon: <ExternalLink size={16} />, onClick: () => void api.app.openExternal(postUrl(post.id)) }
    )
    return items
  }

  const images = post.images.map((i) => normalizeImageUrl(i) ?? i).filter(Boolean)
  const tiles = images.slice(0, MAX_TILES)
  const extra = images.length - tiles.length
  const likes = hideLikes ? undefined : countLabel(post.likeCountText, 'channel.community.likes', t)
  const comments = hideComments ? undefined : countLabel(post.commentCountText, 'channel.community.comments', t)

  const pollChoices = post.poll?.choices.map((c) => ({ ...c, value: parsePercent(c.percent) })) ?? []
  const maxValue = pollChoices.reduce((m, c) => Math.max(m, c.value ?? 0), 0)

  const name = (
    <span className={styles.author} title={post.authorName}>
      {post.authorName}
    </span>
  )

  return (
    <article className={styles.post} onContextMenu={(e) => openContextMenu(e, menu())}>
      <header className={styles.postHead}>
        {channelRoute ? (
          <Link to={channelRoute} className={styles.avatarLink} tabIndex={-1} aria-hidden="true">
            <Avatar src={post.authorAvatar} name={post.authorName} size={40} />
          </Link>
        ) : (
          <Avatar src={post.authorAvatar} name={post.authorName} size={40} />
        )}
        <div className={styles.headText}>
          {channelRoute ? (
            <Link to={channelRoute} className={styles.authorLink}>
              {name}
            </Link>
          ) : (
            name
          )}
          {post.publishedText && <span className={styles.time}>{post.publishedText}</span>}
        </div>
        <IconButton
          label={t('card.moreActions')}
          icon={<EllipsisVertical />}
          size="sm"
          tooltip={false}
          aria-haspopup="menu"
          onClick={(e) => openContextMenuAt(e.currentTarget, menu())}
        />
      </header>

      {post.content && <DescriptionText text={post.content} collapsedLines={8} className={styles.text} />}

      {tiles.length > 0 && (
        <div className={`${styles.images} ${styles[`images${Math.min(tiles.length, 4)}`]}`}>
          {tiles.map((src, i) => (
            <button
              key={`${src}-${i}`}
              type="button"
              className={styles.tile}
              onClick={() => setLightbox(i)}
              aria-label={`${t('channel.community.openImage')} · ${t('channel.community.image', { n: i + 1 })}`}
            >
              <img src={src} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" draggable={false} />
              {i === tiles.length - 1 && extra > 0 && <span className={styles.moreTiles}>{t('channel.community.moreImages', { count: extra })}</span>}
            </button>
          ))}
        </div>
      )}

      {post.poll && pollChoices.length > 0 && (
        <div className={styles.poll} role="list" aria-label={t('channel.community.poll')}>
          {pollChoices.map((c, i) => {
            const leading = c.value !== undefined && c.value === maxValue && maxValue > 0
            return (
              <div key={`${c.text}-${i}`} role="listitem" className={`${styles.choice} ${leading ? styles.choiceLeading : ''}`}>
                {c.value !== undefined && <span className={styles.choiceBar} style={{ width: `${c.value}%` }} aria-hidden="true" />}
                <span className={styles.choiceText}>{c.text}</span>
                {c.percent && <span className={styles.choicePercent}>{c.percent}</span>}
              </div>
            )
          })}
          {post.poll.totalVotes && (
            <div className={styles.pollFoot}>
              <BarChart3 size={14} aria-hidden="true" />
              {t('channel.community.votes', { count: post.poll.totalVotes })}
            </div>
          )}
        </div>
      )}

      {post.video && (
        <div className={styles.video} aria-label={t('channel.community.attachedVideo')}>
          <VideoCard video={post.video} layout="list" showDescription={false} />
        </div>
      )}

      {(likes || comments) && (
        <footer className={styles.postFoot}>
          {likes && (
            <span className={styles.stat}>
              <ThumbsUp size={15} aria-hidden="true" />
              {likes}
            </span>
          )}
          {comments && (
            <span className={styles.stat}>
              <MessageSquare size={15} aria-hidden="true" />
              {comments}
            </span>
          )}
        </footer>
      )}

      <ImageLightbox images={images} index={lightbox} onIndexChange={setLightbox} />
    </article>
  )
}

export default memo(CommunityPostCard)
