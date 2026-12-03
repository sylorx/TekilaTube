import { lazy, type ComponentType, type LazyExoticComponent } from 'react'

// ============================================================================
// Route table (HashRouter). Each page file has a DEFAULT export component.
// Paths are fixed contracts — link to them with react-router <Link to="...">.
// ============================================================================

export interface RouteDef {
  path: string
  Component: LazyExoticComponent<ComponentType>
}

export const routes: RouteDef[] = [
  { path: '/subscriptions', Component: lazy(() => import('./pages/SubscriptionsPage')) },
  { path: '/channels', Component: lazy(() => import('./pages/SubscribedChannelsPage')) },
  { path: '/trending', Component: lazy(() => import('./pages/TrendingPage')) },
  { path: '/foryou', Component: lazy(() => import('./pages/ForYouPage')) },
  { path: '/stats', Component: lazy(() => import('./pages/StatsPage')) },
  { path: '/popular', Component: lazy(() => import('./pages/PopularPage')) },
  { path: '/search', Component: lazy(() => import('./pages/SearchPage')) }, // ?q=&sort=&date=&type=&duration=&features=a,b
  { path: '/hashtag/:tag', Component: lazy(() => import('./pages/HashtagPage')) },
  { path: '/watch/:id', Component: lazy(() => import('./pages/WatchPage')) }, // ?t=seconds&list=playlistId&index=n&local=1 (local playlist)
  { path: '/channel/:id', Component: lazy(() => import('./pages/ChannelPage')) },
  { path: '/channel/:id/:tab', Component: lazy(() => import('./pages/ChannelPage')) },
  { path: '/playlist/:id', Component: lazy(() => import('./pages/PlaylistPage')) }, // YouTube playlist
  { path: '/library', Component: lazy(() => import('./pages/UserPlaylistsPage')) }, // local playlists overview
  { path: '/library/:id', Component: lazy(() => import('./pages/UserPlaylistPage')) }, // one local playlist
  { path: '/history', Component: lazy(() => import('./pages/HistoryPage')) },
  { path: '/downloads', Component: lazy(() => import('./pages/DownloadsPage')) },
  { path: '/profiles', Component: lazy(() => import('./pages/ProfilesPage')) },
  { path: '/settings', Component: lazy(() => import('./pages/SettingsPage')) },
  { path: '/settings/:section', Component: lazy(() => import('./pages/SettingsPage')) },
  { path: '/about', Component: lazy(() => import('./pages/AboutPage')) }
]
