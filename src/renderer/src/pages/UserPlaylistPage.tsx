import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  AppWindow,
  ArrowDownUp,
  CheckSquare,
  Copy,
  Download,
  EllipsisVertical,
  FolderInput,
  Library,
  ListX,
  Pin,
  Play,
  Search,
  SearchX,
  Shuffle,
  Trash2,
  X
} from 'lucide-react'
import { useLibraryT } from '../components/library/useLibraryT'
import { useLibrary } from '../store/library'
import { useSetting } from '../store/settings'
import { confirmDialog, openContextMenuAt, toast, type MenuItem } from '../store/ui'
import { usePlayerStore } from '../player/store'
import { normalizeForMatch } from '../lib/filters'
import { formatDate, formatNumber, timeAgo } from '../lib/format'
import { bestThumbnail } from '../lib/thumbnails'
import { api } from '../lib/api'
import { MAIN_SCROLL_ID } from '../layout/Layout'
import InfiniteScroll from '../components/InfiniteScroll'
import { EmptyState } from '../components/states/EmptyState'
import Button from '../components/ui/Button'
import IconButton from '../components/ui/IconButton'
import Select from '../components/ui/Select'
import TextInput from '../components/ui/TextInput'
import PlaylistCover from '../components/library/PlaylistCover'
import InlineEdit from '../components/library/InlineEdit'
import PlaylistItemRow, { type DropSide } from '../components/library/PlaylistItemRow'
import PlaylistPickerModal, { type TransferMode } from '../components/library/PlaylistPickerModal'
import { DESCRIPTION_MAX, TITLE_MAX } from '../components/library/PlaylistFormModal'
import {
  compareText,
  copyVideosToPlaylist,
  formatLongDuration,
  moveVideosToPlaylist,
  playlistName,
  readPref,
  removeManyFromPlaylist,
  setPlaylistVideos,
  totalDuration,
  writePref,
  type PlaylistVideo
} from '../components/library/libraryOps'
import { deletePlaylistWithConfirm, duplicatePlaylistWithToast, exportPlaylist, libraryRoute, playPlaylist } from '../components/library/actions'
import styles from './UserPlaylistPage.module.css'

const SORTS = ['custom', 'addedDesc', 'addedAsc', 'title', 'channel', 'durationDesc', 'durationAsc'] as const
type Sort = (typeof SORTS)[number]
const PAGE = 200
const ICON = 16

interface Entry {
  video: PlaylistVideo
  index: number
}

