import type { CustomTheme, Density, FontFamily, Settings, ThemeMode } from '@shared/settings'

// ============================================================================
// Theme engine core: color math, theme presets and the pure function that
// turns Settings into the full set of CSS variables documented in
// docs/ARCHITECTURE.md. ThemeEngine.tsx applies the result to :root.
// ============================================================================

// ---------------------------------------------------------------------------
// Color utilities
// ---------------------------------------------------------------------------

export interface RGB {
  r: number
  g: number
  b: number
  a: number
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

export function parseColor(input: string | undefined | null, fallback: RGB = { r: 128, g: 128, b: 128, a: 1 }): RGB {
  if (!input) return fallback
  const s = input.trim().toLowerCase()
  const hex = /^#([0-9a-f]{3,8})$/.exec(s)
  if (hex) {
    let h = hex[1]
    if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join('')
    if (h.length !== 6 && h.length !== 8) return fallback
    const n = (i: number): number => parseInt(h.slice(i, i + 2), 16)
    return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) / 255 : 1 }
  }
  const rgb = /^rgba?\(([^)]+)\)$/.exec(s)
  if (rgb) {
    const parts = rgb[1].split(/[\s,/]+/).filter(Boolean)
    if (parts.length < 3) return fallback
    const ch = (p: string): number => (p.endsWith('%') ? (parseFloat(p) / 100) * 255 : parseFloat(p))
    const a = parts[3] !== undefined ? (parts[3].endsWith('%') ? parseFloat(parts[3]) / 100 : parseFloat(parts[3])) : 1
    const out = { r: ch(parts[0]), g: ch(parts[1]), b: ch(parts[2]), a }
    if ([out.r, out.g, out.b, out.a].some((x) => Number.isNaN(x))) return fallback
    return { r: clamp(out.r, 0, 255), g: clamp(out.g, 0, 255), b: clamp(out.b, 0, 255), a: clamp(out.a, 0, 1) }
  }
  return fallback
}

export function isValidColor(input: string | undefined | null): boolean {
  const sentinel: RGB = { r: -1, g: -1, b: -1, a: -1 }
  return parseColor(input, sentinel).r !== -1
}

