// ============================================================================
// TekilaTube — YouTube backend router + IPC registration.
//
// getBackend() returns a router that sends every call to the backend selected
// in settings ('local' = youtubei.js, 'invidious') and, when
// settings.backendFallback is on, retries on the other backend after an error.
// Continuation tokens are backend specific, so continuation calls are always
// routed to the backend that issued the token.
// ============================================================================

import { offlineDetails, offlineStreams, preferOffline } from '../offline'
import { ipcMain } from 'electron'
import { API_CHANNELS } from '../../shared/ipc'
import type { StreamData, VideoDetails } from '../../shared/types'
import type { YoutubeBackend } from './backend'
import { createLocalBackend, isLocalToken, clearLocalCaches } from './local'
import { createInvidiousBackend } from './invidious'
import { resetInnertube as resetClient, onInnertubeReset } from './client'
import { getSettings } from '../store'
import { PlayabilityError } from './streams'

export { STREAM_SCHEME_PRIVILEGE, registerStreamProtocol } from './streamProxy'
export { applyHostFallback } from './streams'

type Method = keyof YoutubeBackend
type Args<M extends Method> = Parameters<YoutubeBackend[M]>
type Ret<M extends Method> = Awaited<ReturnType<YoutubeBackend[M]>>

let localBackend: YoutubeBackend | null = null
let invidiousBackend: YoutubeBackend | null = null

function local(): YoutubeBackend {
  if (!localBackend) localBackend = createLocalBackend()
  return localBackend
}

function invidious(): YoutubeBackend {
  if (!invidiousBackend) {
    invidiousBackend = createInvidiousBackend(() => {
      try {
        return getSettings().invidiousInstance
      } catch {
        return 'https://inv.nadeko.net'
      }
    })
  }
  return invidiousBackend
}

onInnertubeReset(() => clearLocalCaches())

/** Drops the Innertube session (region / language / proxy changes). */
export async function resetInnertube(): Promise<void> {
  await resetClient()
}

// ---------------------------------------------------------------------------
// Human readable errors
// ---------------------------------------------------------------------------

function lang(): 'tr' | 'en' {
  try {
    return getSettings().language === 'en' ? 'en' : 'tr'
  } catch {
    return 'tr'
  }
}

const MESSAGES: Record<string, { tr: string; en: string }> = {
  offline: { tr: 'İnternet bağlantısı yok veya sunucuya ulaşılamıyor.', en: 'No internet connection or the server is unreachable.' },
  timeout: { tr: 'İstek zaman aşımına uğradı. Lütfen tekrar deneyin.', en: 'The request timed out. Please try again.' },
  proxy: { tr: 'Proxy sunucusuna bağlanılamadı. Proxy ayarlarını kontrol edin.', en: 'Could not connect to the proxy. Check your proxy settings.' },
  rateLimited: { tr: 'YouTube çok fazla istek nedeniyle geçici olarak engelledi. Biraz sonra tekrar deneyin.', en: 'YouTube is rate limiting requests. Please try again later.' },
  rejected: { tr: 'YouTube isteği reddetti', en: 'YouTube rejected the request' },
  notFound: { tr: 'İçerik bulunamadı.', en: 'Content not found.' },
  bot: { tr: 'YouTube bot doğrulaması istiyor. Başka bir arka uç (Invidious) veya proxy deneyin.', en: 'YouTube is asking for bot verification. Try the Invidious backend or a proxy.' },
  noStreams: { tr: 'Bu video için oynatılabilir akış bulunamadı.', en: 'No playable streams were found for this video.' },
  noMoreClients: { tr: 'Tüm YouTube istemcileri denendi; video oynatılamadı.', en: 'All YouTube clients were tried; the video could not be played.' },
  contExpired: { tr: 'Sayfa verisinin süresi doldu. Lütfen sayfayı yenileyin.', en: 'This page has expired. Please reload it.' },
  channelNotFound: { tr: 'Kanal bulunamadı.', en: 'Channel not found.' },
  playlistNotFound: { tr: 'Oynatma listesi bulunamadı veya gizli.', en: 'Playlist not found or private.' },
  captionInvalid: { tr: 'Altyazı adresi geçersiz.', en: 'Invalid caption URL.' },
  captionEmpty: { tr: 'Altyazı alınamadı.', en: 'Could not load captions.' },
  invidious: { tr: 'Invidious sunucusu yanıt vermedi', en: 'The Invidious instance did not respond' },
  unknown: { tr: 'Beklenmeyen bir hata oluştu.', en: 'An unexpected error occurred.' }
}

