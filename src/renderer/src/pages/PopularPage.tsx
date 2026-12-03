import { useState, type ReactNode } from 'react'
import { Sparkles } from 'lucide-react'
import type { FeedItem } from '@shared/types'
import { useT } from '../i18n'
import { useSetting } from '../store/settings'
import { api } from '../lib/api'
import PageHeader from '../components/PageHeader'
import FeedGrid from '../components/FeedGrid'
import LayoutToggle from '../components/search/LayoutToggle'
import { useRegionName } from '../components/search/RegionPicker'
import { HiddenPageNotice, RefreshButton, UpdatedLabel } from '../components/search/FeedTools'
import { useBackendKey, useCachedFeed } from '../components/search/useCachedFeed'
import ContinueWatching from '../components/library/ContinueWatching'
import styles from './PopularPage.module.css'

const POPULAR_TTL = 10 * 60 * 1000

export default function PopularPage(): ReactNode {
  const t = useT()
  const hidden = useSetting('hidePopular')
  const [showAnyway, setShowAnyway] = useState(false)
  if (hidden && !showAnyway) {
    return (
      <div className={styles.page}>
        <PageHeader icon={<Sparkles />} title={t('discovery.popular.title')} />
        <HiddenPageNotice title={t('discovery.popular.title')} onShowAnyway={() => setShowAnyway(true)} />
      </div>
    )
  }
  return <PopularContent />
}

function PopularContent(): ReactNode {
  const t = useT()
  const regionLabel = useRegionName()
  const backendKey = useBackendKey()
  const feed = useCachedFeed<FeedItem>(
    `popular|${backendKey}`,
    POPULAR_TTL,
    () => api.yt.popular(),
    (token) => api.yt.popularContinuation(token)
  )

  return (
    <div className={styles.page}>
      <PageHeader
        icon={<Sparkles />}
        title={t('discovery.popular.title')}
        subtitle={
          <span className={styles.subtitle}>
            <span>{t('discovery.popular.subtitle', { region: regionLabel })}</span>
            {!feed.loading && feed.updatedAt && (
              <>
                <span className={styles.dot} aria-hidden="true" />
                <UpdatedLabel at={feed.updatedAt} />
              </>
            )}
          </span>
        }
        actions={
          <>
            <RefreshButton onClick={feed.refresh} loading={feed.loading} />
            <LayoutToggle />
          </>
        }
      />
      <section aria-busy={feed.loading || undefined} className={styles.feed}>
        <ContinueWatching />
        <FeedGrid
          items={feed.items}
          loading={feed.loading}
          loadingMore={feed.loadingMore}
          hasMore={feed.hasMore}
          onLoadMore={feed.loadMore}
          error={feed.error}
          onRetry={feed.refresh}
          emptyText={t('discovery.popular.empty')}
          emptyDescription={t('discovery.popular.emptyHint')}
          emptyIcon={<Sparkles size={28} />}
        />
      </section>
    </div>
  )
}
