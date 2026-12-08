import { create } from 'zustand'
import type { VideoDetails, VideoSummary, Thumbnail } from '@shared/types'
import { getSettings } from '../store/settings'
import { useLibrary } from '../store/library'

// ============================================================================
// Player store (zustand). Public contract: see docs/ARCHITECTURE.md → Player.
// Extra members (slot, playing, queue helpers…) are additive and optional to use.
// ============================================================================

export interface QueueItem {
  id: string
  title: string
  channelName?: string
  channelId?: string
  thumbnail?: string
  duration?: number
}

export interface PlayerQueue {
  /** playlist id or 'queue' for the ad-hoc queue */
  id: string
  title: string
  items: QueueItem[]
  index: number
  local?: boolean
}

export type PlayerMode = 'page' | 'mini' | 'hidden'

export interface CurrentVideo {
  details: VideoDetails
  startTime?: number
  /** increments on every real (re)load; the engine reloads the source when it changes */
  loadId?: number
}

export interface PlayerState {
  current: CurrentVideo | null
  queue: PlayerQueue | null
  mode: PlayerMode
  theater: boolean
  loop: boolean
  shuffle: boolean
  autoplayNext: boolean

  /** element registered by <PlayerSlot/> (page mode target) */
  slot: HTMLElement | null
  /** reactive playing flag (mini player / media session) */
  playing: boolean

  /** `keepMode` keeps the current mode (e.g. autoplay-next inside the mini player) */
  load(details: VideoDetails, opts?: { startTime?: number; keepMode?: boolean }): void
  setQueue(q: PlayerQueue | null): void
  addToQueue(item: QueueItem): void
  next(): string | null
  prev(): string | null
  setMode(m: PlayerMode): void
  setTheater(v: boolean): void
  close(): void

  // ---- additive helpers -------------------------------------------------
  setSlot(el: HTMLElement | null): void
  setPlaying(v: boolean): void
  setLoop(v: boolean): void
  setShuffle(v: boolean): void
  setAutoplayNext(v: boolean): void
  removeFromQueue(index: number): void
  /** reorder an entry (drag & drop in the queue panel) */
  moveInQueue(from: number, to: number): void
  /** insert right after the current entry ("play next") */
  playNext(item: QueueItem): void
  clearQueue(): void
  /** select a queue index and return its video id */
  jumpTo(index: number): string | null
  /** what next() would return, without advancing */
  peekNext(): QueueItem | null
  hasPrev(): boolean
}

export const ADHOC_QUEUE_ID = 'queue'

let loadCounter = 0
let initializedFromSettings = false
/** pre-rolled shuffle choice so peekNext() and next() agree */
let shuffleChoice: number | null = null

export function bestThumbnailUrl(thumbs: Thumbnail[] | undefined, minWidth = 320): string | undefined {
  if (!thumbs || thumbs.length === 0) return undefined
  const sorted = [...thumbs].sort((a, b) => (a.width ?? 0) - (b.width ?? 0))
  return (sorted.find((t) => (t.width ?? 0) >= minWidth) ?? sorted[sorted.length - 1]).url
}

export function toQueueItem(v: Pick<VideoSummary, 'id' | 'title' | 'thumbnails' | 'channelName' | 'channelId' | 'duration'>): QueueItem {
  return {
    id: v.id,
    title: v.title,
    channelName: v.channelName,
    channelId: v.channelId,
    thumbnail: bestThumbnailUrl(v.thumbnails) ?? `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`,
    duration: v.duration
  }
}

export function detailsToQueueItem(d: VideoDetails): QueueItem {
  return {
    id: d.id,
    title: d.title,
    channelName: d.channelName,
    channelId: d.channelId,
    thumbnail: bestThumbnailUrl(d.thumbnails) ?? `https://i.ytimg.com/vi/${d.id}/mqdefault.jpg`,
    duration: d.duration
  }
}

