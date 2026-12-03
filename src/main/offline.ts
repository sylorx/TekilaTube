// ============================================================================
// TekilaTube — offline playback of finished downloads.
// * tubes-file://dl/<downloadId> serves a finished download (with Range
//   support + CORS so the <video crossOrigin> / Web Audio graph keep working).
// * When a video is downloaded, a trimmed copy of its details is kept so the
//   watch page still opens without network.
// * yt:video / yt:streams use the local file when one exists
//   (settings.preferOfflineCopies) or when the network request fails.
// ============================================================================

import { protocol } from 'electron'
import { createReadStream, existsSync, promises as fsp } from 'fs'
import { extname } from 'path'
import { Readable } from 'stream'
import type { DownloadItem, StreamData, VideoDetails } from '../shared/types'
import { atomicWrite, getSettings, readJsonSync, userDataPath } from './store'

export const OFFLINE_SCHEME = 'tubes-file'

export const OFFLINE_SCHEME_PRIVILEGE: Electron.CustomScheme = {
  scheme: OFFLINE_SCHEME,
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, bypassCSP: true }
}

const MIME: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mkv': 'video/webm',
  '.webm': 'video/webm',
  '.m4a': 'audio/mp4',
  '.mp3': 'audio/mpeg',
  '.opus': 'audio/webm'
}

let itemsProvider: () => DownloadItem[] = () => []
export function setOfflineItemsProvider(fn: () => DownloadItem[]): void {
  itemsProvider = fn
}

// ---------------------------------------------------------------- metadata snapshots
type MetaMap = Record<string, VideoDetails>
const metaFile = (): string => userDataPath('offline-meta.json')
let meta: MetaMap | null = null
let saveTimer: NodeJS.Timeout | null = null

function metaMap(): MetaMap {
  if (!meta) meta = readJsonSync<MetaMap>(metaFile(), {})
  return meta
}

function saveMetaSoon(): void {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    saveTimer = null
    void atomicWrite(metaFile(), JSON.stringify(metaMap())).catch(() => undefined)
  }, 800)
}

export function rememberOfflineDetails(d: VideoDetails): void {
  metaMap()[d.id] = {
    ...d,
    related: [],
    relatedContinuation: undefined,
    storyboard: undefined,
    captions: [],
    streams: { formats: [], source: 'offline' }
  }
  saveMetaSoon()
}

export function forgetOfflineDetails(videoId: string): void {
  if (!playableItem(videoId) && metaMap()[videoId]) {
    delete metaMap()[videoId]
    saveMetaSoon()
  }
}

// ---------------------------------------------------------------- lookup
function playableItem(videoId: string): DownloadItem | undefined {
  const items = itemsProvider().filter(
    (i) => i.videoId === videoId && i.status === 'done' && !!i.filePath && (i.kind === 'video' || i.kind === 'audio') && !!MIME[extname(i.filePath).toLowerCase()]
  )
  return items.find((i) => i.kind === 'video' && existsSync(i.filePath!)) ?? items.find((i) => existsSync(i.filePath!))
}

export function offlineStreams(videoId: string): StreamData | null {
  const item = playableItem(videoId)
  if (!item?.filePath) return null
  return {
    formats: [
      {
        itag: 0,
        url: `${OFFLINE_SCHEME}://dl/${item.id}`,
        mimeType: MIME[extname(item.filePath).toLowerCase()],
        type: 'muxed',
        qualityLabel: item.kind === 'audio' ? 'Offline (audio)' : 'Offline'
      }
    ],
    source: 'offline'
  }
}

export function offlineDetails(videoId: string): VideoDetails | null {
  const streams = offlineStreams(videoId)
  if (!streams) return null
  const item = playableItem(videoId)!
  const saved = metaMap()[videoId]
  if (saved) return { ...saved, streams, playabilityError: undefined }
  return {
    id: videoId,
    title: item.title,
    description: '',
    thumbnails: [],
    duration: 0,
    channelId: '',
    channelName: '',
    keywords: [],
    isLive: false,
    isUpcoming: false,
    chapters: [],
    captions: [],
    related: [],
    streams
  }
}

export function preferOffline(): boolean {
  try {
    return getSettings().preferOfflineCopies !== false
  } catch {
    return true
  }
}

// ---------------------------------------------------------------- protocol
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges, Content-Type'
}

export function registerOfflineProtocol(): void {
  protocol.handle(OFFLINE_SCHEME, async (req) => {
    try {
      const url = new URL(req.url)
      const id = url.pathname.replace(/^\/+/, '')
      const item = itemsProvider().find((i) => i.id === id && i.status === 'done' && !!i.filePath)
      if (url.hostname !== 'dl' || !item?.filePath) return new Response('Not found', { status: 404, headers: CORS })
      const file = item.filePath
      const type = MIME[extname(file).toLowerCase()]
      if (!type) return new Response('Unsupported', { status: 415, headers: CORS })
      const { size } = await fsp.stat(file)
      const range = req.headers.get('range')
      const m = range ? /bytes=(\d*)-(\d*)/.exec(range) : null
      if (m && (m[1] || m[2])) {
        let start = m[1] ? Number(m[1]) : size - Number(m[2])
        let end = m[1] && m[2] ? Number(m[2]) : size - 1
        start = Math.max(0, start)
        end = Math.min(end, size - 1)
        if (start > end) return new Response(null, { status: 416, headers: { ...CORS, 'Content-Range': `bytes */${size}` } })
        const body = Readable.toWeb(createReadStream(file, { start, end })) as unknown as ReadableStream
        return new Response(body, {
          status: 206,
          headers: { ...CORS, 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': String(end - start + 1), 'Content-Range': `bytes ${start}-${end}/${size}` }
        })
      }
      const body = Readable.toWeb(createReadStream(file)) as unknown as ReadableStream
      return new Response(body, { status: 200, headers: { ...CORS, 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': String(size) } })
    } catch (err) {
      return new Response(String(err), { status: 500, headers: CORS })
    }
  })
}
