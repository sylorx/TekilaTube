import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Search, SearchX, SlidersHorizontal, Sparkles, Wand2 } from 'lucide-react'
import type { FeedItem, SearchSort } from '@shared/types'
import { useT } from '../i18n'
import { useSetting } from '../store/settings'
import { useLibrary } from '../store/library'
import { api } from '../lib/api'
import { formatNumber } from '../lib/format'
import PageHeader from '../components/PageHeader'
import FeedGrid from '../components/FeedGrid'
import Button from '../components/ui/Button'
import Chip from '../components/ui/Chip'
import SearchLanding from '../components/search/SearchLanding'
import SearchFiltersPanel, { ActiveFilterChips } from '../components/search/SearchFiltersPanel'
import LayoutToggle from '../components/search/LayoutToggle'
import { RefreshButton } from '../components/search/FeedTools'
import { useBackendKey, useCachedFeed } from '../components/search/useCachedFeed'
import {
  activeFilterCount,
  buildSearchQuery,
  defaultFilters,
  filtersKey,
  parseSearchParams,
  searchRoute,
  toApiFilters,
  type ResolvedFilters
} from '../components/search/searchParams'
import styles from './SearchPage.module.css'

const SEARCH_TTL = 5 * 60 * 1000
const FILTERS_OPEN_KEY = 'tubes.search.filtersOpen'

interface SearchMeta {
  correctedQuery?: string
  estimatedResults?: number
  refinements?: string[]
}

export default function SearchPage(): ReactNode {
  const [params] = useSearchParams()
  const defaultSort = useSetting('defaultSearchSort')
  const { q, filters } = useMemo(() => parseSearchParams(params, defaultSort), [params, defaultSort])
  if (!q) return <SearchLanding />
  return <SearchResults q={q} filters={filters} defaultSort={defaultSort} />
}

function readFiltersOpen(): boolean {
  try {
    return localStorage.getItem(FILTERS_OPEN_KEY) === '1'
  } catch {
    return false
  }
}

function SearchResults({ q, filters, defaultSort }: { q: string; filters: ResolvedFilters; defaultSort: SearchSort }): ReactNode {
  const t = useT()
  const navigate = useNavigate()
  const lang = useSetting('language')
  const addSearch = useLibrary((s) => s.addSearch)
  const backendKey = useBackendKey()
  const [filtersOpen, setFiltersOpen] = useState(readFiltersOpen)
  const activeCount = activeFilterCount(filters, defaultSort)

  useEffect(() => {
    try {
      localStorage.setItem(FILTERS_OPEN_KEY, filtersOpen ? '1' : '0')
    } catch {
      /* storage unavailable: keep the in-memory state */
    }
  }, [filtersOpen])

  const fKey = filtersKey(q, filters)
  const feed = useCachedFeed<FeedItem, SearchMeta>(
    `search|${backendKey}|${fKey}`,
    SEARCH_TTL,
    async () => {
      const res = await api.yt.search(q, toApiFilters(filters))
      return {
        items: res.items,
        continuation: res.continuation,
        meta: { correctedQuery: res.correctedQuery, estimatedResults: res.estimatedResults, refinements: res.refinements }
      }
    },
    async (token) => {
      const res = await api.yt.searchContinuation(token)
      return { items: res.items, continuation: res.continuation }
    }
  )

  const applyFilters = useCallback(
    (next: ResolvedFilters) => {
      navigate(`/search?${buildSearchQuery(q, next, defaultSort)}`, { state: { keepScroll: true } })
    },
    [navigate, q, defaultSort]
  )

  const goSearch = useCallback(
    (query: string) => {
      addSearch(query)
      navigate(searchRoute(query, filters, defaultSort))
    },
    [addSearch, navigate, filters, defaultSort]
  )

  const meta = feed.meta
  const corrected = meta?.correctedQuery?.trim()
  const showCorrection = !!corrected && corrected.toLocaleLowerCase() !== q.toLocaleLowerCase()
  const refinements = (meta?.refinements ?? []).filter((r) => r && r.toLocaleLowerCase() !== q.toLocaleLowerCase()).slice(0, 16)

  let subtitle: ReactNode
  if (feed.loading && feed.items.length === 0) subtitle = <span className={styles.searching}>{t('discovery.search.searching')}</span>
  else if (meta?.estimatedResults && meta.estimatedResults > 0)
    subtitle = <span className="tabular-nums">{t('discovery.search.results', { count: formatNumber(meta.estimatedResults, lang) })}</span>
  else if (feed.items.length > 0) subtitle = <span className="tabular-nums">{t('discovery.search.resultsShown', { count: formatNumber(feed.items.length, lang) })}</span>

  const panelId = 'search-filters-panel'

  return (
    <div className={styles.page}>
      <PageHeader
        icon={<Search />}
        title={<span title={q}>{t('discovery.search.title', { query: q })}</span>}
        subtitle={subtitle}
        actions={
          <>
            <Button
              variant={filtersOpen ? 'soft' : 'secondary'}
              icon={<SlidersHorizontal size={16} />}
              aria-expanded={filtersOpen}
              aria-controls={panelId}
              title={filtersOpen ? t('discovery.filters.hide') : t('discovery.filters.show')}
              onClick={() => setFiltersOpen((o) => !o)}
            >
              {t('discovery.filters.toggle')}
              {activeCount > 0 && <span className={styles.badge}>{activeCount}</span>}
            </Button>
            <RefreshButton onClick={feed.refresh} loading={feed.loading} />
            <LayoutToggle />
          </>
        }
      />

      <SearchFiltersPanel id={panelId} open={filtersOpen} filters={filters} defaultSort={defaultSort} onChange={applyFilters} />
      <ActiveFilterChips filters={filters} defaultSort={defaultSort} onChange={applyFilters} />

      {showCorrection && corrected && (
        <div className={styles.correction} role="note">
          <Wand2 size={16} className={styles.correctionIcon} aria-hidden="true" />
          <span className={styles.correctionText}>{t('discovery.search.didYouMean')}</span>
          <Link to={searchRoute(corrected, filters, defaultSort)} className={styles.correctionLink} onClick={() => addSearch(corrected)}>
            {corrected}
          </Link>
        </div>
      )}

      {refinements.length > 0 && (
        <nav className={styles.refinements} aria-label={t('discovery.search.related')}>
          <span className={styles.refinementsLabel}>
            <Sparkles size={14} aria-hidden="true" />
            {t('discovery.search.related')}
          </span>
          <div className={styles.refinementRow}>
            {refinements.map((r) => (
              <Chip key={r} size="sm" icon={<Search />} onClick={() => goSearch(r)} title={r}>
                {r}
              </Chip>
            ))}
          </div>
        </nav>
      )}

      <section aria-label={t('discovery.search.label')} aria-busy={feed.loading || undefined}>
        <FeedGrid
          items={feed.items}
          loading={feed.loading}
          loadingMore={feed.loadingMore}
          hasMore={feed.hasMore}
          onLoadMore={feed.loadMore}
          error={feed.error}
          onRetry={feed.refresh}
          emptyText={t('discovery.search.noResults', { query: q })}
          emptyDescription={t('discovery.search.noResultsHint')}
          emptyIcon={<SearchX size={28} />}
          emptyAction={
            activeCount > 0 ? (
              <Button variant="primary" onClick={() => applyFilters(defaultFilters(defaultSort))}>
                {t('discovery.search.clearFilters')}
              </Button>
            ) : undefined
          }
        />
      </section>
    </div>
  )
}
