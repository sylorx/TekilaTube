import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import {
  ArrowRight,
  BarChart3,
  Clock,
  Command,
  CornerDownLeft,
  Download,
  Flame,
  Heart,
  History,
  Info,
  Library,
  ListVideo,
  Moon,
  Rss,
  Search,
  Settings,
  Sparkles,
  Sun,
  UserRound,
  Users,
  WandSparkles,
  type LucideIcon
} from 'lucide-react'
import { useT } from '../../i18n'
import { normalizeForMatch } from '../../lib/filters'
import { FAVORITES_ID, useLibrary, WATCH_LATER_ID } from '../../store/library'
import { updateSettings, useSettings } from '../../store/settings'
import { toast } from '../../store/ui'
import { SECTIONS } from '../settings/registry'
import { isYoutubeUrl, resolveToRoute } from '../../layout/youtubeLinks'
import { paletteExtraActions } from './extraActions'
import styles from './CommandPalette.module.css'

export interface PaletteItem {
  id: string
  group: string
  label: string
  hint?: string
  icon?: LucideIcon
  image?: string
  keywords?: string
  run(): void | Promise<void>
}

/** open/close from anywhere (e.g. a TopBar button) */
export function openCommandPalette(): void {
  window.dispatchEvent(new CustomEvent('tubes:palette'))
}

function score(label: string, extra: string, needle: string): number {
  if (!needle) return 1
  const i = label.indexOf(needle)
  if (i === 0) return 100
  if (i > 0) return (/[\s:·-]/.test(label[i - 1]) ? 80 : 60) - Math.min(30, i)
  // whole-word prefix in hint / keywords
  if (extra.split(/\s+/).some((w) => w.startsWith(needle))) return 30
  // loose subsequence on the label only, for longer queries
  if (needle.length < 4) return 0
  let pos = 0
  for (const ch of needle) {
    pos = label.indexOf(ch, pos)
    if (pos < 0) return 0
    pos++
  }
  return 10
}

