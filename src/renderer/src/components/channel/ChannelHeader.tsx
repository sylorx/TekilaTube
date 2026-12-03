import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  AppWindow,
  AtSign,
  Ban,
  BadgeCheck,
  ChevronRight,
  Copy,
  EllipsisVertical,
  ExternalLink,
  Fingerprint,
  Link as LinkIcon,
  Share2,
  ShieldCheck
} from 'lucide-react'
import type { ChannelDetails } from '@shared/types'
import { useT, type TFunction } from '../../i18n'
import { useSetting } from '../../store/settings'
import { useLibrary } from '../../store/library'
import { openContextMenuAt, toast, type MenuItem } from '../../store/ui'
import { api } from '../../lib/api'
import { normalizeImageUrl } from '../../lib/thumbnails'
import { invidiousChannelUrl, youtubeChannelUrl } from '../../lib/links'
import { blockChannelWithConfirm } from '../../lib/menus'
import { useMediaQuery } from '../../layout/hooks'
import Avatar from '../Avatar'
import SubscribeButton from '../SubscribeButton'
import IconButton from '../ui/IconButton'
import { copyWithToast, motionReduced } from './channelUtils'
import styles from './ChannelHeader.module.css'

const ICON = 16

/** Appends a localized label to bare counts ("1.2M" → "1.2M subscribers"); keeps texts that already carry one. */
export function countLabel(text: string | undefined, key: string, t: TFunction): string | undefined {
  if (!text) return undefined
  const s = text.trim()
  if (/^[\d.,\s]+[A-Za-zÇĞİÖŞÜçğıöşü]{0,3}\.?$/.test(s)) return t(key, { count: s })
  return s
}

export function channelShareMenu(details: ChannelDetails, t: TFunction, instance: string): MenuItem[] {
  const items: MenuItem[] = [
    {
      label: t('channel.copyLink'),
      icon: <LinkIcon size={ICON} />,
      onClick: () => void copyWithToast(youtubeChannelUrl(details.id), t('channel.linkCopied'), t)
    }
  ]
  if (details.handle) {
    const handle = details.handle.startsWith('@') ? details.handle : `@${details.handle}`
    items.push({
      label: t('channel.copyHandle'),
      icon: <AtSign size={ICON} />,
      onClick: () => void copyWithToast(youtubeChannelUrl(handle), t('channel.linkCopied'), t)
    })
  }
  items.push(
    {
      label: t('channel.copyInvidious'),
      icon: <Copy size={ICON} />,
      onClick: () => void copyWithToast(invidiousChannelUrl(instance, details.id), t('channel.linkCopied'), t)
    },
    {
      label: t('channel.copyId'),
      icon: <Fingerprint size={ICON} />,
      divider: true,
      onClick: () => void copyWithToast(details.id, t('channel.idCopied'), t)
    }
  )
  return items
}

export interface ChannelHeaderProps {
  details: ChannelDetails
  /** route used for "open in new window" */
  route: string
  blocked: boolean
  onOpenAbout?(): void
}

