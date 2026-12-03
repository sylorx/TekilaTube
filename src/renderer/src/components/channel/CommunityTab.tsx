import type { ReactNode } from 'react'
import { MessagesSquare } from 'lucide-react'
import type { ChannelTabContent, CommunityPost } from '@shared/types'
import { useT } from '../../i18n'
import { api } from '../../lib/api'
import { usePaged, type PagedPage } from '../../lib/useAsync'
import InfiniteScroll from '../InfiniteScroll'
import ErrorState from '../states/ErrorState'
import EmptyState from '../states/EmptyState'
import CommunityPostCard from './CommunityPostCard'
import styles from './Community.module.css'

function toPostsPage(res: ChannelTabContent): PagedPage<CommunityPost> {
  if (res.tab !== 'community') return { items: [], continuation: undefined }
  return { items: res.items, continuation: res.continuation }
}

/** Community posts feed for a channel (text, images, polls, attached videos). */
export default function CommunityTab({ channelId }: { channelId: string }): ReactNode {
  const t = useT()
  const paged = usePaged<CommunityPost>(
    async () => toPostsPage(await api.yt.channelTab(channelId, 'community')),
    async (token) => toPostsPage(await api.yt.channelTabContinuation(channelId, 'community', token)),
    [channelId]
  )

  if (paged.loading && paged.items.length === 0) return <CommunitySkeleton />
  if (paged.error && paged.items.length === 0) return <ErrorState message={paged.error} onRetry={paged.reload} />
  if (paged.items.length === 0) return <EmptyState icon={<MessagesSquare size={28} />} title={t('channel.empty.community')} />

  return (
    <div className={styles.feed}>
      {paged.items.map((post, i) => (
        <CommunityPostCard key={`${post.id}-${i}`} post={post} channelId={channelId} />
      ))}
      {paged.error && <ErrorState compact message={paged.error} onRetry={paged.loadMore} />}
      {paged.hasMore && !paged.error && <InfiniteScroll onLoadMore={paged.loadMore} hasMore={paged.hasMore} loading={paged.loadingMore} />}
    </div>
  )
}

function CommunitySkeleton(): ReactNode {
  const t = useT()
  return (
    <div className={styles.feed} aria-busy="true" aria-label={t('common.loading')}>
      {Array.from({ length: 3 }, (_, i) => (
        <div key={i} className={styles.post}>
          <div className={styles.postHead}>
            <div className={`skeleton ${styles.skAvatar}`} />
            <div className={styles.headText}>
              <div className={`skeleton ${styles.skLine}`} style={{ width: 140 }} />
              <div className={`skeleton ${styles.skLine}`} style={{ width: 80, height: 10 }} />
            </div>
          </div>
          <div className={`skeleton ${styles.skLine}`} style={{ width: '94%' }} />
          <div className={`skeleton ${styles.skLine}`} style={{ width: '82%' }} />
          <div className={`skeleton ${styles.skLine}`} style={{ width: '58%' }} />
          {i === 0 && <div className={`skeleton ${styles.skMedia}`} />}
        </div>
      ))}
    </div>
  )
}
