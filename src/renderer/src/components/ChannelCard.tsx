import { memo, type MouseEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { BadgeCheck, EllipsisVertical } from 'lucide-react'
import type { ChannelSummary } from '@shared/types'
import { useT } from '../i18n'
import { useSetting } from '../store/settings'
import { openContextMenu, openContextMenuAt } from '../store/ui'
import { useChannelMenu } from '../lib/menus'
import { api } from '../lib/api'
import Avatar from './Avatar'
import SubscribeButton from './SubscribeButton'
import IconButton from './ui/IconButton'
import { openElsewhere } from '../store/tabs'
import styles from './ChannelCard.module.css'

export interface ChannelCardProps {
  channel: ChannelSummary
  layout?: 'grid' | 'list'
  className?: string
}

function ChannelCard({ channel, layout = 'grid', className }: ChannelCardProps): ReactNode {
  const t = useT()
  const hideSubs = useSetting('hideSubscriberCounts')
  const buildMenu = useChannelMenu()
  const route = `/channel/${encodeURIComponent(channel.id)}`

  const onContextMenu = (e: MouseEvent): void => openContextMenu(e, buildMenu(channel))
  const onAux = (e: MouseEvent): void => {
    if (e.button === 1) {
      e.preventDefault()
      openElsewhere(route)
    }
  }

  // YouTube sometimes puts the handle into subscriberCountText; avoid repeating it
  const handle = channel.handle && channel.handle !== channel.name ? channel.handle : undefined
  const stats = [
    handle,
    !hideSubs && channel.subscriberCountText && channel.subscriberCountText !== handle ? channel.subscriberCountText : undefined,
    channel.videoCountText && channel.videoCountText !== handle ? channel.videoCountText : undefined
  ].filter(Boolean) as string[]

  return (
    <article className={`${styles.card} ${styles[layout]} ${className ?? ''}`} onContextMenu={onContextMenu}>
      <Link to={route} className={styles.avatarLink} tabIndex={-1} aria-hidden="true" onAuxClick={onAux}>
        <span className={styles.avatarRing}>
          <Avatar src={channel.avatar} name={channel.name} size={layout === 'grid' ? 112 : 104} />
        </span>
      </Link>
      <div className={styles.body}>
        <h3 className={styles.nameWrap}>
          <Link to={route} className={styles.name} title={channel.name} onAuxClick={onAux}>
            {channel.name}
          </Link>
          {channel.verified && <BadgeCheck size={16} className={styles.verified} aria-label={t('card.verified')} />}
        </h3>
        {stats.length > 0 && (
          <div className={styles.stats}>
            {stats.map((s, i) => (
              <span key={i} className={styles.stat}>
                {s}
              </span>
            ))}
          </div>
        )}
        {layout === 'list' && channel.description && <p className={styles.description}>{channel.description}</p>}
      </div>
      <div className={styles.actions}>
        <SubscribeButton channelId={channel.id} channelName={channel.name} channelAvatar={channel.avatar} compact={layout === 'grid'} />
        <IconButton
          label={t('card.moreActions')}
          icon={<EllipsisVertical />}
          size="sm"
          tooltip={false}
          className={styles.menuBtn}
          aria-haspopup="menu"
          onClick={(e) => openContextMenuAt(e.currentTarget, buildMenu(channel))}
        />
      </div>
    </article>
  )
}

export default memo(ChannelCard)
