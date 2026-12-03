import { useState, type MouseEvent, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { Bell, BellOff, Check, Plus, Users, Circle } from 'lucide-react'
import { useT } from '../i18n'
import { useIsSubscribed, useLibrary } from '../store/library'
import { openContextMenu, openContextMenuAt, toast, type MenuItem } from '../store/ui'
import styles from './SubscribeButton.module.css'

export interface SubscribeButtonProps {
  channelId: string
  channelName: string
  channelAvatar?: string
  compact?: boolean
  className?: string
}

/**
 * Local subscription toggle (never sent to YouTube). Toasts with undo.
 * Right-click (or the chevron on multi-profile setups) picks profiles.
 */
export default function SubscribeButton({ channelId, channelName, channelAvatar, compact, className }: SubscribeButtonProps): ReactNode {
  const t = useT()
  const navigate = useNavigate()
  const subscribed = useIsSubscribed(channelId)
  const profiles = useLibrary((s) => s.data.profiles)
  const [hover, setHover] = useState(false)
  const [pop, setPop] = useState(0)

  const sub = { id: channelId, name: channelName, avatar: channelAvatar }
  const subscribedProfiles = profiles.filter((p) => p.subscriptions.some((s) => s.id === channelId)).length

  const toggle = (): void => {
    const lib = useLibrary.getState()
    setPop((n) => n + 1)
    if (lib.isSubscribed(channelId)) {
      lib.unsubscribe(channelId)
      toast(t('subscribe.unsubscribed', { name: channelName }), {
        action: { label: t('common.undo'), onClick: () => useLibrary.getState().subscribe(sub) }
      })
    } else {
      lib.subscribe(sub)
      toast(t('subscribe.subscribed', { name: channelName }), {
        type: 'success',
        action: { label: t('common.undo'), onClick: () => useLibrary.getState().unsubscribe(channelId) }
      })
    }
  }

  const profileMenu = (): MenuItem[] => {
    const lib = useLibrary.getState()
    const items: MenuItem[] = lib.data.profiles.map((p) => {
      const has = p.subscriptions.some((s) => s.id === channelId)
      return {
        label: p.id === lib.data.activeProfileId ? `${p.name} · ${t('subscribe.activeProfile')}` : p.name,
        icon: has ? <Check size={16} /> : <Circle size={10} fill={p.color} color={p.color} />,
        checked: has,
        onClick: () => {
          const l = useLibrary.getState()
          if (has) {
            l.unsubscribe(channelId, p.id)
            toast(t('subscribe.removedFromProfile', { name: channelName, profile: p.name }))
          } else {
            l.subscribe(sub, p.id)
            toast(t('subscribe.addedToProfile', { name: channelName, profile: p.name }), { type: 'success' })
          }
        }
      }
    })
    items.push({ label: t('subscribe.manageProfiles'), icon: <Users size={16} />, divider: true, onClick: () => navigate('/profiles') })
    return items
  }

  const onContextMenu = (e: MouseEvent): void => openContextMenu(e, profileMenu())

  const label = subscribed ? (hover ? t('subscribe.unsubscribe') : t('subscribe.subscribedLabel')) : t('subscribe.subscribe')
  const icon = subscribed ? hover ? <BellOff size={compact ? 14 : 16} /> : <Bell size={compact ? 14 : 16} /> : <Plus size={compact ? 14 : 16} />

  return (
    <span className={`${styles.group} ${className ?? ''}`}>
      <button
        type="button"
        className={[styles.btn, compact ? styles.compact : '', subscribed ? styles.subscribed : styles.primary, hover && subscribed ? styles.danger : '']
          .filter(Boolean)
          .join(' ')}
        onClick={(e) => {
          e.preventDefault()
          e.stopPropagation()
          toggle()
        }}
        onContextMenu={onContextMenu}
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
        onFocus={() => setHover(false)}
        aria-pressed={subscribed}
        title={profiles.length > 1 ? t('subscribe.rightClickHint', { count: subscribedProfiles, total: profiles.length }) : undefined}
      >
        <span key={pop} className={styles.icon}>
          {icon}
        </span>
        <span className={styles.label}>{label}</span>
      </button>
      {profiles.length > 1 && (
        <button
          type="button"
          className={`${styles.profiles} ${compact ? styles.compact : ''}`}
          aria-label={t('subscribe.chooseProfiles')}
          aria-haspopup="menu"
          onClick={(e) => {
            e.preventDefault()
            e.stopPropagation()
            openContextMenuAt(e.currentTarget, profileMenu(), 'left')
          }}
        >
          <Users size={compact ? 13 : 15} />
        </button>
      )}
    </span>
  )
}
