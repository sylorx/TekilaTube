import { useEffect, useRef, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Plus, X } from 'lucide-react'
import { useT } from '../i18n'
import { useLibrary } from '../store/library'
import { usePlayerStore } from '../player/store'
import { useTabs, type Tab } from '../store/tabs'
import { useSettings } from '../store/settings'
import { startRoute } from './startPage'
import { openContextMenu } from '../store/ui'
import { getSettings } from '../store/settings'
import { registerPaletteActions } from '../components/palette/extraActions'
import styles from './TabBar.module.css'

function useTabLabel(): (route: string) => string {
  const t = useT()
  const subs = useLibrary((s) => s.activeProfile().subscriptions)
  const history = useLibrary((s) => s.data.history)
  const playlists = useLibrary((s) => s.data.playlists)
  const current = usePlayerStore((s) => s.current?.details)
  return (route) => {
    const [path, qs = ''] = route.split('?')
    const parts = path.split('/').filter(Boolean).map(decodeURIComponent)
    const q = new URLSearchParams(qs)
    switch (parts[0]) {
      case 'watch': {
        const id = parts[1]
        if (current?.id === id) return current.title
        return history.find((h) => h.videoId === id)?.title ?? t('x.tabs.video')
      }
      case 'channel':
        return subs.find((s) => s.id === parts[1])?.name ?? t('x.tabs.channel')
      case 'search':
        return q.get('q') ? `🔍 ${q.get('q')}` : t('x.tabs.search')
      case 'hashtag':
        return `#${parts[1]}`
      case 'playlist':
        return t('x.tabs.playlist')
      case 'library':
        if (parts[1]) {
          const p = playlists.find((pl) => pl.id === parts[1])
          return p ? (p.protected ? t(p.id === 'favorites' ? 'nav.favorites' : 'nav.watchLater') : p.title) : t('nav.playlists')
        }
        return t('nav.playlists')
      case 'subscriptions':
        return t('nav.subscriptions')
      case 'trending':
        return t('nav.trending')
      case 'popular':
        return t('nav.popular')
      case 'foryou':
        return t('x.foryou.title')
      case 'channels':
        return t('nav.channels')
      case 'history':
        return t('nav.history')
      case 'stats':
        return t('x.stats.title')
      case 'downloads':
        return t('nav.downloads')
      case 'settings':
        return t('nav.settings')
      case 'about':
        return t('nav.about')
      case 'profiles':
        return t('nav.profiles')
      default:
        return 'TekilaTube'
    }
  }
}

export default function TabBar(): ReactNode {
  const t = useT()
  const location = useLocation()
  const navigate = useNavigate()
  const settings = useSettings()
  const { tabs, activeId, pending } = useTabs()
  const label = useTabLabel()
  const dragFrom = useRef<number | null>(null)

  // router → active tab
  const route = `${location.pathname}${location.search}`
  useEffect(() => {
    if (!useTabs.getState().pending) useTabs.getState().setActiveRoute(route)
  }, [route])

  // tab switch → router
  useEffect(() => {
    if (pending === null) return
    useTabs.getState().consume()
    if (pending !== route) navigate(pending)
  }, [pending, route, navigate])

  // keyboard: Ctrl+T, Ctrl+W, Ctrl+Tab, Ctrl+1..9
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return
      const k = e.key.toLowerCase()
      const st = useTabs.getState()
      if (k === 't' && !e.shiftKey) {
        e.preventDefault()
        st.open(startRoute(getSettings()))
      } else if (k === 'w' && !e.shiftKey && st.tabs.length > 1) {
        e.preventDefault()
        st.close(st.activeId)
      } else if (k === 'tab') {
        e.preventDefault()
        st.cycle(e.shiftKey ? -1 : 1)
      } else if (/^[1-9]$/.test(k) && !e.shiftKey) {
        const tab = k === '9' ? st.tabs[st.tabs.length - 1] : st.tabs[Number(k) - 1]
        if (tab) {
          e.preventDefault()
          st.activate(tab.id)
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  if (tabs.length < 2 && !settings.alwaysShowTabs) return null

  const menu = (e: React.MouseEvent, tab: Tab): void => {
    const st = useTabs.getState()
    openContextMenu(e, [
      { label: t('x.tabs.duplicate'), onClick: () => st.open(tab.route) },
      { label: t('x.tabs.closeOthers'), disabled: tabs.length < 2, onClick: () => st.closeOthers(tab.id) },
      { label: t('x.tabs.close'), disabled: tabs.length < 2, onClick: () => st.close(tab.id) }
    ])
  }

  return (
    <div className={styles.bar} role="tablist" aria-label={t('x.tabs.title')}>
      {tabs.map((tab, i) => {
        const active = tab.id === activeId
        const text = label(active ? route : tab.route)
        return (
          <div
            key={tab.id}
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            className={`${styles.tab} ${active ? styles.active : ''}`}
            title={text}
            draggable
            onDragStart={() => (dragFrom.current = i)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => {
              if (dragFrom.current !== null && dragFrom.current !== i) useTabs.getState().move(dragFrom.current, i)
              dragFrom.current = null
            }}
            onMouseDown={(e) => {
              if (e.button === 1) {
                e.preventDefault()
                useTabs.getState().close(tab.id)
              } else if (e.button === 0) useTabs.getState().activate(tab.id)
            }}
            onContextMenu={(e) => menu(e, tab)}
          >
            <span className={styles.label}>{text}</span>
            {tabs.length > 1 && (
              <button
                type="button"
                className={styles.close}
                aria-label={t('x.tabs.close')}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={() => useTabs.getState().close(tab.id)}
              >
                <X size={12} />
              </button>
            )}
          </div>
        )
      })}
      <button type="button" className={styles.add} aria-label={t('x.tabs.new')} title={`${t('x.tabs.new')} (Ctrl+T)`} onClick={() => useTabs.getState().open(startRoute(getSettings()))}>
        <Plus size={15} />
      </button>
    </div>
  )
}

registerPaletteActions((t, group) => {
  const st = useTabs.getState()
  const items = [{ id: 'a-newtab', group, label: t('x.tabs.new'), icon: Plus, keywords: 'sekme tab yeni new', run: () => st.open(startRoute(getSettings())) }]
  if (st.tabs.length > 1) items.push({ id: 'a-closetab', group, label: t('x.tabs.close'), icon: X, keywords: 'sekme tab kapat close', run: () => st.close(st.activeId) })
  return items
})
