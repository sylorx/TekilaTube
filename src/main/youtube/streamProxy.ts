// ============================================================================
// TekilaTube — tubes-stream:// protocol.
//
// URL form: tubes-stream://proxy/?u=<encodeURIComponent(upstream url)>
// Main fetches the upstream through the Chromium network stack (api session:
// proxied, no adblock hooks) with googlevideo host fallback and Range
// passthrough, streams the body back and rewrites HLS playlists so every
// variant / segment / key URI goes through this proxy as well.
// ============================================================================

import { protocol } from 'electron'
import { getApiSession } from './client'
import { STREAM_SCHEME, toProxyUrl, applyHostFallback, markHostUnhealthy } from './streams'

export const STREAM_SCHEME_PRIVILEGE: Electron.CustomScheme = {
  scheme: STREAM_SCHEME,
  privileges: {
    standard: true,
    secure: true,
    supportFetchAPI: true,
    corsEnabled: true,
    stream: true,
    bypassCSP: true
  }
}

/** Upstream hosts the proxy is allowed to reach. */
const ALLOWED_HOST_RE = /(^|\.)(googlevideo\.com|youtube\.com|ytimg\.com|ggpht\.com|googleusercontent\.com|youtube-nocookie\.com)$/i

const FORWARD_REQUEST_HEADERS = ['range', 'if-range', 'if-none-match', 'if-modified-since', 'accept', 'accept-language']
const FORWARD_RESPONSE_HEADERS = [
  'content-type',
  'content-length',
  'content-range',
  'accept-ranges',
  'cache-control',
  'last-modified',
  'etag',
  'expires',
  'date'
]

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Range, If-Range, Accept, Content-Type',
  'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges, Content-Type'
}

const HLS_MIME_RE = /mpegurl/i

function isPlaylist(url: URL, contentType: string | null): boolean {
  if (contentType && HLS_MIME_RE.test(contentType)) return true
  return /\.m3u8($|\?)/i.test(url.pathname) || /\/(hls_playlist|hls_variant)\//i.test(url.pathname)
}

function errorResponse(status: number, message: string): Response {
  return new Response(message, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', ...CORS_HEADERS } })
}

/** Rewrites every URI line and URI="..." attribute of an m3u8 playlist to proxy URLs. */
export function rewritePlaylist(text: string, base: string): string {
  const resolve = (ref: string): string => {
    try {
      return toProxyUrl(new URL(ref, base).toString())
    } catch {
      return ref
    }
  }
  return text
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim()
      if (!trimmed) return line
      if (trimmed.startsWith('#')) {
        return line.replace(/URI="([^"]+)"/g, (_m, uri: string) => `URI="${resolve(uri)}"`)
      }
      return resolve(trimmed)
    })
    .join('\n')
}

async function fetchUpstream(target: string, req: Request): Promise<Response> {
  const headers: Record<string, string> = {}
  for (const name of FORWARD_REQUEST_HEADERS) {
    const v = req.headers.get(name)
    if (v) headers[name] = v
  }
  const method = req.method === 'HEAD' ? 'HEAD' : 'GET'
  return getApiSession().fetch(target, {
    method,
    headers,
    credentials: 'omit',
    redirect: 'follow'
  } as RequestInit)
}

async function handle(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS })
  let upstream: URL
  try {
    const reqUrl = new URL(req.url)
    const u = reqUrl.searchParams.get('u')
    if (!u) return errorResponse(400, 'missing u parameter')
    upstream = new URL(u)
  } catch {
    return errorResponse(400, 'invalid url')
  }
  if (upstream.protocol !== 'https:' && upstream.protocol !== 'http:') return errorResponse(400, 'unsupported protocol')
  if (!ALLOWED_HOST_RE.test(upstream.hostname)) return errorResponse(403, 'host not allowed')

  let target = upstream.toString()
  try {
    target = await applyHostFallback(target)
  } catch {
    /* keep original */
  }

  let res: Response
  try {
    res = await fetchUpstream(target, req)
  } catch (err) {
    // The chosen host failed at the network level: mark it and retry once with another host.
    try {
      markHostUnhealthy(new URL(target).host)
      const retry = await applyHostFallback(upstream.toString())
      if (retry === target) throw err
      target = retry
      res = await fetchUpstream(target, req)
    } catch (err2) {
      const msg = err2 instanceof Error ? err2.message : String(err2)
      return errorResponse(502, `upstream fetch failed: ${msg}`)
    }
  }

  const contentType = res.headers.get('content-type')
  if (req.method !== 'HEAD' && res.ok && isPlaylist(new URL(target), contentType)) {
    const text = await res.text()
    const body = rewritePlaylist(text, res.url || target)
    return new Response(body, {
      status: 200,
      headers: {
        'Content-Type': contentType && HLS_MIME_RE.test(contentType) ? contentType : 'application/vnd.apple.mpegurl',
        'Cache-Control': 'no-cache',
        ...CORS_HEADERS
      }
    })
  }

  const headers: Record<string, string> = { ...CORS_HEADERS }
  for (const name of FORWARD_RESPONSE_HEADERS) {
    const v = res.headers.get(name)
    if (v) headers[name] = v
  }
  if (!headers['accept-ranges'] && res.status === 206) headers['accept-ranges'] = 'bytes'
  const nullBody = req.method === 'HEAD' || res.status === 204 || res.status === 304
  return new Response(nullBody ? null : res.body, {
    status: res.status,
    statusText: res.statusText,
    headers
  })
}

let registered = false

/** Registers the tubes-stream handler on the default session. Call after app 'ready'. */
export function registerStreamProtocol(): void {
  if (registered) return
  registered = true
  protocol.handle(STREAM_SCHEME, (req) =>
    handle(req).catch((err: unknown) => errorResponse(500, err instanceof Error ? err.message : String(err)))
  )
}
