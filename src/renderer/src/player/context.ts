import { createContext, useContext } from 'react'
import type { VideoDetails } from '@shared/types'
import type { Settings } from '@shared/settings'
import type { TFunction } from '../i18n'
import type { MediaState } from './hooks/useMediaState'
import type { EngineApi } from './hooks/useEngine'
import type { SponsorApi } from './hooks/useSponsorBlock'
import type { CaptionsApi } from './hooks/useCaptions'
import type { PlayerMode, PlayerQueue, QueueItem } from './store'
import type { ChapterRange } from './utils'

export interface PlayerActions {
  togglePlay(): void
  play(): void
  pause(): void
  seekBy(delta: number, feedback?: boolean): void
  seek(time: number): void
  setVolume(v: number, feedback?: boolean): void
  toggleMute(): void
  setRate(rate: number, feedback?: boolean): void
  toggleFullscreen(): void
  toggleTheater(): void
  toggleMini(): void
  togglePip(): void
  screenshot(): void
  toggleLoop(): void
  toggleStats(): void
  toggleAutoplay(): void
  nextVideo(): void
  prevVideo(): void
  playQueueIndex(index: number): void
  nextChapter(): boolean
  prevChapter(): boolean
  frameStep(dir: 1 | -1): void
  goLive(): void
  expand(): void
  closePlayer(): void
  openOnYouTube(): void
  /** keep controls visible (menus, hover) */
  setControlsLocked(locked: boolean): void
}

export type MenuPage = 'main' | 'quality' | 'speed' | 'audio' | 'captions' | 'captionStyle' | 'chapters' | 'sleep' | 'tools' | 'eq' | 'captions2'

export interface PlayerUi {
  fullscreen: boolean
  controlsVisible: boolean
  statsOpen: boolean
  menu: MenuPage | null
  setMenu(page: MenuPage | null): void
  queueOpen: boolean
  setQueueOpen(open: boolean): void
  showRemaining: boolean
  toggleRemaining(): void
}

export interface PlayerContextValue {
  video: HTMLVideoElement | null
  details: VideoDetails
  media: MediaState
  engine: EngineApi
  sponsor: SponsorApi
  captions: CaptionsApi
  actions: PlayerActions
  ui: PlayerUi
  settings: Settings
  t: TFunction
  mode: PlayerMode
  theater: boolean
  loop: boolean
  autoplayNext: boolean
  queue: PlayerQueue | null
  nextItem: QueueItem | null
  hasPrev: boolean
  chapters: ChapterRange[]
  currentChapter?: ChapterRange
  /** ms left on a timed sleep timer, null otherwise */
  sleepRemaining: number | null
}

export const PlayerContext = createContext<PlayerContextValue | null>(null)

export function usePlayer(): PlayerContextValue {
  const ctx = useContext(PlayerContext)
  if (!ctx) throw new Error('usePlayer must be used inside the player surface')
  return ctx
}