/** First related video that is not watched yet (falls back to the first related video). */
function relatedNext(details: VideoDetails | undefined): QueueItem | null {
  if (!details) return null
  const videos = details.related.filter(
    (r): r is VideoSummary => r.kind === 'video' && r.id !== details.id && !r.isUpcoming
  )
  if (videos.length === 0) return null
  const history = useLibrary.getState().data.history
  const watched = new Set(history.map((h) => h.videoId))
  const pick = videos.find((v) => !watched.has(v.id)) ?? videos[0]
  return toQueueItem(pick)
}

function nextQueueIndex(q: PlayerQueue, shuffle: boolean): number {
  if (q.items.length === 0) return -1
  if (shuffle && q.items.length > 1) {
    if (shuffleChoice === null || shuffleChoice >= q.items.length || shuffleChoice === q.index) {
      let idx = q.index
      while (idx === q.index) idx = Math.floor(Math.random() * q.items.length)
      shuffleChoice = idx
    }
    return shuffleChoice
  }
  return q.index + 1 < q.items.length ? q.index + 1 : -1
}

export const usePlayerStore = create<PlayerState>((set, get) => ({
  current: null,
  queue: null,
  mode: 'hidden',
  theater: false,
  loop: false,
  shuffle: false,
  autoplayNext: true,
  slot: null,
  playing: false,

  load(details, opts) {
    const s = get()
    const settings = getSettings()
    let queue = s.queue
    if (queue) {
      const i = queue.items.findIndex((it) => it.id === details.id)
      if (i >= 0 && i !== queue.index) queue = { ...queue, index: i }
    }
    if (s.current && s.current.details.id === details.id) {
      // Same video (e.g. returning from the mini player): keep playback, refresh metadata.
      set({ current: { ...s.current, details }, mode: opts?.keepMode && s.mode !== 'hidden' ? s.mode : 'page', queue })
      if (opts?.startTime !== undefined) seekTo(opts.startTime)
      return
    }
    const init = !initializedFromSettings
    initializedFromSettings = true
    shuffleChoice = null
    set({
      current: { details, startTime: opts?.startTime, loadId: ++loadCounter },
      mode: opts?.keepMode && s.mode !== 'hidden' ? s.mode : 'page',
      queue,
      loop: settings.loopByDefault,
      ...(init ? { theater: settings.defaultTheaterMode, autoplayNext: settings.autoplayNext } : {})
    })
  },

  setQueue(q) {
    shuffleChoice = null
    set({ queue: q })
  },

  addToQueue(item) {
    const { queue, current } = get()
    if (queue) {
      if (queue.items.some((it) => it.id === item.id)) return
      set({ queue: { ...queue, items: [...queue.items, item] } })
      return
    }
    const items: QueueItem[] = []
    let index = -1
    if (current) {
      items.push(detailsToQueueItem(current.details))
      index = 0
    }
    if (!items.some((it) => it.id === item.id)) items.push(item)
    set({ queue: { id: ADHOC_QUEUE_ID, title: 'queue', items, index, local: true } })
  },

  next() {
    const { queue, current, shuffle } = get()
    if (queue && queue.items.length > 0) {
      const idx = nextQueueIndex(queue, shuffle)
      shuffleChoice = null
      if (idx >= 0) {
        set({ queue: { ...queue, index: idx } })
        return queue.items[idx].id
      }
      // A finished YouTube/local playlist stops; the ad-hoc queue continues with related videos.
      if (queue.id !== ADHOC_QUEUE_ID) return null
    }
    return relatedNext(current?.details)?.id ?? null
  },

  peekNext() {
    const { queue, current, shuffle } = get()
    if (queue && queue.items.length > 0) {
      const idx = nextQueueIndex(queue, shuffle)
      if (idx >= 0) return queue.items[idx]
      if (queue.id !== ADHOC_QUEUE_ID) return null
    }
    return relatedNext(current?.details)
  },

  prev() {
    const { queue } = get()
    if (!queue || queue.index <= 0) return null
    const idx = queue.index - 1
    set({ queue: { ...queue, index: idx } })
    return queue.items[idx]?.id ?? null
  },

  hasPrev() {
    const { queue } = get()
    return !!queue && queue.index > 0
  },

  setMode(m) {
    set({ mode: m })
  },

  setTheater(v) {
    set({ theater: v })
  },

  close() {
    shuffleChoice = null
    set({ current: null, mode: 'hidden', queue: null, playing: false })
  },

  setSlot(el) {
    set({ slot: el })
  },
  setPlaying(v) {
    if (get().playing !== v) set({ playing: v })
  },
  setLoop(v) {
    set({ loop: v })
  },
  setShuffle(v) {
    shuffleChoice = null
    set({ shuffle: v })
  },
  setAutoplayNext(v) {
    set({ autoplayNext: v })
  },
  removeFromQueue(index) {
    const { queue } = get()
    if (!queue) return
    const items = queue.items.filter((_, i) => i !== index)
    if (items.length === 0) {
      set({ queue: null })
      return
    }
    // Removing the current entry keeps the "cursor" just before the item that slid into its place.
    const newIndex = index <= queue.index ? queue.index - 1 : queue.index
    shuffleChoice = null
    set({ queue: { ...queue, items, index: newIndex } })
  },
  moveInQueue(from, to) {
    const { queue } = get()
    if (!queue || from === to || from < 0 || from >= queue.items.length) return
    const items = [...queue.items]
    const [moved] = items.splice(from, 1)
    const dest = Math.max(0, Math.min(to, items.length))
    items.splice(dest, 0, moved)
    // keep the cursor on the same (currently playing) entry
    let index = queue.index
    if (from === queue.index) index = dest
    else if (from < queue.index && dest >= queue.index) index -= 1
    else if (from > queue.index && dest <= queue.index) index += 1
    shuffleChoice = null
    set({ queue: { ...queue, items, index } })
  },
  playNext(item) {
    const { queue, current } = get()
    if (!queue) {
      const items: QueueItem[] = []
      if (current) items.push(detailsToQueueItem(current.details))
      if (!items.some((it) => it.id === item.id)) items.push(item)
      set({ queue: { id: ADHOC_QUEUE_ID, title: 'queue', items, index: current ? 0 : -1, local: true } })
      return
    }
    const items = queue.items.filter((it) => it.id !== item.id || queue.items[queue.index]?.id === item.id)
    let index = items.findIndex((it) => it.id === queue.items[queue.index]?.id)
    if (index < 0) index = queue.index
    items.splice(index + 1, 0, item)
    shuffleChoice = null
    set({ queue: { ...queue, items, index } })
  },
  clearQueue() {
    shuffleChoice = null
    set({ queue: null })
  },
  jumpTo(index) {
    const { queue } = get()
    if (!queue || index < 0 || index >= queue.items.length) return null
    shuffleChoice = null
    set({ queue: { ...queue, index } })
    return queue.items[index].id
  }
}))

