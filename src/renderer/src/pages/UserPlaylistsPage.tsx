import { useMemo, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowDownUp, FileUp, Library, ListPlus, Plus, Search, SearchX } from 'lucide-react'
import type { UserPlaylist } from '@shared/types'
import { useLibraryT } from '../components/library/useLibraryT'
import { FAVORITES_ID, useLibrary } from '../store/library'
import { useSetting } from '../store/settings'
import { toast } from '../store/ui'
import { normalizeForMatch } from '../lib/filters'
import { formatNumber } from '../lib/format'
import { useGridStyle } from '../lib/grid'
import PageHeader from '../components/PageHeader'
import { EmptyState } from '../components/states/EmptyState'
import { GridSkeleton } from '../components/states/Skeletons'
import Button from '../components/ui/Button'
import Select from '../components/ui/Select'
import TextInput from '../components/ui/TextInput'
import LocalPlaylistCard from '../components/library/LocalPlaylistCard'
import PlaylistFormModal from '../components/library/PlaylistFormModal'
import FollowedPlaylists from '../components/library/FollowedPlaylists'
import { compareText, formatLongDuration, playlistName, readPref, totalDuration, writePref } from '../components/library/libraryOps'
import { importPlaylistsFromFile, libraryRoute } from '../components/library/actions'
import styles from './UserPlaylistsPage.module.css'

const SORTS = ['updated', 'created', 'title', 'count'] as const
type Sort = (typeof SORTS)[number]

type Editing = { mode: 'create' } | { mode: 'edit'; playlist: UserPlaylist } | null

export default function UserPlaylistsPage(): ReactNode {
  const t = useLibraryT()
  const lang = useSetting('language')
  const navigate = useNavigate()
  const loaded = useLibrary((s) => s.loaded)
  const playlists = useLibrary((s) => s.data.playlists)
  const gridStyle = useGridStyle()

  const [sort, setSort] = useState<Sort>(() => readPref('playlistsSort', SORTS, 'updated'))
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<Editing>(null)

  const totals = useMemo(() => {
    let videos = 0
    let seconds = 0
    for (const p of playlists) {
      videos += p.videos.length
      seconds += totalDuration(p.videos)
    }
    return { videos, seconds }
  }, [playlists])

  const visible = useMemo(() => {
    const q = normalizeForMatch(query.trim())
    const matches = playlists.filter((p) => !q || normalizeForMatch(`${playlistName(p, t)} ${p.description ?? ''}`).includes(q))
    const pinned = matches.filter((p) => p.protected).sort((a, b) => Number(b.id === FAVORITES_ID) - Number(a.id === FAVORITES_ID))
    const rest = matches.filter((p) => !p.protected)
    const cmp: Record<Sort, (a: UserPlaylist, b: UserPlaylist) => number> = {
      updated: (a, b) => b.updatedAt - a.updatedAt,
      created: (a, b) => b.createdAt - a.createdAt,
      title: (a, b) => compareText(playlistName(a, t), playlistName(b, t), lang),
      count: (a, b) => b.videos.length - a.videos.length
    }
    // built-ins keep a stable order: Favorites, then Watch Later
    return [...pinned, ...rest.sort(cmp[sort])]
  }, [playlists, query, sort, t, lang])

  const changeSort = (s: Sort): void => {
    setSort(s)
    writePref('playlistsSort', s)
  }

  const open = (id: string): void => {
    void navigate(libraryRoute(id))
  }

  const submit = (title: string, description: string): void => {
    const lib = useLibrary.getState()
    if (editing?.mode === 'edit') {
      lib.renamePlaylist(editing.playlist.id, editing.playlist.protected ? editing.playlist.title : title, description)
      toast(t('library.saved'), { type: 'success', duration: 2500 })
    } else {
      const id = lib.createPlaylist(title, description || undefined)
      toast(t('library.created', { name: title }), { type: 'success', action: { label: t('common.open'), onClick: () => open(id) } })
    }
    setEditing(null)
  }

  const userCount = playlists.filter((p) => !p.protected).length

  return (
    <div className={styles.page}>
      <PageHeader
        icon={<Library />}
        title={t('library.title')}
        subtitle={
          t('library.summary', { lists: formatNumber(playlists.length, lang), videos: formatNumber(totals.videos, lang) }) +
          (totals.seconds > 0 ? ` · ${formatLongDuration(totals.seconds, t)}` : '')
        }
        actions={
          <>
            <Button variant="ghost" icon={<FileUp size={16} />} onClick={() => void importPlaylistsFromFile(t, open)}>
              {t('common.import')}
            </Button>
            <Button variant="primary" icon={<Plus size={16} />} onClick={() => setEditing({ mode: 'create' })}>
              {t('library.newPlaylist')}
            </Button>
          </>
        }
      />

      <div className={styles.toolbar}>
        <TextInput
          icon={<Search size={16} />}
          value={query}
          placeholder={t('library.searchPlaylists')}
          aria-label={t('library.searchPlaylists')}
          onChange={(e) => setQuery(e.target.value)}
          onClear={() => setQuery('')}
          wrapperClassName={styles.search}
        />
        <div className={styles.sort}>
          <ArrowDownUp size={15} className={styles.sortIcon} aria-hidden="true" />
          <Select<Sort>
            value={sort}
            onChange={changeSort}
            ariaLabel={t('common.sortBy')}
            size="sm"
            options={[
              { value: 'updated', label: t('library.sort.updated') },
              { value: 'created', label: t('library.sort.created') },
              { value: 'title', label: t('library.sort.title') },
              { value: 'count', label: t('library.sort.count') }
            ]}
          />
        </div>
      </div>

      {loaded && !query.trim() && <FollowedPlaylists />}

      {!loaded ? (
        <GridSkeleton count={8} variant="playlist" />
      ) : visible.length === 0 ? (
        <EmptyState art="library"
          icon={<SearchX size={28} />}
          title={t('library.noMatchTitle')}
          description={t('library.noMatchHint', { query: query.trim() })}
          action={
            <Button variant="secondary" onClick={() => setQuery('')}>
              {t('library.clearSearch')}
            </Button>
          }
        />
      ) : (
        <div className={styles.grid} style={gridStyle}>
          {visible.map((p) => (
            <LocalPlaylistCard key={p.id} playlist={p} onEdit={(pl) => setEditing({ mode: 'edit', playlist: pl })} />
          ))}
          {!query.trim() && (
            <button type="button" className={styles.newTile} onClick={() => setEditing({ mode: 'create' })}>
              <span className={styles.newIcon}>
                <ListPlus size={26} />
              </span>
              <span className={styles.newTitle}>{t('library.newPlaylist')}</span>
              <span className={styles.newHint}>{userCount === 0 ? t('library.firstPlaylistHint') : t('library.newPlaylistHint')}</span>
            </button>
          )}
        </div>
      )}

      <PlaylistFormModal
        open={!!editing}
        mode={editing?.mode ?? 'create'}
        initialTitle={editing?.mode === 'edit' ? playlistName(editing.playlist, t) : ''}
        initialDescription={editing?.mode === 'edit' ? (editing.playlist.description ?? '') : ''}
        titleLocked={editing?.mode === 'edit' && !!editing.playlist.protected}
        onClose={() => setEditing(null)}
        onSubmit={submit}
      />
    </div>
  )
}
