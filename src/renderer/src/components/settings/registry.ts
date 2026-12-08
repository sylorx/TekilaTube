import type { ComponentType } from 'react'
import type { Settings } from '@shared/settings'
import {
  Database,
  Download,
  EyeOff,
  Keyboard,
  Lock,
  MonitorPlay,
  Palette,
  Rss,
  Settings2,
  ShieldCheck,
  SkipForward,
  Sparkles,
  Subtitles,
  Wrench,
  type LucideProps
} from 'lucide-react'

// ============================================================================
// Settings sections: ids (used in the /settings/:section route), nav icons and
// the ownership of every Settings key. SETTING_SECTION is a total mapping, so
// the compiler fails when a new key is added to shared/settings.ts without
// being placed in a section.
// ============================================================================

export type SectionId =
  | 'general'
  | 'appearance'
  | 'player'
  | 'captions'
  | 'sponsorblock'
  | 'dearrow'
  | 'adblock'
  | 'distraction'
  | 'privacy'
  | 'feed'
  | 'shortcuts'
  | 'data'
  | 'downloads'
  | 'advanced'

export interface SectionDef {
  id: SectionId
  icon: ComponentType<LucideProps>
  /** extra search words (not shown) */
  keywords: string
}

export const SECTIONS: SectionDef[] = [
  { id: 'general', icon: Settings2, keywords: 'general genel dil language bölge region' },
  { id: 'appearance', icon: Palette, keywords: 'appearance görünüm tema theme renk color font yazı tipi' },
  { id: 'player', icon: MonitorPlay, keywords: 'player oynatıcı video kalite quality hız speed ses volume' },
  { id: 'captions', icon: Subtitles, keywords: 'captions subtitles altyazı cc' },
  { id: 'sponsorblock', icon: SkipForward, keywords: 'sponsorblock sponsor skip atla segment' },
  { id: 'dearrow', icon: Sparkles, keywords: 'dearrow dislike beğenmeme clickbait ryd return youtube dislike' },
  { id: 'adblock', icon: ShieldCheck, keywords: 'adblock reklam ublock origin filtre filter liste list easylist' },
  { id: 'distraction', icon: EyeOff, keywords: 'distraction dikkat odak focus gizle hide' },
  { id: 'privacy', icon: Lock, keywords: 'privacy gizlilik proxy tor geçmiş history izleme tracking' },
  { id: 'feed', icon: Rss, keywords: 'feed akış abonelik subscription rss trend' },
  { id: 'shortcuts', icon: Keyboard, keywords: 'shortcuts kısayol klavye keyboard tuş key hotkey' },
  { id: 'data', icon: Database, keywords: 'data veri içe aktar dışa aktar import export yedek backup freetube newpipe takeout opml' },
  { id: 'downloads', icon: Download, keywords: 'downloads indirme klasör folder' },
  { id: 'advanced', icon: Wrench, keywords: 'advanced gelişmiş invidious backend arka uç önbellek cache sürüm version' }
]

export const SECTION_IDS = SECTIONS.map((s) => s.id)

export function isSectionId(v: string | undefined): v is SectionId {
  return !!v && (SECTION_IDS as string[]).includes(v)
}

