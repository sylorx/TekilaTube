import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Check, Clock, Heart, ListPlus, ListVideo, Plus, Search } from 'lucide-react'
import { useT } from '../i18n'
import { FAVORITES_ID, WATCH_LATER_ID, useLibrary } from '../store/library'
import { closeAddToPlaylist, toast, useUI } from '../store/ui'
import { normalizeForMatch } from '../lib/filters'
import { bestThumbnail, videoThumbnail } from '../lib/thumbnails'
import Modal from './ui/Modal'
import Button from './ui/Button'
import TextInput from './ui/TextInput'
import styles from './AddToPlaylistModal.module.css'

/** "Save to playlist" dialog for local playlists. Mounted once by the shell; opened via openAddToPlaylist(). */
export default function AddToPlaylistModal(): ReactNode {
  const t = useT()
  const video = useUI((s) => s.addToPlaylist)
  const playlists = useLibrary((s) => s.data.playlists)
  const [query, setQuery] = useState('')
  const [creating, setCreating] = useState(false)
  const [newTitle, setNewTitle] = useState('')
  const newRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (video) {
      setQuery('')
      setCreating(false)
      setNewTitle('')
    }
  }, [video])

  useEffect(() => {
    if (creating) requestAnimationFrame(() => newRef.current?.focus())
  }, [creating])

  const sorted = useMemo(() => {
    const builtins = playlists.filter((p) => p.id === FAVORITES_ID || p.id === WATCH_LATER_ID)
    const rest = playlists.filter((p) => p.id !== FAVORITES_ID && p.id !== WATCH_LATER_ID).sort((a, b) => b.updatedAt - a.updatedAt)
    const all = [...builtins, ...rest]
    const q = normalizeForMatch(query.trim())
    return q ? all.filter((p) => normalizeForMatch(p.title).includes(q)) : all
  }, [playlists, query])

  if (!video) return <Modal open={false} onClose={closeAddToPlaylist} />

  const displayTitle = (id: string, title: string): string =>
    id === FAVORITES_ID ? t('playlistModal.favorites') : id === WATCH_LATER_ID ? t('playlistModal.watchLater') : title

  const toggle = (id: string, title: string): void => {
    const lib = useLibrary.getState()
    if (lib.isInPlaylist(id, video.id)) {
      lib.removeFromPlaylist(id, video.id)
      toast(t('playlistModal.removed', { name: displayTitle(id, title) }), { duration: 2500 })
    } else {
      lib.addToPlaylist(id, video)
      toast(t('playlistModal.added', { name: displayTitle(id, title) }), { type: 'success', duration: 2500 })
    }
  }

  const create = (): void => {
    const title = newTitle.trim()
    if (!title) return
    const lib = useLibrary.getState()
    const id = lib.createPlaylist(title)
    lib.addToPlaylist(id, video)
    toast(t('playlistModal.created', { name: title }), { type: 'success' })
    setNewTitle('')
    setCreating(false)
  }

  const thumb = bestThumbnail(video.thumbnails, 160) ?? videoThumbnail(video.id, 'mq')

  return (
    <Modal
      open
      onClose={closeAddToPlaylist}
      title={t('playlistModal.title')}
      icon={<ListPlus />}
      width={460}
      footer={
        <Button variant="primary" onClick={closeAddToPlaylist}>
          {t('common.done')}
        </Button>
      }
    >
      <div className={styles.video}>
        <img src={thumb} alt="" className={styles.videoThumb} referrerPolicy="no-referrer" />
        <div className={styles.videoText}>
          <div className={styles.videoTitle} title={video.title}>
            {video.title}
          </div>
          {video.channelName && <div className={styles.videoChannel}>{video.channelName}</div>}
        </div>
      </div>

      {playlists.length > 8 && (
        <TextInput
          icon={<Search />}
          placeholder={t('playlistModal.search')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onClear={() => setQuery('')}
          size="sm"
          wrapperClassName={styles.search}
        />
      )}

      <ul className={styles.list} role="group" aria-label={t('playlistModal.title')}>
        {sorted.map((p) => {
          const checked = p.videos.some((v) => v.id === video.id)
          const Icon = p.id === FAVORITES_ID ? Heart : p.id === WATCH_LATER_ID ? Clock : ListVideo
          return (
            <li key={p.id}>
              <button
                type="button"
                role="checkbox"
                aria-checked={checked}
                className={`${styles.row} ${checked ? styles.checked : ''}`}
                onClick={() => toggle(p.id, p.title)}
              >
                <span className={styles.box} aria-hidden="true">
                  <Check size={14} strokeWidth={3} />
                </span>
                <Icon size={16} className={styles.rowIcon} />
                <span className={styles.rowTitle}>{displayTitle(p.id, p.title)}</span>
                <span className={styles.rowCount}>{t('playlistModal.count', { count: p.videos.length })}</span>
              </button>
            </li>
          )
        })}
        {sorted.length === 0 && <li className={styles.none}>{t('playlistModal.noMatch')}</li>}
      </ul>

      {creating ? (
        <form
          className={styles.create}
          onSubmit={(e) => {
            e.preventDefault()
            create()
          }}
        >
          <TextInput
            ref={newRef}
            placeholder={t('playlistModal.newPlaceholder')}
            value={newTitle}
            maxLength={150}
            onChange={(e) => setNewTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation()
                e.nativeEvent.stopImmediatePropagation()
                setCreating(false)
              }
            }}
            wrapperClassName={styles.createInput}
          />
          <Button type="submit" variant="primary" disabled={!newTitle.trim()}>
            {t('playlistModal.create')}
          </Button>
        </form>
      ) : (
        <button type="button" className={styles.newBtn} onClick={() => setCreating(true)}>
          <span className={styles.newIcon}>
            <Plus size={16} />
          </span>
          {t('playlistModal.new')}
        </button>
      )}
    </Modal>
  )
}
