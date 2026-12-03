import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { ArrowLeft, ArrowRight, CircleCheck, CircleX, Download, Menu, ShieldCheck, ShieldOff } from 'lucide-react'
import { useSetting } from '../store/settings'
import { formatCount } from '../lib/format'
import { useT } from '../i18n'
import HoverTip from './HoverTip'
import Logo from './Logo'
import ProfileSwitcher from './ProfileSwitcher'
import SearchBox from './SearchBox'
import { useAdblockStatus, useDownloadsSummary } from './liveStatus'
import { startRoute } from './startPage'
import styles from './TopBar.module.css'

interface TopBarProps {
  onToggleSidebar(): void
  sidebarOpen: boolean
  showLogo: boolean
  scrolled: boolean
}

function useHistoryAvailability(): { canBack: boolean; canForward: boolean } {
  const location = useLocation()
  const [state, setState] = useState({ canBack: false, canForward: false })
  useEffect(() => {
    const st = window.history.state as { idx?: number } | null
    const idx = typeof st?.idx === 'number' ? st.idx : 0
    setState({ canBack: idx > 0, canForward: idx < window.history.length - 1 })
  }, [location.key])
  return state
}

function ToolButton({ label, onClick, disabled, children, active }: { label: string; onClick(): void; disabled?: boolean; children: ReactNode; active?: boolean }) {
  return (
    <HoverTip label={label}>
      <button
        type="button"
        className={`${styles.tool} ${active ? styles.toolActive : ''}`}
        onClick={onClick}
        disabled={disabled}
        aria-label={label}
        aria-pressed={active}
      >
        {children}
      </button>
    </HoverTip>
  )
}

function AdblockBadge() {
  const t = useT()
  const language = useSetting('language')
  const adblockEnabled = useSetting('adblockEnabled')
  const { enabled, total, ready, refresh } = useAdblockStatus()
  const [bump, setBump] = useState(false)
  const last = useRef(total)
  const firstRun = useRef(true)

  // re-read stats when the setting changes (main toggles the engine)
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false
      return
    }
    const timer = setTimeout(refresh, 400)
    return () => clearTimeout(timer)
  }, [adblockEnabled, refresh])

  // subtle bump animation when the counter grows (throttled)
  useEffect(() => {
    if (total > last.current) {
      last.current = total
      setBump(true)
      const timer = setTimeout(() => setBump(false), 450)
      return () => clearTimeout(timer)
    }
    last.current = total
  }, [total])

  if (!ready) return null
  const on = enabled && adblockEnabled
  const label = on ? t('topbar.adblockTooltip', { count: total.toLocaleString(language) }) : t('topbar.adblockOff')
  return (
    <HoverTip label={label}>
      <Link to="/settings/adblock" className={`${styles.pill} ${on ? styles.shieldOn : styles.shieldOff}`} aria-label={label}>
        {on ? <ShieldCheck size={17} aria-hidden /> : <ShieldOff size={17} aria-hidden />}
        {on && (
          <span className={`${styles.pillCount} ${bump ? styles.bump : ''}`} aria-hidden>
            {formatCount(total, language)}
          </span>
        )}
      </Link>
    </HoverTip>
  )
}

function DownloadIndicator() {
  const t = useT()
  const { active, progress, lastFinished } = useDownloadsSummary()
  const [flash, setFlash] = useState<'done' | 'error' | null>(null)

  useEffect(() => {
    if (!lastFinished || Date.now() - lastFinished.at > 5000) return
    setFlash(lastFinished.status)
    const timer = setTimeout(() => setFlash(null), 4000)
    return () => clearTimeout(timer)
  }, [lastFinished])

  if (active === 0 && !flash) return null

  const pct = Math.round(progress * 100)
  const radius = 13
  const circ = 2 * Math.PI * radius
  const label =
    active > 0 ? t('topbar.downloadsActive', { count: active, percent: pct }) : flash === 'error' ? t('topbar.downloadsError') : t('topbar.downloadsDone')

  return (
    <HoverTip label={label}>
      <Link to="/downloads" className={`${styles.download} ${flash && active === 0 ? styles[flash] : ''}`} aria-label={label}>
        {active > 0 ? (
          <>
            <svg className={styles.ring} viewBox="0 0 32 32" aria-hidden>
              <circle cx="16" cy="16" r={radius} className={styles.ringTrack} />
              <circle
                cx="16"
                cy="16"
                r={radius}
                className={styles.ringValue}
                strokeDasharray={circ}
                strokeDashoffset={circ * (1 - Math.max(0.02, progress))}
              />
            </svg>
            <Download size={15} className={styles.downloadIcon} aria-hidden />
            {active > 1 && <span className={styles.downloadCount}>{active}</span>}
          </>
        ) : flash === 'error' ? (
          <CircleX size={20} aria-hidden />
        ) : (
          <CircleCheck size={20} aria-hidden />
        )}
      </Link>
    </HoverTip>
  )
}

export default function TopBar({ onToggleSidebar, sidebarOpen, showLogo, scrolled }: TopBarProps) {
  const t = useT()
  const navigate = useNavigate()
  const startPage = useSetting('startPage')
  const hideTrending = useSetting('hideTrending')
  const hidePopular = useSetting('hidePopular')
  const { canBack, canForward } = useHistoryAvailability()
  const home = startRoute({ startPage, hideTrending, hidePopular })

  return (
    <header className={`${styles.bar} ${scrolled ? styles.scrolled : ''}`}>
      <div className={styles.left}>
        <ToolButton label={t('topbar.menu')} onClick={onToggleSidebar} active={sidebarOpen}>
          <Menu size={20} aria-hidden />
        </ToolButton>
        {showLogo && (
          <Link to={home} className={styles.brand} aria-label={t('topbar.home')}>
            <Logo size={26} />
            <span className={styles.brandName}>{t('shell.appName')}</span>
          </Link>
        )}
        <div className={styles.navButtons}>
          <ToolButton label={t('topbar.back')} onClick={() => navigate(-1)} disabled={!canBack}>
            <ArrowLeft size={19} aria-hidden />
          </ToolButton>
          <ToolButton label={t('topbar.forward')} onClick={() => navigate(1)} disabled={!canForward}>
            <ArrowRight size={19} aria-hidden />
          </ToolButton>
        </div>
      </div>

      <div className={styles.center}>
        <SearchBox />
      </div>

      <div className={styles.right}>
        <DownloadIndicator />
        <AdblockBadge />
        <ProfileSwitcher variant="topbar" />
      </div>
    </header>
  )
}
