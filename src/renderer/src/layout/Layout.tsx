import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Link as LinkIcon } from 'lucide-react'
import { updateSettings, useSettings } from '../store/settings'
import { toast } from '../store/ui'
import { cleanIpcError } from '../lib/api'
import { useT } from '../i18n'
import Toaster from '../components/Toaster'
import ContextMenuHost from '../components/ContextMenuHost'
import ConfirmHost from '../components/ConfirmHost'
import AddToPlaylistModal from '../components/AddToPlaylistModal'
import TitleBar from './TitleBar'
import UpdateNotifier from './UpdateNotifier'
import NewVideoNotifier from './NewVideoNotifier'
import AutoDownloader from './AutoDownloader'
import StatsTracker from './StatsTracker'
import ParentalGuard from '../components/parental/ParentalGuard'
import CommandPalette from '../components/palette/CommandPalette'
import LongPressPreview from './LongPressPreview'
import TabBar from './TabBar'
import TvNavigation from './TvNavigation'
import CoverAccent from './CoverAccent'
import Sidebar from './Sidebar'
import TopBar from './TopBar'
import { useFullscreen, useNarrowViewport } from './hooks'
import { useScrollRestoration } from './useScrollRestoration'
import { extractDroppedText, isHandle, isStrongVideoId, isYoutubeUrl, resolveToRoute } from './youtubeLinks'
import styles from './Layout.module.css'

// The player pulls in shaka-player + mux.js (~2 MB). Load it in its own chunk so the shell
// paints immediately, and warm it up shortly after start so the first video still opens fast.
const loadPlayerHost = () => import('../player/PlayerHost')
const PlayerHost = lazy(loadPlayerHost)
setTimeout(() => void loadPlayerHost(), 1200)

export const MAIN_SCROLL_ID = 'main-scroll'

/** Window-level drag & drop of YouTube links (ignores drags that start inside the app). */
function useLinkDrop(): boolean {
  const t = useT()
  const navigate = useNavigate()
  const [dragging, setDragging] = useState(false)

  useEffect(() => {
    let internal = false
    let depth = 0
    const hasText = (e: DragEvent): boolean => {
      const types = Array.from(e.dataTransfer?.types ?? [])
      return types.includes('text/uri-list') || types.includes('text/plain')
    }
    const hasFiles = (e: DragEvent): boolean => Array.from(e.dataTransfer?.types ?? []).includes('Files')

    const onDragStart = (): void => {
      internal = true
    }
    const onDragEnd = (): void => {
      internal = false
      depth = 0
      setDragging(false)
    }
    const onDragEnter = (e: DragEvent): void => {
      if (internal || !hasText(e)) return
      depth++
      setDragging(true)
    }
    const onDragLeave = (e: DragEvent): void => {
      if (internal || !hasText(e)) return
      depth = Math.max(0, depth - 1)
      if (depth === 0) setDragging(false)
    }
    const onDragOver = (e: DragEvent): void => {
      if (internal || e.defaultPrevented) return
      if (hasText(e) || hasFiles(e)) {
        e.preventDefault()
        if (e.dataTransfer) e.dataTransfer.dropEffect = hasText(e) ? 'link' : 'none'
      }
    }
    const onDrop = (e: DragEvent): void => {
      const wasInternal = internal
      internal = false
      depth = 0
      setDragging(false)
      if (wasInternal || e.defaultPrevented || !e.dataTransfer) return
      // never let the window navigate to a dropped link or file
      e.preventDefault()
      if (!hasText(e)) return
      const text = extractDroppedText(e.dataTransfer)
      if (!text || !(isYoutubeUrl(text) || isStrongVideoId(text) || isHandle(text))) {
        toast(t('shell.dropInvalid'), { type: 'warning' })
        return
      }
      resolveToRoute(text)
        .then((route) => {
          if (route) navigate(route)
          else toast(t('topbar.unsupportedLink'), { type: 'warning' })
        })
        .catch((err: unknown) => toast(t('topbar.resolveFailed', { error: cleanIpcError(err) }), { type: 'error' }))
    }

    window.addEventListener('dragstart', onDragStart)
    window.addEventListener('dragend', onDragEnd)
    window.addEventListener('dragenter', onDragEnter)
    window.addEventListener('dragleave', onDragLeave)
    window.addEventListener('dragover', onDragOver)
    window.addEventListener('drop', onDrop)
    return () => {
      window.removeEventListener('dragstart', onDragStart)
      window.removeEventListener('dragend', onDragEnd)
      window.removeEventListener('dragenter', onDragEnter)
      window.removeEventListener('dragleave', onDragLeave)
      window.removeEventListener('dragover', onDragOver)
      window.removeEventListener('drop', onDrop)
    }
  }, [navigate, t])

  return dragging
}

