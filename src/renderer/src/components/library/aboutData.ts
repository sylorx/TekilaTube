import type { Settings } from '@shared/settings'

// ============================================================================
// Static data for the About page: credits/licenses and shortcut groups.
// Labels are translated through `library.about.*` keys.
// ============================================================================

export interface Credit {
  /** product name (not translated) */
  name: string
  /** i18n key describing what TekilaTube uses it for */
  roleKey: string
  license: string
  url: string
}

export const CREDITS: Credit[] = [
  { name: 'YouTube.js (youtubei.js)', roleKey: 'library.about.credit.youtubei', license: 'MIT', url: 'https://github.com/LuanRT/YouTube.js' },
  { name: 'Shaka Player', roleKey: 'library.about.credit.shaka', license: 'Apache-2.0', url: 'https://github.com/shaka-project/shaka-player' },
  { name: 'Ghostery Adblocker', roleKey: 'library.about.credit.ghostery', license: 'MPL-2.0', url: 'https://github.com/ghostery/adblocker' },
  { name: 'uBlock Origin filter lists (uAssets)', roleKey: 'library.about.credit.ubo', license: 'GPL-3.0', url: 'https://github.com/uBlockOrigin/uAssets' },
  { name: 'EasyList / EasyPrivacy', roleKey: 'library.about.credit.easylist', license: 'GPL-3.0 / CC BY-SA 3.0', url: 'https://easylist.to' },
  { name: 'SponsorBlock', roleKey: 'library.about.credit.sponsorblock', license: 'CC BY-NC-SA 4.0', url: 'https://sponsor.ajay.app' },
  { name: 'DeArrow', roleKey: 'library.about.credit.dearrow', license: 'CC BY-NC-SA 4.0', url: 'https://dearrow.ajay.app' },
  { name: 'Return YouTube Dislike', roleKey: 'library.about.credit.ryd', license: 'GPL-3.0', url: 'https://returnyoutubedislike.com' },
  { name: 'Invidious', roleKey: 'library.about.credit.invidious', license: 'AGPL-3.0', url: 'https://invidious.io' },
  { name: 'FFmpeg (ffmpeg-static)', roleKey: 'library.about.credit.ffmpeg', license: 'GPL-3.0', url: 'https://github.com/eugeneware/ffmpeg-static' },
  { name: 'mux.js', roleKey: 'library.about.credit.muxjs', license: 'Apache-2.0', url: 'https://github.com/videojs/mux.js' },
  { name: 'Electron', roleKey: 'library.about.credit.electron', license: 'MIT', url: 'https://www.electronjs.org' },
  { name: 'React', roleKey: 'library.about.credit.react', license: 'MIT', url: 'https://react.dev' },
  { name: 'Zustand', roleKey: 'library.about.credit.zustand', license: 'MIT', url: 'https://github.com/pmndrs/zustand' },
  { name: 'Lucide', roleKey: 'library.about.credit.lucide', license: 'ISC', url: 'https://lucide.dev' },
  { name: 'FreeTube', roleKey: 'library.about.credit.freetube', license: 'AGPL-3.0', url: 'https://freetubeapp.io' }
]

export interface ShortcutGroup {
  id: 'playback' | 'navigation'
  actions: string[]
}

export const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    id: 'playback',
    actions: [
      'playPause',
      'playPauseAlt',
      'seekBack',
      'seekForward',
      'seekBackLong',
      'seekForwardLong',
      'frameBack',
      'frameForward',
      'volumeUp',
      'volumeDown',
      'mute',
      'speedDown',
      'speedUp',
      'captions',
      'loop',
      'fullscreen',
      'theater',
      'miniPlayer',
      'pip',
      'prevVideo',
      'nextVideo',
      'prevChapter',
      'nextChapter',
      'skipSegment',
      'screenshot',
      'stats'
    ]
  },
  { id: 'navigation', actions: ['focusSearch', 'goHome', 'goBack', 'goForward', 'openSettings'] }
]

/** Every bound shortcut grouped; unknown (future) actions land in the last group. */
export function groupShortcuts(shortcuts: Settings['shortcuts']): Array<{ id: ShortcutGroup['id']; items: Array<{ action: string; combo: string }> }> {
  const known = new Set(SHORTCUT_GROUPS.flatMap((g) => g.actions))
  const groups = SHORTCUT_GROUPS.map((g) => ({
    id: g.id,
    items: g.actions.filter((a) => shortcuts[a]).map((a) => ({ action: a, combo: shortcuts[a] }))
  }))
  const extra = Object.keys(shortcuts)
    .filter((a) => !known.has(a) && shortcuts[a])
    .map((a) => ({ action: a, combo: shortcuts[a] }))
  if (extra.length) groups[groups.length - 1].items.push(...extra)
  return groups.filter((g) => g.items.length > 0)
}

const KEY_SYMBOLS: Record<string, string> = {
  ArrowLeft: '←',
  ArrowRight: '→',
  ArrowUp: '↑',
  ArrowDown: '↓',
  Escape: 'Esc',
  Esc: 'Esc',
  PageUp: 'PgUp',
  PageDown: 'PgDn',
  Delete: 'Del',
  Backspace: '⌫',
  Home: 'Home',
  End: 'End',
  Enter: 'Enter',
  Tab: 'Tab'
}

/** Splits "Ctrl+Shift+K" into display keys. `space` is the translated name of the space bar. */
export function comboKeys(combo: string, space: string): string[] {
  if (!combo) return []
  let rest = combo
  let key = ''
  if (rest === '+' || rest.endsWith('++')) {
    key = '+'
    rest = rest.slice(0, -1)
  }
  const parts = rest.split('+').filter((p) => p !== '')
  if (!key) key = parts.pop() ?? ''
  const mods = parts.map((m) => {
    const l = m.toLowerCase()
    if (l === 'ctrl' || l === 'control') return 'Ctrl'
    if (l === 'alt' || l === 'option') return 'Alt'
    if (l === 'shift') return 'Shift'
    if (l === 'meta' || l === 'cmd' || l === 'command' || l === 'super') return navigator.platform.toLowerCase().includes('mac') ? '⌘' : 'Win'
    return m
  })
  let label = key
  if (key === ' ' || key === 'Space' || key === 'Spacebar') label = space
  else if (KEY_SYMBOLS[key]) label = KEY_SYMBOLS[key]
  else if (key.length === 1) label = key.toLocaleUpperCase()
  return [...mods, label]
}
