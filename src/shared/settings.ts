// ============================================================================
// TekilaTube — settings schema + defaults. Persisted by main as settings.json.
// Renderer reads via useSettings() (src/renderer/src/store/settings.ts).
// Adding a key: add it to the interface AND to DEFAULT_SETTINGS.
// ============================================================================

import type { SponsorCategory, TrendingTab, SearchSort, ChannelVideoSort, CommentSort } from './types'

export type ThemeMode = 'dark' | 'light' | 'black' | 'system' | 'dracula' | 'nord' | 'solarized' | 'catppuccin' | 'custom'
export type Density = 'compact' | 'comfortable' | 'spacious'
export type ThumbnailPreference = 'default' | 'start' | 'middle' | 'end' | 'hidden' | 'blur'
export type PlayerFormat = 'dash' | 'legacy' | 'audio'
export type PlayerEngine = 'native' | 'youtube'
export type Backend = 'local' | 'invidious'
export type StartPage = 'subscriptions' | 'foryou' | 'trending' | 'popular' | 'history' | 'playlists' | 'search'
export type SponsorSkipMode = 'auto' | 'manual' | 'show' | 'off'
export type LayoutMode = 'grid' | 'list'
export type SidebarMode = 'expanded' | 'collapsed' | 'hidden'
export type FontFamily = 'system' | 'inter' | 'roboto' | 'nunito' | 'mono' | 'serif'
export type CardStyle = 'flat' | 'elevated' | 'outlined' | 'glass'
export type Language = 'tr' | 'en'

export interface CustomTheme {
  background: string
  surface: string
  surfaceAlt: string
  text: string
  textMuted: string
  border: string
}

export interface Settings {
  // ---- General ------------------------------------------------------------
  language: Language
  region: string // YouTube "gl", e.g. "TR"
  contentLanguage: string // YouTube "hl", e.g. "tr"
  startPage: StartPage
  backend: Backend
  backendFallback: boolean // fall back to the other backend on error
  invidiousInstance: string
  checkForUpdates: boolean
  /** GitHub "owner/repo" whose Releases host TekilaTube builds */
  updateRepo: string
  openLinksExternally: boolean
  closeToTray: boolean
  /** keep a tray icon with now-playing controls */
  trayControls: boolean
  confirmOnExit: boolean

  // ---- Appearance / customization ----------------------------------------
  theme: ThemeMode
  customTheme: CustomTheme
  accentColor: string
  secondaryColor: string
  fontFamily: FontFamily
  uiScale: number // 0.8 .. 1.4
  baseFontSize: number // px, 12..20
  density: Density
  cornerRadius: number // px, 0..24
  cardStyle: CardStyle
  gridColumns: number // 0 = auto
  cardMinWidth: number // px for auto grid, 180..420
  layoutMode: LayoutMode
  sidebarMode: SidebarMode
  animations: boolean
  blurEffects: boolean
  thumbnailHoverPreview: boolean
  longPressPreview: boolean
  middleClickAction: 'tab' | 'window'
  alwaysShowTabs: boolean
  tvMode: boolean
  gamepadEnabled: boolean
  accentFromVideo: boolean
  showChannelAvatarsInCards: boolean
  roundedThumbnails: boolean
  customCss: string
  titleBarStyle: 'custom' | 'native'

  // ---- Distraction free ---------------------------------------------------
  hideViewCounts: boolean
  hideLikeCounts: boolean
  hideSubscriberCounts: boolean
  hideComments: boolean
  hideRecommended: boolean
  hideLiveChat: boolean
  hideShorts: boolean
  hideLive: boolean
  hideUpcoming: boolean
  hideWatched: boolean
  hideTrending: boolean
  hidePopular: boolean
  hideDescription: boolean
  hideChapters: boolean
  hideChannelCommunity: boolean
  hideVideoTitlesClickbait: boolean // uppercase -> sentence case
  thumbnailPreference: ThumbnailPreference
  blockedKeywords: string[] // hide videos whose title contains any of these

