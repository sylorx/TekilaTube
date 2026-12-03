import { useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { AppWindow, Ban, Clock, Copy, Download, ExternalLink, Eye, EyeOff, Headphones, Heart, HeartOff, Link as LinkIcon, ListOrdered, ListPlus, ListStart, Play, Save, Trash, CircleUserRound, ShieldCheck, ShieldOff, DownloadCloud, SquarePlus } from 'lucide-react'
import type { ChannelSummary, PlaylistSummary, VideoSummary } from '@shared/types'
import { api, cleanIpcError } from './api'
import { copyText } from './clipboard'
import {
  invidiousChannelUrl,
  invidiousPlaylistUrl,
  invidiousVideoUrl,
  watchRoute,
  youtubeChannelUrl,
  youtubePlaylistUrl,
  youtubeShortUrl,
  youtubeVideoUrl
} from './links'
import { useT, type TFunction } from '../i18n'
import { getSettings, updateSettings } from '../store/settings'
import { FAVORITES_ID, WATCH_LATER_ID, toPlaylistVideo, useLibrary } from '../store/library'
import { useTabs } from '../store/tabs'
import { confirmDialog, openAddToPlaylist, toast, type MenuItem } from '../store/ui'

// ============================================================================
// Shared context-menu builders for videos, channels and playlists.
// ============================================================================

/** Window event the player listens to for "add to queue". detail: VideoSummary */
export const ENQUEUE_EVENT = 'tubes:enqueue'
/** Window event dispatched by DescriptionText timestamps when no onTimestamp handler is given. detail: seconds */
export const SEEK_EVENT = 'tubes:seek'

export function enqueueVideo(video: VideoSummary, next = false): void {
  window.dispatchEvent(new CustomEvent<VideoSummary & { __playNext?: boolean }>(ENQUEUE_EVENT, { detail: { ...video, __playNext: next } }))
}

const ICON = 16

async function copyWithToast(text: string, t: TFunction): Promise<void> {
  try {
    await copyText(text)
    toast(t('menu.linkCopied'), { type: 'success', duration: 2500 })
  } catch {
    toast(t('menu.copyFailed'), { type: 'error' })
  }
}

export async function blockChannelWithConfirm(id: string, name: string, t: TFunction): Promise<void> {
  const ok = await confirmDialog({
    title: t('menu.blockTitle', { name }),
    message: t('menu.blockMessage'),
    confirmLabel: t('menu.blockConfirm'),
    danger: true
  })
  if (!ok) return
  useLibrary.getState().blockChannel(id, name)
  toast(t('menu.blocked', { name }), {
    type: 'success',
    action: { label: t('common.undo'), onClick: () => useLibrary.getState().unblockChannel(id) }
  })
}

export interface VideoMenuOptions {
  onRemove?(): void
  removeLabel?: string
  playlist?: { id: string; index: number; local?: boolean }
  hideChannel?: boolean
  extra?: MenuItem[]
  /** current playback time, adds "copy link at current time" */
  currentTime?: number
}

/** Returns a builder producing the ⋮ / right-click menu for a video (reads live library state). */
export function useVideoMenu(): (video: VideoSummary, opts?: VideoMenuOptions) => MenuItem[] {
  const t = useT()
  const navigate = useNavigate()
  return useCallback(
    (video: VideoSummary, opts?: VideoMenuOptions): MenuItem[] => {
      const lib = useLibrary.getState()
      const settings = getSettings()
      const inWatchLater = lib.isInPlaylist(WATCH_LATER_ID, video.id)
      const inFavorites = lib.isInPlaylist(FAVORITES_ID, video.id)
      const hist = lib.getHistory(video.id)
      const duration = video.duration || hist?.duration
      const watched = !!hist && !!duration && hist.position >= duration * 0.9
      const blocked = lib.isBlocked(video.channelId)

      const items: MenuItem[] = [
        {
          label: inWatchLater ? t('menu.removeWatchLater') : t('menu.watchLater'),
          icon: <Clock size={ICON} />,
          checked: inWatchLater,
          onClick: () => {
            const l = useLibrary.getState()
            if (l.isInPlaylist(WATCH_LATER_ID, video.id)) {
              l.removeFromPlaylist(WATCH_LATER_ID, video.id)
              toast(t('menu.removedWatchLater'), {
                action: { label: t('common.undo'), onClick: () => useLibrary.getState().addToPlaylist(WATCH_LATER_ID, video) }
              })
            } else {
              l.addToPlaylist(WATCH_LATER_ID, video)
              toast(t('menu.addedWatchLater'), {
                type: 'success',
                action: { label: t('common.undo'), onClick: () => useLibrary.getState().removeFromPlaylist(WATCH_LATER_ID, video.id) }
              })
            }
          }
        },
        {
          label: inFavorites ? t('menu.removeFavorite') : t('menu.addFavorite'),
          icon: inFavorites ? <HeartOff size={ICON} /> : <Heart size={ICON} />,
          onClick: () => {
            const l = useLibrary.getState()
            if (l.isInPlaylist(FAVORITES_ID, video.id)) {
              l.removeFromPlaylist(FAVORITES_ID, video.id)
              toast(t('menu.removedFavorite'))
            } else {
              l.addToPlaylist(FAVORITES_ID, video)
              toast(t('menu.addedFavorite'), { type: 'success' })
            }
          }
        },
        { label: t('menu.addToPlaylist'), icon: <ListPlus size={ICON} />, onClick: () => openAddToPlaylist(video) },
        {
          label: t('menu.addToQueue'),
          icon: <ListOrdered size={ICON} />,
          onClick: () => {
            enqueueVideo(video)
            toast(t('menu.addedToQueue'), { type: 'success', duration: 2500 })
          }
        },
        {
          label: t('x.queue.playNext'),
          icon: <ListStart size={ICON} />,
          onClick: () => enqueueVideo(video, true)
        },
        {
          label: t('x.tabs.openInTab'),
          icon: <SquarePlus size={ICON} />,
          divider: true,
          onClick: () => useTabs.getState().open(watchRoute(video.id), true)
        },
        {
          label: t('menu.openInNewWindow'),
          icon: <AppWindow size={ICON} />,
          onClick: () => void api.app.newWindow(watchRoute(video.id))
        }
      ]

      if (video.channelId && !opts?.hideChannel) {
        const cid = video.channelId
        items.push({ label: t('menu.goToChannel'), icon: <CircleUserRound size={ICON} />, onClick: () => navigate(`/channel/${encodeURIComponent(cid)}`) })
      }

      items.push(
        { label: t('menu.openOnYoutube'), icon: <ExternalLink size={ICON} />, onClick: () => void api.app.openExternal(youtubeVideoUrl(video.id)) },
        { label: t('menu.copyLink'), icon: <LinkIcon size={ICON} />, divider: true, onClick: () => void copyWithToast(youtubeVideoUrl(video.id), t) },
        { label: t('menu.copyShortLink'), icon: <LinkIcon size={ICON} />, onClick: () => void copyWithToast(youtubeShortUrl(video.id), t) }
      )
      if (opts?.currentTime && opts.currentTime > 1) {
        const time = opts.currentTime
        items.push({ label: t('menu.copyLinkAtTime'), icon: <Clock size={ICON} />, onClick: () => void copyWithToast(youtubeVideoUrl(video.id, time), t) })
      }
      items.push({
        label: t('menu.copyInvidiousLink'),
        icon: <Copy size={ICON} />,
        onClick: () => void copyWithToast(invidiousVideoUrl(settings.invidiousInstance, video.id), t)
      })

      if (!video.isLive && !video.isUpcoming) {
        const start = (kind: 'video' | 'audio'): void => {
          api.downloads
            .start({ videoId: video.id, title: video.title, kind })
            .then(() =>
              toast(t(kind === 'audio' ? 'menu.downloadAudioStarted' : 'menu.downloadVideoStarted'), {
                type: 'success',
                action: { label: t('menu.showDownloads'), onClick: () => navigate('/downloads') }
              })
            )
            .catch((err: unknown) => toast(t('menu.downloadFailed', { error: cleanIpcError(err) }), { type: 'error' }))
        }
        items.push(
          { label: t('menu.downloadVideo'), icon: <Download size={ICON} />, divider: true, onClick: () => start('video') },
          { label: t('menu.downloadAudio'), icon: <Headphones size={ICON} />, onClick: () => start('audio') }
        )
      }

      items.push(
        watched
          ? {
              label: t('menu.markUnwatched'),
              icon: <EyeOff size={ICON} />,
              divider: true,
              onClick: () => useLibrary.getState().removeHistory(video.id)
            }
          : {
              label: t('menu.markWatched'),
              icon: <Eye size={ICON} />,
              divider: true,
              disabled: !settings.saveWatchHistory,
              onClick: () => {
                const d = video.duration || hist?.duration || 0
                const l = useLibrary.getState()
                l.recordWatch({
                  videoId: video.id,
                  title: video.title,
                  channelId: video.channelId,
                  channelName: video.channelName,
                  thumbnail: video.thumbnails?.[0]?.url,
                  duration: d || undefined,
                  position: d || 1
                })
                if (d) l.updatePosition(video.id, d)
                toast(t('menu.markedWatched'), { type: 'success', duration: 2500 })
              }
            }
      )

      if (opts?.onRemove) {
        const label = opts.removeLabel ?? (opts.playlist?.local ? t('menu.removeFromPlaylist') : t('menu.removeFromHistory'))
        items.push({ label, icon: <Trash size={ICON} />, danger: true, onClick: opts.onRemove })
      }

      if (video.channelId) {
        const cid = video.channelId
        const cname = video.channelName ?? cid
        items.push(
          blocked
            ? { label: t('menu.unblockChannel'), icon: <ShieldCheck size={ICON} />, onClick: () => useLibrary.getState().unblockChannel(cid) }
            : { label: t('menu.blockChannel'), icon: <Ban size={ICON} />, danger: true, onClick: () => void blockChannelWithConfirm(cid, cname, t) }
        )
      }

      if (opts?.extra?.length) {
        const [first, ...rest] = opts.extra
        items.push({ ...first, divider: true }, ...rest)
      }
      return items
    },
    [t, navigate]
  )
}

/** Menu builder for channel cards. */
export function useChannelMenu(): (channel: Pick<ChannelSummary, 'id' | 'name'>) => MenuItem[] {
  const t = useT()
  const navigate = useNavigate()
  return useCallback(
    (channel) => {
      const lib = useLibrary.getState()
      const settings = getSettings()
      const blocked = lib.isBlocked(channel.id)
      const route = `/channel/${encodeURIComponent(channel.id)}`
      return [
        { label: t('menu.openChannel'), icon: <CircleUserRound size={ICON} />, onClick: () => navigate(route) },
        { label: t('x.tabs.openInTab'), icon: <SquarePlus size={ICON} />, onClick: () => useTabs.getState().open(route, true) },
        { label: t('menu.openInNewWindow'), icon: <AppWindow size={ICON} />, onClick: () => void api.app.newWindow(route) },
        { label: t('menu.openOnYoutube'), icon: <ExternalLink size={ICON} />, onClick: () => void api.app.openExternal(youtubeChannelUrl(channel.id)) },
        { label: t('menu.copyLink'), icon: <LinkIcon size={ICON} />, divider: true, onClick: () => void copyWithToast(youtubeChannelUrl(channel.id), t) },
        {
          label: t('menu.copyInvidiousLink'),
          icon: <Copy size={ICON} />,
          onClick: () => void copyWithToast(invidiousChannelUrl(settings.invidiousInstance, channel.id), t)
        },
        settings.autoDownloadChannels?.[channel.id]
          ? {
              label: t('x.autodl.channelOff'),
              icon: <DownloadCloud size={ICON} />,
              divider: true,
              onClick: () => {
                const next = { ...getSettings().autoDownloadChannels }
                delete next[channel.id]
                void updateSettings({ autoDownloadChannels: next })
              }
            }
          : {
              label: t('x.autodl.channelOn'),
              icon: <DownloadCloud size={ICON} />,
              divider: true,
              onClick: () => {
                void updateSettings({ autoDownloadChannels: { ...getSettings().autoDownloadChannels, [channel.id]: channel.name } })
                toast(t('x.autodl.channelAdded', { name: channel.name }))
              }
            },
        settings.sponsorBlockExceptions?.[channel.id]
          ? {
              label: t('x.sbx.enable'),
              icon: <ShieldCheck size={ICON} />,
              divider: true,
              onClick: () => {
                const next = { ...getSettings().sponsorBlockExceptions }
                delete next[channel.id]
                void updateSettings({ sponsorBlockExceptions: next })
              }
            }
          : {
              label: t('x.sbx.disable'),
              icon: <ShieldOff size={ICON} />,
              divider: true,
              onClick: () => {
                void updateSettings({ sponsorBlockExceptions: { ...getSettings().sponsorBlockExceptions, [channel.id]: channel.name } })
                toast(t('x.sbx.disabled', { name: channel.name }))
              }
            },
        blocked
          ? { label: t('menu.unblockChannel'), icon: <ShieldCheck size={ICON} />, divider: true, onClick: () => useLibrary.getState().unblockChannel(channel.id) }
          : {
              label: t('menu.blockChannel'),
              icon: <Ban size={ICON} />,
              danger: true,
              divider: true,
              onClick: () => void blockChannelWithConfirm(channel.id, channel.name, t)
            }
      ]
    },
    [t, navigate]
  )
}

/** Fetches a whole YouTube playlist and stores it as a local playlist. */
export async function savePlaylistLocally(id: string, t: TFunction, open?: (localId: string) => void): Promise<string | null> {
  toast(t('menu.savingPlaylist'), { duration: 2500 })
  try {
    const details = await api.yt.playlist(id)
    const videos = [...details.videos]
    let token = details.continuation
    let pages = 0
    while (token && pages < 60 && videos.length < 5000) {
      const page = await api.yt.playlistContinuation(id, token)
      videos.push(...page.items)
      token = page.continuation && page.continuation !== token ? page.continuation : undefined
      pages++
    }
    const seen = new Set<string>()
    const unique = videos.filter((v) => (seen.has(v.id) ? false : (seen.add(v.id), true)))
    const localId = useLibrary.getState().importPlaylist({
      title: details.title,
      description: details.description,
      videos: unique.map((v) => toPlaylistVideo(v))
    })
    toast(t('menu.playlistSaved', { count: unique.length }), {
      type: 'success',
      action: open ? { label: t('common.open'), onClick: () => open(localId) } : undefined
    })
    return localId
  } catch (err) {
    toast(t('menu.playlistSaveFailed', { error: cleanIpcError(err) }), { type: 'error' })
    return null
  }
}

/** Route for opening a playlist card (mixes open the first video with the list). */
export function playlistRoute(p: Pick<PlaylistSummary, 'id' | 'isMix' | 'firstVideoId'>): string {
  if (p.isMix && p.firstVideoId) return watchRoute(p.firstVideoId, { list: p.id, index: 0 })
  return `/playlist/${encodeURIComponent(p.id)}`
}

/** Menu builder for YouTube playlist cards. */
export function usePlaylistMenu(): (playlist: PlaylistSummary) => MenuItem[] {
  const t = useT()
  const navigate = useNavigate()
  return useCallback(
    (p) => {
      const settings = getSettings()
      const route = playlistRoute(p)
      const items: MenuItem[] = []
      if (p.firstVideoId) {
        const first = p.firstVideoId
        items.push({ label: t('menu.playAll'), icon: <Play size={ICON} />, onClick: () => navigate(watchRoute(first, { list: p.id, index: 0 })) })
      }
      items.push(
        { label: t('x.tabs.openInTab'), icon: <SquarePlus size={ICON} />, onClick: () => useTabs.getState().open(route, true) },
        { label: t('menu.openInNewWindow'), icon: <AppWindow size={ICON} />, onClick: () => void api.app.newWindow(route) },
        { label: t('menu.openOnYoutube'), icon: <ExternalLink size={ICON} />, onClick: () => void api.app.openExternal(youtubePlaylistUrl(p.id)) },
        { label: t('menu.copyLink'), icon: <LinkIcon size={ICON} />, divider: true, onClick: () => void copyWithToast(youtubePlaylistUrl(p.id), t) },
        {
          label: t('menu.copyInvidiousLink'),
          icon: <Copy size={ICON} />,
          onClick: () => void copyWithToast(invidiousPlaylistUrl(settings.invidiousInstance, p.id), t)
        }
      )
      if (!p.isMix) {
        items.push({
          label: t('menu.saveToLibrary'),
          icon: <Save size={ICON} />,
          divider: true,
          onClick: () => void savePlaylistLocally(p.id, t, (localId) => navigate(`/library/${encodeURIComponent(localId)}`))
        })
      }
      if (p.channelId) {
        const cid = p.channelId
        items.push({ label: t('menu.goToChannel'), icon: <CircleUserRound size={ICON} />, onClick: () => navigate(`/channel/${encodeURIComponent(cid)}`) })
      }
      return items
    },
    [t, navigate]
  )
}
