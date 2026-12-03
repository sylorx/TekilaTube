import type { ReactNode } from 'react'
import { SearchX, X } from 'lucide-react'
import { useT } from '../../i18n'
import { api } from '../../lib/api'
import { useAsync } from '../../lib/useAsync'
import FeedGrid from '../FeedGrid'
import Button from '../ui/Button'
import styles from './ChannelTabs.module.css'

export interface ChannelSearchResultsProps {
  channelId: string
  query: string
  onClear(): void
}

/** Results of api.yt.channelSearch for the search field in the channel tab bar. */
export default function ChannelSearchResults({ channelId, query, onClear }: ChannelSearchResultsProps): ReactNode {
  const t = useT()
  const { data, error, loading, reload } = useAsync(() => api.yt.channelSearch(channelId, query), [channelId, query])

  return (
    <div className={styles.tabContent}>
      <div className={styles.searchHead}>
        <h2 className={styles.searchTitle}>{t('channel.searchResults', { query })}</h2>
        <Button size="sm" variant="ghost" icon={<X size={15} />} onClick={onClear}>
          {t('channel.clearSearch')}
        </Button>
      </div>
      <FeedGrid
        items={data?.items ?? []}
        loading={loading}
        error={error}
        onRetry={reload}
        hideChannel
        emptyIcon={<SearchX size={28} />}
        emptyText={t('channel.searchEmpty', { query })}
        emptyDescription={t('channel.searchEmptyHint')}
        emptyAction={
          <Button variant="secondary" onClick={onClear}>
            {t('channel.clearSearch')}
          </Button>
        }
      />
    </div>
  )
}
