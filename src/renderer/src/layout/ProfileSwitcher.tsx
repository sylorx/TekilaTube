import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { Check, ChevronUp, UserCog } from 'lucide-react'
import { useLibrary } from '../store/library'
import { toast } from '../store/ui'
import { useT } from '../i18n'
import { contrastText } from '../styles/themes'
import HoverTip from './HoverTip'
import styles from './ProfileSwitcher.module.css'

type Variant = 'sidebar' | 'compact' | 'topbar'

interface ProfileSwitcherProps {
  variant: Variant
}

export function profileInitial(name: string): string {
  const trimmed = name.trim()
  return trimmed ? Array.from(trimmed)[0].toLocaleUpperCase() : '?'
}

/** Active-profile button + popover listing all profiles. */
export default function ProfileSwitcher({ variant }: ProfileSwitcherProps) {
  const t = useT()
  const navigate = useNavigate()
  const profiles = useLibrary((s) => s.data.profiles)
  const activeId = useLibrary((s) => s.data.activeProfileId)
  const setActiveProfile = useLibrary((s) => s.setActiveProfile)
  const active = profiles.find((p) => p.id === activeId) ?? profiles[0]
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuId = useId()

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent): void => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        setOpen(false)
        buttonRef.current?.focus()
      }
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    // focus the active item for keyboard users
    requestAnimationFrame(() => {
      listRef.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus()
    })
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  if (!active) return null

  const choose = (id: string): void => {
    setOpen(false)
    if (id === activeId) return
    setActiveProfile(id)
    const p = profiles.find((x) => x.id === id)
    if (p) toast(t('nav.profileSwitched', { name: p.name }), { type: 'success', duration: 2200 })
  }

  const onMenuKey = (e: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return
    e.preventDefault()
    const items = Array.from(listRef.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? [])
    if (!items.length) return
    const idx = items.indexOf(document.activeElement as HTMLElement)
    let next = 0
    if (e.key === 'ArrowDown') next = idx < 0 ? 0 : (idx + 1) % items.length
    else if (e.key === 'ArrowUp') next = idx <= 0 ? items.length - 1 : idx - 1
    else if (e.key === 'End') next = items.length - 1
    items[next].focus()
  }

  const dot = (
    <span className={styles.avatar} style={{ background: active.color, color: contrastText(active.color) }} aria-hidden>
      {profileInitial(active.name)}
    </span>
  )

  const button = (
    <button
      ref={buttonRef}
      type="button"
      className={`${styles.trigger} ${styles[variant]} ${open ? styles.open : ''}`}
      onClick={() => setOpen((o) => !o)}
      aria-haspopup="menu"
      aria-expanded={open}
      aria-controls={open ? menuId : undefined}
      aria-label={t('nav.activeProfile', { name: active.name })}
    >
      {dot}
      {variant === 'sidebar' && (
        <>
          <span className={styles.meta}>
            <span className={`${styles.name} truncate`}>{active.name}</span>
            <span className={`${styles.sub} truncate`}>{t('nav.subscriptionCount', { count: active.subscriptions.length })}</span>
          </span>
          <ChevronUp size={16} className={styles.chevron} aria-hidden />
        </>
      )}
    </button>
  )

  return (
    <div ref={rootRef} className={`${styles.root} ${styles[`root-${variant}`]}`}>
      {variant === 'sidebar' ? (
        button
      ) : (
        <HoverTip label={t('nav.activeProfile', { name: active.name })} placement={variant === 'compact' ? 'right' : 'bottom'} disabled={open}>
          {button}
        </HoverTip>
      )}
      {open && (
        <div
          id={menuId}
          ref={listRef}
          role="menu"
          aria-label={t('nav.switchProfile')}
          className={`${styles.menu} ${variant === 'topbar' ? styles.down : styles.up} ${variant === 'compact' ? styles.side : ''}`}
          onKeyDown={onMenuKey}
        >
          <div className={styles.menuTitle}>{t('nav.switchProfile')}</div>
          <div className={styles.items}>
            {profiles.map((p) => (
              <button
                key={p.id}
                type="button"
                role="menuitemradio"
                aria-checked={p.id === activeId}
                className={`${styles.item} ${p.id === activeId ? styles.itemActive : ''}`}
                onClick={() => choose(p.id)}
              >
                <span className={styles.itemDot} style={{ background: p.color, color: contrastText(p.color) }} aria-hidden>
                  {profileInitial(p.name)}
                </span>
                <span className={styles.itemText}>
                  <span className={`${styles.itemName} truncate`}>{p.name}</span>
                  <span className={`${styles.itemSub} truncate`}>{t('nav.subscriptionCount', { count: p.subscriptions.length })}</span>
                </span>
                {p.id === activeId && <Check size={16} className={styles.check} aria-hidden />}
              </button>
            ))}
          </div>
          <div className={styles.sep} />
          <button
            type="button"
            role="menuitem"
            className={styles.item}
            onClick={() => {
              setOpen(false)
              navigate('/profiles')
            }}
          >
            <span className={styles.itemIcon} aria-hidden>
              <UserCog size={16} />
            </span>
            <span className={styles.itemName}>{t('nav.manageProfiles')}</span>
          </button>
        </div>
      )}
    </div>
  )
}
