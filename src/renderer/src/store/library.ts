import { create } from 'zustand'
import type {
  FollowedPlaylist,
  LibraryData,
  Profile,
  Subscription,
  HistoryEntry,
  UserPlaylist,
  VideoSummary
} from '@shared/types'
import { api } from '../lib/api'
import { getSettings } from './settings'

// ============================================================================
// Local library: profiles + subscriptions, watch history, local playlists,
// search history, blocked channels. Everything lives on disk (library.json),
// nothing is ever sent to YouTube.
// ============================================================================

export const FAVORITES_ID = 'favorites'
export const WATCH_LATER_ID = 'watch-later'
const MAX_HISTORY = 5000
const MAX_SEARCH_HISTORY = 50

const uid = (): string => Math.random().toString(36).slice(2, 10) + Date.now().toString(36)

export function emptyLibrary(): LibraryData {
  const now = Date.now()
  return {
    version: 1,
    activeProfileId: 'default',
    profiles: [{ id: 'default', name: 'Varsayılan', color: '#ff4e45', subscriptions: [] }],
    history: [],
    playlists: [
      { id: FAVORITES_ID, title: 'Favoriler', createdAt: now, updatedAt: now, protected: true, videos: [] },
      { id: WATCH_LATER_ID, title: 'Daha Sonra İzle', createdAt: now, updatedAt: now, protected: true, videos: [] }
    ],
    searchHistory: [],
    blockedChannels: []
  }
}

type PlaylistVideo = UserPlaylist['videos'][number]

export function toPlaylistVideo(v: VideoSummary | Omit<VideoSummary, 'kind'>): PlaylistVideo {
  const { ...rest } = v as VideoSummary
  delete (rest as Partial<VideoSummary>).kind
  return { ...(rest as Omit<VideoSummary, 'kind'>), addedAt: Date.now() }
}

interface LibraryState {
  data: LibraryData
  loaded: boolean
  load(): Promise<void>
  replace(data: LibraryData): void

  // profiles
  activeProfile(): Profile
  /** union of subscriptions across all profiles (deduped) */
  allSubscriptions(): Subscription[]
  addProfile(name: string, color: string): string
  renameProfile(id: string, name: string, color?: string): void
  deleteProfile(id: string): void
  setActiveProfile(id: string): void

  // subscriptions (active profile)
  isSubscribed(channelId: string): boolean
  subscribe(sub: Omit<Subscription, 'subscribedAt'>, profileId?: string): void
  unsubscribe(channelId: string, profileId?: string): void
  importSubscriptions(subs: Array<Omit<Subscription, 'subscribedAt'>>, profileId?: string): number
  updateSubscriptionMeta(channelId: string, patch: Partial<Pick<Subscription, 'name' | 'avatar'>>): void
  /** groups / mute / notify flags (active profile) */
  updateSubscriptionPrefs(channelIds: string[], fn: (s: Subscription) => Partial<Pick<Subscription, 'groups' | 'muted' | 'notify'>>, profileId?: string): void

  // history
  getHistory(videoId: string): HistoryEntry | undefined
  recordWatch(entry: Omit<HistoryEntry, 'watchedAt'>): void
  updatePosition(videoId: string, position: number): void
  removeHistory(videoId: string): void
  clearHistory(): void

  // playlists
  createPlaylist(title: string, description?: string): string
  renamePlaylist(id: string, title: string, description?: string): void
  deletePlaylist(id: string): void
  addToPlaylist(id: string, video: VideoSummary | Omit<VideoSummary, 'kind'>): void
  removeFromPlaylist(id: string, videoId: string): void
  moveInPlaylist(id: string, from: number, to: number): void
  isInPlaylist(id: string, videoId: string): boolean
  importPlaylist(pl: Omit<UserPlaylist, 'id' | 'createdAt' | 'updatedAt'>): string

  // search history
  addSearch(q: string): void
  removeSearch(q: string): void
  clearSearchHistory(): void

  // blocked channels
  blockChannel(id: string, name: string): void
  unblockChannel(id: string): void
  isBlocked(id?: string): boolean

  // followed YouTube playlists
  followPlaylist(pl: Omit<FollowedPlaylist, 'followedAt'>): void
  unfollowPlaylist(id: string): void
  updateFollowedPlaylist(id: string, patch: Partial<FollowedPlaylist>): void
}

let saveTimer: ReturnType<typeof setTimeout> | undefined
function persist(data: LibraryData): void {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    void api.store.setLibrary(data)
  }, 400)
}

