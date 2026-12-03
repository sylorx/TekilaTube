import type { Settings, StartPage } from '@shared/settings'

const START_ROUTES: Record<StartPage, string> = {
  subscriptions: '/subscriptions',
  foryou: '/foryou',
  trending: '/trending',
  popular: '/popular',
  history: '/history',
  playlists: '/library',
  search: '/search'
}

/** Route of the configured start page (falls back when that page is hidden). */
export function startRoute(s: Pick<Settings, 'startPage' | 'hideTrending' | 'hidePopular'>): string {
  if (s.startPage === 'trending' && s.hideTrending) return START_ROUTES.subscriptions
  if (s.startPage === 'popular' && s.hidePopular) return START_ROUTES.subscriptions
  return START_ROUTES[s.startPage] ?? START_ROUTES.subscriptions
}
