import type { ChannelDetails, ChannelTab, ChannelVideoSort } from '@shared/types'
import { api } from '../../lib/api'
import { copyText } from '../../lib/clipboard'
import { toast } from '../../store/ui'
import type { TFunction } from '../../i18n'

// ============================================================================
// Small helpers shared by the channel / playlist pages.
// ============================================================================

export const TAB_ORDER: ChannelTab[] = ['home', 'videos', 'shorts', 'live', 'releases', 'podcasts', 'playlists', 'community', 'about']

/** Tabs whose content can be sorted (latest / popular / oldest). */
export const SORTABLE_TABS: ReadonlySet<ChannelTab> = new Set<ChannelTab>(['videos', 'shorts', 'live'])

export const SORTS: ChannelVideoSort[] = ['latest', 'popular', 'oldest']

export function isChannelTab(v: string | undefined): v is ChannelTab {
  return !!v && (TAB_ORDER as string[]).includes(v)
}

export function isChannelSort(v: string | null | undefined): v is ChannelVideoSort {
  return !!v && (SORTS as string[]).includes(v)
}

/** Canonical YouTube channel ids look like UCxxxxxxxxxxxxxxxxxxxxxx (24 chars). */
export function isCanonicalChannelId(id: string): boolean {
  return /^UC[\w-]{22}$/.test(id)
}

/**
 * Loads channel details for any identifier the route may carry: a canonical
 * UC… id, an @handle, a legacy /c/ or /user/ name. Non-canonical ids are
 * resolved through yt.resolveUrl first; if that fails the raw id is tried.
 */
export async function loadChannel(rawId: string): Promise<ChannelDetails> {
  const id = rawId.trim()
  if (isCanonicalChannelId(id)) return api.yt.channel(id)
  let resolved: string | undefined
  try {
    const url = id.startsWith('@') ? `https://www.youtube.com/${id}` : /^https?:\/\//i.test(id) ? id : `https://www.youtube.com/c/${id}`
    const r = await api.yt.resolveUrl(url)
    if (r.type === 'channel' && r.id) resolved = r.id
  } catch {
    // fall back to the raw id below
  }
  return api.yt.channel(resolved ?? id)
}

/** YouTube wraps external links as youtube.com/redirect?q=<target>; unwrap them. */
export function unwrapRedirect(url: string): string {
  try {
    const u = new URL(url)
    if (/(^|\.)youtube\.com$/i.test(u.hostname) && u.pathname === '/redirect') {
      const q = u.searchParams.get('q')
      if (q) return q
    }
  } catch {
    // not a URL
  }
  return url
}

/** "https://www.example.com/path" → "example.com/path" (for compact display). */
export function prettyUrl(url: string, max = 48): string {
  let s = url.replace(/^https?:\/\//i, '').replace(/^www\./i, '')
  if (s.endsWith('/')) s = s.slice(0, -1)
  return s.length > max ? `${s.slice(0, max - 1)}…` : s
}

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./i, '')
  } catch {
    return url
  }
}

export async function copyWithToast(text: string, message: string, t: TFunction): Promise<void> {
  try {
    await copyText(text)
    toast(message, { type: 'success', duration: 2500 })
  } catch {
    toast(t('channel.copyFailed'), { type: 'error' })
  }
}

/** Parses "45%" / "45,5 %" / "0.45" into a 0..100 number. */
export function parsePercent(text: string | undefined): number | undefined {
  if (!text) return undefined
  const m = /(\d+(?:[.,]\d+)?)\s*%/.exec(text)
  if (m) {
    const n = Number(m[1].replace(',', '.'))
    return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : undefined
  }
  const n = Number(text.replace(',', '.'))
  if (Number.isFinite(n)) return n <= 1 ? n * 100 : Math.min(100, n)
  return undefined
}

/** true when the user asked for reduced motion or turned animations off. */
export function motionReduced(animations: boolean): boolean {
  if (!animations) return true
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}
