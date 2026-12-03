import { useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import type { StartPage } from '@shared/settings'
import { ADHOC_QUEUE_ID, type PlayerQueue } from './store'

/** /watch/ID (+ playlist params when the queue is a playlist). */
export function watchPath(id: string, queue?: PlayerQueue | null, index?: number): string {
  if (queue && queue.id !== ADHOC_QUEUE_ID) {
    const i = index ?? queue.items.findIndex((it) => it.id === id)
    const params = new URLSearchParams({ list: queue.id })
    if (i >= 0) params.set('index', String(i))
    if (queue.local) params.set('local', '1')
    return `/watch/${id}?${params.toString()}`
  }
  return `/watch/${id}`
}

export function watchIdFromPath(pathname: string): string | null {
  const m = /^\/watch\/([^/?#]+)/.exec(pathname)
  return m ? decodeURIComponent(m[1]) : null
}

export function startPagePath(p: StartPage): string {
  switch (p) {
    case 'trending':
      return '/trending'
    case 'popular':
      return '/popular'
    case 'history':
      return '/history'
    case 'playlists':
      return '/library'
    case 'search':
      return '/search'
    default:
      return '/subscriptions'
  }
}

/**
 * Navigate inside the app. Fires a `tubes:navigate` CustomEvent (shell listeners may handle it)
 * and falls back to react-router when nobody navigated synchronously.
 */
export function useTubesNavigate(): (path: string) => void {
  const navigate = useNavigate()
  return useCallback(
    (path: string) => {
      window.dispatchEvent(new CustomEvent('tubes:navigate', { detail: path }))
      const hashPath = window.location.hash.replace(/^#/, '')
      if (hashPath !== path) navigate(path)
    },
    [navigate]
  )
}
