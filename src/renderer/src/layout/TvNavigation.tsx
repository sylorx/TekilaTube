import { useEffect, type ReactNode } from 'react'
import { Tv } from 'lucide-react'
import { api } from '../lib/api'
import { getSettings, updateSettings, useSettings } from '../store/settings'
import { toast } from '../store/ui'
import { useTabs } from '../store/tabs'
import { playerBridge } from '../player/store'
import { useT } from '../i18n'
import { registerPaletteActions } from '../components/palette/extraActions'
import { openCommandPalette } from '../components/palette/CommandPalette'
import { focusSearch } from './ShortcutManager'

// ============================================================================
// TV mode + gamepad: spatial (arrow-key) navigation between focusable elements,
// bigger zoom, and a standard-mapping gamepad driver.
// ============================================================================

type Dir = 'up' | 'down' | 'left' | 'right'

const FOCUSABLE = 'a[href]:not([tabindex="-1"]), button:not([disabled]):not([tabindex="-1"]), [role="tab"], [tabindex="0"], input:not([type="hidden"]):not([disabled]), select, textarea'
const TV_ZOOM = 1.35

function visible(el: HTMLElement): boolean {
  const r = el.getBoundingClientRect()
  if (r.width < 4 || r.height < 4) return false
  const st = getComputedStyle(el)
  return st.visibility !== 'hidden' && st.display !== 'none' && !el.closest('[aria-hidden="true"]')
}

function scope(): ParentNode {
  // keep focus inside an open dialog
  const dialogs = document.querySelectorAll<HTMLElement>('[role="dialog"]')
  return dialogs.length ? dialogs[dialogs.length - 1] : document
}

export function moveFocus(dir: Dir): boolean {
  const cur = document.activeElement as HTMLElement | null
  const all = Array.from(scope().querySelectorAll<HTMLElement>(FOCUSABLE)).filter(visible)
  if (all.length === 0) return false
  if (!cur || cur === document.body || !all.includes(cur)) {
    const main = document.getElementById('main-scroll')
    const first = all.find((el) => main?.contains(el)) ?? all[0]
    first.focus({ preventScroll: false })
    return true
  }
  const a = cur.getBoundingClientRect()
  const ax = a.left + a.width / 2
  const ay = a.top + a.height / 2
  let best: HTMLElement | null = null
  let bestScore = Infinity
  for (const el of all) {
    if (el === cur || el.contains(cur) || cur.contains(el)) continue
    const b = el.getBoundingClientRect()
    const bx = b.left + b.width / 2
    const by = b.top + b.height / 2
    let primary: number
    let ortho: number
    switch (dir) {
      case 'right':
        primary = b.left - a.right
        ortho = Math.abs(by - ay)
        if (bx <= ax + 1) continue
        break
      case 'left':
        primary = a.left - b.right
        ortho = Math.abs(by - ay)
        if (bx >= ax - 1) continue
        break
      case 'down':
        primary = b.top - a.bottom
        ortho = Math.abs(bx - ax)
        if (by <= ay + 1) continue
        break
      default:
        primary = a.top - b.bottom
        ortho = Math.abs(bx - ax)
        if (by >= ay - 1) continue
    }
    const score = Math.max(0, primary) + ortho * 2.2
    if (score < bestScore) {
      bestScore = score
      best = el
    }
  }
  if (!best) return false
  best.focus({ preventScroll: true })
  best.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: getSettings().animations ? 'smooth' : 'auto' })
  return true
}

function typing(el: Element | null): boolean {
  if (!el) return false
  const tag = el.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (el as HTMLElement).isContentEditable
}

function key(name: string): void {
  const target = (document.activeElement as HTMLElement | null) ?? document.body
  target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }))
}

function togglePlay(): void {
  const v = playerBridge.video
  if (!v) return
  if (v.paused) void v.play().catch(() => undefined)
  else v.pause()
}

function seekBy(sec: number): void {
  const v = playerBridge.video
  if (v && Number.isFinite(v.duration)) v.currentTime = Math.max(0, Math.min(v.duration - 0.5, v.currentTime + sec))
}

