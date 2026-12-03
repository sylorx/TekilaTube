import { memo, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { BadgeCheck, ChevronDown, ChevronUp, CornerDownRight, Heart, Pin, ThumbsUp } from 'lucide-react'
import type { Comment } from '@shared/types'
import { useT } from '../../i18n'
import { api, cleanIpcError } from '../../lib/api'
import { seekTo } from '../../player/store'
import Avatar from '../Avatar'
import DescriptionText from '../DescriptionText'
import Spinner from '../ui/Spinner'
import Tooltip from '../ui/Tooltip'
import { cx } from './watchUtils'
import styles from './Comments.module.css'

export interface CommentItemProps {
  comment: Comment
  videoId: string
  channelName: string
  channelAvatar?: string
  isReply?: boolean
}

interface RepliesState {
  items: Comment[]
  continuation?: string
  loading: boolean
  error?: string
  open: boolean
  loaded: boolean
}

const INITIAL: RepliesState = { items: [], loading: false, open: false, loaded: false }

function CommentItem({ comment, videoId, channelName, channelAvatar, isReply }: CommentItemProps): ReactNode {
  const t = useT()
  const [replies, setReplies] = useState<RepliesState>(INITIAL)
  const busy = useRef(false)
  const authorRoute = comment.authorId ? `/channel/${encodeURIComponent(comment.authorId)}` : undefined
  const replyCount = comment.replyCount ?? 0
  const canReply = !isReply && !!comment.repliesContinuation && replyCount > 0

  const fetchReplies = async (token: string, append: boolean): Promise<void> => {
    if (busy.current) return
    busy.current = true
    setReplies((r) => ({ ...r, loading: true, error: undefined, open: true }))
    try {
      const page = await api.yt.commentReplies(token)
      setReplies((r) => {
        const base = append ? r.items : []
        const seen = new Set(base.map((c) => c.id))
        const fresh = page.items.filter((c) => !seen.has(c.id))
        return {
          items: [...base, ...fresh],
          continuation: page.continuation && page.continuation !== token ? page.continuation : undefined,
          loading: false,
          open: true,
          loaded: true
        }
      })
    } catch (err) {
      setReplies((r) => ({ ...r, loading: false, error: cleanIpcError(err) }))
    } finally {
      busy.current = false
    }
  }

  const toggleReplies = (): void => {
    if (!comment.repliesContinuation) return
    if (replies.loaded) {
      setReplies((r) => ({ ...r, open: !r.open }))
      return
    }
    void fetchReplies(comment.repliesContinuation, false)
  }

  const author = (
    <span className={cx(styles.author, comment.authorIsChannelOwner && styles.owner)}>
      {comment.authorName}
      {comment.authorVerified && <BadgeCheck size={13} aria-label={t('watch.comments.verified')} />}
    </span>
  )

  return (
    <article className={cx(styles.comment, isReply && styles.reply)}>
      {authorRoute ? (
        <Link to={authorRoute} className={styles.avatarLink} aria-label={comment.authorName}>
          <Avatar src={comment.authorAvatar} name={comment.authorName} size={isReply ? 28 : 38} />
        </Link>
      ) : (
        <Avatar src={comment.authorAvatar} name={comment.authorName} size={isReply ? 28 : 38} />
      )}

      <div className={styles.commentBody}>
        {comment.isPinned && (
          <div className={styles.pinned}>
            <Pin size={12} aria-hidden />
            {t('watch.comments.pinnedBy', { name: channelName })}
          </div>
        )}
        <header className={styles.commentHead}>
          {authorRoute ? (
            <Link to={authorRoute} className={styles.authorLink}>
              {author}
            </Link>
          ) : (
            author
          )}
          {comment.publishedText && <span className={styles.time}>{comment.publishedText}</span>}
          {comment.isEdited && <span className={styles.time}>({t('watch.comments.edited')})</span>}
        </header>

        <DescriptionText text={comment.content} videoId={videoId} onTimestamp={seekTo} collapsedLines={isReply ? 4 : 5} className={styles.content} />

        <footer className={styles.commentFoot}>
          {comment.likeCountText && comment.likeCountText !== '0' && (
            <span className={styles.likes}>
              <ThumbsUp size={13} aria-hidden />
              <span className="tabular-nums">{comment.likeCountText}</span>
            </span>
          )}
          {comment.isHearted && (
            <Tooltip label={t('watch.comments.heartedBy', { name: channelName })}>
              <span className={styles.heart} aria-label={t('watch.comments.heartedBy', { name: channelName })}>
                <Avatar src={channelAvatar} name={channelName} size={18} />
                <Heart size={11} className={styles.heartIcon} fill="currentColor" aria-hidden />
              </span>
            </Tooltip>
          )}
        </footer>

        {canReply && (
          <button type="button" className={styles.repliesToggle} onClick={toggleReplies} aria-expanded={replies.open}>
            {replies.loading && !replies.loaded ? (
              <Spinner size={14} />
            ) : replies.open ? (
              <ChevronUp size={16} aria-hidden />
            ) : (
              <ChevronDown size={16} aria-hidden />
            )}
            {replies.open
              ? t('watch.comments.hideReplies')
              : replyCount === 1
                ? t('watch.comments.oneReply')
                : t('watch.comments.replies', { count: replyCount })}
          </button>
        )}

        {replies.open && (
          <div className={styles.replies}>
            {replies.items.map((r) => (
              <CommentItemMemo key={r.id} comment={r} videoId={videoId} channelName={channelName} channelAvatar={channelAvatar} isReply />
            ))}
            {replies.error && (
              <div className={styles.replyError} role="alert">
                <span>{t('watch.comments.repliesError', { error: replies.error })}</span>
                <button
                  type="button"
                  className={styles.linkButton}
                  onClick={() => {
                    const token = replies.loaded ? replies.continuation : comment.repliesContinuation
                    if (token) void fetchReplies(token, replies.loaded)
                  }}
                >
                  {t('common.retry')}
                </button>
              </div>
            )}
            {replies.loaded && replies.continuation && !replies.error && (
              <button
                type="button"
                className={styles.moreReplies}
                disabled={replies.loading}
                onClick={() => replies.continuation && void fetchReplies(replies.continuation, true)}
              >
                {replies.loading ? <Spinner size={14} /> : <CornerDownRight size={15} aria-hidden />}
                {t('watch.comments.moreReplies')}
              </button>
            )}
          </div>
        )}
      </div>
    </article>
  )
}

const CommentItemMemo = memo(CommentItem)
export default CommentItemMemo
