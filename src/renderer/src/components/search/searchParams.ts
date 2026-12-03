import type { SearchDate, SearchDuration, SearchFeature, SearchFilters, SearchSort, SearchType } from '@shared/types'

// ============================================================================
// Search URL params <-> filters. URL form (routes.tsx):
//   /search?q=&sort=&date=&type=&duration=&features=a,b
// Missing / invalid params fall back to defaults. `sort` falls back to
// settings.defaultSearchSort, so it is only written when it differs from it.
// ============================================================================

export const SORT_OPTIONS: SearchSort[] = ['relevance', 'upload_date', 'view_count', 'rating']
export const DATE_OPTIONS: SearchDate[] = ['any', 'hour', 'today', 'week', 'month', 'year']
export const TYPE_OPTIONS: SearchType[] = ['all', 'video', 'shorts', 'channel', 'playlist', 'movie']
export const DURATION_OPTIONS: SearchDuration[] = ['any', 'short', 'medium', 'long']
export const FEATURE_OPTIONS: SearchFeature[] = ['live', '4k', 'hd', 'subtitles', 'creative_commons', '360', 'vr180', '3d', 'hdr', 'location']

export type FilterGroup = 'sort' | 'date' | 'type' | 'duration' | 'features'

export interface ResolvedFilters {
  sort: SearchSort
  date: SearchDate
  type: SearchType
  duration: SearchDuration
  features: SearchFeature[]
}

function pick<T extends string>(value: string | null, allowed: readonly T[], fallback: T): T {
  return value !== null && (allowed as readonly string[]).includes(value) ? (value as T) : fallback
}

/** Groups that YouTube ignores for the given result type. */
export function isGroupDisabled(group: FilterGroup, type: SearchType): boolean {
  switch (group) {
    case 'date':
      return type === 'channel'
    case 'duration':
      return type === 'channel' || type === 'playlist' || type === 'shorts'
    case 'features':
      return type === 'channel' || type === 'playlist'
    default:
      return false
  }
}

/** Drops values that do not apply to the selected type and orders features canonically. */
export function normalizeFilters(f: ResolvedFilters): ResolvedFilters {
  const features = FEATURE_OPTIONS.filter((x) => f.features.includes(x))
  return {
    sort: f.sort,
    type: f.type,
    date: isGroupDisabled('date', f.type) ? 'any' : f.date,
    duration: isGroupDisabled('duration', f.type) ? 'any' : f.duration,
    features: isGroupDisabled('features', f.type) ? [] : features
  }
}

export function parseSearchParams(params: URLSearchParams, defaultSort: SearchSort): { q: string; filters: ResolvedFilters } {
  const q = (params.get('q') ?? '').trim()
  const rawFeatures = (params.get('features') ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  const filters = normalizeFilters({
    sort: pick(params.get('sort'), SORT_OPTIONS, defaultSort),
    date: pick(params.get('date'), DATE_OPTIONS, 'any'),
    type: pick(params.get('type'), TYPE_OPTIONS, 'all'),
    duration: pick(params.get('duration'), DURATION_OPTIONS, 'any'),
    features: FEATURE_OPTIONS.filter((x) => rawFeatures.includes(x))
  })
  return { q, filters }
}

/** Builds the query string for a search (keeps unknown params out of the URL). */
export function buildSearchQuery(q: string, filters: ResolvedFilters, defaultSort: SearchSort): string {
  const f = normalizeFilters(filters)
  const p = new URLSearchParams()
  p.set('q', q)
  if (f.sort !== defaultSort) p.set('sort', f.sort)
  if (f.date !== 'any') p.set('date', f.date)
  if (f.type !== 'all') p.set('type', f.type)
  if (f.duration !== 'any') p.set('duration', f.duration)
  if (f.features.length) p.set('features', f.features.join(','))
  return p.toString()
}

export function searchRoute(q: string, filters?: ResolvedFilters, defaultSort: SearchSort = 'relevance'): string {
  if (!filters) return `/search?${new URLSearchParams({ q }).toString()}`
  return `/search?${buildSearchQuery(q, filters, defaultSort)}`
}

export function defaultFilters(defaultSort: SearchSort): ResolvedFilters {
  return { sort: defaultSort, date: 'any', type: 'all', duration: 'any', features: [] }
}

export function toApiFilters(f: ResolvedFilters): SearchFilters {
  const out: SearchFilters = { sort: f.sort }
  if (f.date !== 'any') out.date = f.date
  if (f.type !== 'all') out.type = f.type
  if (f.duration !== 'any') out.duration = f.duration
  if (f.features.length) out.features = [...f.features]
  return out
}

/** Number of filters that differ from the defaults (shown as a badge). */
export function activeFilterCount(f: ResolvedFilters, defaultSort: SearchSort): number {
  return (f.sort !== defaultSort ? 1 : 0) + (f.date !== 'any' ? 1 : 0) + (f.type !== 'all' ? 1 : 0) + (f.duration !== 'any' ? 1 : 0) + f.features.length
}

/** Stable cache key for a query + filter combination. */
export function filtersKey(q: string, f: ResolvedFilters): string {
  return [q, f.sort, f.date, f.type, f.duration, f.features.join(',')].join('|')
}
