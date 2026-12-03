import type { ReactNode } from 'react'
import { create } from 'zustand'
import type { VideoSummary } from '@shared/types'

// ============================================================================
// Transient UI state: toasts, context menu, confirm dialog, add-to-playlist.
// Hosts (Toaster, ContextMenuHost, ConfirmHost, AddToPlaylistModal) are
// mounted once by the shell.
// ============================================================================

export type ToastType = 'info' | 'success' | 'error' | 'warning'

export interface ToastOptions {
  type?: ToastType
  /** ms; 0 = sticky until dismissed */
  duration?: number
  action?: { label: string; onClick(): void }
}

export interface ToastItem {
  id: number
  message: string
  type: ToastType
  duration: number
  action?: { label: string; onClick(): void }
  leaving: boolean
  createdAt: number
}

export interface MenuItem {
  label: string
  icon?: ReactNode
  onClick?(): void
  danger?: boolean
  /** with an empty label: a separator; with a label: a separator rendered above the item */
  divider?: boolean
  disabled?: boolean
  /** optional right-aligned hint (e.g. shortcut) */
  hint?: string
  /** renders a check mark state */
  checked?: boolean
}

export interface ContextMenuState {
  x: number
  y: number
  items: MenuItem[]
  /** increments on every open so the host can re-focus / re-position */
  key: number
}

export interface ConfirmOptions {
  title: string
  message?: string
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
  /** turns the dialog into a text prompt */
  input?: { defaultValue?: string; placeholder?: string; suggestions?: string[]; type?: 'text' | 'password' }
}

interface ConfirmState {
  opts: ConfirmOptions
  resolve(v: boolean): void
  /** current text of a prompt dialog */
  value?: string
}

export type PlaylistTarget = VideoSummary | Omit<VideoSummary, 'kind'>

interface UIState {
  toasts: ToastItem[]
  contextMenu: ContextMenuState | null
  confirm: ConfirmState | null
  addToPlaylist: PlaylistTarget | null
}

export const useUI = create<UIState>(() => ({
  toasts: [],
  contextMenu: null,
  confirm: null,
  addToPlaylist: null
}))

const MAX_TOASTS = 5
const LEAVE_MS = 200
let toastSeq = 0

export function toast(message: string, opts?: ToastOptions): void {
  const id = ++toastSeq
  const type = opts?.type ?? 'info'
  const duration = opts?.duration ?? (opts?.action ? 6000 : type === 'error' ? 6000 : 4000)
  const item: ToastItem = { id, message, type, duration, action: opts?.action, leaving: false, createdAt: Date.now() }
  useUI.setState((s) => {
    const next = [...s.toasts, item]
    // drop the oldest when too many are visible
    const visible = next.filter((t) => !t.leaving)
    if (visible.length > MAX_TOASTS) {
      const drop = new Set(visible.slice(0, visible.length - MAX_TOASTS).map((t) => t.id))
      return { toasts: next.filter((t) => !drop.has(t.id)) }
    }
    return { toasts: next }
  })
}

export function dismissToast(id: number): void {
  const exists = useUI.getState().toasts.some((t) => t.id === id && !t.leaving)
  if (!exists) return
  useUI.setState((s) => ({ toasts: s.toasts.map((t) => (t.id === id ? { ...t, leaving: true } : t)) }))
  setTimeout(() => {
    useUI.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }))
  }, LEAVE_MS)
}

export function clearToasts(): void {
  useUI.setState({ toasts: [] })
}

let menuSeq = 0

/**
 * Opens the global context menu at the pointer position. Accepts a React mouse
 * event directly (preventDefault / stopPropagation are called when present).
 */
export function openContextMenu(
  e: { clientX: number; clientY: number; preventDefault?: () => void; stopPropagation?: () => void },
  items: MenuItem[]
): void {
  e.preventDefault?.()
  e.stopPropagation?.()
  const usable = items.filter((i) => i.label || i.divider)
  if (usable.length === 0) return
  useUI.setState({ contextMenu: { x: e.clientX, y: e.clientY, items: usable, key: ++menuSeq } })
}

/** Opens the context menu anchored under an element (for ⋮ buttons). */
export function openContextMenuAt(el: Element, items: MenuItem[], align: 'left' | 'right' = 'right'): void {
  const r = el.getBoundingClientRect()
  openContextMenu({ clientX: align === 'right' ? r.right : r.left, clientY: r.bottom + 4 }, items)
}

export function closeContextMenu(): void {
  if (useUI.getState().contextMenu) useUI.setState({ contextMenu: null })
}

export function confirmDialog(opts: ConfirmOptions): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    const prev = useUI.getState().confirm
    if (prev) prev.resolve(false)
    useUI.setState({ confirm: { opts, resolve } })
  })
}

/** Text prompt; resolves with the trimmed text, or null when cancelled. */
export function promptDialog(opts: ConfirmOptions & { input: NonNullable<ConfirmOptions['input']> }): Promise<string | null> {
  return new Promise<string | null>((resolve) => {
    const prev = useUI.getState().confirm
    if (prev) prev.resolve(false)
    useUI.setState({
      confirm: {
        opts,
        value: opts.input.defaultValue ?? '',
        resolve: (ok) => {
          const v = (useUI.getState().confirm?.value ?? lastPromptValue).trim()
          resolve(ok ? v : null)
        }
      }
    })
  })
}

let lastPromptValue = ''
export function setPromptValue(value: string): void {
  const c = useUI.getState().confirm
  if (c) useUI.setState({ confirm: { ...c, value } })
}

/** Called by ConfirmHost. */
export function resolveConfirm(value: boolean): void {
  const c = useUI.getState().confirm
  if (!c) return
  lastPromptValue = c.value ?? ''
  useUI.setState({ confirm: null })
  c.resolve(value)
}

export function openAddToPlaylist(video: PlaylistTarget): void {
  useUI.setState({ addToPlaylist: video })
}

export function closeAddToPlaylist(): void {
  useUI.setState({ addToPlaylist: null })
}
