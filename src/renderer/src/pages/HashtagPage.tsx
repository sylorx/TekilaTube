import { type ReactNode } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ExternalLink, Hash, Link2, Search } from 'lucide-react'
import type { FeedItem } from '@shared/types'
import { useT } from '../i18n'
import { useSetting } from '../store/settings'
import { useLibrary } from '../store/library'
import { toast } from '../store/ui'
import { api } from '../lib/api'
import { copyText } from '../lib/clipboard'
import { openExternal } from '../lib/links'
import FeedGrid from '../components/FeedGrid'
import Button from '../components/ui/Button'
import IconButton from '../components/ui/IconButton'
import EmptyState from '../components/states/EmptyState'
import LayoutToggle from '../components/search/LayoutToggle'
import { RefreshButton, UpdatedLabel } from '../components/search/FeedTools'
import { useBackendKey, useCachedFeed } from '../components/search/useCachedFeed'
import { searchRoute } from '../components/search/searchParams'
import styles from './HashtagPage.module.css'

const HASHTAG_TTL = 5 * 60 * 1000

function normalizeTag(raw: string | undefined): string {
  let tag = raw ?? ''
  try {
    tag = decodeURIComponent(tag)
  } catch {
    /* already decoded */
  }
  return tag.trim().replace(/^#+/, '').replace(/\s+/g, '')
}

export default function HashtagPage(): ReactNode {
  const t = useT()
  const { tag: rawTag } = useParams()
  const tag = normalizeTag(rawTag)
  if (!tag) {
    return <EmptyState icon={<Hash size={28} />} title={t('discovery.hashtag.invalid')} description={t('discovery.hashtag.invalidHint')} />
  }
  return <HashtagContent tag={tag} />
}

function HashtagContent({ tag }: { tag: string }): ReactNode {
  const t = useT()
  const navigate = useNavigate()
  const addSearch = useLibrary((s) => s.addSearch)
  const defaultSort = useSetting('defaultSearchSort')
  const backendKey = useBackendKey()
  const feed = useCachedFeed<FeedItem>(
    `hashtag|${backendKey}|${tag.toLocaleLowerCase()}`,
    HASHTAG_TTL,
    () => api.yt.hashtag(tag),
    (token) => api.yt.hashtagContinuation(token)
  )

  const youtubeUrl = `https://www.youtube.com/hashtag/${encodeURIComponent(tag.toLocaleLowerCase())}`

  const searchTag = (): void => {
    const q = `#${tag}`
    addSearch(q)
    navigate(searchRoute(q, undefined, defaultSort))
  }

  const copyLink = async (): Promise<void> => {
    try {
      await copyText(youtubeUrl)
      toast(t('discovery.hashtag.copied'), { type: 'success' })
    } catch {
      toast(t('discovery.hashtag.copyFailed'), { type: 'error' })
    }
  }

  return (
    <div className={styles.page}>
      <header className={styles.hero}>
        <div className={styles.heroBg} aria-hidden="true">
          <Hash className={styles.heroWatermark} />
        </div>
        <div className={styles.heroBadge} aria-hidden="true">
          <Hash size={30} strokeWidth={2.5} />
        </div>
        <div className={styles.heroText}>
          <span className={styles.eyebrow}>{t('discovery.hashtag.label')}</span>
          <h1 className={styles.title} title={`#${tag}`}>
            <span className={styles.hashMark}>#</span>
            {tag}
          </h1>
          <div className={styles.subtitle}>
            <span>{t('discovery.hashtag.subtitle', { tag })}</span>
            {!feed.loading && feed.updatedAt && (
              <>
                <span className={styles.dot} aria-hidden="true" />
                <UpdatedLabel at={feed.updatedAt} />
              </>
            )}
          </div>
        </div>
        <div className={styles.actions}>
          <Button variant="primary" icon={<Search size={16} />} onClick={searchTag}>
            {t('discovery.hashtag.search')}
          </Button>
          <IconButton label={t('discovery.hashtag.copyLink')} icon={<Link2 size={18} />} variant="solid" onClick={() => void copyLink()} />
          <IconButton label={t('discovery.hashtag.openYoutube')} icon={<ExternalLink size={18} />} variant="solid" onClick={() => openExternal(youtubeUrl)} />
          <RefreshButton onClick={feed.refresh} loading={feed.loading} />
          <LayoutToggle />
        </div>
      </header>

      <section aria-busy={feed.loading || undefined} className={styles.feed}>
        <FeedGrid
          items={feed.items}
          loading={feed.loading}
          loadingMore={feed.loadingMore}
          hasMore={feed.hasMore}
          onLoadMore={feed.loadMore}
          error={feed.error}
          onRetry={feed.refresh}
          emptyText={t('discovery.hashtag.empty', { tag })}
          emptyDescription={t('discovery.hashtag.emptyHint')}
          emptyIcon={<Hash size={28} />}
          emptyAction={
            <Button variant="primary" icon={<Search size={16} />} onClick={searchTag}>
              {t('discovery.hashtag.search')}
            </Button>
          }
        />
      </section>
    </div>
  )
}
