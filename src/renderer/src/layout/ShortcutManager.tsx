import { useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { DEFAULT_SHORTCUTS } from '@shared/settings'
import { useSettings } from '../store/settings'
import { startRoute } from './startPage'

export const SEARCH_INPUT_ID = 'tubes-search-input'

interface ParsedCombo {
  key: string
  ctrl: boolean
  alt: boolean
  shift: boolean
  meta: boolean
}

/** Parse "Ctrl+Shift+K", "Alt+ArrowLeft", "/", "Ctrl++" into parts. */
export function parseCombo(combo: string): ParsedCombo | null {
  if (!combo) return null
  let rest = combo
  let key = ''
  if (rest === '+' || rest.endsWith('++')) {
    key = '+'
    rest = rest.slice(0, -1)
  }
  const parts = rest.split('+').filter((p) => p !== '')
  if (!key) key = parts.pop() ?? ''
  if (!key) return null
  const mods = parts.map((p) => p.toLowerCase())
  return {
    key,
    ctrl: mods.includes('ctrl') || mods.includes('control'),
    alt: mods.includes('alt') || mods.includes('option'),
    shift: mods.includes('shift'),
    meta: mods.includes('meta') || mods.includes('cmd') || mods.includes('command') || mods.includes('super')
  }
}

const normKey = (k: string): string => {
  if (k === 'Space' || k === 'Spacebar') return ' '
  if (k === 'Esc') return 'Escape'
  return k.toLowerCase()
}

export function matchesCombo(e: KeyboardEvent, combo: string): boolean {
  const p = parseCombo(combo)
  if (!p) return false
  if (e.ctrlKey !== p.ctrl || e.altKey !== p.alt || e.metaKey !== p.meta) return false
  const printable = p.key.length === 1
  const isLetter = printable && /[a-z]/i.test(p.key)
  // shift is implied by symbols like "?" or ">" — only enforce it for letters / named keys
  if ((!printable || isLetter) && e.shiftKey !== p.shift) return false
  if (normKey(e.key) === normKey(p.key)) return true
  // physical-key fallback for letters/digits under non-latin layouts
  if (isLetter && e.code === `Key${p.key.toUpperCase()}`) return true
  if (printable && /[0-9]/.test(p.key) && e.code === `Digit${p.key}`) return true
  return false
}

export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  const tag = target.tagName
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true
  if (tag === 'INPUT') {
    const type = (target as HTMLInputElement).type
    return !['checkbox', 'radio', 'range', 'button', 'submit', 'reset', 'color', 'file'].includes(type)
  }
  return false
}

export function focusSearch(): void {
  const el = document.getElementById(SEARCH_INPUT_ID) as HTMLInputElement | null
  if (el) {
    el.focus()
    el.select()
  }
}

/**
 * App-level shortcuts (player shortcuts are handled by the player itself).
 * Plain-key shortcuts are ignored while typing; Ctrl/Alt/Meta combos work everywhere.
 * Mouse back/forward buttons navigate history.
 */
export default function ShortcutManager(): null {
  const navigate = useNavigate()
  const settings = useSettings()
  const ref = useRef({ navigate, settings })
  ref.current = { navigate, settings }

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.defaultPrevented || e.isComposing || e.repeat) return
      const { navigate: nav, settings: s } = ref.current
      const shortcuts = { ...DEFAULT_SHORTCUTS, ...s.shortcuts }
      const typing = isTypingTarget(e.target)
      const hasModifier = e.ctrlKey || e.altKey || e.metaKey

      const actions: Array<[string, () => void]> = [
        ['focusSearch', focusSearch],
        ['goBack', () => nav(-1)],
        ['goForward', () => nav(1)],
        ['goHome', () => nav(startRoute(s))],
        ['openSettings', () => nav('/settings')]
      ]
      for (const [name, run] of actions) {
        const combo = shortcuts[name]
        if (!combo || !matchesCombo(e, combo)) continue
        if (typing && !hasModifier) return
        e.preventDefault()
        run()
        return
      }
    }

    const onMouseUp = (e: MouseEvent): void => {
      if (e.button === 3) {
        e.preventDefault()
        ref.current.navigate(-1)
      } else if (e.button === 4) {
        e.preventDefault()
        ref.current.navigate(1)
      }
    }
    const onMouseDown = (e: MouseEvent): void => {
      if (e.button === 3 || e.button === 4) e.preventDefault()
    }

    window.addEventListener('keydown', onKey)
    window.addEventListener('mouseup', onMouseUp)
    window.addEventListener('mousedown', onMouseDown)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('mouseup', onMouseUp)
      window.removeEventListener('mousedown', onMouseDown)
    }
  }, [])

  return null
}