export default function CommandPalette(): ReactNode {
  const t = useT()
  const navigate = useNavigate()
  const s = useSettings()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const openRef = useRef(false)
  openRef.current = open

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        e.stopPropagation()
        setOpen((o) => !o)
      } else if (e.key === 'Escape' && openRef.current) {
        e.preventDefault()
        e.stopPropagation()
        setOpen(false)
      }
    }
    const onOpen = (): void => setOpen(true)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('tubes:palette', onOpen)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('tubes:palette', onOpen)
    }
  }, [])

  useEffect(() => {
    if (open) {
      setQuery('')
      setIndex(0)
      setTimeout(() => inputRef.current?.focus(), 0)
    }
  }, [open])

  const go = (route: string) => () => navigate(route)

  const baseItems = useMemo((): PaletteItem[] => {
    if (!open) return []
    const lib = useLibrary.getState()
    const g = { nav: t('x.cmd.groupPages'), set: t('x.cmd.groupSettings'), act: t('x.cmd.groupActions'), ch: t('x.cmd.groupChannels'), pl: t('x.cmd.groupPlaylists'), hist: t('x.cmd.groupHistory') }
    const items: PaletteItem[] = [
      { id: 'n-subs', group: g.nav, label: t('nav.subscriptions'), icon: Rss, run: go('/subscriptions') },
      { id: 'n-trend', group: g.nav, label: t('nav.trending'), icon: Flame, run: go('/trending') },
      { id: 'n-foryou', group: g.nav, label: t('x.foryou.title'), icon: WandSparkles, run: go('/foryou') },
      { id: 'n-pop', group: g.nav, label: t('nav.popular'), icon: Sparkles, run: go('/popular') },
      { id: 'n-ch', group: g.nav, label: t('nav.channels'), icon: Users, run: go('/channels') },
      { id: 'n-hist', group: g.nav, label: t('nav.history'), icon: History, run: go('/history') },
      { id: 'n-stats', group: g.nav, label: t('x.stats.title'), icon: BarChart3, run: go('/stats') },
      { id: 'n-lib', group: g.nav, label: t('nav.playlists'), icon: Library, run: go('/library') },
      { id: 'n-fav', group: g.nav, label: t('nav.favorites'), icon: Heart, run: go(`/library/${FAVORITES_ID}`) },
      { id: 'n-wl', group: g.nav, label: t('nav.watchLater'), icon: Clock, run: go(`/library/${WATCH_LATER_ID}`) },
      { id: 'n-dl', group: g.nav, label: t('nav.downloads'), icon: Download, run: go('/downloads') },
      { id: 'n-prof', group: g.nav, label: t('nav.profiles'), icon: UserRound, run: go('/profiles') },
      { id: 'n-set', group: g.nav, label: t('nav.settings'), icon: Settings, run: go('/settings') },
      { id: 'n-about', group: g.nav, label: t('nav.about'), icon: Info, run: go('/about') }
    ]
    for (const sec of SECTIONS)
      items.push({ id: `s-${sec.id}`, group: g.set, label: `${t('nav.settings')}: ${t(`settings.section.${sec.id}`)}`, icon: sec.icon as LucideIcon, keywords: sec.keywords, run: go(`/settings/${sec.id}`) })

    const dark = s.theme !== 'light'
    items.push({
      id: 'a-theme',
      group: g.act,
      label: dark ? t('x.cmd.lightTheme') : t('x.cmd.darkTheme'),
      icon: dark ? Sun : Moon,
      keywords: 'tema theme dark light koyu açık',
      run: () => void updateSettings({ theme: dark ? 'light' : 'dark' })
    })
    for (const p of lib.data.profiles)
      if (p.id !== lib.data.activeProfileId)
        items.push({
          id: `a-prof-${p.id}`,
          group: g.act,
          label: t('x.cmd.switchProfile', { name: p.name }),
          icon: UserRound,
          run: () => {
            lib.setActiveProfile(p.id)
            toast(t('nav.profileSwitched', { name: p.name }))
          }
        })
    items.push(...paletteExtraActions(t, g.act, navigate))

    for (const sub of lib.activeProfile().subscriptions)
      items.push({ id: `c-${sub.id}`, group: g.ch, label: sub.name, image: sub.avatar, run: go(`/channel/${encodeURIComponent(sub.id)}`) })
    for (const p of lib.data.playlists)
      items.push({ id: `p-${p.id}`, group: g.pl, label: p.protected ? (p.id === FAVORITES_ID ? t('nav.favorites') : t('nav.watchLater')) : p.title, icon: ListVideo, hint: t('nav.videoCount', { count: p.videos.length }), run: go(`/library/${p.id}`) })
    for (const p of lib.data.followedPlaylists ?? [])
      items.push({ id: `fp-${p.id}`, group: g.pl, label: p.title, icon: ListVideo, hint: p.channelName, run: go(`/playlist/${encodeURIComponent(p.id)}`) })
    for (const h of lib.data.history.slice(0, 30))
      items.push({ id: `h-${h.videoId}`, group: g.hist, label: h.title, hint: h.channelName, image: h.thumbnail, run: go(`/watch/${encodeURIComponent(h.videoId)}`) })
    return items
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, t, s.theme])

  const results = useMemo((): PaletteItem[] => {
    const q = query.trim()
    const needle = normalizeForMatch(q)
    const scored = baseItems
      .map((it) => ({ it, sc: score(normalizeForMatch(it.label), normalizeForMatch(`${it.hint ?? ''} ${it.keywords ?? ''}`), needle) }))
      .filter((x) => x.sc > 0)
    if (needle) scored.sort((a, b) => b.sc - a.sc)
    const out = scored.slice(0, needle ? 40 : 60).map((x) => x.it)
    if (q) {
      const search: PaletteItem = {
        id: 'q-search',
        group: t('x.cmd.groupSearch'),
        label: isYoutubeUrl(q) ? t('x.cmd.openLink') : t('x.cmd.searchFor', { q }),
        hint: isYoutubeUrl(q) ? q : undefined,
        icon: isYoutubeUrl(q) ? ArrowRight : Search,
        run: async () => {
          if (isYoutubeUrl(q)) {
            const route = await resolveToRoute(q).catch(() => null)
            if (route) return navigate(route)
          }
          navigate(`/search?q=${encodeURIComponent(q)}`)
        }
      }
      out.unshift(search)
    }
    return out
  }, [baseItems, query, t, navigate])

  useEffect(() => setIndex(0), [query])
  useEffect(() => {
    listRef.current?.querySelector(`[data-idx="${index}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [index])

  if (!open) return null

  const run = (it: PaletteItem | undefined): void => {
    if (!it) return
    setOpen(false)
    void it.run()
  }

  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setIndex((i) => Math.min(results.length - 1, i + 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setIndex((i) => Math.max(0, i - 1))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      run(results[index])
    } else if (e.key === 'Escape') {
      e.preventDefault()
      setOpen(false)
    }
  }

  let lastGroup = ''
  return createPortal(
    <div className={styles.backdrop} onMouseDown={() => setOpen(false)}>
      <div className={styles.panel} role="dialog" aria-label={t('x.cmd.title')} onMouseDown={(e) => e.stopPropagation()}>
        <div className={styles.inputRow}>
          <Command size={18} className={styles.inputIcon} />
          <input
            ref={inputRef}
            className={styles.input}
            value={query}
            placeholder={t('x.cmd.placeholder')}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            aria-label={t('x.cmd.title')}
            spellCheck={false}
          />
          <kbd className={styles.kbd}>Esc</kbd>
        </div>
        <div className={styles.list} ref={listRef} role="listbox">
          {results.length === 0 && <p className={styles.empty}>{t('x.cmd.empty')}</p>}
          {results.map((it, i) => {
            const header = it.group !== lastGroup ? it.group : null
            lastGroup = it.group
            const Icon = it.icon
            return (
              <div key={it.id}>
                {header && <div className={styles.group}>{header}</div>}
                <button
                  type="button"
                  data-idx={i}
                  role="option"
                  aria-selected={i === index}
                  className={`${styles.item} ${i === index ? styles.active : ''}`}
                  onMouseMove={() => i !== index && setIndex(i)}
                  onClick={() => run(it)}
                >
                  <span className={styles.icon}>{it.image ? <img src={it.image} alt="" /> : Icon ? <Icon size={16} /> : null}</span>
                  <span className={styles.label}>{it.label}</span>
                  {it.hint && <span className={styles.hint}>{it.hint}</span>}
                  {i === index && <CornerDownLeft size={14} className={styles.enter} />}
                </button>
              </div>
            )
          })}
        </div>
        <div className={styles.footer}>
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd> {t('x.cmd.navigate')}
          </span>
          <span>
            <kbd>Enter</kbd> {t('x.cmd.run')}
          </span>
          <span>
            <kbd>Ctrl</kbd>
            <kbd>K</kbd> {t('x.cmd.toggle')}
          </span>
        </div>
      </div>
    </div>,
    document.body
  )
}
