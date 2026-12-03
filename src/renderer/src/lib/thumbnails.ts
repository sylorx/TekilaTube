import type { Thumbnail } from '@shared/types'
import type { ThumbnailPreference } from '@shared/settings'

// ============================================================================
// Thumbnail helpers (i.ytimg.com).
// ============================================================================

/** Normalises protocol-relative / http image URLs. */
export function normalizeImageUrl(url: string | undefined): string | undefined {
  if (!url) return undefined
  if (url.startsWith('//')) return `https:${url}`
  if (url.startsWith('http://')) return `https://${url.slice(7)}`
  return url
}

/**
 * Picks the smallest thumbnail that is at least `minWidth` px wide (or the largest one).
 * Thumbnails without width information are treated as medium quality.
 */
export function bestThumbnail(thumbs: Thumbnail[] | undefined, minWidth = 320): string | undefined {
  if (!thumbs || thumbs.length === 0) return undefined
  const valid = thumbs.filter((t) => t && t.url)
  if (valid.length === 0) return undefined
  const sorted = [...valid].sort((a, b) => (a.width ?? 320) - (b.width ?? 320))
  const pick = sorted.find((t) => (t.width ?? 320) >= minWidth) ?? sorted[sorted.length - 1]
  return normalizeImageUrl(pick.url)
}

export type VideoThumbQuality = 'default' | 'mq' | 'hq' | 'sd' | 'maxres'

/** Static i.ytimg.com thumbnail URL for a video id. */
export function videoThumbnail(id: string, q: VideoThumbQuality = 'hq'): string {
  const name = q === 'default' ? 'default' : `${q}default`
  return `https://i.ytimg.com/vi/${encodeURIComponent(id)}/${name}.jpg`
}

/** Auto-generated frame thumbnails (start / middle / end of the video), 320×180. */
export function videoFrameThumbnail(id: string, frame: 1 | 2 | 3): string {
  return `https://i.ytimg.com/vi/${encodeURIComponent(id)}/mq${frame}.jpg`
}

/** Frames used for the hover preview on cards. */
export function previewFrames(id: string): string[] {
  return [videoFrameThumbnail(id, 1), videoFrameThumbnail(id, 2), videoFrameThumbnail(id, 3)]
}

/**
 * Applies the user's thumbnail preference.
 * - 'hidden' → undefined (render a text-only card)
 * - 'start' | 'middle' | 'end' → auto-generated frame 1 / 2 / 3
 * - 'default' | 'blur' → the regular thumbnail (cards blur it for 'blur')
 */
export function thumbnailForPreference(id: string, pref: ThumbnailPreference, fallback?: string): string | undefined {
  switch (pref) {
    case 'hidden':
      return undefined
    case 'start':
      return videoFrameThumbnail(id, 1)
    case 'middle':
      return videoFrameThumbnail(id, 2)
    case 'end':
      return videoFrameThumbnail(id, 3)
    default:
      return normalizeImageUrl(fallback) ?? videoThumbnail(id, 'hq')
  }
}
