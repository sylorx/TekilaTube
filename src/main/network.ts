// ============================================================================
// TekilaTube — network layer (main process).
// installNetworkHooks(ses) is the ONLY place registering ses.webRequest.*
// listeners for a session (Electron allows a single listener per event).
// It composes: tracking-param stripping, uBO-list ad blocking, Origin/Referer
// fixes for YouTube media hosts and CORS response headers for googlevideo.
// ============================================================================

import { net, session as electronSession, type Session } from 'electron'
import { getSettings } from './store'
import { matchRequest } from './adblock'

// ---------------------------------------------------------------------------
// Fetch helpers (Chromium network stack: respects proxy, avoids Node's
// UND_ERR_HEADERS_OVERFLOW on youtube.com)
// ---------------------------------------------------------------------------

export const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'

export interface FetchOptions extends RequestInit {
  /** timeout in ms (default 20s) */
  timeout?: number
}

export async function fetchWithTimeout(url: string, opts: FetchOptions = {}): Promise<Response> {
  const { timeout = 20_000, signal, ...init } = opts
  const timeoutSignal = AbortSignal.timeout(timeout)
  const combined = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal
  try {
    return await net.fetch(url, { ...init, signal: combined })
  } catch (err) {
    if (timeoutSignal.aborted && !(signal && signal.aborted)) {
      throw new Error(`Request timed out: ${new URL(url).hostname}`)
    }
    throw err
  }
}

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string
  ) {
    super(message)
  }
}

export async function fetchJson<T>(url: string, opts: FetchOptions = {}): Promise<T> {
  const res = await fetchWithTimeout(url, {
    ...opts,
    headers: { Accept: 'application/json', ...(opts.headers as Record<string, string> | undefined) }
  })
  if (!res.ok) {
    // drain body so the connection can be reused
    await res.arrayBuffer().catch(() => undefined)
    throw new HttpError(res.status, `HTTP ${res.status} ${new URL(url).hostname}`)
  }
  return (await res.json()) as T
}

// ---------------------------------------------------------------------------
// Tracking parameters
// ---------------------------------------------------------------------------

const TRACKING_PARAMS = new Set([
  'fbclid',
  'gclid',
  'gclsrc',
  'dclid',
  'gbraid',
  'wbraid',
  'msclkid',
  'mc_cid',
  'mc_eid',
  'igshid',
  'igsh',
  'yclid',
  'twclid',
  'ttclid',
  'li_fat_id',
  '_hsenc',
  '_hsmi',
  'mkt_tok',
  'oly_anon_id',
  'oly_enc_id',
  'vero_id',
  'rb_clickid',
  's_cid',
  'spm',
  'ref_src',
  'ref_url',
  'embeds_referring_euri',
  'embeds_referring_origin',
  'source_ve_path'
])

/** Only stripped on YouTube links (generic names elsewhere): share id, "feature=shared", search blob. */
const YOUTUBE_ONLY_PARAMS = new Set(['si', 'feature', 'pp', 'ab_channel'])

function isYoutubeHost(host: string): boolean {
  return /(^|\.)youtube\.com$|(^|\.)youtu\.be$|(^|\.)youtube-nocookie\.com$/.test(host)
}

/** Remove known tracking query parameters (utm_*, fbclid, gclid, si on YouTube links…). */
export function stripTrackingParams(rawUrl: string): string {
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    return rawUrl
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return rawUrl
  if (!url.search) return rawUrl
  const host = url.hostname.toLowerCase()
  const yt = isYoutubeHost(host)
  let changed = false
  for (const key of [...url.searchParams.keys()]) {
    const k = key.toLowerCase()
    const tracking = k.startsWith('utm_') || TRACKING_PARAMS.has(k) || (yt && YOUTUBE_ONLY_PARAMS.has(k))
    if (tracking) {
      url.searchParams.delete(key)
      changed = true
    }
  }
  if (!changed) return rawUrl
  let out = url.toString()
  if (!url.searchParams.toString()) out = out.replace('?', '')
  return out
}

// ---------------------------------------------------------------------------
// Hosts the app itself needs — never blocked by filter lists.
// ---------------------------------------------------------------------------

const ESSENTIAL_HOST_SUFFIXES = [
  'ytimg.com',
  'ggpht.com',
  'googlevideo.com',
  'googleusercontent.com',
  'sponsor.ajay.app',
  'dearrow-thumb.ajay.app',
  'returnyoutubedislikeapi.com'
]

