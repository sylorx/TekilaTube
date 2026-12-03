import { memo, useState, type MouseEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { EllipsisVertical, ImageOff, Zap } from 'lucide-react'
import type { VideoSummary } from '@shared/types'
import { useT } from '../../i18n'
import { useSetting } from '../../store/settings'
import { useWatchProgress } from '../../store/library'
import { openContextMenu, openContextMenuAt } from '../../store/ui'
import { useVideoMenu } from '../../lib/menus'
import { useVideoThumbnail, useVideoTitle } from '../../lib/branding'
import { videoThumbnail } from '../../lib/thumbnails'
import { formatCount } from '../../lib/format'
import { watchRoute } from '../../lib/links'
import { api } from '../../lib/api'
import IconButton from '../ui/IconButton'
import { openElsewhere } from '../../store/tabs'
import styles from './ShortsGrid.module.css'

/** Vertical 9:16 card for Shorts. Pillarboxed thumbnails are centre-cropped. */
const ShortCard = memo(function ShortCard({ video }: { video: VideoSummary }): ReactNode {
  const t = useT()
  const lang = useSetting('language')
  const hideViews = useSetting('hideViewCounts')
  const pref = useSetting('thumbnailPreference')
  const title = useVideoTitle(video)
  const thumb = useVideoThumbnail(video)
  const progress = useWatchProgress(video.id, video.duration)
  const buildMenu = useVideoMenu()
  const [src, setSrc] = useState<string | undefined>(undefined)
  const [loaded, setLoaded] = useState(false)
  const [broken, setBroken] = useState(false)
  const shown = src ?? thumb
  const route = watchRoute(video.id)

  const views = hideViews
    ? ''
    : video.viewCount !== undefined && !Number.isNaN(video.viewCount)
      ? t('card.views', { count: formatCount(video.viewCount, lang) })
      : (video.viewCountText ?? '')

  const onError = (): void => {
    const fallback = videoThumbnail(video.id, 'hq')
    if (shown !== fallback) setSrc(fallback)
    else setBroken(true)
  }
  const onAux = (e: MouseEvent): void => {
    if (e.button === 1) {
      e.preventDefault()
      openElsewhere(route)
    }
  }

  return (
    <article className={styles.card} onContextMenu={(e) => openContextMenu(e, buildMenu(video))}>
      <Link to={route} className={`${styles.thumb} ${pref === 'blur' ? styles.blur : ''}`} onAuxClick={onAux} draggable={false} aria-label={title}>
        {!shown || broken || pref === 'hidden' ? (
          <span className={styles.placeholder}>
            <ImageOff size={26} />
          </span>
        ) : (
          <img
            src={shown}
            alt=""
            className={`${styles.img} ${loaded ? styles.loaded : ''}`}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            draggable={false}
            onLoad={() => setLoaded(true)}
            onError={onError}
          />
        )}
        <span className={styles.shade} aria-hidden="true" />
        <span className={styles.badge}>
          <Zap size={11} />
          {t('card.shorts')}
        </span>
        {views && <span className={styles.views}>{views}</span>}
        {progress !== undefined && progress > 0.01 && (
          <span className={styles.progress} aria-hidden="true">
            <span style={{ width: `${Math.max(3, progress * 100)}%` }} />
          </span>
        )}
      </Link>
      <div className={styles.meta}>
        <Link to={route} className={styles.title} title={title} onAuxClick={onAux}>
          {title}
        </Link>
        <IconButton
          label={t('card.moreActions')}
          icon={<EllipsisVertical />}
          size="xs"
          tooltip={false}
          className={styles.menuBtn}
          aria-haspopup="menu"
          onClick={(e) => openContextMenuAt(e.currentTarget, buildMenu(video))}
        />
      </div>
    </article>
  )
})

export default function ShortsGrid({ videos }: { videos: VideoSummary[] }): ReactNode {
  return (
    <div className={styles.grid}>
      {videos.map((v, i) => (
        <ShortCard key={`${v.id}-${i}`} video={v} />
      ))}
    </div>
  )
}