export default function Layout({ children }: { children: ReactNode }) {
  const t = useT()
  const location = useLocation()
  const settings = useSettings()
  const fullscreen = useFullscreen()
  const narrow = useNarrowViewport()
  const scrollRef = useRef<HTMLElement>(null)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [scrolled, setScrolled] = useState(false)
  const dragging = useLinkDrop()

  useScrollRestoration(scrollRef)

  const mode = settings.sidebarMode
  const inlineMode: 'expanded' | 'collapsed' | null = mode === 'hidden' ? null : narrow ? 'collapsed' : mode
  const useDrawer = mode === 'hidden' || narrow

  const toggleSidebar = useCallback(() => {
    if (useDrawer) setDrawerOpen((o) => !o)
    else void updateSettings({ sidebarMode: mode === 'expanded' ? 'collapsed' : 'expanded' })
  }, [mode, useDrawer])

  // close the drawer on navigation / when it is no longer needed
  useEffect(() => setDrawerOpen(false), [location.key])
  useEffect(() => {
    if (!useDrawer) setDrawerOpen(false)
  }, [useDrawer])
  useEffect(() => {
    if (!drawerOpen) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setDrawerOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [drawerOpen])

  // top bar separator once content scrolls under it
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const onScroll = (): void => setScrolled(el.scrollTop > 4)
    onScroll()
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => el.removeEventListener('scroll', onScroll)
  }, [])

  const showTitleBar = settings.titleBarStyle === 'custom' && !fullscreen

  return (
    <div className={styles.app}>
      <a
        href={`#${location.pathname}${location.search}`}
        className={styles.skip}
        onClick={(e) => {
          e.preventDefault()
          scrollRef.current?.focus()
        }}
      >
        {t('shell.skipToContent')}
      </a>

      {showTitleBar && <TitleBar />}

      <div className={styles.body}>
        {inlineMode && <Sidebar mode={inlineMode} />}

        <div className={styles.column}>
          <TopBar
            onToggleSidebar={toggleSidebar}
            sidebarOpen={drawerOpen || inlineMode === 'expanded'}
            showLogo
            scrolled={scrolled}
          />
          <TabBar />
          <main id={MAIN_SCROLL_ID} ref={scrollRef} className={styles.scroll} tabIndex={-1}>
            <div className={styles.content}>{children}</div>
          </main>
        </div>
      </div>

      {drawerOpen && (
        <>
          <div className={styles.backdrop} onClick={() => setDrawerOpen(false)} aria-hidden />
          <Sidebar mode="expanded" overlay onNavigate={() => setDrawerOpen(false)} />
        </>
      )}

      <Suspense fallback={null}>
        <PlayerHost />
      </Suspense>
      <AddToPlaylistModal />
      <ConfirmHost />
      <ContextMenuHost />
      <Toaster />
      <UpdateNotifier />
      <NewVideoNotifier />
      <AutoDownloader />
      <StatsTracker />
      <CommandPalette />
      <LongPressPreview />
      <TvNavigation />
      <CoverAccent />
      <ParentalGuard />

      {dragging && (
        <div className={styles.drop} aria-live="polite">
          <div className={styles.dropCard}>
            <span className={styles.dropIcon} aria-hidden>
              <LinkIcon size={28} />
            </span>
            <strong>{t('shell.dropTitle')}</strong>
            <span>{t('shell.dropText')}</span>
          </div>
        </div>
      )}
    </div>
  )
}
