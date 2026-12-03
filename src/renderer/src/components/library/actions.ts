import type { NavigateFunction } from 'react-router-dom'
import type { UserPlaylist } from '@shared/types'
import type { TFunction } from '../../i18n'
import { api, cleanIpcError } from '../../lib/api'
import { watchRoute } from '../../lib/links'
import { useLibrary } from '../../store/library'
import { confirmDialog, toast } from '../../store/ui'
import { usePlayerStore } from '../../player/store'
import {
  duplicatePlaylist,
  exportFileName,
  importParsedPlaylists,
  parsePlaylistFile,
  playlistName,
  restorePlaylist,
  serializePlaylist
} from './libraryOps'

// ============================================================================
// User-facing playlist actions shared by the library pages (toasts, confirms,
// undo, navigation).
// ============================================================================

export function libraryRoute(id: string): string {
  return `/library/${encodeURIComponent(id)}`
}

/** Starts playback of a local playlist (in order, or shuffled from a random item). */
export function playPlaylist(navigate: NavigateFunction, p: Pick<UserPlaylist, 'id' | 'videos'>, opts?: { shuffle?: boolean; index?: number }): void {
  if (!p.videos.length) return
  const shuffle = !!opts?.shuffle
  const index = shuffle ? Math.floor(Math.random() * p.videos.length) : Math.max(0, Math.min(opts?.index ?? 0, p.videos.length - 1))
  usePlayerStore.getState().setShuffle(shuffle)
  navigate(watchRoute(p.videos[index].id, { list: p.id, index, local: true }))
}

export async function exportPlaylist(p: UserPlaylist, t: TFunction): Promise<void> {
  const name = playlistName(p, t)
  try {
    const saved = await api.store.exportFile(exportFileName(name), serializePlaylist(p, name))
    if (saved) toast(t('library.exported', { name }), { type: 'success' })
  } catch (err) {
    toast(t('library.exportFailed', { error: cleanIpcError(err) }), { type: 'error' })
  }
}

export async function importPlaylistsFromFile(t: TFunction, open?: (id: string) => void): Promise<void> {
  let file: { name: string; content: string } | null
  try {
    file = await api.store.importFile([
      { name: t('library.importFilter'), extensions: ['json', 'db'] },
      { name: t('library.importFilterAll'), extensions: ['*'] }
    ])
  } catch (err) {
    toast(t('library.importFailed', { error: cleanIpcError(err) }), { type: 'error' })
    return
  }
  if (!file) return
  try {
    const parsed = parsePlaylistFile(file.content)
    const result = importParsedPlaylists(parsed)
    const lastId = result.lastId
    toast(
      result.playlists === 1
        ? t('library.importedOne', { name: parsed[0].title, count: result.videos })
        : t('library.importedMany', { count: result.playlists, videos: result.videos }),
      {
        type: 'success',
        action: open && lastId && result.playlists === 1 ? { label: t('common.open'), onClick: () => open(lastId) } : undefined
      }
    )
  } catch (err) {
    const code = err instanceof Error ? err.message : ''
    const msg = code === 'invalid-json' ? t('library.importInvalid') : code === 'no-playlists' ? t('library.importEmpty') : cleanIpcError(err)
    toast(t('library.importFailed', { error: msg }), { type: 'error' })
  }
}

/** Deletes a (non built-in) playlist after confirmation; offers undo. Resolves true when deleted. */
export async function deletePlaylistWithConfirm(p: UserPlaylist, t: TFunction): Promise<boolean> {
  if (p.protected) return false
  const ok = await confirmDialog({
    title: t('library.deleteTitle', { name: p.title }),
    message: p.videos.length ? t('library.deleteMessage', { count: p.videos.length }) : t('library.deleteMessageEmpty'),
    confirmLabel: t('common.delete'),
    danger: true
  })
  if (!ok) return false
  const index = useLibrary.getState().data.playlists.findIndex((x) => x.id === p.id)
  const snapshot = useLibrary.getState().data.playlists[index] ?? p
  useLibrary.getState().deletePlaylist(p.id)
  toast(t('library.deleted', { name: p.title }), {
    action: { label: t('common.undo'), onClick: () => restorePlaylist(snapshot, index) }
  })
  return true
}

export function duplicatePlaylistWithToast(p: UserPlaylist, t: TFunction, open?: (id: string) => void): string | null {
  const name = t('library.copyName', { name: playlistName(p, t) })
  const id = duplicatePlaylist(p.id, name)
  if (id) {
    toast(t('library.duplicated', { name }), {
      type: 'success',
      action: open ? { label: t('common.open'), onClick: () => open(id) } : undefined
    })
  }
  return id
}
