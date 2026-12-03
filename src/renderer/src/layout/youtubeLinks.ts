import type { UrlResolution } from '@shared/types'
import { api } from '../lib/api'

// ============================================================================
// Detect pasted / dropped YouTube links and turn a UrlResolution into a route.
// ============================================================================

const YT_HOST = /^(?:https?:\/\/)?(?:[a-z0-9-]+\.)*(?:youtube\.com|youtu\.be|youtube-nocookie\.com|youtubekids\.com)(?:[/?#:]|$)/i
const HTTP_URL = /^https?:\/\/\S+$/i
const ID_CHARS = /^[A-Za-z0-9_-]{11}$/
const HANDLE = /^@[\w.\-·]{3,30}$/u

/** A youtube.com / youtu.be URL, or any http(s) link that looks like a watch/playlist/channel url (Invidious etc). */
export function isYoutubeUrl(text: string): boolean {
  const s = text.trim()
  if (!s || /\s/.test(s)) return false
  if (YT_HOST.test(s)) return true
  if (HTTP_URL.test(s)) {
    try {
      const u = new URL(s)
      return (
        (u.pathname === '/watch' && u.searchParams.has('v')) ||
        (u.pathname === '/playlist' && u.searchParams.has('list')) ||
        /^\/(channel\/UC[\w-]{22}|@[\w.-]+|shorts\/[\w-]{11}|live\/[\w-]{11}|embed\/[\w-]{11})/.test(u.pathname)
      )
    } catch {
      return false
    }
  }
  return false
}

/** Very likely a bare video id (random-looking 11 chars). Safe to open directly. */
export function isStrongVideoId(text: string): boolean {
  const s = text.trim()
  return ID_CHARS.test(s) && /[A-Z]/.test(s) && /[a-z]/.test(s) && /[0-9_-]/.test(s)
}

/** Could be a video id, but could also be a normal 11-letter word. Offer, don't force. */
export function isPossibleVideoId(text: string): boolean {
  const s = text.trim()
  return ID_CHARS.test(s) && !/^[a-z]+$/.test(s) && !/^[A-Z]+$/.test(s)
}

export function isHandle(text: string): boolean {
  return HANDLE.test(text.trim())
}

export function toResolvableUrl(text: string): string {
  const s = text.trim()
  if (isHandle(s)) return `https://www.youtube.com/${s}`
  if (ID_CHARS.test(s)) return `https://www.youtube.com/watch?v=${s}`
  if (!/^https?:\/\//i.test(s)) return `https://${s}`
  return s
}

export function routeForResolution(res: UrlResolution): string | null {
  switch (res.type) {
    case 'video': {
      if (!res.id) return null
      const params = new URLSearchParams()
      if (res.time && res.time > 0) params.set('t', String(Math.floor(res.time)))
      if (res.playlistId) params.set('list', res.playlistId)
      const qs = params.toString()
      return `/watch/${encodeURIComponent(res.id)}${qs ? `?${qs}` : ''}`
    }
    case 'channel':
      return res.id ? `/channel/${encodeURIComponent(res.id)}` : null
    case 'playlist':
      return res.id ? `/playlist/${encodeURIComponent(res.id)}` : null
    case 'hashtag': {
      const tag = (res.id ?? res.query ?? '').replace(/^#/, '')
      return tag ? `/hashtag/${encodeURIComponent(tag)}` : null
    }
    case 'search': {
      const q = res.query ?? res.id
      return q ? `/search?q=${encodeURIComponent(q)}` : null
    }
    default:
      return null
  }
}

/** Resolve text (url, id or @handle) to an in-app route. Throws on IPC failure; null when unsupported. */
export async function resolveToRoute(text: string): Promise<string | null> {
  const res = await api.yt.resolveUrl(toResolvableUrl(text))
  return routeForResolution(res)
}

/** Pull the first usable link/text out of a drag & drop payload. */
export function extractDroppedText(dt: DataTransfer): string {
  const uriList = dt.getData('text/uri-list')
  if (uriList) {
    const first = uriList
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => l && !l.startsWith('#'))
    if (first) return first
  }
  const plain = dt.getData('text/plain').trim()
  if (plain) {
    const url = /https?:\/\/\S+/i.exec(plain)
    return url ? url[0] : plain.split(/\s+/)[0]
  }
  return ''
}
