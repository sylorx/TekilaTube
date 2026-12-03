import { useEffect, useState, useSyncExternalStore } from 'react'
import { api } from '../lib/api'

// ---------------------------------------------------------------------------
// Fullscreen: true when the BrowserWindow is fullscreen (main event) OR an
// element is in HTML5 fullscreen (e.g. the player).
// ---------------------------------------------------------------------------

let windowFullscreen = false
const fsListeners = new Set<() => void>()
let fsBound = false

function bindFullscreen(): void {
  if (fsBound) return
  fsBound = true
  const notify = (): void => fsListeners.forEach((l) => l())
  try {
    api.on('window:fullscreen', (v) => {
      windowFullscreen = !!v
      notify()
    })
  } catch {
    /* bridge unavailable */
  }
  document.addEventListener('fullscreenchange', notify)
}

function fsSnapshot(): boolean {
  return windowFullscreen || !!document.fullscreenElement
}

export function useFullscreen(): boolean {
  return useSyncExternalStore(
    (cb) => {
      bindFullscreen()
      fsListeners.add(cb)
      return () => fsListeners.delete(cb)
    },
    fsSnapshot,
    () => false
  )
}

// ---------------------------------------------------------------------------
// Media queries
// ---------------------------------------------------------------------------

export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => (typeof window !== 'undefined' ? window.matchMedia(query).matches : false))
  useEffect(() => {
    const mq = window.matchMedia(query)
    const onChange = (): void => setMatches(mq.matches)
    onChange()
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [query])
  return matches
}

/** Live `prefers-color-scheme: dark`. */
export function useSystemDark(): boolean {
  return useMediaQuery('(prefers-color-scheme: dark)')
}

/** true when the viewport is too narrow for an expanded sidebar. */
export function useNarrowViewport(): boolean {
  return useMediaQuery('(max-width: 1080px)')
}

// ---------------------------------------------------------------------------
// localStorage-backed boolean for per-viewer UI conveniences.
// ---------------------------------------------------------------------------

export function useLocalFlag(key: string, initial: boolean): [boolean, (v: boolean) => void] {
  const [value, setValue] = useState<boolean>(() => {
    try {
      const raw = localStorage.getItem(key)
      return raw === null ? initial : raw === '1'
    } catch {
      return initial
    }
  })
  const set = (v: boolean): void => {
    setValue(v)
    try {
      localStorage.setItem(key, v ? '1' : '0')
    } catch {
      /* ignore */
    }
  }
  return [value, set]
}