  // ---- Player ------------------------------------------------------------
  playerFormat: PlayerFormat
  playerEngine: PlayerEngine // 'youtube' = YouTube's own embedded player
  youtubeFallback: boolean // switch to the YouTube player when streams are refused (403)
  defaultQuality: 'auto' | '144' | '240' | '360' | '480' | '720' | '1080' | '1440' | '2160' | '4320'
  defaultSpeed: number
  /** remembered playback speed per channel id */
  channelSpeeds: Record<string, number>
  /** Web Audio equalizer */
  audioEqEnabled: boolean
  /** gains (dB) for 60, 230, 910, 3600, 14000 Hz */
  audioEqGains: number[]
  /** dynamic range compression to even out loudness */
  audioNormalize: boolean
  speedStep: number
  maxSpeed: number
  defaultVolume: number // 0..1
  rememberVolume: boolean
  autoplay: boolean
  autoplayNext: boolean
  autoplayPlaylists: boolean
  loopByDefault: boolean
  defaultTheaterMode: boolean
  rememberPosition: boolean
  resumeThresholdSeconds: number
  seekStepSeconds: number
  preferredCaptionLanguage: string // '' = off
  captionsEnabled: boolean
  captionFontSize: number // percent 50..300
  captionBackgroundOpacity: number // 0..1
  captionColor: string
  /** language code of a second subtitle shown under the first ('' = off) */
  secondaryCaptionLanguage: string
  preferredAudioLanguage: string
  preferVp9: boolean
  preferAv1: boolean
  preferHdr: boolean
  enableStoryboardPreview: boolean
  showChaptersOnBar: boolean
  playerAccentColor: string // '' = use accent
  scrollVolume: boolean
  doubleClickFullscreen: boolean
  pauseOnMinimize: boolean
  ambientMode: boolean
  screenshotFormat: 'png' | 'jpeg'
  miniPlayerOnNavigate: boolean
  skipIntroSeconds: number

  // ---- SponsorBlock ---------------------------------------------------------
  sponsorBlockEnabled: boolean
  sponsorBlockServer: string
  sponsorBlockCategories: Record<SponsorCategory, SponsorSkipMode>
  sponsorBlockColors: Record<SponsorCategory, string>
  sponsorBlockShowNotice: boolean
  sponsorBlockMinDuration: number // ignore segments shorter than N seconds
  sponsorBlockPrivacyHash: boolean // use sha256 prefix lookup
  /** channels where SponsorBlock is turned off (id → name) */
  sponsorBlockExceptions: Record<string, string>

  // ---- DeArrow / Return YouTube Dislike ------------------------------------
  deArrowEnabled: boolean
  deArrowThumbnails: boolean
  returnDislikeEnabled: boolean

  // ---- Ad block (uBO lists) -------------------------------------------------
  adblockEnabled: boolean
  adblockLists: string[] // enabled list ids
  adblockCustomFilters: string
  adblockAutoUpdateHours: number

  // ---- Privacy -----------------------------------------------------------
  saveWatchHistory: boolean
  saveSearchHistory: boolean
  removeTrackingParams: boolean
  /** parental controls */
  parentalEnabled: boolean
  /** salted SHA-256 of the PIN ('' = not set) */
  parentalPinHash: string
  /** daily watch-time limit in minutes (0 = unlimited) */
  parentalDailyMinutes: number
  /** require the PIN to open the settings */
  parentalLockSettings: boolean
  /** play finished downloads from disk instead of streaming */
  preferOfflineCopies: boolean
  /** channels whose new uploads are downloaded automatically (id → name) */
  autoDownloadChannels: Record<string, string>
  /** download everything added to Watch Later */
  autoDownloadWatchLater: boolean
  /** max height for automatic downloads */
  autoDownloadMaxHeight: number
  /** automatic backups of library + settings */
  autoBackup: boolean
  autoBackupKeep: number
  proxyEnabled: boolean
  proxyUrl: string // e.g. socks5://127.0.0.1:9050
  streamHostFallback: boolean // auto-switch googlevideo host when unreachable
  proxyVideosThroughInvidious: boolean

  // ---- Subscriptions / feeds -------------------------------------------------
  subscriptionsUseRss: boolean
  subscriptionsFetchConcurrency: number
  subscriptionsCacheMinutes: number
  subscriptionsShowShorts: boolean
  subscriptionsShowLive: boolean
  subscriptionsGroupByDay: boolean
  /** feed filter: video length */
  subscriptionsDuration: 'any' | 'short' | 'medium' | 'long'
  /** feed filter: hide videos already watched (>= 90%) */
  subscriptionsUnwatchedOnly: boolean
  /** desktop notifications for new uploads of subscribed channels */
  notifyNewVideos: boolean
  /** only channels with the bell turned on (otherwise all non-muted) */
  notifyOnlyBell: boolean
  notifyCheckMinutes: number
  /** "Continue watching" shelf on the start pages */
  showContinueWatching: boolean
  defaultTrendingTab: TrendingTab
  defaultSearchSort: SearchSort
  defaultChannelSort: ChannelVideoSort
  defaultCommentSort: CommentSort