const ESSENTIAL_YT_PATHS = [/^\/youtubei\//, /^\/api\/timedtext/, /^\/s\//, /^\/feeds\//, /^\/vi\//, /^\/sw\.js_data/]

const MEDIA_HOST_RE = /(^|\.)(googlevideo\.com|ytimg\.com|ggpht\.com|googleusercontent\.com)$/
const EMBED_HOST_RE = /(^|\.)(youtube-nocookie\.com|youtube\.com)$/
export const EMBED_REFERER = 'https://www.youtube-nocookie.com/'
const CORS_HOST_RE = /(^|\.)(googlevideo\.com|ytimg\.com|ggpht\.com|googleusercontent\.com|dearrow-thumb\.ajay\.app)$/

function hostMatches(host: string, suffix: string): boolean {
  return host === suffix || host.endsWith('.' + suffix)
}

let invidiousHostCache: { raw: string; host: string } = { raw: '', host: '' }
function invidiousHost(): string {
  const raw = getSettings().invidiousInstance || ''
  if (raw !== invidiousHostCache.raw) {
    let host = ''
    try {
      host = new URL(raw).hostname.toLowerCase()
    } catch {
      host = ''
    }
    invidiousHostCache = { raw, host }
  }
  return invidiousHostCache.host
}

function devServerHost(): string {
  const dev = process.env.ELECTRON_RENDERER_URL
  if (!dev) return ''
  try {
    return new URL(dev).host.toLowerCase()
  } catch {
    return ''
  }
}

/** True for every request the app depends on (must never be blocked). */
export function isEssentialRequest(rawUrl: string): boolean {
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    return true
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:' && url.protocol !== 'ws:' && url.protocol !== 'wss:') {
    return true // file:, devtools:, tubes-stream:, data:, blob:, chrome-extension: …
  }
  const host = url.hostname.toLowerCase()
  if (host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host.endsWith('.localhost')) return true
  const dev = devServerHost()
  if (dev && url.host.toLowerCase() === dev) return true
  for (const suffix of ESSENTIAL_HOST_SUFFIXES) if (hostMatches(host, suffix)) return true
  const inv = invidiousHost()
  if (inv && host === inv) return true
  if (hostMatches(host, 'youtube.com') || hostMatches(host, 'youtube-nocookie.com')) {
    if (ESSENTIAL_YT_PATHS.some((re) => re.test(url.pathname))) return true
  }
  return false
}

// ---------------------------------------------------------------------------
// Header helpers
// ---------------------------------------------------------------------------

function deleteHeader(headers: Record<string, string | string[]>, name: string): void {
  const lower = name.toLowerCase()
  for (const key of Object.keys(headers)) if (key.toLowerCase() === lower) delete headers[key]
}

function getHeader(headers: Record<string, string>, name: string): string | undefined {
  const lower = name.toLowerCase()
  for (const [key, value] of Object.entries(headers)) if (key.toLowerCase() === lower) return value
  return undefined
}

function hostOf(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.toLowerCase()
  } catch {
    return ''
  }
}

// ---------------------------------------------------------------------------
// Hooks
// ---------------------------------------------------------------------------

const installed = new WeakSet<Session>()

