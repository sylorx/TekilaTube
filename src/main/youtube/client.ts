// ============================================================================
// TekilaTube — Innertube (youtubei.js) client singleton for the main process.
//
// - Lazy + promise cached; recreated when region / content language / proxy
//   settings change, or when resetInnertube() is called.
// - All HTTP goes through Electron's Chromium network stack using the
//   dedicated 'persist:yt-api' session (Node's fetch overflows on YouTube's
//   huge response headers; this session also bypasses the adblock hooks but
//   still honours the configured proxy).
// ============================================================================

import { app, session } from 'electron'
import { join } from 'path'
import { Innertube, UniversalCache, Platform, Log, Parser } from 'youtubei.js'
import { getSettings, onSettingsChanged } from '../store'
import type { Settings } from '../../shared/settings'

export const API_PARTITION = 'persist:yt-api'

// youtubei.js needs a JS evaluator to run the player's decipher scripts.
Platform.shim.eval = (data) => new Function(data.output)()
Log.setLevel(Log.Level.NONE)
// electron-builder strips the "bugs" field from dependency package.json files, which makes
// youtubei.js's default parser error handler crash (packageInfo.bugs.url). Parse problems on
// individual nodes are non-fatal, so swallow them.
Parser.setParserErrorHandler(() => {})

let apiSession: Electron.Session | null = null

/** The Electron session used for every YouTube API / stream request made by main. */
export function getApiSession(): Electron.Session {
  if (!apiSession) apiSession = session.fromPartition(API_PARTITION)
  return apiSession
}

function headersToRecord(h: HeadersInit | undefined, into: Record<string, string>): void {
  if (!h) return
  // Headers may come from another realm (undici vs. Electron), so duck-type it.
  const maybe = h as { forEach?: unknown; entries?: unknown }
  if (!Array.isArray(h) && typeof maybe.forEach === 'function' && typeof maybe.entries === 'function') {
    ;(h as Headers).forEach((value, key) => {
      into[key] = value
    })
  } else if (Array.isArray(h)) {
    for (const [key, value] of h) into[String(key)] = String(value)
  } else {
    for (const [key, value] of Object.entries(h)) {
      if (value !== undefined && value !== null) into[key] = String(value)
    }
  }
}

function hasHeader(headers: Record<string, string>, name: string): boolean {
  const lower = name.toLowerCase()
  return Object.keys(headers).some((k) => k.toLowerCase() === lower)
}

/**
 * fetch() compatible adapter on top of the Chromium network stack.
 * youtubei.js calls fetch with a string, a URL or a Request object (plus an
 * init that overrides body/headers). Request objects created by Node's undici
 * cannot be handed to Electron directly (their bodies are streams and need
 * `duplex`), so everything is normalised to url + plain init here.
 */
export const apiFetch: typeof fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  let url: string
  let method = init?.method
  const headers: Record<string, string> = {}
  let body: BodyInit | null | undefined = init?.body
  let redirect: RequestRedirect | undefined = init?.redirect
  const signal = init?.signal ?? undefined

  if (typeof input === 'string') {
    url = input
  } else if (input instanceof URL) {
    url = input.toString()
  } else {
    // Request-like object
    const req = input as Request
    url = req.url
    method = method ?? req.method
    headersToRecord(req.headers, headers)
    redirect = redirect ?? req.redirect
    if ((body === undefined || body === null) && req.body && method && !/^(GET|HEAD)$/i.test(method)) {
      body = await req.arrayBuffer()
    }
  }
  headersToRecord(init?.headers, headers)

  if (body instanceof ReadableStream) {
    body = await new Response(body).arrayBuffer()
  }

  const finalInit: RequestInit & { duplex?: 'half' } = {
    method: method ?? 'GET',
    headers,
    redirect: redirect ?? 'follow',
    // Privacy: never send/store cookies for YouTube API traffic.
    credentials: 'omit',
    signal
  }
  if (body !== undefined && body !== null && !/^(GET|HEAD)$/i.test(finalInit.method ?? 'GET')) {
    finalInit.body = body
    if (!hasHeader(headers, 'content-type') && typeof body === 'string') {
      headers['Content-Type'] = 'application/json'
    }
  }
  return getApiSession().fetch(url, finalInit as RequestInit) as unknown as Promise<Response>
}

// ---------------------------------------------------------------------------
// Singleton
// ---------------------------------------------------------------------------

let instance: Promise<Innertube> | null = null
let generation = 0
let cache: UniversalCache | null = null
let listening = false

function getCache(): UniversalCache {
  if (!cache) cache = new UniversalCache(true, join(app.getPath('userData'), 'yt-cache'))
  return cache
}

function normaliseLang(value: string | undefined): string {
  const v = (value || '').trim()
  return v || 'en'
}

function normaliseRegion(value: string | undefined): string {
  const v = (value || '').trim().toUpperCase()
  return v || 'US'
}

async function createClient(s: Settings): Promise<Innertube> {
  const base = {
    lang: normaliseLang(s.contentLanguage),
    location: normaliseRegion(s.region),
    generate_session_locally: true,
    cache: getCache(),
    fetch: apiFetch
  }
  try {
    return await Innertube.create({ ...base, retrieve_player: true })
  } catch (err) {
    // The player is only required for deciphering stream URLs; metadata still
    // works without it, so don't let a player download failure break the app.
    console.error('[yt] Innertube.create with player failed, retrying without player:', err)
    return await Innertube.create({ ...base, retrieve_player: false })
  }
}

function ensureListener(): void {
  if (listening) return
  listening = true
  try {
    onSettingsChanged((s, prev) => {
      if (
        s.region !== prev.region ||
        s.contentLanguage !== prev.contentLanguage ||
        s.proxyEnabled !== prev.proxyEnabled ||
        s.proxyUrl !== prev.proxyUrl
      ) {
        void resetInnertube()
      }
    })
  } catch (err) {
    console.error('[yt] could not subscribe to settings changes:', err)
  }
}

/** Returns the shared Innertube instance (created lazily). */
export function getInnertube(): Promise<Innertube> {
  ensureListener()
  if (!instance) {
    const gen = generation
    const p = createClient(getSettings())
    instance = p
    p.catch(() => {
      // Allow a retry on the next call when creation failed.
      if (generation === gen && instance === p) instance = null
    })
  }
  return instance
}

const resetListeners = new Set<() => void>()

/** Register a callback run whenever the Innertube session is reset. */
export function onInnertubeReset(cb: () => void): void {
  resetListeners.add(cb)
}

/** Drop the current session; the next request creates a fresh one. */
export async function resetInnertube(): Promise<void> {
  generation++
  instance = null
  for (const cb of resetListeners) {
    try {
      cb()
    } catch (err) {
      console.error('[yt] reset listener failed:', err)
    }
  }
}

/** Current contentLanguage (hl) used for parsing localized numbers. */
export function currentLang(): string {
  try {
    return normaliseLang(getSettings().contentLanguage)
  } catch {
    return 'en'
  }
}
