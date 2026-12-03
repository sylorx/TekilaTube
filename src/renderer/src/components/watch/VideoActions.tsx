import { useEffect, useMemo, useState, type MouseEvent, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  AppWindow,
  AudioLines,
  Ban,
  Bookmark,
  BookmarkCheck,
  Captions,
  Clock,
  Copy,
  Download,
  EllipsisVertical,
  ExternalLink,
  Film,
  Globe,
  Heart,
  HeartOff,
  Image as ImageIcon,
  ListPlus,
  Share2,
  ThumbsDown,
  ThumbsUp
} from 'lucide-react'
import type { DislikeData, DownloadKind, DownloadRequest, VideoDetails } from '@shared/types'
import { useT, type TFunction } from '../../i18n'
import { useSettings } from '../../store/settings'
import { FAVORITES_ID, WATCH_LATER_ID, useLibrary } from '../../store/library'
import { openAddToPlaylist, openContextMenuAt, toast, type MenuItem } from '../../store/ui'
import { api, cleanIpcError } from '../../lib/api'
import { copyText } from '../../lib/clipboard'
import { formatBytes, formatCount, formatNumber } from '../../lib/format'
import { invidiousVideoUrl, openExternal, watchRoute, youtubeVideoUrl } from '../../lib/links'
import { blockChannelWithConfirm } from '../../lib/menus'
import { getPlayerTime, usePlayerStore } from '../../player/store'
import Tooltip from '../ui/Tooltip'
import ShareModal from './ShareModal'
import { cx, detailsToSummary } from './watchUtils'
import styles from './VideoActions.module.css'

export interface VideoActionsProps {
  details: VideoDetails
  /** display title (DeArrow aware) used for downloads / share dialog */
  title: string
  playlistId?: string
  localPlaylist?: boolean
}

const ICON = 16

interface QualityOption {
  height: number
  fps?: number
  hdr?: boolean
  size?: number
}

/** Unique video heights (highest first) with an approximate size (video + best audio). */
function qualityOptions(details: VideoDetails): QualityOption[] {
  const formats = details.streams?.formats ?? []
  const audioSizes = formats.filter((f) => f.type === 'audio' && f.contentLength).map((f) => f.contentLength as number)
  const bestAudio = audioSizes.length ? Math.max(...audioSizes) : 0
  const byHeight = new Map<number, QualityOption>()
  for (const f of formats) {
    if ((f.type !== 'video' && f.type !== 'muxed') || !f.height) continue
    const size = f.contentLength ? f.contentLength + (f.type === 'video' ? bestAudio : 0) : undefined
    const prev = byHeight.get(f.height)
    if (!prev) {
      byHeight.set(f.height, { height: f.height, fps: f.fps, hdr: f.hdr, size })
    } else {
      byHeight.set(f.height, {
        height: f.height,
        fps: Math.max(prev.fps ?? 0, f.fps ?? 0) || undefined,
        hdr: prev.hdr || f.hdr,
        size: prev.size !== undefined && size !== undefined ? Math.min(prev.size, size) : (prev.size ?? size)
      })
    }
  }
  return [...byHeight.values()].sort((a, b) => b.height - a.height)
}

function qualityLabel(q: QualityOption): string {
  return `${q.height}p${q.fps && q.fps > 30 ? Math.round(q.fps) : ''}${q.hdr ? ' HDR' : ''}`
}

async function copyWithToast(text: string, t: TFunction, okKey: string): Promise<void> {
  try {
    await copyText(text)
    toast(t(okKey), { type: 'success', duration: 2500 })
  } catch {
    toast(t('watch.share.copyFailed'), { type: 'error' })
  }
}