export const useLibrary = create<LibraryState>((set, get) => {
  /** immutable update helper that persists */
  const mutate = (fn: (d: LibraryData) => LibraryData): void => {
    const next = fn(get().data)
    set({ data: next })
    persist(next)
  }
  const mapProfile = (d: LibraryData, profileId: string | undefined, fn: (p: Profile) => Profile): LibraryData => {
    const pid = profileId ?? d.activeProfileId
    return { ...d, profiles: d.profiles.map((p) => (p.id === pid ? fn(p) : p)) }
  }
  const mapPlaylist = (d: LibraryData, id: string, fn: (p: UserPlaylist) => UserPlaylist): LibraryData => ({
    ...d,
    playlists: d.playlists.map((p) => (p.id === id ? { ...fn(p), updatedAt: Date.now() } : p))
  })

  return {
    data: emptyLibrary(),
    loaded: false,
    async load() {
      const raw = await api.store.getLibrary()
      const base = emptyLibrary()
      const data: LibraryData = raw && raw.profiles?.length ? { ...base, ...raw } : base
      for (const builtin of base.playlists) {
        if (!data.playlists.some((p) => p.id === builtin.id)) data.playlists.unshift(builtin)
      }
      if (!data.profiles.some((p) => p.id === data.activeProfileId)) data.activeProfileId = data.profiles[0].id
      set({ data, loaded: true })
    },
    replace(data) {
      set({ data })
      persist(data)
    },

    activeProfile() {
      const d = get().data
      return d.profiles.find((p) => p.id === d.activeProfileId) ?? d.profiles[0]
    },
    allSubscriptions() {
      const seen = new Map<string, Subscription>()
      for (const p of get().data.profiles) for (const s of p.subscriptions) if (!seen.has(s.id)) seen.set(s.id, s)
      return [...seen.values()]
    },
    addProfile(name, color) {
      const id = uid()
      mutate((d) => ({ ...d, profiles: [...d.profiles, { id, name, color, subscriptions: [] }] }))
      return id
    },
    renameProfile(id, name, color) {
      mutate((d) => mapProfile(d, id, (p) => ({ ...p, name, color: color ?? p.color })))
    },
    deleteProfile(id) {
      mutate((d) => {
        if (d.profiles.length <= 1) return d
        const profiles = d.profiles.filter((p) => p.id !== id)
        return { ...d, profiles, activeProfileId: d.activeProfileId === id ? profiles[0].id : d.activeProfileId }
      })
    },
    setActiveProfile(id) {
      mutate((d) => ({ ...d, activeProfileId: id }))
    },

    isSubscribed(channelId) {
      return get().activeProfile().subscriptions.some((s) => s.id === channelId)
    },
    subscribe(sub, profileId) {
      mutate((d) =>
        mapProfile(d, profileId, (p) =>
          p.subscriptions.some((s) => s.id === sub.id)
            ? p
            : { ...p, subscriptions: [...p.subscriptions, { ...sub, subscribedAt: Date.now() }] }
        )
      )
    },
    unsubscribe(channelId, profileId) {
      mutate((d) => mapProfile(d, profileId, (p) => ({ ...p, subscriptions: p.subscriptions.filter((s) => s.id !== channelId) })))
    },
    importSubscriptions(subs, profileId) {
      let added = 0
      mutate((d) =>
        mapProfile(d, profileId, (p) => {
          const existing = new Set(p.subscriptions.map((s) => s.id))
          const fresh = subs.filter((s) => s.id && !existing.has(s.id) && (existing.add(s.id), true))
          added = fresh.length
          return { ...p, subscriptions: [...p.subscriptions, ...fresh.map((s) => ({ ...s, subscribedAt: Date.now() }))] }
        })
      )
      return added
    },
    updateSubscriptionPrefs(channelIds, fn, profileId) {
      const ids = new Set(channelIds)
      mutate((d) => mapProfile(d, profileId, (p) => ({ ...p, subscriptions: p.subscriptions.map((s) => (ids.has(s.id) ? { ...s, ...fn(s) } : s)) })))
    },
    updateSubscriptionMeta(channelId, patch) {
      mutate((d) => ({
        ...d,
        profiles: d.profiles.map((p) => ({
          ...p,
          subscriptions: p.subscriptions.map((s) => (s.id === channelId ? { ...s, ...patch } : s))
        }))
      }))
    },

    getHistory(videoId) {
      return get().data.history.find((h) => h.videoId === videoId)
    },
    recordWatch(entry) {
      if (!getSettings().saveWatchHistory) return
      mutate((d) => {
        const prev = d.history.find((h) => h.videoId === entry.videoId)
        const rest = d.history.filter((h) => h.videoId !== entry.videoId)
        const merged: HistoryEntry = { ...prev, ...entry, position: entry.position || prev?.position || 0, watchedAt: Date.now() }
        return { ...d, history: [merged, ...rest].slice(0, MAX_HISTORY) }
      })
    },
    updatePosition(videoId, position) {
      if (!getSettings().saveWatchHistory) return
      const d = get().data
      if (!d.history.some((h) => h.videoId === videoId)) return
      mutate((dd) => ({ ...dd, history: dd.history.map((h) => (h.videoId === videoId ? { ...h, position } : h)) }))
    },
    removeHistory(videoId) {
      mutate((d) => ({ ...d, history: d.history.filter((h) => h.videoId !== videoId) }))
    },
    clearHistory() {
      mutate((d) => ({ ...d, history: [] }))
    },

    createPlaylist(title, description) {
      const id = uid()
      const now = Date.now()
      mutate((d) => ({ ...d, playlists: [...d.playlists, { id, title, description, createdAt: now, updatedAt: now, videos: [] }] }))
      return id
    },
    renamePlaylist(id, title, description) {
      mutate((d) => mapPlaylist(d, id, (p) => ({ ...p, title, description: description ?? p.description })))
    },
    deletePlaylist(id) {
      mutate((d) => ({ ...d, playlists: d.playlists.filter((p) => p.id !== id || p.protected) }))
    },
    addToPlaylist(id, video) {
      mutate((d) =>
        mapPlaylist(d, id, (p) => (p.videos.some((v) => v.id === video.id) ? p : { ...p, videos: [...p.videos, toPlaylistVideo(video)] }))
      )
    },
    removeFromPlaylist(id, videoId) {
      mutate((d) => mapPlaylist(d, id, (p) => ({ ...p, videos: p.videos.filter((v) => v.id !== videoId) })))
    },
    moveInPlaylist(id, from, to) {
      mutate((d) =>
        mapPlaylist(d, id, (p) => {
          const videos = [...p.videos]
          const [item] = videos.splice(from, 1)
          if (item) videos.splice(Math.max(0, Math.min(to, videos.length)), 0, item)
          return { ...p, videos }
        })
      )
    },
    isInPlaylist(id, videoId) {
      return !!get().data.playlists.find((p) => p.id === id)?.videos.some((v) => v.id === videoId)
    },
    importPlaylist(pl) {
      const id = uid()
      const now = Date.now()
      mutate((d) => ({ ...d, playlists: [...d.playlists, { ...pl, id, createdAt: now, updatedAt: now, protected: false }] }))
      return id
    },

    addSearch(q) {
      const query = q.trim()
      if (!query || !getSettings().saveSearchHistory) return
      mutate((d) => ({ ...d, searchHistory: [query, ...d.searchHistory.filter((s) => s !== query)].slice(0, MAX_SEARCH_HISTORY) }))
    },
    removeSearch(q) {
      mutate((d) => ({ ...d, searchHistory: d.searchHistory.filter((s) => s !== q) }))
    },
    clearSearchHistory() {
      mutate((d) => ({ ...d, searchHistory: [] }))
    },

    blockChannel(id, name) {
      mutate((d) => (d.blockedChannels.some((b) => b.id === id) ? d : { ...d, blockedChannels: [...d.blockedChannels, { id, name }] }))
    },
    unblockChannel(id) {
      mutate((d) => ({ ...d, blockedChannels: d.blockedChannels.filter((b) => b.id !== id) }))
    },
    isBlocked(id) {
      return !!id && get().data.blockedChannels.some((b) => b.id === id)
    },

    followPlaylist(pl) {
      mutate((d) => {
        const list = d.followedPlaylists ?? []
        if (list.some((p) => p.id === pl.id)) return d
        return { ...d, followedPlaylists: [{ ...pl, followedAt: Date.now() }, ...list] }
      })
    },
    unfollowPlaylist(id) {
      mutate((d) => ({ ...d, followedPlaylists: (d.followedPlaylists ?? []).filter((p) => p.id !== id) }))
    },
    updateFollowedPlaylist(id, patch) {
      mutate((d) => {
        const list = d.followedPlaylists ?? []
        if (!list.some((p) => p.id === id)) return d
        return { ...d, followedPlaylists: list.map((p) => (p.id === id ? { ...p, ...patch } : p)) }
      })
    }
  }
})

// Stable fallback: a selector returning a fresh [] on every call makes zustand 5
// (useSyncExternalStore) re-render forever, so reuse one shared empty array.
const NO_SUBSCRIPTIONS: Subscription[] = []

/** Subscriptions of the active profile (reactive). */
export function useSubscriptions(): Subscription[] {
  return useLibrary((s) => s.data.profiles.find((p) => p.id === s.data.activeProfileId)?.subscriptions ?? NO_SUBSCRIPTIONS)
}

/** Reactive: whether the active profile is subscribed to a channel. */
export function useIsSubscribed(channelId: string | undefined): boolean {
  return useLibrary((s) => {
    if (!channelId) return false
    const p = s.data.profiles.find((pp) => pp.id === s.data.activeProfileId)
    return !!p?.subscriptions.some((x) => x.id === channelId)
  })
}

/** Reactive: watch progress (0..1) for a video, or undefined. */
export function useWatchProgress(videoId: string, duration?: number): number | undefined {
  return useLibrary((s) => {
    const h = s.data.history.find((x) => x.videoId === videoId)
    const d = duration || h?.duration
    if (!h || !d) return h ? 0 : undefined
    return Math.min(1, h.position / d)
  })
}