export default function ChannelHeader({ details, route, blocked, onOpenAbout }: ChannelHeaderProps): ReactNode {
  const t = useT()
  const hideSubs = useSetting('hideSubscriberCounts')
  const animations = useSetting('animations')
  const instance = useSetting('invidiousInstance')
  const narrow = useMediaQuery('(max-width: 1000px)')
  const banner = normalizeImageUrl(details.banner)
  const [bannerState, setBannerState] = useState<'loading' | 'loaded' | 'error'>('loading')
  const bannerRef = useRef<HTMLDivElement>(null)
  const imgRef = useRef<HTMLImageElement>(null)

  useEffect(() => setBannerState('loading'), [banner])

  // parallax: the banner image drifts slower than the page while scrolling
  useEffect(() => {
    if (!banner || motionReduced(animations)) return
    const scroller = document.getElementById('main-scroll')
    const img = imgRef.current
    const box = bannerRef.current
    if (!scroller || !img || !box) return
    let frame = 0
    const apply = (): void => {
      frame = 0
      const y = scroller.scrollTop
      const h = box.offsetHeight || 1
      if (y > h + 200) return
      const p = Math.min(1, Math.max(0, y / h))
      img.style.transform = `translate3d(0, ${(y * 0.42).toFixed(1)}px, 0) scale(${(1.04 + p * 0.06).toFixed(3)})`
      box.style.setProperty('--banner-dim', p.toFixed(3))
    }
    const onScroll = (): void => {
      if (!frame) frame = requestAnimationFrame(apply)
    }
    apply()
    scroller.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      scroller.removeEventListener('scroll', onScroll)
      if (frame) cancelAnimationFrame(frame)
      img.style.transform = ''
    }
  }, [banner, animations, bannerState])

  const subs = hideSubs ? undefined : countLabel(details.subscriberCountText, 'channel.subscribers', t)
  const videos = countLabel(details.videoCountText, 'channel.videoCount', t)
  const handle = details.handle ? (details.handle.startsWith('@') ? details.handle : `@${details.handle}`) : undefined
  const metaParts = [handle, subs, videos].filter((p): p is string => !!p)
  const snippet = details.description?.split(/\r?\n/).find((l) => l.trim())?.trim()
  const showBanner = !!banner && bannerState !== 'error'

  const moreMenu = (): MenuItem[] => {
    const isBlocked = useLibrary.getState().isBlocked(details.id)
    return [
      { label: t('channel.openInNewWindow'), icon: <AppWindow size={ICON} />, onClick: () => void api.app.newWindow(route) },
      { label: t('channel.openOnYoutube'), icon: <ExternalLink size={ICON} />, onClick: () => void api.app.openExternal(youtubeChannelUrl(details.id)) },
      ...channelShareMenu(details, t, instance).map((m, i) => (i === 0 ? { ...m, divider: true } : m)),
      isBlocked
        ? {
            label: t('channel.unblock'),
            icon: <ShieldCheck size={ICON} />,
            divider: true,
            onClick: () => {
              useLibrary.getState().unblockChannel(details.id)
              toast(t('channel.unblocked', { name: details.name }), { type: 'success' })
            }
          }
        : {
            label: t('channel.block'),
            icon: <Ban size={ICON} />,
            danger: true,
            divider: true,
            onClick: () => void blockChannelWithConfirm(details.id, details.name, t)
          }
    ]
  }

  return (
    <header className={styles.header}>
      <div ref={bannerRef} className={`${styles.banner} ${showBanner ? '' : styles.bannerFallback}`}>
        {showBanner && (
          <img
            ref={imgRef}
            src={banner}
            alt={t('channel.bannerAlt', { name: details.name })}
            className={`${styles.bannerImg} ${bannerState === 'loaded' ? styles.bannerLoaded : ''}`}
            referrerPolicy="no-referrer"
            decoding="async"
            draggable={false}
            onLoad={() => setBannerState('loaded')}
            onError={() => setBannerState('error')}
          />
        )}
        <span className={styles.bannerShade} aria-hidden="true" />
      </div>

      <div className={styles.body}>
        {details.avatar && (
          <span className={styles.glow} aria-hidden="true">
            <img src={normalizeImageUrl(details.avatar)} alt="" referrerPolicy="no-referrer" draggable={false} />
          </span>
        )}
        <div className={styles.avatarRing}>
          <Avatar src={details.avatar} name={details.name} size={narrow ? 92 : 128} />
        </div>

        <div className={styles.info}>
          <h1 className={styles.name} title={details.name}>
            <span className={styles.nameText}>{details.name}</span>
            {details.verified && (
              <span className={styles.verified} title={t('channel.verified')}>
                <BadgeCheck size={22} aria-label={t('channel.verified')} />
              </span>
            )}
          </h1>
          {metaParts.length > 0 && (
            <div className={styles.meta}>
              {metaParts.map((p, i) => (
                <span key={i} className={i === 0 && handle ? styles.handle : styles.metaItem}>
                  {p}
                </span>
              ))}
            </div>
          )}
          {snippet && onOpenAbout && (
            <button type="button" className={styles.snippet} onClick={onOpenAbout} title={t('channel.aboutMore')}>
              <span className={styles.snippetText}>{snippet}</span>
              <ChevronRight size={15} className={styles.snippetIcon} aria-hidden="true" />
            </button>
          )}
        </div>

        <div className={styles.actions}>
          {!blocked && <SubscribeButton channelId={details.id} channelName={details.name} channelAvatar={details.avatar} />}
          <IconButton
            label={t('channel.share')}
            icon={<Share2 />}
            variant="solid"
            aria-haspopup="menu"
            onClick={(e) => openContextMenuAt(e.currentTarget, channelShareMenu(details, t, instance))}
          />
          <IconButton
            label={t('channel.openOnYoutube')}
            icon={<ExternalLink />}
            variant="solid"
            onClick={() => void api.app.openExternal(youtubeChannelUrl(details.id))}
          />
          <IconButton
            label={t('channel.moreActions')}
            icon={<EllipsisVertical />}
            variant="solid"
            aria-haspopup="menu"
            onClick={(e) => openContextMenuAt(e.currentTarget, moreMenu())}
          />
        </div>
      </div>
    </header>
  )
}

/** Placeholder with the same geometry as the real header. */
export function ChannelHeaderSkeleton(): ReactNode {
  const t = useT()
  return (
    <div className={styles.header} aria-busy="true" aria-label={t('common.loading')}>
      <div className={`${styles.banner} skeleton`} />
      <div className={styles.body}>
        <div className={styles.avatarRing}>
          <div className={`skeleton ${styles.skAvatar}`} />
        </div>
        <div className={styles.info}>
          <div className={`skeleton ${styles.skLine}`} style={{ width: 'min(320px, 70%)', height: 30 }} />
          <div className={`skeleton ${styles.skLine}`} style={{ width: 'min(260px, 55%)' }} />
          <div className={`skeleton ${styles.skLine}`} style={{ width: 'min(420px, 80%)' }} />
        </div>
        <div className={styles.actions}>
          <div className={`skeleton ${styles.skPill}`} />
        </div>
      </div>
    </div>
  )
}
