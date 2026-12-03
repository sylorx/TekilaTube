import { useLayoutEffect, useMemo, useRef } from 'react'
import { useSettings } from '../store/settings'
import { computeTheme, saveThemeCache } from '../styles/themes'
import { useFullscreen, useSystemDark } from './hooks'
import { useDynamicAccent } from '../store/dynamicAccent'

const CUSTOM_CSS_ID = 'tubes-custom-css'

function ensureMeta(name: string): HTMLMetaElement {
  let meta = document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`)
  if (!meta) {
    meta = document.createElement('meta')
    meta.name = name
    document.head.appendChild(meta)
  }
  return meta
}

/**
 * Renders nothing. Turns the appearance settings into CSS variables on :root,
 * body classes, <meta name="color-scheme"> and the user's custom CSS.
 */
export default function ThemeEngine(): null {
  const settings = useSettings()
  const systemDark = useSystemDark()
  const fullscreen = useFullscreen()
  const appliedVars = useRef<Set<string>>(new Set())
  const appliedClasses = useRef<string[]>([])

  const accentOverride = useDynamicAccent((d) => d.color)
  const theme = useMemo(() => computeTheme(settings, { systemDark, fullscreen, accentOverride }), [settings, systemDark, fullscreen, accentOverride])

  // ---- CSS variables + color scheme (uiScale is folded into the size tokens)
  useLayoutEffect(() => {
    const root = document.documentElement
    const next = new Set(Object.keys(theme.vars))
    for (const key of appliedVars.current) if (!next.has(key)) root.style.removeProperty(key)
    for (const [key, value] of Object.entries(theme.vars)) {
      if (root.style.getPropertyValue(key) !== value) root.style.setProperty(key, value)
    }
    appliedVars.current = next

    const scheme = theme.dark ? 'dark' : 'light'
    root.style.colorScheme = scheme
    ensureMeta('color-scheme').content = scheme
    ensureMeta('theme-color').content = theme.vars['--bg']

    if (!accentOverride) saveThemeCache({ vars: theme.vars, dark: theme.dark })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theme])

  // ---- body classes
  useLayoutEffect(() => {
    const body = document.body
    const prev = appliedClasses.current
    const next = theme.bodyClasses
    for (const c of prev) if (!next.includes(c)) body.classList.remove(c)
    for (const c of next) body.classList.add(c)
    appliedClasses.current = next
  }, [theme])

  // ---- document language
  useLayoutEffect(() => {
    document.documentElement.lang = settings.language
  }, [settings.language])

  // ---- custom CSS (always the last stylesheet so it wins)
  useLayoutEffect(() => {
    let el = document.getElementById(CUSTOM_CSS_ID) as HTMLStyleElement | null
    const css = settings.customCss?.trim() ?? ''
    if (!css) {
      el?.remove()
      return
    }
    if (!el) {
      el = document.createElement('style')
      el.id = CUSTOM_CSS_ID
    }
    if (el.textContent !== settings.customCss) el.textContent = settings.customCss
    const styleEl = el
    const keepLast = (): void => {
      if (document.head.lastElementChild !== styleEl) document.head.appendChild(styleEl)
    }
    keepLast()
    // lazily loaded pages inject their stylesheets later; keep user CSS on top
    const observer = new MutationObserver(keepLast)
    observer.observe(document.head, { childList: true })
    return () => observer.disconnect()
  }, [settings.customCss])

  return null
}
