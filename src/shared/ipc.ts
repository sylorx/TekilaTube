// ============================================================================
// TekilaTube — IPC contract.
//
// Every method of TubesAPI (except `on`) maps 1:1 to an ipcMain.handle channel
// named "<namespace>:<method>" (e.g. "yt:search"). The preload builds the
// object generically from API_CHANNELS, so to add a method you:
//   1. add it to the interface below,
//   2. add "<ns>:<method>" to API_CHANNELS,
//   3. register ipcMain.handle('<ns>:<method>', (_e, ...args) => impl(...args)) in main.
// All args/returns must be structured-clone safe (plain JSON).
// Errors: main throws Error(message); renderer receives a rejected promise whose
// message is prefixed by Electron ("Error invoking remote method ...: Error: <msg>").
// Use cleanIpcError() to strip that prefix for display.
// ============================================================================

import type {
  SearchFilters,
  SearchResult,
  VideoDetails,
  StreamData,
  CommentsPage,
  CommentSort,
  ChannelDetails,
  ChannelTab,
  ChannelTabContent,
  ChannelVideoSort,
  PlaylistDetails,
  Paged,
  VideoSummary,
  PlaylistSummary,
  FeedItem,
  TrendingTab,
  SponsorSegment,
  SponsorCategory,
  DeArrowData,
  DislikeData,
  AdblockStats,
  DownloadItem,
  DownloadRequest,
  LibraryData,
  AppInfo,
  UpdateInfo,
  NowPlaying,
  PlayerCommand,
  TorStatus,
  BackupInfo,
  LiveChatMessage,
  LiveChatStatus,
  UrlResolution
} from './types'
import type { Settings } from './settings'

export interface TubesAPI {
  yt: {
    search(query: string, filters?: SearchFilters): Promise<SearchResult>
    searchContinuation(token: string): Promise<SearchResult>
    suggestions(query: string): Promise<string[]>
    video(id: string): Promise<VideoDetails>
    /** re-fetch only streams (e.g. after expiry or a playback error); `attempt` lets main rotate clients */
    streams(id: string, attempt?: number): Promise<StreamData>
    relatedContinuation(token: string): Promise<Paged<VideoSummary | PlaylistSummary>>
    comments(videoId: string, sort?: CommentSort): Promise<CommentsPage>
    commentsContinuation(token: string): Promise<CommentsPage>
    commentReplies(token: string): Promise<CommentsPage>
    channel(id: string): Promise<ChannelDetails>
    channelTab(id: string, tab: ChannelTab, sort?: ChannelVideoSort): Promise<ChannelTabContent>
    channelTabContinuation(id: string, tab: ChannelTab, token: string): Promise<ChannelTabContent>
    channelSearch(id: string, query: string): Promise<Paged<FeedItem>>
    /** latest uploads for the subscription feed (RSS when useRss, else channel videos tab) */
    channelLatest(id: string, useRss: boolean): Promise<VideoSummary[]>
    playlist(id: string): Promise<PlaylistDetails>
    playlistContinuation(id: string, token: string): Promise<Paged<VideoSummary>>
    trending(tab: TrendingTab): Promise<FeedItem[]>
    /** "popular" = YouTube home feed for a logged-out session */
    popular(): Promise<Paged<FeedItem>>
    popularContinuation(token: string): Promise<Paged<FeedItem>>
    hashtag(tag: string): Promise<Paged<FeedItem>>
    hashtagContinuation(token: string): Promise<Paged<FeedItem>>
    /** resolve any youtube.com / youtu.be / handle url */
    resolveUrl(url: string): Promise<UrlResolution>
    /** fetch a caption track and return WebVTT text */
    captionVtt(url: string): Promise<string>
    /** reset Innertube session (after changing region/language/proxy) */
    resetSession(): Promise<void>
  }
  sponsorblock: {
    segments(videoId: string, categories: SponsorCategory[]): Promise<SponsorSegment[]>
    /** vote/report are optional extras; implemented anonymously with a random local user id */
    vote(uuid: string, type: 0 | 1): Promise<boolean>
  }
  dearrow: {
    branding(videoId: string): Promise<DeArrowData | null>
  }
  ryd: {
    dislikes(videoId: string): Promise<DislikeData | null>
  }
  adblock: {
    stats(): Promise<AdblockStats>
    setEnabled(enabled: boolean): Promise<AdblockStats>
    setLists(listIds: string[]): Promise<AdblockStats>
    setCustomFilters(text: string): Promise<AdblockStats>
    updateLists(): Promise<AdblockStats>
  }
  downloads: {
    list(): Promise<DownloadItem[]>
    start(req: DownloadRequest): Promise<DownloadItem>
    cancel(id: string): Promise<void>
    remove(id: string): Promise<void>
    openFile(id: string): Promise<void>
    showInFolder(id: string): Promise<void>
    chooseFolder(): Promise<string | null>
    getFolder(): Promise<string>
  }
  store: {
    getSettings(): Promise<Settings>
    setSettings(patch: Partial<Settings>): Promise<Settings>
    resetSettings(): Promise<Settings>
    getLibrary(): Promise<LibraryData>
    /** full replace of library (renderer owns the logic, main just persists) */
    setLibrary(data: LibraryData): Promise<void>
    /** small generic cache (e.g. subscription feed cache). value must be JSON. */
    cacheGet(key: string): Promise<unknown>
    cacheSet(key: string, value: unknown): Promise<void>
    /** open a native dialog and return file text (for imports) */
    importFile(filters: Array<{ name: string; extensions: string[] }>): Promise<{ name: string; content: string } | null>
    /** open a native save dialog and write the text */
    exportFile(defaultName: string, content: string): Promise<boolean>
  }
  app: {
    info(): Promise<AppInfo>
    openExternal(url: string): Promise<void>
    minimize(): Promise<void>
    toggleMaximize(): Promise<boolean>
    close(): Promise<void>
    isMaximized(): Promise<boolean>
    setFullScreen(on: boolean): Promise<void>
    /** open the given in-app route in a new window */
    newWindow(route: string): Promise<void>
    saveScreenshot(dataUrl: string, suggestedName: string): Promise<string | null>
    clearCache(): Promise<void>
    setProxy(enabled: boolean, url: string): Promise<void>
    relaunch(): Promise<void>
    checkUpdates(): Promise<UpdateInfo>
    /** player -> tray now-playing info (null = stopped) */
    setNowPlaying(info: NowPlaying | null): Promise<void>
    /** show + focus the calling window (e.g. after a notification click) */
    focusWindow(): Promise<void>
    /** local ports where a Tor SOCKS proxy answers */
    torPorts(): Promise<number[]>
    /** asks check.torproject.org whether traffic exits through Tor */
    torCheck(): Promise<TorStatus>
    listBackups(): Promise<BackupInfo[]>
    backupNow(): Promise<BackupInfo>
    restoreBackup(name: string): Promise<void>
    openBackups(): Promise<void>
    /** browser zoom of the calling window (TV mode) */
    setZoomFactor(factor: number): Promise<void>
  }
  chat: {
    /** starts a live chat / chat replay session for a video; messages arrive via 'chat:messages' */
    start(videoId: string): Promise<string>
    stop(session: string): Promise<void>
  }
  /** subscribe to a main->renderer event; returns unsubscribe fn */
  on<E extends keyof TubesEvents>(event: E, cb: (payload: TubesEvents[E]) => void): () => void
}