  // ---- Keyboard shortcuts (KeyboardEvent.key / code combos like "Shift+N") --
  shortcuts: Record<string, string>
}

export const SPONSOR_CATEGORIES: SponsorCategory[] = [
  'sponsor',
  'selfpromo',
  'interaction',
  'intro',
  'outro',
  'preview',
  'music_offtopic',
  'filler',
  'poi_highlight',
  'exclusive_access'
]

export const ACCENT_PRESETS = [
  '#ff4e45', '#f97316', '#f59e0b', '#22c55e', '#10b981', '#14b8a6', '#06b6d4',
  '#3b82f6', '#6366f1', '#8b5cf6', '#a855f7', '#d946ef', '#ec4899', '#f43f5e'
]

export const DEFAULT_SHORTCUTS: Record<string, string> = {
  playPause: 'k',
  playPauseAlt: ' ',
  seekBack: 'ArrowLeft',
  seekForward: 'ArrowRight',
  seekBackLong: 'j',
  seekForwardLong: 'l',
  volumeUp: 'ArrowUp',
  volumeDown: 'ArrowDown',
  mute: 'm',
  fullscreen: 'f',
  theater: 't',
  miniPlayer: 'i',
  pip: 'p',
  captions: 'c',
  speedUp: '>',
  speedDown: '<',
  nextVideo: 'Shift+N',
  prevVideo: 'Shift+P',
  nextChapter: 'Shift+ArrowRight',
  prevChapter: 'Shift+ArrowLeft',
  frameForward: '.',
  frameBack: ',',
  screenshot: 'u',
  loop: 'r',
  stats: 'Shift+S',
  abMarkA: 'Shift+A',
  abMarkB: 'Shift+B',
  abClear: 'Shift+X',
  focusSearch: '/',
  skipSegment: 'Enter',
  goHome: 'Alt+Home',
  goBack: 'Alt+ArrowLeft',
  goForward: 'Alt+ArrowRight',
  openSettings: 'Ctrl+,'
}

