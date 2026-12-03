import { api } from './api'

// ============================================================================
// URL builders + YouTube URL → in-app route mapping.
// ============================================================================

export function youtubeVideoUrl(id: string, time?: number): string {
  const t = time && time > 0 ? `&t=${Math.floor(time)}s` : ''
  return `https://www.youtube.com/watch?v=${encodeURIComponent(id)}${t}`
}

export function youtubeShortUrl(id: string, time?: number): string {
  const t = time && time > 0 ? `?t=${Math.floor(time)}` : ''
  return `https://youtu.be/${encodeURIComponent(id)}${t}`
}

export function youtubeChannelUrl(id: string): string {
  return id.startsWith('@') ? `https://www.youtube.com/${id}` : `https://www.youtube.com/channel/${encodeURIComponent(id)}`
}

export function youtubePlaylistUrl(id: string): string {
  return `https://www.youtube.com/playlist?list=${encodeURIComponent(id)}`
}

function cleanInstance(instance: string): string {
  const trimmed = (instance || '').trim().replace(/\/+$/, '')
  if (!trimmed) return 'https://inv.nadeko.net'
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
}

export function invidiousVideoUrl(instance: string, id: string, time?: number): string {
  const t = time && time > 0 ? `&t=${Math.floor(time)}` : ''
  return `${cleanInstance(instance)}/watch?v=${encodeURIComponent(id)}${t}`
}

export function invidiousChannelUrl(instance: string, id: string): string {
  return `${cleanInstance(instance)}/channel/${encodeURIComponent(id)}`
}

export function invidiousPlaylistUrl(instance: string, id: string): string {
  return `${cleanInstance(instance)}/playlist?list=${encodeURIComponent(id)}`
}

/** In-app watch route with optional playlist context. */
export function watchRoute(id: string, opts?: { time?: number; list?: string; index?: number; local?: boolean }): string {
  const params = new URLSearchParams()
  if (opts?.time && opts.time > 0) params.set('t', String(Math.floor(opts.time)))
  if (opts?.list) params.set('list', opts.list)
  if (opts?.list && opts.index !== undefined) params.set('index', String(opts.index))
  if (opts?.list && opts.local) params.set('local', '1')
  const qs = params.toString()
  return `/watch/${encodeURIComponent(id)}${qs ? `?${qs}` : ''}`
}

const YT_HOSTS = /(^|\.)(youtube\.com|youtube-nocookie\.com|youtu\.be)$/i

export function isYoutubeUrl(url: string): boolean {
  try {
    const u = new URL(url)
    return YT_HOSTS.test(u.hostname)
  } catch {
    return false
  }
}

function parseTimeParam(v: string | null): number | undefined {
  if (!v) return undefined
  if (/^\d+$/.test(v)) return Number(v)
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(v)
  if (!m) return undefined
  const s = Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0)
  return s > 0 ? s : undefined
}

export interface ParsedYoutubeLink {
  route: string
  type: 'video' | 'channel' | 'playlist' | 'hashtag' | 'search'
  id?: string
  time?: number
}

/**
 * Synchronously maps common YouTube URLs to in-app routes. Returns null for
 * URLs that need a network lookup (e.g. /@handle, /c/name) or non-YouTube URLs.
 */
export function parseYoutubeLink(url: string): ParsedYoutubeLink | null {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return null
  }
  if (!YT_HOSTS.test(u.hostname)) return null
  const time = parseTimeParam(u.searchParams.get('t') ?? u.searchParams.get('start'))
  const list = u.searchParams.get('list') ?? undefined
  const parts = u.pathname.split('/').filter(Boolean)

  if (/youtu\.be$/i.test(u.hostname)) {
    const id = parts[0]
    if (!id) return null
    return { type: 'video', id, time, route: watchRoute(id, { time, list }) }
  }
  if (parts[0] === 'watch') {
    const id = u.searchParams.get('v')
    if (id) return { type: 'video', id, time, route: watchRoute(id, { time, list }) }
    return null
  }
  if ((parts[0] === 'shorts' || parts[0] === 'live' || parts[0] === 'embed' || parts[0] === 'v') && parts[1]) {
    return { type: 'video', id: parts[1], time, route: watchRoute(parts[1], { time, list }) }
  }
  if (parts[0] === 'playlist' && list) {
    return { type: 'playlist', id: list, route: `/playlist/${encodeURIComponent(list)}` }
  }
  if (parts[0] === 'channel' && parts[1]) {
    const tab = parts[2]
    return { type: 'channel', id: parts[1], route: `/channel/${encodeURIComponent(parts[1])}${tab ? `/${tab}` : ''}` }
  }
  if (parts[0] === 'hashtag' && parts[1]) {
    const tag = decodeURIComponent(parts[1])
    return { type: 'hashtag', id: tag, route: `/hashtag/${encodeURIComponent(tag)}` }
  }
  if (parts[0] === 'results') {
    const q = u.searchParams.get('search_query') ?? u.searchParams.get('q')
    if (q) return { type: 'search', route: `/search?q=${encodeURIComponent(q)}` }
  }
  return null
}

/** Resolves any YouTube URL (incl. handles) to an in-app route, or null. */
export async function resolveYoutubeRoute(url: string): Promise<string | null> {
  const direct = parseYoutubeLink(url)
  if (direct) return direct.route
  if (!isYoutubeUrl(url)) return null
  try {
    const r = await api.yt.resolveUrl(url)
    switch (r.type) {
      case 'video':
        return r.id ? watchRoute(r.id, { time: r.time, list: r.playlistId }) : null
      case 'channel':
        return r.id ? `/channel/${encodeURIComponent(r.id)}` : null
      case 'playlist':
        return r.id ? `/playlist/${encodeURIComponent(r.id)}` : null
      case 'hashtag':
        return r.id ? `/hashtag/${encodeURIComponent(r.id)}` : null
      case 'search':
        return r.query ? `/search?q=${encodeURIComponent(r.query)}` : null
      default:
        return null
    }
  } catch {
    return null
  }
}

export function openExternal(url: string): void {
  void api.app.openExternal(url)
}