export default function UserPlaylistPage(): ReactNode {
  const t = useLibraryT()
  const lang = useSetting('language')
  const navigate = useNavigate()
  const { id: rawId = '' } = useParams()
  const id = decodeURIComponent(rawId)
  const loaded = useLibrary((s) => s.loaded)
  const playlist = useLibrary((s) => s.data.playlists.find((p) => p.id === id))
  const activeVideoId = usePlayerStore((s) => (s.queue?.id === id && s.current ? s.current.details.id : undefined))

  const [sort, setSort] = useState<Sort>(() => readPref('playlistSort', SORTS, 'custom'))
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(PAGE)
  const [selectMode, setSelectMode] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const [picker, setPicker] = useState<TransferMode | null>(null)
  const lastClicked = useRef<number | null>(null)

  // drag & drop
  const [dragFrom, setDragFrom] = useState<number | null>(null)
  const [dropAt, setDropAt] = useState<{ index: number; side: DropSide } | null>(null)
  const dragRef = useRef<number | null>(null)

  useEffect(() => {
    setLimit(PAGE)
  }, [query, sort])

  // ---- derived list -------------------------------------------------------------------
  const entries: Entry[] = useMemo(() => {
    if (!playlist) return []
    let list = playlist.videos.map((video, index) => ({ video, index }))
    const q = normalizeForMatch(query.trim())
    if (q) {
      const words = q.split(/\s+/).filter(Boolean)
      list = list.filter(({ video }) => {
        const hay = normalizeForMatch(`${video.title} ${video.channelName ?? ''}`)
        return words.every((w) => hay.includes(w))
      })
    }
    const dur = (e: Entry): number => e.video.duration ?? 0
    switch (sort) {
      case 'addedDesc':
        list.sort((a, b) => b.video.addedAt - a.video.addedAt || b.index - a.index)
        break
      case 'addedAsc':
        list.sort((a, b) => a.video.addedAt - b.video.addedAt || a.index - b.index)
        break
      case 'title':
        list.sort((a, b) => compareText(a.video.title, b.video.title, lang))
        break
      case 'channel':
        list.sort((a, b) => compareText(a.video.channelName ?? '', b.video.channelName ?? '', lang) || a.index - b.index)
        break
      case 'durationDesc':
        list.sort((a, b) => dur(b) - dur(a))
        break
      case 'durationAsc':
        list.sort((a, b) => (dur(a) || Infinity) - (dur(b) || Infinity))
        break
      default:
        break
    }
    return list
  }, [playlist, query, sort, lang])

  const reorderable = sort === 'custom' && !query.trim() && !selectMode && entries.length > 1
  const visible = entries.slice(0, limit)

  // drop selections of videos that no longer exist
  useEffect(() => {
    if (!playlist || selected.size === 0) return
    const ids = new Set(playlist.videos.map((v) => v.id))
    let changed = false
    const next = new Set<string>()
    for (const s of selected) {
      if (ids.has(s)) next.add(s)
      else changed = true
    }
    if (changed) setSelected(next)
  }, [playlist, selected])

  const exitSelect = useCallback(() => {
    setSelectMode(false)
    setSelected(new Set())
    lastClicked.current = null
  }, [])

  // keyboard: Escape leaves selection mode, Ctrl+A selects all visible
  useEffect(() => {
    if (!selectMode) return
    const onKey = (e: KeyboardEvent): void => {
      const target = e.target as HTMLElement | null
      const typing = !!target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      if (e.key === 'Escape' && !typing && !document.querySelector('[role="dialog"]')) {
        e.preventDefault()
        exitSelect()
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && !typing) {
        e.preventDefault()
        setSelected(new Set(entries.map((x) => x.video.id)))
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [selectMode, entries, exitSelect])

  // ---- actions -----------------------------------------------------------------------
  const changeSort = (s: Sort): void => {
    setSort(s)
    writePref('playlistSort', s)
  }

  const removeOne = useCallback(
    (video: PlaylistVideo, index: number) => {
      useLibrary.getState().removeFromPlaylist(id, video.id)
      toast(t('library.removedFromPlaylist'), {
        action: {
          label: t('common.undo'),
          onClick: () => {
            const cur = useLibrary.getState().data.playlists.find((p) => p.id === id)
            if (!cur || cur.videos.some((v) => v.id === video.id)) return
            const videos = [...cur.videos]
            videos.splice(Math.min(index, videos.length), 0, video)
            setPlaylistVideos(id, videos)
          }
        }
      })
    },
    [id, t]
  )

  const toggleSelect = useCallback(
    (videoId: string, index: number, range: boolean) => {
      setSelected((prev) => {
        const next = new Set(prev)
        const pos = entries.findIndex((e) => e.index === index)
        if (range && lastClicked.current !== null && pos >= 0) {
          const from = entries.findIndex((e) => e.index === lastClicked.current)
          if (from >= 0) {
            const [a, b] = from < pos ? [from, pos] : [pos, from]
            for (let i = a; i <= b; i++) next.add(entries[i].video.id)
            return next
          }
        }
        if (next.has(videoId)) next.delete(videoId)
        else next.add(videoId)
        return next
      })
      lastClicked.current = index
    },
    [entries]
  )

  const removeSelected = async (): Promise<void> => {
    if (!playlist || !selected.size) return
    const ok = await confirmDialog({
      title: t('library.removeSelectedTitle', { count: selected.size }),
      message: t('library.removeSelectedMessage', { name: playlistName(playlist, t) }),
      confirmLabel: t('common.remove'),
      danger: true
    })
    if (!ok) return
    const snapshot = playlist.videos
    const count = selected.size
    removeManyFromPlaylist(id, [...selected])
    exitSelect()
    toast(t('library.removedMany', { count }), {
      type: 'success',
      action: { label: t('common.undo'), onClick: () => setPlaylistVideos(id, snapshot) }
    })
  }

  const transfer = (targetId: string, mode: TransferMode): void => {
    const ids = [...selected]
    const target = useLibrary.getState().data.playlists.find((p) => p.id === targetId)
    const name = target ? playlistName(target, t) : ''
    const added = mode === 'move' ? moveVideosToPlaylist(id, targetId, ids) : copyVideosToPlaylist(id, targetId, ids)
    setPicker(null)
    if (mode === 'move') exitSelect()
    const skipped = ids.length - added
    toast(
      t(mode === 'move' ? 'library.movedTo' : 'library.copiedTo', { count: ids.length, name }) +
        (skipped > 0 ? ` ${t('library.alreadyThere', { count: skipped })}` : ''),
      { type: 'success', action: { label: t('common.open'), onClick: () => navigate(libraryRoute(targetId)) } }
    )
  }

  // ---- drag & drop -----------------------------------------------------------------------
  const onDragStart = useCallback(
    (index: number, e: DragEvent<HTMLElement>) => {
      if (!reorderable) {
        e.preventDefault()
        return
      }
      dragRef.current = index
      setDragFrom(index)
      e.dataTransfer.effectAllowed = 'move'
      e.dataTransfer.setData('application/x-tubes-playlist-item', String(index))
    },
    [reorderable]
  )

  const onDragOver = useCallback((index: number, e: DragEvent<HTMLElement>) => {
    if (dragRef.current === null) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    const rect = e.currentTarget.getBoundingClientRect()
    const side: DropSide = e.clientY < rect.top + rect.height / 2 ? 'before' : 'after'
    setDropAt((prev) => (prev && prev.index === index && prev.side === side ? prev : { index, side }))
  }, [])

  const resetDrag = useCallback(() => {
    dragRef.current = null
    setDragFrom(null)
    setDropAt(null)
  }, [])

  const dropAtRef = useRef(dropAt)
  dropAtRef.current = dropAt

  const onDrop = useCallback(
    (e: DragEvent<HTMLElement>) => {
      const from = dragRef.current
      const target = dropAtRef.current
      if (from === null) return
      e.preventDefault()
      e.stopPropagation()
      if (target) {
        const insertion = target.side === 'before' ? target.index : target.index + 1
        const to = insertion > from ? insertion - 1 : insertion
        if (to !== from) useLibrary.getState().moveInPlaylist(id, from, to)
      }
      resetDrag()
    },
    [id, resetDrag]
  )

  // auto-scroll the main area while dragging near its edges
  useEffect(() => {
    if (dragFrom === null) return
    const scroller = document.getElementById(MAIN_SCROLL_ID)
    if (!scroller) return
    let speed = 0
    let raf = 0
    const tick = (): void => {
      if (speed !== 0) scroller.scrollBy(0, speed)
      raf = requestAnimationFrame(tick)
    }
    const onOver = (e: globalThis.DragEvent): void => {
      const r = scroller.getBoundingClientRect()
      const zone = 80
      if (e.clientY < r.top + zone) speed = -Math.ceil(((r.top + zone - e.clientY) / zone) * 18)
      else if (e.clientY > r.bottom - zone) speed = Math.ceil(((e.clientY - (r.bottom - zone)) / zone) * 18)
      else speed = 0
    }
    raf = requestAnimationFrame(tick)
    document.addEventListener('dragover', onOver)
    return () => {
      cancelAnimationFrame(raf)
      document.removeEventListener('dragover', onOver)
    }
  }, [dragFrom])

  const onKeyboardMove = useCallback(
    (index: number, delta: number) => {
      const len = playlist?.videos.length ?? 0
      if (!len) return
      const to = delta === -Infinity ? 0 : delta === Infinity ? len - 1 : Math.max(0, Math.min(len - 1, index + delta))
      if (to === index) return
      useLibrary.getState().moveInPlaylist(id, index, to)
      requestAnimationFrame(() => {
        document.querySelector<HTMLElement>(`[data-handle-index="${to}"]`)?.focus()
      })
    },
    [id, playlist?.videos.length]
  )

  // ---- render ------------------------------------------------------------------------------
  if (!loaded) {
    return (
      <div className={styles.page}>
        <div className={styles.heroSkeleton}>
          <div className={`skeleton ${styles.skCover}`} />
          <div className={styles.skLines}>
            <div className="skeleton" style={{ width: '40%', height: 28 }} />
            <div className="skeleton" style={{ width: '25%', height: 14 }} />
            <div className="skeleton" style={{ width: '60%', height: 14 }} />
          </div>
        </div>
      </div>
    )
  }

  if (!playlist) {
    return (
      <div className={styles.page}>
        <EmptyState art="library"
          icon={<ListX size={28} />}
          title={t('library.notFoundTitle')}
          description={t('library.notFoundHint')}
          action={
            <Button variant="primary" icon={<Library size={16} />} onClick={() => navigate('/library')}>
              {t('library.backToLibrary')}
            </Button>
          }
        />
      </div>
    )
  }

  const name = playlistName(playlist, t)
  const count = playlist.videos.length
  const seconds = totalDuration(playlist.videos)
  const backdrop = playlist.videos[0] ? bestThumbnail(playlist.videos[0].thumbnails, 320) : undefined

  const headerMenu = (): MenuItem[] => {
    const items: MenuItem[] = [
      { label: t('library.selectVideos'), icon: <CheckSquare size={ICON} />, disabled: !count, onClick: () => setSelectMode(true) },
      { label: t('library.openInNewWindow'), icon: <AppWindow size={ICON} />, onClick: () => void api.app.newWindow(libraryRoute(id)) },
      { label: t('library.duplicate'), icon: <Copy size={ICON} />, divider: true, onClick: () => duplicatePlaylistWithToast(playlist, t, (nid) => navigate(libraryRoute(nid))) },
      { label: t('library.exportJson'), icon: <Download size={ICON} />, onClick: () => void exportPlaylist(playlist, t) }
    ]
    if (count > 0) {
      items.push({
        label: t('library.clearPlaylist'),
        icon: <ListX size={ICON} />,
        danger: true,
        divider: true,
        onClick: () => {
          void (async () => {
            const ok = await confirmDialog({
              title: t('library.clearPlaylistTitle', { name }),
              message: t('library.clearPlaylistMessage', { count }),
              confirmLabel: t('library.clearPlaylistConfirm'),
              danger: true
            })
            if (!ok) return
            const snapshot = playlist.videos
            setPlaylistVideos(id, [])
            toast(t('library.playlistCleared'), { action: { label: t('common.undo'), onClick: () => setPlaylistVideos(id, snapshot) } })
          })()
        }
      })
    }
    if (!playlist.protected) {
      items.push({
        label: t('library.deletePlaylist'),
        icon: <Trash2 size={ICON} />,
        danger: true,
        divider: count === 0,
        onClick: () => {
          void deletePlaylistWithConfirm(playlist, t).then((deleted) => {
            if (deleted) navigate('/library', { replace: true })
          })
        }
      })
    }
    return items
  }

  const allSelected = entries.length > 0 && entries.every((e) => selected.has(e.video.id))

  return (
    <div className={styles.page}>
      {/* ---------- hero ---------- */}
      <section className={styles.hero}>
        {backdrop && (
          <div className={styles.backdrop} aria-hidden="true">
            <img src={backdrop} alt="" referrerPolicy="no-referrer" draggable={false} />
          </div>
        )}
        <div className={styles.heroInner}>
          <PlaylistCover playlist={playlist} variant="hero" className={styles.cover} />
          <div className={styles.info}>
            <span className={styles.kicker}>
              {playlist.protected && <Pin size={12} />}
              {playlist.protected ? t('library.builtinPlaylist') : t('library.localPlaylist')}
            </span>
            <InlineEdit
              as="h1"
              className={styles.title}
              value={name}
              disabled={!!playlist.protected}
              required
              maxLength={TITLE_MAX}
              ariaLabel={t('library.form.name')}
              editHint={t('library.clickToEdit')}
              onSave={(v) => {
                useLibrary.getState().renamePlaylist(id, v, playlist.description)
                toast(t('library.saved'), { type: 'success', duration: 2000 })
              }}
            />
            <InlineEdit
              as="div"
              className={styles.description}
              value={playlist.description ?? ''}
              placeholder={t('library.addDescription')}
              multiline
              maxLength={DESCRIPTION_MAX}
              ariaLabel={t('library.form.description')}
              editHint={t('library.clickToEditMulti')}
              onSave={(v) => useLibrary.getState().renamePlaylist(id, playlist.title, v)}
            />
            <div className={styles.meta}>
              <span>{t('library.videoCount', { count: formatNumber(count, lang) })}</span>
              {seconds > 0 && <span>{formatLongDuration(seconds, t)}</span>}
              <span>{t('library.updated', { time: timeAgo(playlist.updatedAt, lang) })}</span>
              <span>{t('library.createdOn', { date: formatDate(playlist.createdAt, lang) })}</span>
            </div>
            <div className={styles.heroActions}>
              <Button variant="primary" size="lg" icon={<Play size={18} fill="currentColor" />} disabled={!count} onClick={() => playPlaylist(navigate, playlist)}>
                {t('library.playAll')}
              </Button>
              <Button variant="secondary" size="lg" icon={<Shuffle size={18} />} disabled={count < 2} onClick={() => playPlaylist(navigate, playlist, { shuffle: true })}>
                {t('library.shuffle')}
              </Button>
              <IconButton
                label={t('library.moreActions')}
                icon={<EllipsisVertical />}
                variant="solid"
                aria-haspopup="menu"
                onClick={(e) => openContextMenuAt(e.currentTarget, headerMenu(), 'left')}
              />
            </div>
          </div>
        </div>
      </section>

      {count === 0 ? (
        <EmptyState art="library"
          icon={<Play size={28} />}
          title={t('library.emptyPlaylistTitle')}
          description={t('library.emptyPlaylistHint')}
          action={
            <Link to="/subscriptions" className={styles.ctaLink}>
              {t('library.discover')}
            </Link>
          }
        />
      ) : (
        <>
          {/* ---------- toolbar / selection bar ---------- */}
          {selectMode ? (
            <div className={styles.selectBar} role="toolbar" aria-label={t('library.selectionTools')}>
              <IconButton label={t('library.exitSelect')} icon={<X />} size="sm" onClick={exitSelect} />
              <span className={styles.selectCount}>{t('common.selected', { count: selected.size })}</span>
              <Button size="sm" variant="ghost" onClick={() => setSelected(allSelected ? new Set() : new Set(entries.map((e) => e.video.id)))}>
                {allSelected ? t('common.deselectAll') : t('common.selectAll')}
              </Button>
              <div className={styles.selectActions}>
                <Button size="sm" variant="secondary" icon={<FolderInput size={15} />} disabled={!selected.size} onClick={() => setPicker('move')}>
                  {t('library.picker.move')}
                </Button>
                <Button size="sm" variant="secondary" icon={<Copy size={15} />} disabled={!selected.size} onClick={() => setPicker('copy')}>
                  {t('library.picker.copy')}
                </Button>
                <Button size="sm" variant="danger" icon={<Trash2 size={15} />} disabled={!selected.size} onClick={() => void removeSelected()}>
                  {t('common.remove')}
                </Button>
              </div>
            </div>
          ) : (
            <div className={styles.toolbar}>
              <TextInput
                icon={<Search size={16} />}
                value={query}
                placeholder={t('library.searchInPlaylist')}
                aria-label={t('library.searchInPlaylist')}
                onChange={(e) => setQuery(e.target.value)}
                onClear={() => setQuery('')}
                wrapperClassName={styles.search}
                size="sm"
              />
              <div className={styles.toolbarRight}>
                {sort === 'custom' && !query.trim() && count > 1 && <span className={styles.dragHint}>{t('library.dragHint')}</span>}
                <ArrowDownUp size={15} className={styles.sortIcon} aria-hidden="true" />
                <Select<Sort>
                  value={sort}
                  onChange={changeSort}
                  size="sm"
                  ariaLabel={t('common.sortBy')}
                  options={[
                    { value: 'custom', label: t('library.sort.custom'), description: t('library.sort.customHint') },
                    { value: 'addedDesc', label: t('library.sort.addedDesc') },
                    { value: 'addedAsc', label: t('library.sort.addedAsc') },
                    { value: 'title', label: t('library.sort.title') },
                    { value: 'channel', label: t('library.sort.channel') },
                    { value: 'durationDesc', label: t('library.sort.durationDesc') },
                    { value: 'durationAsc', label: t('library.sort.durationAsc') }
                  ]}
                />
                <Button size="sm" variant="ghost" icon={<CheckSquare size={15} />} onClick={() => setSelectMode(true)}>
                  {t('library.select')}
                </Button>
              </div>
            </div>
          )}

          {entries.length === 0 ? (
            <EmptyState art="library"
              compact
              icon={<SearchX size={28} />}
              title={t('library.noVideoMatchTitle')}
              description={t('library.noMatchHint', { query: query.trim() })}
              action={
                <Button variant="secondary" onClick={() => setQuery('')}>
                  {t('library.clearSearch')}
                </Button>
              }
            />
          ) : (
            <ol
              className={`${styles.list} ${dragFrom !== null ? styles.listDragging : ''}`}
              aria-label={name}
              onDragOver={(e) => {
                if (dragRef.current !== null) e.preventDefault()
              }}
              onDrop={onDrop}
            >
              {visible.map((e, i) => (
                <PlaylistItemRow
                  key={e.video.id}
                  video={e.video}
                  index={e.index}
                  position={sort === 'custom' && !query.trim() ? e.index + 1 : i + 1}
                  playlistId={id}
                  reorderable={reorderable}
                  selectMode={selectMode}
                  selected={selected.has(e.video.id)}
                  active={activeVideoId === e.video.id}
                  dragging={dragFrom === e.index}
                  drop={dropAt && dropAt.index === e.index && dragFrom !== null && dragFrom !== e.index ? dropAt.side : null}
                  onToggleSelect={toggleSelect}
                  onRemove={removeOne}
                  onDragStart={onDragStart}
                  onDragOver={onDragOver}
                  onDragEnd={resetDrag}
                  onDrop={onDrop}
                  onKeyboardMove={onKeyboardMove}
                />
              ))}
            </ol>
          )}
          <InfiniteScroll onLoadMore={() => setLimit((l) => l + PAGE)} hasMore={limit < entries.length} loading={false} />
        </>
      )}

      <PlaylistPickerModal
        open={picker !== null}
        sourceId={id}
        count={selected.size}
        initialMode={picker ?? 'move'}
        onClose={() => setPicker(null)}
        onPick={transfer}
      />
    </div>
  )
}
