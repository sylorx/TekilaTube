import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { MessageSquare, MessageSquareOff } from 'lucide-react'
import type { Comment, CommentSort } from '@shared/types'
import { useT } from '../../i18n'
import { useSetting } from '../../store/settings'
import { api, cleanIpcError } from '../../lib/api'
import InfiniteScroll from '../InfiniteScroll'
import Tabs from '../ui/Tabs'
import { ErrorState } from '../states/ErrorState'
import { EmptyState } from '../states/EmptyState'
import CommentItem from './CommentItem'
import { useInViewOnce } from './watchUtils'
import styles from './Comments.module.css'

export interface CommentsSectionProps {
  videoId: string
  channelName: string
  channelAvatar?: string
  /** count text from the video details ("1,2 B") */
  countText?: string
  isLive?: boolean
}

interface CommentsState {
  items: Comment[]
  continuation?: string
  totalText?: string
  loading: boolean
  loadingMore: boolean
  error?: string
  moreError?: string
  loaded: boolean
}

const EMPTY: CommentsState = { items: [], loading: false, loadingMore: false, loaded: false }

const DISABLED_RE = /(disabled|turned off|kapat|devre dışı|no comments)/i

function CommentSkeleton(): ReactNode {
  return (
    <div className={styles.skeletonRow} aria-hidden>
      <span className={`skeleton ${styles.skeletonAvatar}`} />
      <span className={styles.skeletonLines}>
        <span className={`skeleton ${styles.skeletonLine}`} style={{ width: '28%' }} />
        <span className={`skeleton ${styles.skeletonLine}`} style={{ width: '92%' }} />
        <span className={`skeleton ${styles.skeletonLine}`} style={{ width: '64%' }} />
      </span>
    </div>
  )
}

export default function CommentsSection({ videoId, channelName, channelAvatar, countText, isLive }: CommentsSectionProps): ReactNode {
  const t = useT()
  const defaultSort = useSetting('defaultCommentSort')
  const [sort, setSort] = useState<CommentSort>(defaultSort)
  const [state, setState] = useState<CommentsState>(EMPTY)
  const [reloadKey, setReloadKey] = useState(0)
  const sectionRef = useRef<HTMLElement>(null)
  const visible = useInViewOnce(sectionRef, 500)
  const requestId = useRef(0)
  const stateRef = useRef(state)
  stateRef.current = state

  // First page (re-runs on sort change / retry). Request ids make it race-safe.
  useEffect(() => {
    if (!visible) return
    const id = ++requestId.current
    setState({ ...EMPTY, loading: true })
    api.yt
      .comments(videoId, sort)
      .then((page) => {
        if (id !== requestId.current) return
        setState({
          items: page.items,
          continuation: page.continuation,
          totalText: page.totalCountText,
          loading: false,
          loadingMore: false,
          loaded: true
        })
      })
      .catch((err: unknown) => {
        if (id !== requestId.current) return
        setState({ ...EMPTY, error: cleanIpcError(err), loaded: true })
      })
  }, [videoId, sort, visible, reloadKey])

  const loadMore = useCallback(() => {
    const s = stateRef.current
    if (!s.continuation || s.loadingMore || s.loading) return
    const token = s.continuation
    const id = requestId.current
    setState((p) => ({ ...p, loadingMore: true, moreError: undefined }))
    api.yt
      .commentsContinuation(token)
      .then((page) => {
        if (id !== requestId.current) return
        setState((p) => {
          const seen = new Set(p.items.map((c) => c.id))
          return {
            ...p,
            items: [...p.items, ...page.items.filter((c) => !seen.has(c.id))],
            continuation: page.continuation && page.continuation !== token ? page.continuation : undefined,
            totalText: p.totalText ?? page.totalCountText,
            loadingMore: false
          }
        })
      })
      .catch((err: unknown) => {
        if (id !== requestId.current) return
        setState((p) => ({ ...p, loadingMore: false, moreError: cleanIpcError(err) }))
      })
  }, [])

  const total = state.totalText ?? countText
  const disabled = !!state.error && DISABLED_RE.test(state.error)

  return (
    <section ref={sectionRef} className={styles.section} aria-labelledby="watch-comments-title">
      <header className={styles.sectionHead}>
        <h2 id="watch-comments-title" className={styles.sectionTitle}>
          <MessageSquare size={18} aria-hidden />
          {t('watch.comments.title')}
          {total && <span className={styles.total}>{total}</span>}
        </h2>
        {!disabled && (
          <Tabs<CommentSort>
            value={sort}
            onChange={setSort}
            variant="pill"
            size="sm"
            ariaLabel={t('watch.comments.sort')}
            tabs={[
              { value: 'top', label: t('watch.comments.sortTop') },
              { value: 'newest', label: t('watch.comments.sortNewest') }
            ]}
          />
        )}
      </header>

      {(!visible || state.loading) && (
        <div className={styles.list}>
          {Array.from({ length: 4 }, (_, i) => (
            <CommentSkeleton key={i} />
          ))}
        </div>
      )}

      {state.error &&
        (disabled ? (
          <EmptyState compact icon={<MessageSquareOff size={28} />} title={t('watch.comments.disabled')} description={state.error} />
        ) : (
          <ErrorState compact message={state.error} onRetry={() => setReloadKey((k) => k + 1)} />
        ))}

      {state.loaded && !state.error && state.items.length === 0 && (
        <EmptyState
          compact
          icon={<MessageSquare size={28} />}
          title={isLive ? t('watch.comments.liveEmpty') : t('watch.comments.empty')}
        />
      )}

      {state.items.length > 0 && (
        <div className={styles.list}>
          {state.items.map((c) => (
            <CommentItem key={c.id} comment={c} videoId={videoId} channelName={channelName} channelAvatar={channelAvatar} />
          ))}
        </div>
      )}

      {state.moreError && (
        <ErrorState compact message={state.moreError} onRetry={loadMore} />
      )}

      {state.loaded && !state.error && !state.moreError && (
        <InfiniteScroll onLoadMore={loadMore} hasMore={!!state.continuation} loading={state.loadingMore} />
      )}
    </section>
  )
}
