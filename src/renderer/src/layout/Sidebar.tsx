import { useMemo, useState, type ComponentType, type ReactNode } from 'react'
import { NavLink } from 'react-router-dom'
import { ChevronDown, Clock, Download, Flame, Heart, Info, Library, ListVideo, RotateCcwClock, Rss, Settings as SettingsIcon, Sparkles, Users, type LucideProps, WandSparkles, ChartNoAxesColumn } from 'lucide-react'
import { FAVORITES_ID, WATCH_LATER_ID, useLibrary, useSubscriptions } from '../store/library'
import { useSettings } from '../store/settings'
import { useT, type TFunction } from '../i18n'
import Avatar from '../components/Avatar'
import HoverTip from './HoverTip'
import ProfileSwitcher from './ProfileSwitcher'
import { useDownloadsSummary } from './liveStatus'
import { useLocalFlag } from './hooks'
import styles from './Sidebar.module.css'

type Icon = ComponentType<LucideProps>

interface SidebarProps {
  /** visual mode actually rendered */
  mode: 'expanded' | 'collapsed'
  /** rendered as a temporary overlay drawer */
  overlay?: boolean
  onNavigate?(): void
}

const CHANNELS_VISIBLE = 10
const PLAYLISTS_VISIBLE = 5

export function playlistTitle(id: string, title: string, t: TFunction): string {
  if (id === FAVORITES_ID) return t('nav.favorites')
  if (id === WATCH_LATER_ID) return t('nav.watchLater')
  return title
}

interface NavItemProps {
  to: string
  icon?: Icon
  leading?: ReactNode
  label: string
  collapsed: boolean
  end?: boolean
  badge?: ReactNode
  small?: boolean
  onNavigate?(): void
}

function NavItem({ to, icon: IconCmp, leading, label, collapsed, end, badge, small, onNavigate }: NavItemProps) {
  const link = (
    <NavLink
      to={to}
      end={end}
      onClick={onNavigate}
      aria-label={collapsed ? label : undefined}
      className={({ isActive }) =>
        [styles.item, isActive ? styles.active : '', small ? styles.small : '', collapsed ? styles.itemCollapsed : ''].join(' ')
      }
    >
      <span className={styles.icon} aria-hidden>
        {leading ?? (IconCmp ? <IconCmp size={small ? 18 : 20} strokeWidth={1.85} /> : null)}
      </span>
      {!collapsed && <span className={`${styles.label} truncate`}>{label}</span>}
      {badge !== undefined && badge !== null && badge !== false && (
        <span className={collapsed ? styles.badgeDot : styles.badge}>{collapsed ? null : badge}</span>
      )}
    </NavLink>
  )
  return collapsed ? (
    <HoverTip label={label} placement="right" delay={150}>
      {link}
    </HoverTip>
  ) : (
    link
  )
}

function SectionTitle({ children }: { children: ReactNode }) {
  return <div className={styles.sectionTitle}>{children}</div>
}

