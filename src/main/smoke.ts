// ============================================================================
// TekilaTube — smoke test mode.
// TUBES_SMOKE_DIR=<dir>  enables it. After the main window loads, waits 4s, then
// for each route of TUBES_SMOKE_ROUTES (comma separated) sets location.hash,
// waits TUBES_SMOKE_WAIT ms (default 6000) and saves a PNG screenshot. Renderer
// console output + main-process errors go to <dir>/console.log. Then quits.
// ============================================================================

import { app, type BrowserWindow } from 'electron'
import { appendFileSync, mkdirSync, writeFileSync } from 'fs'
import { join } from 'path'

const DEFAULT_ROUTES = '/subscriptions,/trending,/search?q=lofi,/settings'
const LEVELS = ['verbose', 'info', 'warning', 'error']

export function isSmoke(): boolean {
  return !!process.env.TUBES_SMOKE_DIR
}

function smokeDir(): string {
  return process.env.TUBES_SMOKE_DIR as string
}

let logFile = ''

export function smokeLog(line: string): void {
  if (!logFile) return
  try {
    appendFileSync(logFile, `[${new Date().toISOString()}] ${line}\n`)
  } catch {
    /* ignore */
  }
}

/** Call early (before app ready) to capture main-process errors. */
export function initSmoke(): void {
  if (!isSmoke()) return
  const dir = smokeDir()
  mkdirSync(dir, { recursive: true })
  logFile = join(dir, 'console.log')
  writeFileSync(logFile, `TekilaTube smoke run ${new Date().toISOString()}\n`)
  process.on('uncaughtException', (err) => smokeLog(`[main:uncaughtException] ${err?.stack || err}`))
  process.on('unhandledRejection', (reason) =>
    smokeLog(`[main:unhandledRejection] ${reason instanceof Error ? reason.stack : String(reason)}`)
  )
  const origError = console.error.bind(console)
  console.error = (...args: unknown[]) => {
    smokeLog(`[main:error] ${args.map((a) => (a instanceof Error ? a.stack : typeof a === 'string' ? a : safeJson(a))).join(' ')}`)
    origError(...args)
  }
  const origWarn = console.warn.bind(console)
  console.warn = (...args: unknown[]) => {
    smokeLog(`[main:warn] ${args.map((a) => (a instanceof Error ? a.message : typeof a === 'string' ? a : safeJson(a))).join(' ')}`)
    origWarn(...args)
  }
}

function safeJson(v: unknown): string {
  try {
    return JSON.stringify(v)
  } catch {
    return String(v)
  }
}

function sanitizeRoute(route: string): string {
  return route.replace(/^\/+/, '').replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'root'
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** Attach to the main window right after creation. */
export function attachSmoke(win: BrowserWindow): void {
  if (!isSmoke()) return
  const contents = win.webContents
  contents.on('console-message', (details) => {
    const raw = details.level as unknown
    const level = typeof raw === 'number' ? (LEVELS[raw] ?? String(raw)) : String(raw)
    smokeLog(`[renderer:${level}] ${details.message} (${details.sourceId}:${details.lineNumber})`)
  })
  contents.on('render-process-gone', (_e, d) => smokeLog(`[renderer:gone] ${d.reason} (${d.exitCode})`))
  contents.on('did-fail-load', (_e, code, desc, url) => smokeLog(`[renderer:did-fail-load] ${code} ${desc} ${url}`))
  contents.on('preload-error', (_e, path, err) => smokeLog(`[renderer:preload-error] ${path}: ${err?.stack || err}`))

  let started = false
  contents.once('did-finish-load', () => {
    if (started) return
    started = true
    void run(win).catch((err) => {
      smokeLog(`[smoke] failed: ${err instanceof Error ? err.stack : String(err)}`)
      app.quit()
    })
  })
}

async function run(win: BrowserWindow): Promise<void> {
  const dir = smokeDir()
  const routes = (process.env.TUBES_SMOKE_ROUTES || DEFAULT_ROUTES)
    .split(',')
    .map((r) => r.trim())
    .filter(Boolean)
  const wait = Math.max(500, Number(process.env.TUBES_SMOKE_WAIT) || 6000)
  // optional: TUBES_SMOKE_EVAL='{"<route>": "<js run after navigating>"}'
  let evals: Record<string, string> = {}
  try {
    evals = JSON.parse(process.env.TUBES_SMOKE_EVAL || '{}') as Record<string, string>
  } catch {
    smokeLog('[smoke] TUBES_SMOKE_EVAL is not valid JSON')
  }
  smokeLog(`[smoke] routes=${routes.join(' | ')} wait=${wait}ms`)
  if (!win.isVisible()) win.show()
  await sleep(4000)

  for (let i = 0; i < routes.length; i++) {
    if (win.isDestroyed()) break
    const route = routes[i].startsWith('/') ? routes[i] : `/${routes[i]}`
    smokeLog(`[smoke] navigate ${route}`)
    try {
      await win.webContents.executeJavaScript(`location.hash = ${JSON.stringify('#' + route)}; void 0`, true)
    } catch (err) {
      smokeLog(`[smoke] navigate failed: ${err instanceof Error ? err.message : String(err)}`)
    }
    const code = evals[routes[i]] ?? evals[route]
    if (code) {
      await sleep(Math.min(wait, 3000))
      await win.webContents.executeJavaScript(`(async () => { ${code} })(); void 0`, true).catch((err: unknown) => smokeLog(`[smoke] eval failed: ${String(err)}`))
    }
    await sleep(wait)
    if (win.isDestroyed()) break
    try {
      const image = await win.webContents.capturePage()
      const file = join(dir, `${String(i + 1).padStart(2, '0')}-${sanitizeRoute(route)}.png`)
      writeFileSync(file, image.toPNG())
      smokeLog(`[smoke] saved ${file} (${image.getSize().width}x${image.getSize().height})`)
    } catch (err) {
      smokeLog(`[smoke] capture failed: ${err instanceof Error ? err.message : String(err)}`)
    }
  }
  smokeLog('[smoke] done')
  app.quit()
}