export default function VideoActions({ details, title, playlistId, localPlaylist }: VideoActionsProps): ReactNode {
  const t = useT()
  const navigate = useNavigate()
  const settings = useSettings()
  const lang = settings.language
  const [shareOpen, setShareOpen] = useState(false)
  const [ryd, setRyd] = useState<DislikeData | null>(null)
  const [rydLoading, setRydLoading] = useState(false)
  const summary = useMemo(() => detailsToSummary(details), [details])
  const savedAnywhere = useLibrary((s) => s.data.playlists.some((p) => p.videos.some((v) => v.id === details.id)))
  const blocked = useLibrary((s) => s.data.blockedChannels.some((b) => b.id === details.channelId))

  // ---- Return YouTube Dislike
  const rydEnabled = settings.returnDislikeEnabled && !settings.hideLikeCounts
  useEffect(() => {
    setRyd(null)
    if (!rydEnabled) return
    let alive = true
    setRydLoading(true)
    api.ryd
      .dislikes(details.id)
      .then((d) => {
        if (alive) setRyd(d)
      })
      .catch(() => {
        if (alive) setRyd(null)
      })
      .finally(() => {
        if (alive) setRydLoading(false)
      })
    return () => {
      alive = false
    }
  }, [details.id, rydEnabled])

  const likes = details.likeCount ?? ryd?.likes
  const dislikes = details.dislikeCount ?? ryd?.dislikes
  const hasRatio = likes !== undefined && dislikes !== undefined && likes + dislikes > 0
  const ratio = hasRatio ? (likes as number) / ((likes as number) + (dislikes as number)) : 0

  // ---- downloads
  const startDownload = async (kind: DownloadKind, extra: Partial<DownloadRequest>, label: string): Promise<void> => {
    try {
      await api.downloads.start({ videoId: details.id, title, kind, ...extra })
      toast(t('watch.download.started', { what: label }), {
        type: 'success',
        action: { label: t('watch.download.open'), onClick: () => navigate('/downloads') }
      })
    } catch (err) {
      toast(t('watch.download.failed', { error: cleanIpcError(err) }), { type: 'error' })
    }
  }

  const downloadMenu = (): MenuItem[] => {
    const items: MenuItem[] = []
    const live = details.isLive || details.isUpcoming
    const qualities = live ? [] : qualityOptions(details)
    if (qualities.length === 0) {
      items.push({
        label: live ? t('watch.download.liveUnavailable') : t('watch.download.bestVideo'),
        icon: <Film size={ICON} />,
        disabled: live,
        onClick: () => void startDownload('video', {}, t('watch.download.video'))
      })
    } else {
      qualities.forEach((q) => {
        const label = qualityLabel(q)
        items.push({
          label: t('watch.download.videoQuality', { quality: label }),
          icon: <Film size={ICON} />,
          hint: q.size ? `~${formatBytes(q.size, lang)}` : undefined,
          onClick: () => void startDownload('video', { maxHeight: q.height }, label)
        })
      })
    }
    items.push({
      label: t('watch.download.audio'),
      icon: <AudioLines size={ICON} />,
      divider: true,
      disabled: live,
      onClick: () => void startDownload('audio', {}, t('watch.download.audioShort'))
    })
    items.push({
      label: t('watch.download.thumbnail'),
      icon: <ImageIcon size={ICON} />,
      onClick: () => void startDownload('thumbnail', {}, t('watch.download.thumbnailShort'))
    })
    details.captions.forEach((c, i) => {
      const name = c.isAutoGenerated ? t('watch.download.autoCaption', { label: c.label }) : c.label
      items.push({
        label: t('watch.download.subtitle', { label: name }),
        icon: <Captions size={ICON} />,
        divider: i === 0,
        onClick: () => void startDownload('subtitle', { languageCode: c.languageCode }, name)
      })
    })
    items.push({
      label: t('watch.download.showDownloads'),
      icon: <Download size={ICON} />,
      divider: true,
      onClick: () => navigate('/downloads')
    })
    return items
  }

  // ---- save
  const toggleBuiltin = (id: string, addedKey: string, removedKey: string): void => {
    const lib = useLibrary.getState()
    if (lib.isInPlaylist(id, details.id)) {
      lib.removeFromPlaylist(id, details.id)
      toast(t(removedKey), { action: { label: t('common.undo'), onClick: () => useLibrary.getState().addToPlaylist(id, summary) } })
    } else {
      lib.addToPlaylist(id, summary)
      toast(t(addedKey), {
        type: 'success',
        action: { label: t('common.undo'), onClick: () => useLibrary.getState().removeFromPlaylist(id, details.id) }
      })
    }
  }

  const saveMenu = (): MenuItem[] => {
    const lib = useLibrary.getState()
    const fav = lib.isInPlaylist(FAVORITES_ID, details.id)
    const later = lib.isInPlaylist(WATCH_LATER_ID, details.id)
    const custom = lib.data.playlists.filter((p) => !p.protected && p.videos.some((v) => v.id === details.id)).length
    return [
      {
        label: fav ? t('watch.save.removeFavorite') : t('watch.save.favorite'),
        icon: fav ? <HeartOff size={ICON} /> : <Heart size={ICON} />,
        checked: fav,
        onClick: () => toggleBuiltin(FAVORITES_ID, 'watch.save.addedFavorite', 'watch.save.removedFavorite')
      },
      {
        label: later ? t('watch.save.removeWatchLater') : t('watch.save.watchLater'),
        icon: <Clock size={ICON} />,
        checked: later,
        onClick: () => toggleBuiltin(WATCH_LATER_ID, 'watch.save.addedWatchLater', 'watch.save.removedWatchLater')
      },
      {
        label: t('watch.save.toPlaylist'),
        icon: <ListPlus size={ICON} />,
        divider: true,
        hint: custom > 0 ? t('watch.save.inPlaylists', { count: custom }) : undefined,
        onClick: () => openAddToPlaylist(summary)
      }
    ]
  }

  // ---- more
  const moreMenu = (): MenuItem[] => {
    const items: MenuItem[] = [
      {
        label: t('watch.more.copyLink'),
        icon: <Copy size={ICON} />,
        onClick: () => void copyWithToast(youtubeVideoUrl(details.id), t, 'watch.share.copied')
      },
      {
        label: t('watch.more.copyLinkAtTime'),
        icon: <Clock size={ICON} />,
        disabled: details.isLive,
        onClick: () => {
          const cur = usePlayerStore.getState().current
          const time = cur && cur.details.id === details.id ? getPlayerTime() : 0
          void copyWithToast(youtubeVideoUrl(details.id, time), t, 'watch.share.copied')
        }
      },
      {
        label: t('watch.more.copyId'),
        icon: <Copy size={ICON} />,
        hint: details.id,
        onClick: () => void copyWithToast(details.id, t, 'watch.more.idCopied')
      },
      {
        label: t('watch.more.openInvidious'),
        icon: <Globe size={ICON} />,
        divider: true,
        onClick: () => openExternal(invidiousVideoUrl(settings.invidiousInstance, details.id))
      },
      {
        label: t('watch.more.copyInvidious'),
        icon: <Copy size={ICON} />,
        onClick: () => void copyWithToast(invidiousVideoUrl(settings.invidiousInstance, details.id), t, 'watch.share.copied')
      }
    ]
    if (details.channelId) {
      items.push(
        blocked
          ? {
              label: t('watch.more.unblockChannel', { name: details.channelName }),
              icon: <Ban size={ICON} />,
              divider: true,
              onClick: () => {
                useLibrary.getState().unblockChannel(details.channelId)
                toast(t('watch.more.unblocked', { name: details.channelName }), { type: 'success' })
              }
            }
          : {
              label: t('watch.more.blockChannel', { name: details.channelName }),
              icon: <Ban size={ICON} />,
              danger: true,
              divider: true,
              onClick: () => void blockChannelWithConfirm(details.channelId, details.channelName, t)
            }
      )
    }
    return items
  }

  const openMenu = (e: MouseEvent<HTMLButtonElement>, items: () => MenuItem[]): void => {
    openContextMenuAt(e.currentTarget, items(), 'left')
  }

  const newWindowRoute = (): string => {
    const cur = usePlayerStore.getState().current
    const time = cur && cur.details.id === details.id && !details.isLive ? getPlayerTime() : 0
    return watchRoute(details.id, { time, list: playlistId, local: localPlaylist })
  }

  const likeTitle =
    likes !== undefined
      ? t('watch.likes.likesFull', { count: formatNumber(likes, lang) }) +
        (dislikes !== undefined ? ` · ${t('watch.likes.dislikesFull', { count: formatNumber(dislikes, lang) })}` : '')
      : undefined

  return (
    <div className={styles.actions} role="toolbar" aria-label={t('watch.actions.label')}>
      {!settings.hideLikeCounts && (likes !== undefined || dislikes !== undefined || rydLoading) && (
        <Tooltip label={likeTitle ?? t('watch.likes.loading')} placement="bottom">
          <div className={styles.likeGroup} aria-label={likeTitle}>
            <div className={styles.likePill}>
              <span className={styles.likeSide}>
                <ThumbsUp size={ICON} aria-hidden />
                <span className="tabular-nums">{likes !== undefined ? formatCount(likes, lang) : '–'}</span>
              </span>
              {(rydEnabled || details.dislikeCount !== undefined) && (
                <>
                  <span className={styles.likeSep} aria-hidden />
                  <span className={styles.likeSide}>
                    <ThumbsDown size={ICON} aria-hidden />
                    <span className={cx('tabular-nums', rydLoading && dislikes === undefined && styles.pending)}>
                      {dislikes !== undefined ? formatCount(dislikes, lang) : rydLoading ? '···' : '–'}
                    </span>
                  </span>
                </>
              )}
            </div>
            {hasRatio && (
              <div className={styles.ratio} aria-hidden>
                <span className={styles.ratioFill} style={{ width: `${(ratio * 100).toFixed(1)}%` }} />
              </div>
            )}
          </div>
        </Tooltip>
      )}

      <button type="button" className={styles.action} aria-label={t('watch.actions.share')} onClick={() => setShareOpen(true)}>
        <Share2 size={ICON} aria-hidden />
        <span className={styles.actionLabel}>{t('watch.actions.share')}</span>
      </button>

      <button
        type="button"
        className={cx(styles.action, savedAnywhere && styles.actionActive)}
        aria-label={savedAnywhere ? t('watch.actions.saved') : t('watch.actions.save')}
        aria-haspopup="menu"
        onClick={(e) => openMenu(e, saveMenu)}
      >
        {savedAnywhere ? <BookmarkCheck size={ICON} aria-hidden /> : <Bookmark size={ICON} aria-hidden />}
        <span className={styles.actionLabel}>{savedAnywhere ? t('watch.actions.saved') : t('watch.actions.save')}</span>
      </button>

      <button
        type="button"
        className={styles.action}
        aria-label={t('watch.actions.download')}
        aria-haspopup="menu"
        onClick={(e) => openMenu(e, downloadMenu)}
      >
        <Download size={ICON} aria-hidden />
        <span className={styles.actionLabel}>{t('watch.actions.download')}</span>
      </button>

      <Tooltip label={t('watch.actions.newWindow')} placement="bottom">
        <button
          type="button"
          className={cx(styles.action, styles.iconOnly)}
          aria-label={t('watch.actions.newWindow')}
          onClick={() => void api.app.newWindow(newWindowRoute())}
        >
          <AppWindow size={ICON} aria-hidden />
        </button>
      </Tooltip>

      <Tooltip label={t('watch.actions.openYoutube')} placement="bottom">
        <button
          type="button"
          className={cx(styles.action, styles.iconOnly)}
          aria-label={t('watch.actions.openYoutube')}
          onClick={() => {
            const cur = usePlayerStore.getState().current
            const time = cur && cur.details.id === details.id && !details.isLive ? getPlayerTime() : 0
            openExternal(youtubeVideoUrl(details.id, time))
          }}
        >
          <ExternalLink size={ICON} aria-hidden />
        </button>
      </Tooltip>

      <Tooltip label={t('watch.actions.more')} placement="bottom">
        <button
          type="button"
          className={cx(styles.action, styles.iconOnly)}
          aria-label={t('watch.actions.more')}
          aria-haspopup="menu"
          onClick={(e) => openMenu(e, moreMenu)}
        >
          <EllipsisVertical size={ICON} aria-hidden />
        </button>
      </Tooltip>

      <ShareModal
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        videoId={details.id}
        title={title}
        playlistId={localPlaylist ? undefined : playlistId}
      />
    </div>
  )
}