export function toggleTvMode(on = !getSettings().tvMode): void {
  void updateSettings({ tvMode: on })
}

export default function TvNavigation(): ReactNode {
  const s = useSettings()
  const t = useT()

  // zoom + body class
  useEffect(() => {
    void api.app.setZoomFactor(s.tvMode ? TV_ZOOM : 1).catch(() => undefined)
    document.body.classList.toggle('tv-mode', s.tvMode)
  }, [s.tvMode])

  // arrow keys (TV mode only)
  useEffect(() => {
    if (!s.tvMode) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.ctrlKey || e.altKey || e.metaKey || !e.isTrusted) return
      const dir = ({ ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' } as const)[e.key as 'ArrowUp']
      if (!dir) return
      const active = document.activeElement
      if (typing(active) || active?.closest('[data-player-root], [role="slider"], [role="listbox"], [role="menu"]')) return
      if ((!active || active === document.body) && playerBridge.video && location.hash.startsWith('#/watch')) return
      if (moveFocus(dir)) {
        e.preventDefault()
        e.stopPropagation()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [s.tvMode])

  // gamepad
  useEffect(() => {
    if (!s.gamepadEnabled) return
    let raf = 0
    let announced = false
    const prev: boolean[] = []
    const held: Record<string, number> = {}
    const REPEAT_DELAY = 380
    const REPEAT_RATE = 110

    const repeat = (id: string, pressed: boolean, fn: () => void, now: number): void => {
      if (!pressed) {
        delete held[id]
        return
      }
      if (held[id] === undefined) {
        held[id] = now + REPEAT_DELAY
        fn()
      } else if (now >= held[id]) {
        held[id] = now + REPEAT_RATE
        fn()
      }
    }

    const loop = (now: number): void => {
      raf = requestAnimationFrame(loop)
      const pad = Array.from(navigator.getGamepads?.() ?? []).find((g) => g && g.connected)
      if (!pad) return
      if (!announced) {
        announced = true
        toast(t('x.tv.padConnected', { name: pad.id.replace(/\s*\(.*$/, '') }))
      }
      const b = (i: number): boolean => !!pad.buttons[i]?.pressed
      const edge = (i: number): boolean => {
        const p = b(i)
        const was = prev[i]
        prev[i] = p
        return p && !was
      }
      const ax = pad.axes[0] ?? 0
      const ay = pad.axes[1] ?? 0
      repeat('up', b(12) || ay < -0.55, () => moveFocus('up'), now)
      repeat('down', b(13) || ay > 0.55, () => moveFocus('down'), now)
      repeat('left', b(14) || ax < -0.55, () => moveFocus('left'), now)
      repeat('right', b(15) || ax > 0.55, () => moveFocus('right'), now)
      repeat('lt', b(6), () => seekBy(-10), now)
      repeat('rt', b(7), () => seekBy(10), now)

      if (edge(0)) {
        const el = document.activeElement as HTMLElement | null
        if (el && el !== document.body) el.click()
        else moveFocus('down')
      }
      if (edge(1)) {
        if (document.querySelector('[role="dialog"]')) key('Escape')
        else history.back()
      }
      if (edge(2)) togglePlay()
      if (edge(3)) focusSearch()
      if (edge(4)) useTabs.getState().cycle(-1)
      if (edge(5)) useTabs.getState().cycle(1)
      if (edge(8)) toggleTvMode()
      if (edge(9)) openCommandPalette()
    }

    const start = (): void => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(loop)
    }
    window.addEventListener('gamepadconnected', start)
    if (Array.from(navigator.getGamepads?.() ?? []).some(Boolean)) start()
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('gamepadconnected', start)
    }
  }, [s.gamepadEnabled, t])

  return null
}

registerPaletteActions((t, group) => [
  {
    id: 'a-tv',
    group,
    label: getSettings().tvMode ? t('x.tv.off') : t('x.tv.on'),
    icon: Tv,
    keywords: 'tv televizyon mode modu gamepad kumanda büyük',
    run: () => toggleTvMode()
  }
])
