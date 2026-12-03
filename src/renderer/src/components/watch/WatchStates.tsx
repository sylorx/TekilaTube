import type { ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, ExternalLink, Globe, RefreshCw, ShieldAlert, TriangleAlert, WifiOff } from 'lucide-react'
import { useT } from '../../i18n'
import { useSetting } from '../../store/settings'
import { invidiousVideoUrl, openExternal, youtubeVideoUrl } from '../../lib/links'
import Button from '../ui/Button'
import styles from './WatchStates.module.css'

const NETWORK_RE = /(ENOTFOUND|ECONNRE|ETIMEDOUT|ERR_INTERNET|ERR_NETWORK|ERR_CONNECTION|ERR_NAME_NOT_RESOLVED|network|fetch failed|timed? ?out)/i
const AGE_RE = /(age|yaş|sign in to confirm|oturum açın|inappropriate)/i
const PRIVATE_RE = /(private|özel)/i

type Kind = 'network' | 'age' | 'private' | 'unavailable'

function classify(message: string, ageRestricted?: boolean): Kind {
  if (ageRestricted || AGE_RE.test(message)) return 'age'
  if (NETWORK_RE.test(message)) return 'network'
  if (PRIVATE_RE.test(message)) return 'private'
  return 'unavailable'
}

/** Full-page error when the video details could not be loaded at all. */
export function WatchLoadError({ videoId, message, onRetry }: { videoId: string; message: string; onRetry(): void }): ReactNode {
  const t = useT()
  const navigate = useNavigate()
  const instance = useSetting('invidiousInstance')
  const kind = classify(message)
  const Icon = kind === 'network' ? WifiOff : kind === 'age' ? ShieldAlert : TriangleAlert
  return (
    <div className={styles.loadError} role="alert">
      <span className={styles.bigIcon}>
        <Icon size={34} aria-hidden />
      </span>
      <h1 className={styles.errTitle}>{t(`watch.error.${kind}Title`)}</h1>
      <p className={styles.errText}>{t(`watch.error.${kind}Hint`)}</p>
      {message && <code className={styles.errDetails}>{message}</code>}
      <div className={styles.errActions}>
        <Button variant="primary" icon={<RefreshCw size={16} />} onClick={onRetry}>
          {t('common.retry')}
        </Button>
        <Button variant="secondary" icon={<ExternalLink size={16} />} onClick={() => openExternal(youtubeVideoUrl(videoId))}>
          {t('watch.actions.openYoutube')}
        </Button>
        <Button variant="ghost" icon={<Globe size={16} />} onClick={() => openExternal(invidiousVideoUrl(instance, videoId))}>
          {t('watch.more.openInvidious')}
        </Button>
        <Button variant="ghost" icon={<ArrowLeft size={16} />} onClick={() => navigate(-1)}>
          {t('common.back')}
        </Button>
      </div>
    </div>
  )
}

/** Inline banner under the player for playability problems (age restriction, unavailable streams…). */
export function PlayabilityNotice({
  videoId,
  message,
  ageRestricted,
  onRetry
}: {
  videoId: string
  message?: string
  ageRestricted?: boolean
  onRetry(): void
}): ReactNode {
  const t = useT()
  const instance = useSetting('invidiousInstance')
  const kind = classify(message ?? '', ageRestricted)
  return (
    <div className={`${styles.notice} ${kind === 'age' ? styles.noticeWarn : styles.noticeError}`} role="status">
      <span className={styles.noticeIcon}>{kind === 'age' ? <ShieldAlert size={18} aria-hidden /> : <TriangleAlert size={18} aria-hidden />}</span>
      <div className={styles.noticeText}>
        <strong>{kind === 'age' ? t('watch.error.ageTitle') : t('watch.error.unplayableTitle')}</strong>
        <span>{message || t(`watch.error.${kind}Hint`)}</span>
      </div>
      <div className={styles.noticeActions}>
        <Button size="sm" variant="ghost" icon={<RefreshCw size={14} />} onClick={onRetry}>
          {t('common.retry')}
        </Button>
        <Button size="sm" variant="secondary" icon={<ExternalLink size={14} />} onClick={() => openExternal(youtubeVideoUrl(videoId))}>
          {t('watch.actions.openYoutube')}
        </Button>
        <Button size="sm" variant="ghost" icon={<Globe size={14} />} onClick={() => openExternal(invidiousVideoUrl(instance, videoId))}>
          {t('watch.notice.invidious')}
        </Button>
      </div>
    </div>
  )
}

/** Skeleton for the info column while the video loads. */
export function WatchInfoSkeleton(): ReactNode {
  return (
    <div className={styles.infoSkeleton} aria-hidden>
      <span className={`skeleton ${styles.skTitle}`} />
      <span className={`skeleton ${styles.skTitle2}`} />
      <div className={styles.skBar}>
        <span className={`skeleton ${styles.skAvatar}`} />
        <span className={styles.skLines}>
          <span className={`skeleton ${styles.skLine}`} style={{ width: 140 }} />
          <span className={`skeleton ${styles.skLine}`} style={{ width: 90 }} />
        </span>
        <span className={`skeleton ${styles.skPill}`} style={{ width: 110 }} />
        <span className={styles.skSpacer} />
        <span className={`skeleton ${styles.skPill}`} style={{ width: 130 }} />
        <span className={`skeleton ${styles.skPill}`} style={{ width: 90 }} />
        <span className={`skeleton ${styles.skPill}`} style={{ width: 90 }} />
      </div>
      <span className={`skeleton ${styles.skCard}`} />
    </div>
  )
}

/** Skeleton for the sidebar list. */
export function WatchSideSkeleton({ count = 8 }: { count?: number }): ReactNode {
  return (
    <div className={styles.sideSkeleton} aria-hidden>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className={styles.skRow}>
          <span className={`skeleton ${styles.skThumb}`} />
          <span className={styles.skLines}>
            <span className={`skeleton ${styles.skLine}`} style={{ width: '94%' }} />
            <span className={`skeleton ${styles.skLine}`} style={{ width: '70%' }} />
            <span className={`skeleton ${styles.skLine}`} style={{ width: '45%' }} />
          </span>
        </div>
      ))}
    </div>
  )
}
