import type { DownloadItem, DownloadKind } from '@shared/types'

// ============================================================================
// Downloads page helpers (pure functions).
// ============================================================================

export type DownloadFilter = 'all' | 'active' | 'done' | 'failed'

export const DOWNLOAD_FILTERS: readonly DownloadFilter[] = ['all', 'active', 'done', 'failed']

export function isActiveDownload(d: Pick<DownloadItem, 'status'>): boolean {
  return d.status === 'queued' || d.status === 'downloading'
}

export function isFailedDownload(d: Pick<DownloadItem, 'status'>): boolean {
  return d.status === 'error' || d.status === 'cancelled'
}

export function matchesDownloadFilter(d: DownloadItem, f: DownloadFilter): boolean {
  switch (f) {
    case 'active':
      return isActiveDownload(d)
    case 'done':
      return d.status === 'done'
    case 'failed':
      return isFailedDownload(d)
    default:
      return true
  }
}

/** Seconds remaining, or undefined when it cannot be estimated. */
export function downloadEta(d: DownloadItem): number | undefined {
  if (d.status !== 'downloading' || !d.speed || d.speed <= 0) return undefined
  if (d.bytesTotal && d.bytesDone !== undefined && d.bytesTotal > d.bytesDone) {
    return (d.bytesTotal - d.bytesDone) / d.speed
  }
  if (d.bytesTotal && d.progress > 0 && d.progress < 1) {
    return (d.bytesTotal * (1 - d.progress)) / d.speed
  }
  return undefined
}

/** File name part of a path (Windows or POSIX separators). */
export function fileName(path?: string): string {
  if (!path) return ''
  const parts = path.split(/[\\/]/)
  return parts[parts.length - 1] || path
}

export function clampProgress(p: number): number {
  return Number.isFinite(p) ? Math.max(0, Math.min(1, p)) : 0
}

/** Sorts newest first, active downloads always on top. */
export function sortDownloads(list: DownloadItem[]): DownloadItem[] {
  return [...list].sort((a, b) => {
    const aa = isActiveDownload(a) ? 1 : 0
    const bb = isActiveDownload(b) ? 1 : 0
    if (aa !== bb) return bb - aa
    return b.createdAt - a.createdAt
  })
}

export const KIND_ORDER: readonly DownloadKind[] = ['video', 'audio', 'thumbnail', 'subtitle', 'clip', 'gif']

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/

export function isVideoId(s: string): boolean {
  return VIDEO_ID_RE.test(s)
}