function m(key: keyof typeof MESSAGES): string {
  return MESSAGES[key][lang()]
}

function rawMessage(err: unknown): string {
  if (err instanceof Error) return err.message || err.name
  if (typeof err === 'string') return err
  try {
    return JSON.stringify(err)
  } catch {
    return String(err)
  }
}

/** Converts any thrown value into a short, user facing message. */
export function humanizeError(err: unknown): string {
  if (err instanceof PlayabilityError) {
    if (/bot|sign in to confirm|oturum açarak/i.test(err.message)) return m('bot')
    return err.message.slice(0, 300)
  }
  const msg = rawMessage(err)
  if (/^NO_MORE_CLIENTS/.test(msg)) return m('noMoreClients')
  if (/^NO_STREAMS/.test(msg)) return m('noStreams')
  if (/^CONTINUATION_EXPIRED/.test(msg)) return m('contExpired')
  if (/^CHANNEL_NOT_FOUND/.test(msg)) return m('channelNotFound')
  if (/^PLAYLIST_NOT_FOUND/.test(msg)) return m('playlistNotFound')
  if (/^CAPTION_URL_INVALID/.test(msg)) return m('captionInvalid')
  if (/^CAPTION_(EMPTY|HTTP)/.test(msg)) return m('captionEmpty')
  if (/ERR_PROXY|ERR_TUNNEL_CONNECTION_FAILED|SOCKS/i.test(msg)) return m('proxy')
  if (/ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|ENOTFOUND|ECONNREFUSED|ECONNRESET|ERR_CONNECTION|ERR_NETWORK_CHANGED|ERR_ADDRESS_UNREACHABLE|fetch failed/i.test(msg)) return m('offline')
  if (/ERR_TIMED_OUT|ETIMEDOUT|timed? ?out|AbortError|aborted/i.test(msg)) return m('timeout')
  if (/sign in to confirm|not a bot|bot olmadığınızı/i.test(msg)) return m('bot')
  if (/status code 429|\b429\b/.test(msg)) return m('rateLimited')
  const status = msg.match(/status code (\d{3})/)
  if (status) {
    const code = Number(status[1])
    if (code === 404) return m('notFound')
    return `${m('rejected')} (${code}).`
  }
  if (/invidious/i.test(msg) && msg.length > 160) return m('invidious')
  // Already human readable (YouTube reasons like "This video is private")
  const clean = msg.replace(/^Error:\s*/, '').replace(/\s+/g, ' ').trim()
  if (!clean) return m('unknown')
  return clean.length > 300 ? clean.slice(0, 297) + '…' : clean
}

// ---------------------------------------------------------------------------
// Router
// ---------------------------------------------------------------------------

const CONTINUATION_TOKEN_ARG: Partial<Record<Method, number>> = {
  searchContinuation: 0,
  relatedContinuation: 0,
  commentsContinuation: 0,
  commentReplies: 0,
  channelTabContinuation: 2,
  playlistContinuation: 1,
  popularContinuation: 0,
  hashtagContinuation: 0
}

function primaryName(): 'local' | 'invidious' {
  try {
    return getSettings().backend === 'invidious' ? 'invidious' : 'local'
  } catch {
    return 'local'
  }
}

function fallbackEnabled(): boolean {
  try {
    return getSettings().backendFallback !== false
  } catch {
    return true
  }
}

function byName(name: 'local' | 'invidious'): YoutubeBackend {
  return name === 'local' ? local() : invidious()
}

function hasPlayableStreams(s: StreamData | undefined): boolean {
  return !!s && (!!s.dashManifest || !!s.hlsUrl || !!s.dashUrl || (s.formats?.length ?? 0) > 0)
}