export function toHex(c: RGB): string {
  const h = (v: number): string => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`
}

export function rgba(color: string | RGB, alpha: number): string {
  const c = typeof color === 'string' ? parseColor(color) : color
  return `rgba(${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)}, ${+clamp(alpha, 0, 1).toFixed(3)})`
}

/** Mix `a` toward `b` by `amount` (0 = a, 1 = b). Returns hex. */
export function mix(a: string, b: string, amount: number): string {
  const x = parseColor(a)
  const y = parseColor(b)
  const t = clamp(amount, 0, 1)
  return toHex({ r: x.r + (y.r - x.r) * t, g: x.g + (y.g - x.g) * t, b: x.b + (y.b - x.b) * t, a: 1 })
}

/** WCAG relative luminance (0..1). */
export function luminance(color: string | RGB): number {
  const c = typeof color === 'string' ? parseColor(color) : color
  const lin = (v: number): number => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
  }
  return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b)
}

export function contrastRatio(a: string, b: string): number {
  const la = luminance(a)
  const lb = luminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

const CONTRAST_LIGHT = '#ffffff'
const CONTRAST_DARK = '#0b0b0f'

/** Pick black-ish or white text for best WCAG contrast on `bg`. */
export function contrastText(bg: string): string {
  return contrastRatio(bg, CONTRAST_LIGHT) >= contrastRatio(bg, CONTRAST_DARK) ? CONTRAST_LIGHT : CONTRAST_DARK
}

// ---------------------------------------------------------------------------
// Presets
// ---------------------------------------------------------------------------

export interface Palette {
  dark: boolean
  bg: string
  surface: string
  surface2: string
  surfaceHover: string
  text: string
  textMuted: string
  textFaint: string
  border: string
  danger: string
  success: string
  warning: string
}

const STATUS_DARK = { danger: '#f05252', success: '#22c55e', warning: '#f59e0b' }
const STATUS_LIGHT = { danger: '#dc2626', success: '#16a34a', warning: '#d97706' }

export type PresetName = Exclude<ThemeMode, 'system' | 'custom'>

export const THEME_PRESETS: Record<PresetName, Palette> = {
  dark: {
    dark: true,
    bg: '#0f0f12',
    surface: '#17171c',
    surface2: '#212128',
    surfaceHover: '#2a2a32',
    text: '#f4f4f6',
    textMuted: '#a1a1aa',
    textFaint: '#71717a',
    border: '#2a2a31',
    ...STATUS_DARK
  },
  light: {
    dark: false,
    bg: '#f6f6f8',
    surface: '#ffffff',
    surface2: '#eeeef2',
    surfaceHover: '#e5e5ea',
    text: '#111114',
    textMuted: '#55555f',
    textFaint: '#8b8b95',
    border: '#e1e1e7',
    ...STATUS_LIGHT
  },
  black: {
    dark: true,
    bg: '#000000',
    surface: '#0b0b0c',
    surface2: '#161618',
    surfaceHover: '#1f1f22',
    text: '#f5f5f5',
    textMuted: '#a3a3a3',
    textFaint: '#6b6b6b',
    border: '#1f1f23',
    ...STATUS_DARK
  },
  dracula: {
    dark: true,
    bg: '#21222c',
    surface: '#282a36',
    surface2: '#343746',
    surfaceHover: '#3c3f52',
    text: '#f8f8f2',
    textMuted: '#b9bccf',
    textFaint: '#6f7cad',
    border: '#3a3d4e',
    danger: '#ff5555',
    success: '#50fa7b',
    warning: '#f1fa8c'
  },
  nord: {
    dark: true,
    bg: '#2e3440',
    surface: '#353c4a',
    surface2: '#3e4656',
    surfaceHover: '#4a5367',
    text: '#eceff4',
    textMuted: '#c3cad8',
    textFaint: '#8e99ae',
    border: '#46506a',
    danger: '#bf616a',
    success: '#a3be8c',
    warning: '#ebcb8b'
  },
  solarized: {
    dark: true,
    bg: '#002b36',
    surface: '#073642',
    surface2: '#0b414f',
    surfaceHover: '#114c5b',
    text: '#e6dfca',
    textMuted: '#93a1a1',
    textFaint: '#6c8189',
    border: '#0f4855',
    danger: '#dc322f',
    success: '#859900',
    warning: '#b58900'
  },
  catppuccin: {
    dark: true,
    bg: '#1e1e2e',
    surface: '#26263a',
    surface2: '#313244',
    surfaceHover: '#3d3f54',
    text: '#cdd6f4',
    textMuted: '#a6adc8',
    textFaint: '#7f849c',
    border: '#373a50',
    danger: '#f38ba8',
    success: '#a6e3a1',
    warning: '#f9e2af'
  }
}

export function paletteFromCustom(ct: CustomTheme): Palette {
  const bg = isValidColor(ct.background) ? ct.background : THEME_PRESETS.dark.bg
  const dark = luminance(bg) < 0.4
  const base = dark ? THEME_PRESETS.dark : THEME_PRESETS.light
  const surface = isValidColor(ct.surface) ? ct.surface : base.surface
  const surface2 = isValidColor(ct.surfaceAlt) ? ct.surfaceAlt : base.surface2
  const text = isValidColor(ct.text) ? ct.text : base.text
  const textMuted = isValidColor(ct.textMuted) ? ct.textMuted : base.textMuted
  const border = isValidColor(ct.border) ? ct.border : base.border
  return {
    dark,
    bg: toHex(parseColor(bg)),
    surface: toHex(parseColor(surface)),
    surface2: toHex(parseColor(surface2)),
    surfaceHover: mix(surface2, text, 0.07),
    text: toHex(parseColor(text)),
    textMuted: toHex(parseColor(textMuted)),
    textFaint: mix(textMuted, bg, 0.35),
    border: toHex(parseColor(border)),
    ...(dark ? STATUS_DARK : STATUS_LIGHT)
  }
}

export function resolvePalette(mode: ThemeMode, custom: CustomTheme, systemDark: boolean): Palette {
  if (mode === 'custom') return paletteFromCustom(custom)
  if (mode === 'system') return systemDark ? THEME_PRESETS.dark : THEME_PRESETS.light
  return THEME_PRESETS[mode] ?? THEME_PRESETS.dark
}

// ---------------------------------------------------------------------------
// Fonts (system-installed only; CSP blocks remote fonts)
// ---------------------------------------------------------------------------

const EMOJI = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji"'
const SYSTEM_SANS = `system-ui, -apple-system, "Segoe UI Variable Text", "Segoe UI", "Noto Sans", Ubuntu, Cantarell, "Helvetica Neue", Arial, sans-serif, ${EMOJI}`
export const MONO_STACK = '"JetBrains Mono", "Cascadia Code", "Cascadia Mono", "Fira Code", "SF Mono", Menlo, Consolas, "Liberation Mono", monospace'

export const FONT_STACKS: Record<FontFamily, string> = {
  system: SYSTEM_SANS,
  inter: `"Inter", "Inter Variable", "InterVariable", "Inter Display", ${SYSTEM_SANS}`,
  roboto: `"Roboto", "Roboto Flex", "Google Sans", "Segoe UI", "Helvetica Neue", Arial, sans-serif, ${EMOJI}`,
  nunito: `"Nunito", "Nunito Sans", "Quicksand", "Varela Round", "Segoe UI", ${SYSTEM_SANS}`,
  mono: `${MONO_STACK}, ${EMOJI}`,
  serif: `"Iowan Old Style", "Charter", "Source Serif Pro", "Georgia", "Cambria", "Times New Roman", serif, ${EMOJI}`
}

// ---------------------------------------------------------------------------
// Density
// ---------------------------------------------------------------------------

const DENSITY: Record<Density, { factor: number; gap: number; pad: number; topbar: number; sidebar: number }> = {
  compact: { factor: 0.8, gap: 12, pad: 12, topbar: 52, sidebar: 224 },
  comfortable: { factor: 1, gap: 16, pad: 16, topbar: 60, sidebar: 240 },
  spacious: { factor: 1.25, gap: 24, pad: 22, topbar: 66, sidebar: 256 }
}

// ---------------------------------------------------------------------------
// Settings -> CSS variables
// ---------------------------------------------------------------------------

export interface ThemeComputation {
  vars: Record<string, string>
  dark: boolean
  bodyClasses: string[]
}

const px = (n: number): string => `${Math.round(n * 100) / 100}px`
const half = (n: number): number => Math.round(n * 2) / 2

export interface ThemeEnvironment {
  systemDark: boolean
  fullscreen: boolean
  /** runtime accent (video-sampled), wins over the setting */
  accentOverride?: string | null
}

export function computeTheme(s: Settings, env: ThemeEnvironment): ThemeComputation {
  const p = resolvePalette(s.theme, s.customTheme, env.systemDark)
  const dark = p.dark
  const accent = env.accentOverride && isValidColor(env.accentOverride) ? toHex(parseColor(env.accentOverride)) : isValidColor(s.accentColor) ? toHex(parseColor(s.accentColor)) : '#ff4e45'
  const secondary = isValidColor(s.secondaryColor) ? toHex(parseColor(s.secondaryColor)) : '#6366f1'
  const playerAccent = s.playerAccentColor && isValidColor(s.playerAccentColor) ? toHex(parseColor(s.playerAccentColor)) : accent

  const density = DENSITY[s.density] ?? DENSITY.comfortable
  // uiScale is applied by scaling every size token instead of CSS `zoom`:
  // `zoom` on :root skews clientX/getBoundingClientRect math (context menus,
  // tooltips, the draggable mini player) in Chromium's standardized zoom.
  const scale = clamp(Number(s.uiScale) || 1, 0.6, 2)
  const base = clamp(Number(s.baseFontSize) || 14, 10, 24) * scale
  const r = clamp(Number(s.cornerRadius) || 0, 0, 32)

  const vars: Record<string, string> = {}

  // ---- colors
  vars['--bg'] = p.bg
  vars['--surface'] = p.surface
  vars['--surface-2'] = p.surface2
  vars['--surface-hover'] = p.surfaceHover
  vars['--overlay'] = dark ? 'rgba(0, 0, 0, 0.62)' : 'rgba(17, 17, 24, 0.42)'
  vars['--text'] = p.text
  vars['--text-muted'] = p.textMuted
  vars['--text-faint'] = p.textFaint
  vars['--border'] = p.border
  vars['--accent'] = accent
  vars['--accent-hover'] = dark ? mix(accent, '#ffffff', 0.14) : mix(accent, '#000000', 0.12)
  vars['--accent-contrast'] = contrastText(accent)
  vars['--accent-soft'] = rgba(accent, dark ? 0.16 : 0.12)
  vars['--secondary'] = secondary
  vars['--secondary-soft'] = rgba(secondary, dark ? 0.16 : 0.12)
  vars['--danger'] = p.danger
  vars['--success'] = p.success
  vars['--warning'] = p.warning
  vars['--player-accent'] = playerAccent

  // ---- shape
  vars['--radius'] = px(r)
  vars['--radius-sm'] = px(Math.round(r * 0.6))
  vars['--radius-lg'] = px(Math.round(r * 1.5))
  vars['--radius-pill'] = r === 0 ? '0px' : '999px'
  vars['--radius-thumb'] = s.roundedThumbnails ? px(r) : '0px'

  // ---- spacing
  vars['--ui-scale'] = String(scale)
  vars['--gap'] = px(Math.round(density.gap * scale))
  vars['--pad'] = px(Math.round(density.pad * scale))
  ;[4, 8, 12, 16, 24, 32].forEach((v, i) => {
    vars[`--space-${i + 1}`] = px(Math.round(v * density.factor * scale))
  })

  // ---- typography
  vars['--font'] = FONT_STACKS[s.fontFamily] ?? FONT_STACKS.system
  vars['--font-mono'] = MONO_STACK
  vars['--fs-xs'] = px(half(base * 0.786))
  vars['--fs-sm'] = px(half(base * 0.893))
  vars['--fs-md'] = px(base)
  vars['--fs-lg'] = px(half(base * 1.143))
  vars['--fs-xl'] = px(half(base * 1.43))
  vars['--fs-xxl'] = px(half(base * 1.86))

  // ---- layout
  vars['--card-min'] = px(Math.round(clamp(Number(s.cardMinWidth) || 280, 120, 640) * scale))
  vars['--grid-cols'] = s.gridColumns > 0 ? String(Math.round(s.gridColumns)) : 'auto-fill'
  vars['--sidebar-width'] = px(Math.round(density.sidebar * scale))
  vars['--sidebar-collapsed-width'] = px(Math.round(72 * scale))
  vars['--topbar-height'] = px(Math.round(density.topbar * scale))
  vars['--titlebar-height'] = s.titleBarStyle === 'custom' && !env.fullscreen ? px(Math.round(36 * Math.min(scale, 1.25))) : '0px'
  vars['--content-max'] = '2200px'

  // ---- effects
  const shadowColor = dark ? '0, 0, 0' : '17, 17, 30'
  const sa = dark ? [0.35, 0.38, 0.55] : [0.06, 0.1, 0.18]
  vars['--shadow-sm'] = `0 1px 2px rgba(${shadowColor}, ${sa[0]}), 0 1px 1px rgba(${shadowColor}, ${sa[0] / 2})`
  vars['--shadow'] = `0 4px 14px -2px rgba(${shadowColor}, ${sa[1]}), 0 2px 4px rgba(${shadowColor}, ${sa[1] / 2})`
  vars['--shadow-lg'] = `0 24px 56px -12px rgba(${shadowColor}, ${sa[2]}), 0 8px 20px -6px rgba(${shadowColor}, ${sa[2] / 2})`
  vars['--blur'] = s.blurEffects ? '14px' : '0px'
  vars['--glass'] = s.blurEffects ? rgba(p.surface, dark ? 0.62 : 0.72) : p.surface
  vars['--transition'] = s.animations ? '170ms cubic-bezier(0.2, 0.8, 0.2, 1)' : '0ms'

  switch (s.cardStyle) {
    case 'elevated':
      vars['--card-bg'] = p.surface
      vars['--card-border'] = 'transparent'
      vars['--card-shadow'] = vars['--shadow']
      break
    case 'outlined':
      vars['--card-bg'] = 'transparent'
      vars['--card-border'] = p.border
      vars['--card-shadow'] = 'none'
      break
    case 'glass':
      vars['--card-bg'] = vars['--glass']
      vars['--card-border'] = rgba(p.text, dark ? 0.08 : 0.1)
      vars['--card-shadow'] = vars['--shadow-sm']
      break
    case 'flat':
    default:
      vars['--card-bg'] = 'transparent'
      vars['--card-border'] = 'transparent'
      vars['--card-shadow'] = 'none'
  }

  const bodyClasses = [
    `density-${s.density}`,
    `layout-${s.layoutMode}`,
    `theme-${s.theme}`,
    dark ? 'theme-is-dark' : 'theme-is-light',
    `card-${s.cardStyle}`,
    `sidebar-${s.sidebarMode}`,
    s.titleBarStyle === 'custom' ? 'titlebar-custom' : 'titlebar-native'
  ]
  if (!s.animations) bodyClasses.push('no-animations')
  if (!s.blurEffects) bodyClasses.push('no-blur')

  return { vars, dark, bodyClasses }
}

// ---------------------------------------------------------------------------
// Boot cache: lets main.tsx paint the splash in the user's theme before
// settings arrive over IPC (avoids a dark flash for light-theme users).
// ---------------------------------------------------------------------------

const CACHE_KEY = 'tubes:theme-cache'

interface ThemeCache {
  vars: Record<string, string>
  dark: boolean
}

export function saveThemeCache(c: ThemeCache): void {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(c))
  } catch {
    /* storage unavailable — not critical */
  }
}

export function applyCachedTheme(): void {
  try {
    const raw = localStorage.getItem(CACHE_KEY)
    if (!raw) return
    const c = JSON.parse(raw) as ThemeCache
    const root = document.documentElement
    for (const [k, v] of Object.entries(c.vars ?? {})) root.style.setProperty(k, v)
    root.style.colorScheme = c.dark ? 'dark' : 'light'
  } catch {
    /* ignore corrupt cache */
  }
}
