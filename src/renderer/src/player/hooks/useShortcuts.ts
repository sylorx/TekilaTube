import { useEffect, useRef } from 'react'
import { DEFAULT_SHORTCUTS } from '@shared/settings'
import { useSetting } from '../../store/settings'
import { isTypingTarget, matchShortcut } from '../utils'

export type PlayerShortcut =
  | 'playPause'
  | 'playPauseAlt'
  | 'seekBack'
  | 'seekForward'
  | 'seekBackLong'
  | 'seekForwardLong'
  | 'volumeUp'
  | 'volumeDown'
  | 'mute'
  | 'fullscreen'
  | 'theater'
  | 'miniPlayer'
  | 'pip'
  | 'captions'
  | 'speedUp'
  | 'speedDown'
  | 'nextVideo'
  | 'prevVideo'
  | 'nextChapter'
  | 'prevChapter'
  | 'frameForward'
  | 'frameBack'
  | 'screenshot'
  | 'loop'
  | 'stats'
  | 'skipSegment'
  | 'abMarkA'
  | 'abMarkB'
  | 'abClear'

const ORDER: PlayerShortcut[] = [
  'skipSegment',
  'nextChapter',
  'prevChapter',
  'nextVideo',
  'prevVideo',
  'playPause',
  'playPauseAlt',
  'seekBack',
  'seekForward',
  'seekBackLong',
  'seekForwardLong',
  'volumeUp',
  'volumeDown',
  'mute',
  'fullscreen',
  'theater',
  'miniPlayer',
  'pip',
  'captions',
  'speedUp',
  'speedDown',
  'frameForward',
  'frameBack',
  'screenshot',
  'loop',
  'stats',
  'abMarkA',
  'abMarkB',
  'abClear'
]

/** Actions that make sense while the mini player floats over other pages (no page-scroll keys). */
const MINI_SAFE = new Set<PlayerShortcut>(['playPause', 'mute', 'nextVideo', 'prevVideo', 'miniPlayer', 'seekBackLong', 'seekForwardLong', 'pip'])

export type ShortcutHandlers = Partial<Record<PlayerShortcut, () => boolean | void>>

/**
 * Global player shortcuts from settings.shortcuts. Ignored while typing in inputs.
 * A handler may return `false` to let the key through (e.g. skipSegment when nothing to skip).
 */
export function usePlayerShortcuts(
  handlers: ShortcutHandlers,
  opts: { enabled: boolean; mini: boolean; onDigit?(digit: number): void }
): void {
  const shortcuts = useSetting('shortcuts')
  const ref = useRef({ handlers, opts, shortcuts })
  ref.current = { handlers, opts, shortcuts }

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const { handlers: hs, opts: o, shortcuts: sc } = ref.current
      if (!o.enabled || e.defaultPrevented || e.isComposing) return
      const target = (e.target as Element | null) ?? document.activeElement
      if (isTypingTarget(target) || isTypingTarget(document.activeElement)) return
      // Let focused buttons/links handle their own activation keys.
      const active = document.activeElement as HTMLElement | null
      if ((e.key === ' ' || e.key === 'Enter') && active && active !== document.body) {
        const tag = active.tagName
        if (tag === 'BUTTON' || tag === 'A' || active.getAttribute('role') === 'button' || active.getAttribute('role') === 'menuitem' || active.getAttribute('role') === 'slider') return
      }
      for (const action of ORDER) {
        if (o.mini && !MINI_SAFE.has(action)) continue
        if (o.mini && action === 'playPause' && e.key === ' ') continue
        const combo = sc[action] ?? DEFAULT_SHORTCUTS[action]
        if (!matchShortcut(e, combo)) continue
        const fn = hs[action]
        if (!fn) continue
        const res = fn()
        if (res === false) continue
        e.preventDefault()
        e.stopPropagation()
        return
      }
      if (!o.mini && o.onDigit && !e.ctrlKey && !e.altKey && !e.metaKey && /^[0-9]$/.test(e.key)) {
        e.preventDefault()
        o.onDigit(Number(e.key))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