export default function Sidebar({ mode, overlay, onNavigate }: SidebarProps) {
  const t = useT()
  const settings = useSettings()
  const collapsed = mode === 'collapsed'
  const subscriptions = useSubscriptions()
  const playlists = useLibrary((s) => s.data.playlists)
  const downloads = useDownloadsSummary()
  const [channelsOpen, setChannelsOpen] = useLocalFlag('tubes:sidebar-channels-open', true)
  const [showAllChannels, setShowAllChannels] = useState(false)

  const sortedSubs = useMemo(() => {
    const collator = new Intl.Collator(settings.language, { sensitivity: 'base', numeric: true })
    return [...subscriptions].sort((a, b) => collator.compare(a.name || a.id, b.name || b.id))
  }, [subscriptions, settings.language])

  const orderedPlaylists = useMemo(() => {
    const builtins = [FAVORITES_ID, WATCH_LATER_ID]
      .map((id) => playlists.find((p) => p.id === id))
      .filter((p): p is NonNullable<typeof p> => !!p)
    const user = playlists.filter((p) => p.id !== FAVORITES_ID && p.id !== WATCH_LATER_ID).sort((a, b) => b.updatedAt - a.updatedAt)
    return { builtins, user }
  }, [playlists])

  const visibleChannels = collapsed ? sortedSubs.slice(0, CHANNELS_VISIBLE) : showAllChannels ? sortedSubs : sortedSubs.slice(0, CHANNELS_VISIBLE)
  const hiddenChannelCount = sortedSubs.length - CHANNELS_VISIBLE
  const visibleUserPlaylists = orderedPlaylists.user.slice(0, PLAYLISTS_VISIBLE)
  const hiddenPlaylistCount = orderedPlaylists.user.length - visibleUserPlaylists.length

  const common = { collapsed, onNavigate }

  return (
    <nav
      className={[styles.sidebar, collapsed ? styles.collapsed : styles.expanded, overlay ? styles.overlay : ''].join(' ')}
      aria-label={t('nav.main')}
    >
      <div className={styles.scroll}>
        <div className={styles.section}>
          <NavItem to="/subscriptions" icon={Rss} label={t('nav.subscriptions')} {...common} />
          {!settings.hideTrending && <NavItem to="/trending" icon={Flame} label={t('nav.trending')} {...common} />}
          <NavItem to="/foryou" icon={WandSparkles} label={t('x.foryou.title')} {...common} />
          {!settings.hidePopular && <NavItem to="/popular" icon={Sparkles} label={t('nav.popular')} {...common} />}
          <NavItem to="/channels" icon={Users} label={t('nav.channels')} {...common} />
        </div>

        <div className={styles.divider} />

        <div className={styles.section}>
          {!collapsed && <SectionTitle>{t('nav.library')}</SectionTitle>}
          <NavItem to="/history" icon={RotateCcwClock} label={t('nav.history')} {...common} />
          <NavItem to="/stats" icon={ChartNoAxesColumn} label={t('x.stats.title')} {...common} />
          <NavItem to="/library" end icon={Library} label={t('nav.playlists')} {...common} />
          {!collapsed && (
            <div className={styles.sublist}>
              {orderedPlaylists.builtins.map((p) => (
                <NavItem
                  key={p.id}
                  to={`/library/${p.id}`}
                  icon={p.id === FAVORITES_ID ? Heart : Clock}
                  label={playlistTitle(p.id, p.title, t)}
                  badge={p.videos.length > 0 ? p.videos.length : undefined}
                  small
                  {...common}
                />
              ))}
              {visibleUserPlaylists.map((p) => (
                <NavItem
                  key={p.id}
                  to={`/library/${encodeURIComponent(p.id)}`}
                  icon={ListVideo}
                  label={p.title}
                  badge={p.videos.length > 0 ? p.videos.length : undefined}
                  small
                  {...common}
                />
              ))}
              {hiddenPlaylistCount > 0 && (
                <NavLink to="/library" end onClick={onNavigate} className={styles.moreLink}>
                  {t('nav.morePlaylists', { count: hiddenPlaylistCount })}
                </NavLink>
              )}
            </div>
          )}
          <NavItem
            to="/downloads"
            icon={Download}
            label={t('nav.downloads')}
            badge={downloads.active > 0 ? downloads.active : undefined}
            {...common}
          />
        </div>

        <div className={styles.divider} />

        <div className={styles.section}>
          {!collapsed ? (
            <button
              type="button"
              className={styles.sectionToggle}
              onClick={() => setChannelsOpen(!channelsOpen)}
              aria-expanded={channelsOpen}
              aria-label={`${t('nav.subscriptions')} — ${channelsOpen ? t('nav.collapseSection') : t('nav.expandSection')}`}
            >
              <span>{t('nav.subscriptions')}</span>
              {sortedSubs.length > 0 && <span className={styles.count}>{sortedSubs.length}</span>}
              <ChevronDown size={16} className={`${styles.toggleIcon} ${channelsOpen ? '' : styles.toggleClosed}`} aria-hidden />
            </button>
          ) : null}

          {(collapsed || channelsOpen) && (
            <div className={styles.channelList}>
              {sortedSubs.length === 0 && !collapsed && (
                <div className={styles.emptySubs}>
                  <span className={styles.emptyTitle}>{t('nav.noSubscriptions')}</span>
                  <span className={styles.emptyHint}>{t('nav.noSubscriptionsHint')}</span>
                </div>
              )}
              {visibleChannels.map((sub) => (
                <NavItem
                  key={sub.id}
                  to={`/channel/${encodeURIComponent(sub.id)}`}
                  leading={<Avatar src={sub.avatar} name={sub.name || sub.id} size={collapsed ? 26 : 24} />}
                  label={sub.name || sub.id}
                  small
                  {...common}
                />
              ))}
              {!collapsed && hiddenChannelCount > 0 && (
                <button type="button" className={styles.moreButton} onClick={() => setShowAllChannels(!showAllChannels)} aria-expanded={showAllChannels}>
                  <ChevronDown size={16} className={showAllChannels ? styles.rotated : ''} aria-hidden />
                  <span>{showAllChannels ? t('nav.showLess') : t('nav.showMore', { count: hiddenChannelCount })}</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      <div className={styles.footer}>
        <div className={styles.section}>
          <NavItem to="/settings" icon={SettingsIcon} label={t('nav.settings')} {...common} />
          <NavItem to="/about" icon={Info} label={t('nav.about')} {...common} />
        </div>
        <div className={styles.profile}>
          <ProfileSwitcher variant={collapsed ? 'compact' : 'sidebar'} />
        </div>
      </div>
    </nav>
  )
}