async function call<M extends Method>(method: M, args: Args<M>): Promise<Ret<M>> {
  const invoke = (b: YoutubeBackend): Promise<Ret<M>> =>
    (b[method] as unknown as (...a: Args<M>) => Promise<Ret<M>>)(...args)

  // Continuations go to whichever backend issued the token.
  const tokenIdx = CONTINUATION_TOKEN_ARG[method]
  if (tokenIdx !== undefined) {
    const token = (args as unknown[])[tokenIdx]
    return invoke(isLocalToken(token) ? local() : invidious())
  }

  const primary = primaryName()
  const secondary = primary === 'local' ? 'invidious' : 'local'
  const fallback = fallbackEnabled()

  // streams(): local rotates clients by attempt; past its rotation go to Invidious.
  if (method === 'streams' && primary === 'local' && fallback) {
    const attempt = Number((args as unknown[])[1] ?? 0)
    if (attempt >= 3) {
      const invArgs = [(args as unknown[])[0], attempt - 3] as unknown as Args<M>
      return (invidious()[method] as unknown as (...a: Args<M>) => Promise<Ret<M>>)(...invArgs)
    }
  }

  try {
    const result = await invoke(byName(primary))
    // A video whose streams could not be produced: borrow the other backend's streams.
    if (method === 'video' && fallback) {
      const details = result as unknown as VideoDetails
      if (!hasPlayableStreams(details.streams) && !details.isUpcoming) {
        try {
          const streams = await byName(secondary).streams(details.id, 0)
          if (hasPlayableStreams(streams)) {
            return { ...details, streams, playabilityError: undefined } as unknown as Ret<M>
          }
        } catch (err) {
          console.warn(`[yt] ${secondary} streams fallback failed:`, rawMessage(err))
        }
      }
    }
    return result
  } catch (primaryErr) {
    if (!fallback) throw primaryErr
    console.warn(`[yt] ${primary}.${String(method)} failed, falling back to ${secondary}:`, rawMessage(primaryErr))
    try {
      return await invoke(byName(secondary))
    } catch (secondaryErr) {
      console.warn(`[yt] ${secondary}.${String(method)} also failed:`, rawMessage(secondaryErr))
      // The primary error is usually the more meaningful one (e.g. "video is private").
      throw primaryErr
    }
  }
}

let router: YoutubeBackend | null = null

/** Backend router (settings.backend + fallback). Used by IPC and other main modules. */
export function getBackend(): YoutubeBackend {
  if (router) return router
  const methods: Method[] = [
    'search',
    'searchContinuation',
    'suggestions',
    'video',
    'streams',
    'relatedContinuation',
    'comments',
    'commentsContinuation',
    'commentReplies',
    'channel',
    'channelTab',
    'channelTabContinuation',
    'channelSearch',
    'channelLatest',
    'playlist',
    'playlistContinuation',
    'trending',
    'popular',
    'popularContinuation',
    'hashtag',
    'hashtagContinuation',
    'resolveUrl',
    'captionVtt'
  ]
  const r: Partial<Record<Method, (...args: unknown[]) => Promise<unknown>>> = {}
  for (const name of methods) {
    r[name] = (...args: unknown[]) => call(name, args as Args<typeof name>)
  }
  router = r as unknown as YoutubeBackend
  return router
}

// ---------------------------------------------------------------------------
// IPC
// ---------------------------------------------------------------------------

let registered = false

/** Registers ipcMain handlers for every 'yt:*' channel of API_CHANNELS. */
export function registerYoutubeIpc(): void {
  if (registered) return
  registered = true
  const backend = getBackend() as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>
  for (const channel of API_CHANNELS) {
    if (!channel.startsWith('yt:')) continue
    const method = channel.slice(3)
    if (method === 'resetSession') {
      ipcMain.handle(channel, async () => {
        try {
          await resetInnertube()
        } catch (err) {
          throw new Error(humanizeError(err))
        }
      })
      continue
    }
    const fn = backend[method]
    if (typeof fn !== 'function') {
      console.error(`[yt] no implementation for IPC channel ${channel}`)
      ipcMain.handle(channel, async () => {
        throw new Error(m('unknown'))
      })
      continue
    }
    ipcMain.handle(channel, async (_e, ...args: unknown[]) => {
      // offline copies of downloaded videos
      const offlineId = (method === 'video' || method === 'streams') && typeof args[0] === 'string' ? (args[0] as string) : null
      if (offlineId && method === 'streams' && preferOffline()) {
        const local = offlineStreams(offlineId)
        if (local) return local
      }
      try {
        const res = await fn(...args)
        if (offlineId && method === 'video' && preferOffline()) {
          const local = offlineStreams(offlineId)
          if (local) return { ...(res as VideoDetails), streams: local, playabilityError: undefined }
        }
        return res
      } catch (err) {
        if (offlineId) {
          const local = method === 'video' ? offlineDetails(offlineId) : offlineStreams(offlineId)
          if (local) {
            console.warn(`[yt] ${channel} failed, using offline copy`)
            return local
          }
        }
        console.error(`[yt] ${channel} failed:`, err)
        throw new Error(humanizeError(err))
      }
    })
  }
}