export const DEFAULT_SETTINGS: Settings = {
  language: 'tr',
  region: 'TR',
  contentLanguage: 'tr',
  startPage: 'subscriptions',
  backend: 'local',
  backendFallback: true,
  invidiousInstance: 'https://inv.nadeko.net',
  checkForUpdates: true,
  updateRepo: '',
  openLinksExternally: true,
  closeToTray: false,
  trayControls: true,
  confirmOnExit: false,

  theme: 'dark',
  customTheme: {
    background: '#0f0f12',
    surface: '#18181d',
    surfaceAlt: '#222229',
    text: '#f4f4f6',
    textMuted: '#a1a1aa',
    border: '#2e2e36'
  },
  accentColor: '#ff4e45',
  secondaryColor: '#6366f1',
  fontFamily: 'inter',
  uiScale: 1,
  baseFontSize: 14,
  density: 'comfortable',
  cornerRadius: 12,
  cardStyle: 'flat',
  gridColumns: 0,
  cardMinWidth: 280,
  layoutMode: 'grid',
  sidebarMode: 'expanded',
  animations: true,
  blurEffects: true,
  thumbnailHoverPreview: true,
  longPressPreview: true,
  middleClickAction: 'tab',
  alwaysShowTabs: false,
  tvMode: false,
  gamepadEnabled: true,
  accentFromVideo: false,
  showChannelAvatarsInCards: true,
  roundedThumbnails: true,
  customCss: '',
  titleBarStyle: 'custom',

  hideViewCounts: false,
  hideLikeCounts: false,
  hideSubscriberCounts: false,
  hideComments: false,
  hideRecommended: false,
  hideLiveChat: false,
  hideShorts: false,
  hideLive: false,
  hideUpcoming: false,
  hideWatched: false,
  hideTrending: false,
  hidePopular: false,
  hideDescription: false,
  hideChapters: false,
  hideChannelCommunity: false,
  hideVideoTitlesClickbait: false,
  thumbnailPreference: 'default',
  blockedKeywords: [],

  playerFormat: 'dash',
  playerEngine: 'native',
  youtubeFallback: true,
  defaultQuality: '1080',
  defaultSpeed: 1,
  channelSpeeds: {},
  audioEqEnabled: false,
  audioEqGains: [0, 0, 0, 0, 0],
  audioNormalize: false,
  speedStep: 0.25,
  maxSpeed: 4,
  defaultVolume: 1,
  rememberVolume: true,
  autoplay: true,
  autoplayNext: true,
  autoplayPlaylists: true,
  loopByDefault: false,
  defaultTheaterMode: false,
  rememberPosition: true,
  resumeThresholdSeconds: 10,
  seekStepSeconds: 5,
  preferredCaptionLanguage: '',
  captionsEnabled: false,
  captionFontSize: 100,
  captionBackgroundOpacity: 0.6,
  captionColor: '#ffffff',
  secondaryCaptionLanguage: '',
  preferredAudioLanguage: '',
  preferVp9: true,
  preferAv1: false,
  preferHdr: false,
  enableStoryboardPreview: true,
  showChaptersOnBar: true,
  playerAccentColor: '',
  scrollVolume: true,
  doubleClickFullscreen: true,
  pauseOnMinimize: false,
  ambientMode: true,
  screenshotFormat: 'png',
  miniPlayerOnNavigate: true,
  skipIntroSeconds: 0,

  sponsorBlockEnabled: true,
  sponsorBlockServer: 'https://sponsor.ajay.app',
  sponsorBlockCategories: {
    sponsor: 'auto',
    selfpromo: 'auto',
    interaction: 'auto',
    intro: 'manual',
    outro: 'manual',
    preview: 'show',
    music_offtopic: 'auto',
    filler: 'show',
    poi_highlight: 'show',
    exclusive_access: 'show'
  },
  sponsorBlockColors: {
    sponsor: '#00d400',
    selfpromo: '#ffff00',
    interaction: '#cc00ff',
    intro: '#00ffff',
    outro: '#0202ed',
    preview: '#008fd6',
    music_offtopic: '#ff9900',
    filler: '#7300ff',
    poi_highlight: '#ff1684',
    exclusive_access: '#008a5c'
  },
  sponsorBlockShowNotice: true,
  sponsorBlockMinDuration: 0,
  sponsorBlockPrivacyHash: true,
  sponsorBlockExceptions: {},

  deArrowEnabled: false,
  deArrowThumbnails: false,
  returnDislikeEnabled: true,

  adblockEnabled: true,
  adblockLists: ['ubo-filters', 'ubo-privacy', 'ubo-badware', 'ubo-unbreak', 'ubo-quick-fixes', 'easylist', 'easyprivacy', 'peter-lowe'],
  adblockCustomFilters: '',
  adblockAutoUpdateHours: 24,

  saveWatchHistory: true,
  saveSearchHistory: true,
  removeTrackingParams: true,
  parentalEnabled: false,
  parentalPinHash: '',
  parentalDailyMinutes: 0,
  parentalLockSettings: true,
  preferOfflineCopies: true,
  autoDownloadChannels: {},
  autoDownloadWatchLater: false,
  autoDownloadMaxHeight: 720,
  autoBackup: true,
  autoBackupKeep: 10,
  proxyEnabled: false,
  proxyUrl: 'socks5://127.0.0.1:9050',
  streamHostFallback: true,
  proxyVideosThroughInvidious: false,

  subscriptionsUseRss: true,
  subscriptionsFetchConcurrency: 6,
  subscriptionsCacheMinutes: 20,
  subscriptionsShowShorts: true,
  subscriptionsShowLive: true,
  subscriptionsGroupByDay: false,
  subscriptionsDuration: 'any',
  subscriptionsUnwatchedOnly: false,
  notifyNewVideos: false,
  notifyOnlyBell: false,
  notifyCheckMinutes: 30,
  showContinueWatching: true,
  defaultTrendingTab: 'now',
  defaultSearchSort: 'relevance',
  defaultChannelSort: 'latest',
  defaultCommentSort: 'top',

  shortcuts: { ...DEFAULT_SHORTCUTS }
}

/** Deep-merge persisted settings over defaults (handles new keys after updates). */
export function mergeSettings(saved: Partial<Settings> | undefined | null): Settings {
  const out: Settings = structuredClone(DEFAULT_SETTINGS)
  if (!saved || typeof saved !== 'object') return out
  for (const key of Object.keys(saved) as Array<keyof Settings>) {
    const value = saved[key]
    if (value === undefined) continue
    const def = DEFAULT_SETTINGS[key]
    if (def && typeof def === 'object' && !Array.isArray(def) && value && typeof value === 'object' && !Array.isArray(value)) {
      ;(out as unknown as Record<string, unknown>)[key] = { ...(def as object), ...(value as object) }
    } else {
      ;(out as unknown as Record<string, unknown>)[key] = value
    }
  }
  return out
}