export function installNetworkHooks(ses: Session): void {
  if (installed.has(ses)) return
  installed.add(ses)

  /** request id -> original Origin header (to echo in CORS responses) */
  const originalOrigins = new Map<number, string>()

  ses.webRequest.onBeforeRequest((details, callback) => {
    try {
      const url = details.url
      if (!/^(https?|wss?):/i.test(url)) return callback({})
      const settings = getSettings()

      // 1) tracking params — only on navigations (top-level / frames)
      if (
        settings.removeTrackingParams &&
        (details.resourceType === 'mainFrame' || details.resourceType === 'subFrame')
      ) {
        const cleaned = stripTrackingParams(url)
        if (cleaned !== url) return callback({ redirectURL: cleaned })
      }

      // 2) ad blocking — renderer-originated requests only (main-process net.fetch
      //    has no webContents and is always the app's own traffic)
      if (
        settings.adblockEnabled &&
        details.webContentsId !== undefined &&
        details.resourceType !== 'mainFrame' &&
        !isEssentialRequest(url)
      ) {
        const verdict = matchRequest(details)
        if (verdict) return callback(verdict)
      }
      callback({})
    } catch (err) {
      console.error('[network] onBeforeRequest failed:', err)
      callback({})
    }
  })

  ses.webRequest.onBeforeSendHeaders((details, callback) => {
    try {
      const host = hostOf(details.url)
      // YouTube's embedded player refuses to load without an http(s) Referer
      // (error 153); the app page is file:// so it sends none.
      if (host && EMBED_HOST_RE.test(host) && details.resourceType === 'subFrame') {
        const headers = { ...details.requestHeaders }
        if (!getHeader(headers, 'Referer')) headers['Referer'] = EMBED_REFERER
        // plain desktop Chrome UA, so YouTube serves its desktop player UI (not the TV/tablet one)
        headers['User-Agent'] = BROWSER_UA
        return callback({ requestHeaders: headers })
      }
      if (!host || !MEDIA_HOST_RE.test(host)) return callback({ requestHeaders: details.requestHeaders })
      const headers = { ...details.requestHeaders }
      const origin = getHeader(headers, 'Origin')
      if (origin && CORS_HOST_RE.test(host)) originalOrigins.set(details.id, origin)
      deleteHeader(headers, 'Origin')
      deleteHeader(headers, 'Referer')
      headers['Origin'] = 'https://www.youtube.com'
      headers['Referer'] = 'https://www.youtube.com/'
      if (!getHeader(headers, 'User-Agent')?.includes('Chrome')) headers['User-Agent'] = BROWSER_UA
      callback({ requestHeaders: headers })
    } catch (err) {
      console.error('[network] onBeforeSendHeaders failed:', err)
      callback({ requestHeaders: details.requestHeaders })
    }
  })

  ses.webRequest.onHeadersReceived((details, callback) => {
    try {
      const host = hostOf(details.url)
      if (!host || !CORS_HOST_RE.test(host)) return callback({})
      const origin = originalOrigins.get(details.id)
      originalOrigins.delete(details.id)
      const headers: Record<string, string | string[]> = { ...(details.responseHeaders ?? {}) }
      for (const name of [
        'Access-Control-Allow-Origin',
        'Access-Control-Allow-Headers',
        'Access-Control-Allow-Methods',
        'Access-Control-Expose-Headers',
        'Access-Control-Allow-Credentials'
      ]) {
        deleteHeader(headers, name)
      }
      headers['Access-Control-Allow-Origin'] = [origin || '*']
      if (origin) headers['Access-Control-Allow-Credentials'] = ['true']
      headers['Access-Control-Allow-Headers'] = ['*']
      headers['Access-Control-Allow-Methods'] = ['GET, HEAD, POST, OPTIONS']
      headers['Access-Control-Expose-Headers'] = ['Content-Length, Content-Range, Accept-Ranges, Content-Type']
      // answer CORS preflights positively
      if (details.method === 'OPTIONS') {
        return callback({ responseHeaders: headers, statusLine: 'HTTP/1.1 200 OK' })
      }
      callback({ responseHeaders: headers })
    } catch (err) {
      console.error('[network] onHeadersReceived failed:', err)
      callback({})
    }
  })

  const cleanup = (details: { id: number }): void => {
    originalOrigins.delete(details.id)
  }
  ses.webRequest.onErrorOccurred(cleanup)
  ses.webRequest.onCompleted(cleanup)
}

// ---------------------------------------------------------------------------
// Proxy
// ---------------------------------------------------------------------------

export const PROXIED_PARTITIONS = ['persist:yt-api', 'persist:browser']

export function validateProxyUrl(raw: string): string {
  const value = String(raw || '').trim()
  if (!value) throw new Error('Proxy URL is empty')
  let url: URL
  try {
    url = new URL(value.includes('://') ? value : `http://${value}`)
  } catch {
    throw new Error(`Invalid proxy URL: ${value}`)
  }
  const scheme = url.protocol.replace(':', '')
  if (!['http', 'https', 'socks', 'socks4', 'socks5'].includes(scheme)) {
    throw new Error(`Unsupported proxy scheme: ${scheme}`)
  }
  if (!url.hostname || !url.port) throw new Error(`Proxy URL needs a host and port: ${value}`)
  return `${scheme}://${url.hostname}:${url.port}`
}

function allSessions(): Session[] {
  return [electronSession.defaultSession, ...PROXIED_PARTITIONS.map((p) => electronSession.fromPartition(p))]
}

/** Apply (or clear) the proxy on the default, yt-api and in-app browser sessions. Throws for invalid URLs. */
export async function applyProxy(enabled: boolean, url: string): Promise<void> {
  const config: Electron.ProxyConfig = enabled
    ? { mode: 'fixed_servers', proxyRules: validateProxyUrl(url), proxyBypassRules: '<local>' }
    : { mode: 'direct' }
  await Promise.all(
    allSessions().map(async (ses) => {
      await ses.setProxy(config)
      await ses.closeAllConnections().catch(() => undefined)
    })
  )
}

/** Startup / settings-change variant: never throws, falls back to direct on bad config. */
export async function applyProxySafe(enabled: boolean, url: string): Promise<void> {
  try {
    await applyProxy(enabled, url)
  } catch (err) {
    console.error('[network] invalid proxy, using direct connection:', err)
    await applyProxy(false, '').catch(() => undefined)
  }
}