export const SETTING_SECTION: { [K in keyof Settings]: SectionId } = {
  // general
  language: 'general',
  region: 'general',
  contentLanguage: 'general',
  startPage: 'general',
  openLinksExternally: 'general',
  closeToTray: 'general',
  trayControls: 'general',
  confirmOnExit: 'general',
  // advanced
  backend: 'advanced',
  backendFallback: 'advanced',
  invidiousInstance: 'advanced',
  checkForUpdates: 'advanced',
  updateRepo: 'advanced',
  // appearance
  theme: 'appearance',
  customTheme: 'appearance',
  accentColor: 'appearance',
  secondaryColor: 'appearance',
  fontFamily: 'appearance',
  uiScale: 'appearance',
  baseFontSize: 'appearance',
  density: 'appearance',
  cornerRadius: 'appearance',
  cardStyle: 'appearance',
  gridColumns: 'appearance',
  cardMinWidth: 'appearance',
  layoutMode: 'appearance',
  sidebarMode: 'appearance',
  animations: 'appearance',
  blurEffects: 'appearance',
  thumbnailHoverPreview: 'appearance',
  longPressPreview: 'appearance',
  middleClickAction: 'general',
  alwaysShowTabs: 'general',
  tvMode: 'appearance',
  gamepadEnabled: 'appearance',
  accentFromVideo: 'appearance',
  showChannelAvatarsInCards: 'appearance',
  roundedThumbnails: 'appearance',
  customCss: 'appearance',
  titleBarStyle: 'appearance',
  // distraction free
  hideViewCounts: 'distraction',
  hideLikeCounts: 'distraction',
  hideSubscriberCounts: 'distraction',
  hideComments: 'distraction',
  hideRecommended: 'distraction',
  hideLiveChat: 'distraction',
  hideShorts: 'distraction',
  hideLive: 'distraction',
  hideUpcoming: 'distraction',
  hideWatched: 'distraction',
  hideTrending: 'distraction',
  hidePopular: 'distraction',
  hideDescription: 'distraction',
  hideChapters: 'distraction',
  hideChannelCommunity: 'distraction',
  hideVideoTitlesClickbait: 'distraction',
  thumbnailPreference: 'distraction',
  blockedKeywords: 'distraction',
  // player
  playerFormat: 'player',
  playerEngine: 'player',
  youtubeFallback: 'player',
  defaultQuality: 'player',
  defaultSpeed: 'player',
  channelSpeeds: 'player',
  audioEqEnabled: 'player',
  audioEqGains: 'player',
  audioNormalize: 'player',
  speedStep: 'player',
  maxSpeed: 'player',
  defaultVolume: 'player',
  rememberVolume: 'player',
  autoplay: 'player',
  autoplayNext: 'player',
  autoplayPlaylists: 'player',
  loopByDefault: 'player',
  defaultTheaterMode: 'player',
  rememberPosition: 'player',
  resumeThresholdSeconds: 'player',
  seekStepSeconds: 'player',
  preferredAudioLanguage: 'player',
  preferVp9: 'player',
  preferAv1: 'player',
  preferHdr: 'player',
  enableStoryboardPreview: 'player',
  showChaptersOnBar: 'player',
  playerAccentColor: 'player',
  scrollVolume: 'player',
  doubleClickFullscreen: 'player',
  pauseOnMinimize: 'player',
  ambientMode: 'player',
  screenshotFormat: 'player',
  miniPlayerOnNavigate: 'player',
  skipIntroSeconds: 'player',
  // captions
  preferredCaptionLanguage: 'captions',
  captionsEnabled: 'captions',
  captionFontSize: 'captions',
  captionBackgroundOpacity: 'captions',
  captionColor: 'captions',
  secondaryCaptionLanguage: 'captions',
  // sponsorblock
  sponsorBlockEnabled: 'sponsorblock',
  sponsorBlockServer: 'sponsorblock',
  sponsorBlockCategories: 'sponsorblock',
  sponsorBlockColors: 'sponsorblock',
  sponsorBlockShowNotice: 'sponsorblock',
  sponsorBlockMinDuration: 'sponsorblock',
  sponsorBlockExceptions: 'sponsorblock',
  sponsorBlockPrivacyHash: 'sponsorblock',
  // dearrow / dislikes
  deArrowEnabled: 'dearrow',
  deArrowThumbnails: 'dearrow',
  returnDislikeEnabled: 'dearrow',
  // adblock
  adblockEnabled: 'adblock',
  adblockLists: 'adblock',
  adblockCustomFilters: 'adblock',
  adblockAutoUpdateHours: 'adblock',
  // privacy
  saveWatchHistory: 'privacy',
  saveSearchHistory: 'privacy',
  removeTrackingParams: 'privacy',
  parentalEnabled: 'privacy',
  parentalPinHash: 'privacy',
  parentalDailyMinutes: 'privacy',
  parentalLockSettings: 'privacy',
  preferOfflineCopies: 'downloads',
  autoDownloadChannels: 'downloads',
  autoDownloadWatchLater: 'downloads',
  autoDownloadMaxHeight: 'downloads',
  autoBackup: 'data',
  autoBackupKeep: 'data',
  proxyEnabled: 'privacy',
  proxyUrl: 'privacy',
  streamHostFallback: 'privacy',
  proxyVideosThroughInvidious: 'privacy',
  // feeds
  subscriptionsUseRss: 'feed',
  subscriptionsFetchConcurrency: 'feed',
  subscriptionsCacheMinutes: 'feed',
  subscriptionsShowShorts: 'feed',
  subscriptionsShowLive: 'feed',
  subscriptionsGroupByDay: 'feed',
  subscriptionsDuration: 'feed',
  subscriptionsUnwatchedOnly: 'feed',
  notifyNewVideos: 'feed',
  notifyOnlyBell: 'feed',
  notifyCheckMinutes: 'feed',
  showContinueWatching: 'feed',
  defaultTrendingTab: 'feed',
  defaultSearchSort: 'feed',
  defaultChannelSort: 'feed',
  defaultCommentSort: 'feed',
  // shortcuts
  shortcuts: 'shortcuts'
}

const keysCache = new Map<SectionId, Array<keyof Settings>>()

/** Every Settings key owned by a section (used by the per-section reset). */
export function sectionKeys(id: SectionId): Array<keyof Settings> {
  let keys = keysCache.get(id)
  if (!keys) {
    keys = (Object.keys(SETTING_SECTION) as Array<keyof Settings>).filter((k) => SETTING_SECTION[k] === id)
    keysCache.set(id, keys)
  }
  return keys
}