export interface TubesEvents {
  'downloads:update': DownloadItem
  'adblock:blocked': { url: string; filter?: string; total: number }
  'window:maximized': boolean
  'window:fullscreen': boolean
  /** deep link / second instance / "open in new window" route */
  'app:navigate': string
  'settings:changed': Settings
  /** another window saved the library */
  'library:changed': LibraryData
  'chat:messages': { session: string; items: LiveChatMessage[]; deleted: string[] }
  'chat:status': LiveChatStatus
  'app:updateAvailable': UpdateInfo
  /** tray / global control of the player */
  'player:command': PlayerCommand
}

export const API_CHANNELS = [
  'yt:search',
  'yt:searchContinuation',
  'yt:suggestions',
  'yt:video',
  'yt:streams',
  'yt:relatedContinuation',
  'yt:comments',
  'yt:commentsContinuation',
  'yt:commentReplies',
  'yt:channel',
  'yt:channelTab',
  'yt:channelTabContinuation',
  'yt:channelSearch',
  'yt:channelLatest',
  'yt:playlist',
  'yt:playlistContinuation',
  'yt:trending',
  'yt:popular',
  'yt:popularContinuation',
  'yt:hashtag',
  'yt:hashtagContinuation',
  'yt:resolveUrl',
  'yt:captionVtt',
  'yt:resetSession',
  'sponsorblock:segments',
  'sponsorblock:vote',
  'dearrow:branding',
  'ryd:dislikes',
  'adblock:stats',
  'adblock:setEnabled',
  'adblock:setLists',
  'adblock:setCustomFilters',
  'adblock:updateLists',
  'downloads:list',
  'downloads:start',
  'downloads:cancel',
  'downloads:remove',
  'downloads:openFile',
  'downloads:showInFolder',
  'downloads:chooseFolder',
  'downloads:getFolder',
  'store:getSettings',
  'store:setSettings',
  'store:resetSettings',
  'store:getLibrary',
  'store:setLibrary',
  'store:cacheGet',
  'store:cacheSet',
  'store:importFile',
  'store:exportFile',
  'app:info',
  'app:openExternal',
  'app:minimize',
  'app:toggleMaximize',
  'app:close',
  'app:isMaximized',
  'app:setFullScreen',
  'app:newWindow',
  'app:saveScreenshot',
  'app:clearCache',
  'app:setProxy',
  'app:relaunch',
  'app:checkUpdates',
  'app:setNowPlaying',
  'app:focusWindow',
  'app:torPorts',
  'app:torCheck',
  'app:listBackups',
  'app:backupNow',
  'app:restoreBackup',
  'app:openBackups',
  'app:setZoomFactor',
  'chat:start',
  'chat:stop'
] as const

export type ApiChannel = (typeof API_CHANNELS)[number]

export const EVENT_CHANNELS: Array<keyof TubesEvents> = [
  'downloads:update',
  'adblock:blocked',
  'window:maximized',
  'window:fullscreen',
  'app:navigate',
  'settings:changed',
  'library:changed',
  'app:updateAvailable',
  'player:command',
  'chat:messages',
  'chat:status'
]

export function cleanIpcError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err)
  return msg.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/, '')
}
