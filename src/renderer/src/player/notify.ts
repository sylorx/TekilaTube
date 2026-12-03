import { create } from 'zustand'
import { toast as appToast, type ToastOptions } from '../store/ui'

// ============================================================================
// Single import point for toasts used across the player.
// While the player is in element fullscreen the app-level Toaster is not
// visible (only the fullscreen subtree is painted), so notices are routed to
// an in-player notice stack instead.
// ============================================================================

export interface PlayerNotice {
  id: number
  message: string
  type: NonNullable<ToastOptions['type']>
  action?: { label: string; onClick(): void }
}

interface NoticeState {
  notices: PlayerNotice[]
  push(n: Omit<PlayerNotice, 'id'>, duration: number): void
  dismiss(id: number): void
}

let seq = 0
const timers = new Map<number, ReturnType<typeof setTimeout>>()

export const usePlayerNotices = create<NoticeState>((set, get) => ({
  notices: [],
  push(n, duration) {
    const id = ++seq
    set({ notices: [...get().notices.slice(-2), { ...n, id }] })
    if (duration > 0) timers.set(id, setTimeout(() => get().dismiss(id), duration))
  },
  dismiss(id) {
    const timer = timers.get(id)
    if (timer) clearTimeout(timer)
    timers.delete(id)
    set({ notices: get().notices.filter((n) => n.id !== id) })
  }
}))

/** Element that, when fullscreen, receives in-player notices (set by the player surface). */
let fullscreenRoot: HTMLElement | null = null
export function setNoticeRoot(el: HTMLElement | null): void {
  fullscreenRoot = el
}

function playerIsFullscreen(): boolean {
  const fs = document.fullscreenElement
  return !!fs && !!fullscreenRoot && (fs === fullscreenRoot || fs.contains(fullscreenRoot) || fullscreenRoot.contains(fs))
}

export function toast(message: string, opts?: ToastOptions): void {
  if (playerIsFullscreen()) {
    usePlayerNotices.getState().push(
      { message, type: opts?.type ?? 'info', action: opts?.action },
      opts?.duration ?? (opts?.action ? 6000 : 3500)
    )
    return
  }
  appToast(message, opts)
}