// ----------------------------------------------------------------------------
// Imperative bridge to the single <video> owned by PlayerHost.
// ----------------------------------------------------------------------------

interface PlayerBridge {
  video: HTMLVideoElement | null
  /** installed by the player surface; handles not-yet-loaded / live cases */
  seek: ((seconds: number) => void) | null
  /** seek requested before the surface was ready */
  pendingSeek: number | null
  /** start the next loaded video even when settings.autoplay is off (next/prev/up-next) */
  forceAutoplay: boolean
  /** set while the YouTube embedded player is active */
  embedSeek?: ((seconds: number) => void) | null
  embedTime?: number | null
}

export const playerBridge: PlayerBridge = { video: null, seek: null, pendingSeek: null, forceAutoplay: false }

/** Current playback time in seconds (non-reactive). */
export function getPlayerTime(): number {
  if (playerBridge.embedTime != null) return playerBridge.embedTime
  const v = playerBridge.video
  return v && Number.isFinite(v.currentTime) ? v.currentTime : 0
}

/** Seek the active player (chapters, timestamps in descriptions/comments…). */
export function seekTo(seconds: number): void {
  if (!Number.isFinite(seconds) || seconds < 0) return
  if (playerBridge.seek) playerBridge.seek(seconds)
  else playerBridge.pendingSeek = seconds
}
