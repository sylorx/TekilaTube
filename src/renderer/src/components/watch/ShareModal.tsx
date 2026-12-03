import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Check, Copy, ExternalLink, Link2, Share2 } from 'lucide-react'
import { useT } from '../../i18n'
import { useSetting } from '../../store/settings'
import { toast } from '../../store/ui'
import { copyText } from '../../lib/clipboard'
import { formatDuration } from '../../lib/format'
import { invidiousVideoUrl, openExternal, youtubeShortUrl, youtubeVideoUrl } from '../../lib/links'
import { getPlayerTime, usePlayerStore } from '../../player/store'
import Modal from '../ui/Modal'
import Toggle from '../ui/Toggle'
import IconButton from '../ui/IconButton'
import styles from './ShareModal.module.css'

export interface ShareModalProps {
  open: boolean
  onClose(): void
  videoId: string
  title: string
  /** YouTube playlist the video is being watched in (not local playlists) */
  playlistId?: string
}

interface LinkRow {
  key: string
  label: string
  url: string
}

export default function ShareModal({ open, onClose, videoId, title, playlistId }: ShareModalProps): ReactNode {
  const t = useT()
  const instance = useSetting('invidiousInstance')
  const [time, setTime] = useState(0)
  const [withTime, setWithTime] = useState(false)
  const [withList, setWithList] = useState(false)
  const [copied, setCopied] = useState<string | null>(null)

  // Snapshot the playback position each time the dialog opens.
  useEffect(() => {
    if (!open) return
    const cur = usePlayerStore.getState().current
    const now = cur && cur.details.id === videoId ? Math.floor(getPlayerTime()) : 0
    setTime(now)
    setWithTime(false)
    setWithList(false)
    setCopied(null)
  }, [open, videoId])

  const at = withTime && time > 0 ? time : undefined

  const rows: LinkRow[] = useMemo(() => {
    const listSuffix = withList && playlistId ? `&list=${encodeURIComponent(playlistId)}` : ''
    const shortList = withList && playlistId ? `${at ? '&' : '?'}list=${encodeURIComponent(playlistId)}` : ''
    return [
      { key: 'youtube', label: t('watch.share.youtube'), url: youtubeVideoUrl(videoId, at) + listSuffix },
      { key: 'short', label: t('watch.share.short'), url: youtubeShortUrl(videoId, at) + shortList },
      { key: 'invidious', label: t('watch.share.invidious'), url: invidiousVideoUrl(instance, videoId, at) + listSuffix }
    ]
  }, [t, videoId, at, instance, withList, playlistId])

  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(null), 1800)
    return () => window.clearTimeout(timer)
  }, [copied])

  const copy = async (row: LinkRow): Promise<void> => {
    try {
      await copyText(row.url)
      setCopied(row.key)
      toast(t('watch.share.copied'), { type: 'success', duration: 2200 })
    } catch {
      toast(t('watch.share.copyFailed'), { type: 'error' })
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('watch.share.title')}
      subtitle={<span className={styles.subtitle}>{title}</span>}
      icon={<Share2 size={18} />}
      width={560}
    >
      <div className={styles.body}>
        <ul className={styles.rows}>
          {rows.map((row) => (
            <li key={row.key} className={styles.row}>
              <span className={styles.rowLabel}>
                <Link2 size={14} aria-hidden />
                {row.label}
              </span>
              <div className={styles.field}>
                <input
                  className={styles.input}
                  value={row.url}
                  readOnly
                  spellCheck={false}
                  aria-label={row.label}
                  onFocus={(e) => e.currentTarget.select()}
                />
                <IconButton
                  label={t('watch.share.openLink')}
                  icon={<ExternalLink size={16} />}
                  size="sm"
                  onClick={() => openExternal(row.url)}
                />
                <button
                  type="button"
                  className={`${styles.copy} ${copied === row.key ? styles.copyDone : ''}`}
                  onClick={() => void copy(row)}
                >
                  {copied === row.key ? <Check size={15} /> : <Copy size={15} />}
                  <span>{copied === row.key ? t('common.copied') : t('common.copy')}</span>
                </button>
              </div>
            </li>
          ))}
        </ul>
        <div className={styles.options}>
          <Toggle
            checked={withTime}
            onChange={setWithTime}
            disabled={time <= 0}
            label={t('watch.share.startAt', { time: formatDuration(time) })}
            description={time <= 0 ? t('watch.share.startAtHint') : undefined}
          />
          {playlistId && <Toggle checked={withList} onChange={setWithList} label={t('watch.share.withPlaylist')} />}
        </div>
      </div>
    </Modal>
  )
}
