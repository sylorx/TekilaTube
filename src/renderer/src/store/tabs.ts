import { create } from 'zustand'
import { api } from '../lib/api'
import { getSettings } from './settings'

// ============================================================================
// In-app tabs. Each tab remembers its own route; the router shows the active
// tab's route. One global player keeps playing across tabs.
// ============================================================================

export interface Tab {
  id: string
  route: string
}

interface TabsState {
  tabs: Tab[]
  activeId: string
  /** route the router should go to (consumed by TabBar) */
  pending: string | null
  setActiveRoute(route: string): void
  open(route: string, background?: boolean): void
  close(id: string): void
  activate(id: string): void
  cycle(dir: 1 | -1): void
  closeOthers(id: string): void
  move(from: number, to: number): void
  consume(): void
}

const KEY = 'tubes.tabs'
const newId = (): string => Math.random().toString(36).slice(2, 10)

function load(): { tabs: Tab[]; activeId: string } {
  try {
    const raw = JSON.parse(sessionStorage.getItem(KEY) || 'null') as { tabs: Tab[]; activeId: string } | null
    if (raw && Array.isArray(raw.tabs) && raw.tabs.length > 0 && raw.tabs.some((t) => t.id === raw.activeId)) return raw
  } catch {
    /* ignore */
  }
  const route = window.location.hash.slice(1) || '/'
  const id = newId()
  return { tabs: [{ id, route }], activeId: id }
}

export const useTabs = create<TabsState>((set, get) => ({
  ...load(),
  pending: null,
  setActiveRoute(route) {
    const { tabs, activeId } = get()
    if (tabs.find((t) => t.id === activeId)?.route === route) return
    set({ tabs: tabs.map((t) => (t.id === activeId ? { ...t, route } : t)) })
  },
  open(route, background = false) {
    const { tabs, activeId } = get()
    const tab = { id: newId(), route }
    const at = tabs.findIndex((t) => t.id === activeId) + 1
    const next = [...tabs.slice(0, at), tab, ...tabs.slice(at)]
    set(background ? { tabs: next } : { tabs: next, activeId: tab.id, pending: route })
  },
  close(id) {
    const { tabs, activeId } = get()
    if (tabs.length <= 1) return
    const i = tabs.findIndex((t) => t.id === id)
    const next = tabs.filter((t) => t.id !== id)
    if (id !== activeId) return set({ tabs: next })
    const neighbour = next[Math.min(i, next.length - 1)]
    set({ tabs: next, activeId: neighbour.id, pending: neighbour.route })
  },
  activate(id) {
    const { tabs, activeId } = get()
    if (id === activeId) return
    const tab = tabs.find((t) => t.id === id)
    if (tab) set({ activeId: id, pending: tab.route })
  },
  cycle(dir) {
    const { tabs, activeId } = get()
    if (tabs.length < 2) return
    const i = tabs.findIndex((t) => t.id === activeId)
    get().activate(tabs[(i + dir + tabs.length) % tabs.length].id)
  },
  closeOthers(id) {
    const { tabs, activeId } = get()
    const keep = tabs.filter((t) => t.id === id)
    if (keep.length === 0) return
    set(id === activeId ? { tabs: keep } : { tabs: keep, activeId: id, pending: keep[0].route })
  },
  move(from, to) {
    const tabs = [...get().tabs]
    const [it] = tabs.splice(from, 1)
    tabs.splice(to, 0, it)
    set({ tabs })
  },
  consume() {
    set({ pending: null })
  }
}))

useTabs.subscribe((s) => {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ tabs: s.tabs, activeId: s.activeId }))
  } catch {
    /* ignore */
  }
})

/** middle click / "open in background": new tab or new window depending on settings */
export function openElsewhere(route: string): void {
  if (getSettings().middleClickAction === 'window') void api.app.newWindow(route)
  else useTabs.getState().open(route, true)
}
