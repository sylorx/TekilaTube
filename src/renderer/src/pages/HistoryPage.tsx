import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  CalendarDays,
  Clock3,
  History as HistoryIcon,
  LayoutGrid,
  List as ListIcon,
  Pause,
  Play,
  Search,
  SearchX,
  Trash2,
  Tv,
  Users
} from 'lucide-react'
import type { HistoryEntry } from '@shared/types'
import { useLibraryT } from '../components/library/useLibraryT'
import { useLibrary } from '../store/library'
import { updateSettings, useSetting } from '../store/settings'
import { confirmDialog, toast } from '../store/ui'
import { normalizeForMatch } from '../lib/filters'
import { formatNumber } from '../lib/format'
import { useGridStyle } from '../lib/grid'
import PageHeader from '../components/PageHeader'
import InfiniteScroll from '../components/InfiniteScroll'
import { EmptyState } from '../components/states/EmptyState'
import { GridSkeleton, ListSkeleton } from '../components/states/Skeletons'
import Button from '../components/ui/Button'
import IconButton from '../components/ui/IconButton'
import TextInput from '../components/ui/TextInput'
import Toggle from '../components/ui/Toggle'
import HistoryItem from '../components/library/HistoryItem'
import { formatLongDuration, groupByDay, readPref, removeHistoryMany, restoreHistory, writePref } from '../components/library/libraryOps'
import styles from './HistoryPage.module.css'

const PAGE = 60
const LAYOUTS = ['grid', 'list'] as const
type ViewLayout = (typeof LAYOUTS)[number]

function watchedSeconds(h: HistoryEntry): number {
  const pos = Math.max(0, h.position || 0)
  return h.duration && h.duration > 0 ? Math.min(pos, h.duration) : pos
}

export default function HistoryPage(): ReactNode {
  const t = useLibraryT()
  const lang = useSetting('language')
  const saveHistory = useSetting('saveWatchHistory')
  const defaultLayout = useSetting('layoutMode')
  const loaded = useLibrary((s) => s.loaded)
  const history = useLibrary((s) => s.data.history)
  const gridStyle = useGridStyle()

  const [layout, setLayout] = useState<ViewLayout>(() => readPref('historyLayout', LAYOUTS, defaultLayout))
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(PAGE)

  useEffect(() => setLimit(PAGE), [query])

  const changeLayout = (l: ViewLayout): void => {
    setLayout(l)
    writePref('historyLayout', l)
  }

  // ---- stats (whole history) ------------------------------------------------
  const stats = useMemo(() => {
    let seconds = 0
    const channels = new Set<string>()
    const dayStart = new Date()
    dayStart.setHours(0, 0, 0, 0)
    let today = 0
    for (const h of history) {
      seconds += watchedSeconds(h)
      const ch = h.channelId || h.channelName
      if (ch) channels.add(ch)
      if (h.watchedAt >= dayStart.getTime()) today++
    }
    return { count: history.length, seconds, channels: channels.size, today }
  }, [history])

  // ---- filtering / grouping -----------------------------------------------------
  const filtered = useMemo(() => {
    const sorted = [...history].sort((a, b) => b.watchedAt - a.watchedAt)
    const q = normalizeForMatch(query.trim())
    if (!q) return sorted
    const words = q.split(/\s+/).filter(Boolean)
    return sorted.filter((h) => {
      const hay = normalizeForMatch(`${h.title} ${h.channelName ?? ''}`)
      return words.every((w) => hay.includes(w))
    })
  }, [history, query])

  const groups = useMemo(() => groupByDay(filtered.slice(0, limit), (h) => h.watchedAt, t, lang), [filtered, limit, t, lang])

  // ---- actions ------------------------------------------------------------------
  const removeOne = useCallback(
    (entry: HistoryEntry) => {
      useLibrary.getState().removeHistory(entry.videoId)
      toast(t('library.history.removed'), {
        action: { label: t('common.undo'), onClick: () => restoreHistory([entry]) }
      })
    },
    [t]
  )

  const clearAll = async (): Promise<void> => {
    const ok = await confirmDialog({
      title: t('library.history.clearTitle'),
      message: t('library.history.clearMessage', { count: formatNumber(history.length, lang) }),
      confirmLabel: t('library.history.clearConfirm'),
      danger: true
    })
    if (!ok) return
    const snapshot = useLibrary.getState().data.history
    useLibrary.getState().clearHistory()
    toast(t('library.history.cleared'), {
      type: 'success',
      action: { label: t('common.undo'), onClick: () => restoreHistory(snapshot) }
    })
  }

  const removeMatches = async (): Promise<void> => {
    const ok = await confirmDialog({
      title: t('library.history.removeMatchesTitle', { count: filtered.length }),
      message: t('library.history.removeMatchesMessage', { query: query.trim() }),
      confirmLabel: t('common.remove'),
      danger: true
    })
    if (!ok) return
    const removed = filtered
    removeHistoryMany(removed.map((h) => h.videoId))
    toast(t('library.history.removedMany', { count: removed.length }), {
      type: 'success',
      action: { label: t('common.undo'), onClick: () => restoreHistory(removed) }
    })
  }

  const togglePause = (save: boolean): void => {
    void updateSettings({ saveWatchHistory: save })
    toast(save ? t('library.history.resumedToast') : t('library.history.pausedToast'), { type: save ? 'success' : 'info', duration: 3000 })
  }

  // ---- render ---------------------------------------------------------------------
  const header = (
    <PageHeader
      icon={<HistoryIcon />}
      title={t('library.history.title')}
      subtitle={t('library.history.subtitle')}
      actions={
        <>
          <Toggle checked={saveHistory} onChange={togglePause} label={t('library.history.save')} size="sm" />
          <Button variant="ghost" icon={<Trash2 size={16} />} onClick={() => void clearAll()} disabled={history.length === 0}>
            {t('library.history.clear')}
          </Button>
        </>
      }
    />
  )

  if (!loaded) {
    return (
      <div className={styles.page}>
        {header}
        {layout === 'grid' ? <GridSkeleton count={12} /> : <ListSkeleton count={8} />}
      </div>
    )
  }

  const statTiles: Array<{ icon: ReactNode; label: string; value: string }> = [
    { icon: <Tv size={18} />, label: t('library.history.statVideos'), value: formatNumber(stats.count, lang) },
    { icon: <Clock3 size={18} />, label: t('library.history.statTime'), value: formatLongDuration(stats.seconds, t) },
    { icon: <Users size={18} />, label: t('library.history.statChannels'), value: formatNumber(stats.channels, lang) },
    { icon: <CalendarDays size={18} />, label: t('library.history.statToday'), value: formatNumber(stats.today, lang) }
  ]

  return (
    <div className={styles.page}>
      {header}

      {!saveHistory && (
        <div className={styles.paused} role="status">
          <span className={styles.pausedIcon}>
            <Pause size={18} />
          </span>
          <div className={styles.pausedText}>
            <strong>{t('library.history.pausedTitle')}</strong>
            <span>{t('library.history.pausedHint')}</span>
          </div>
          <Button size="sm" variant="primary" icon={<Play size={14} />} onClick={() => togglePause(true)}>
            {t('library.history.resumeSaving')}
          </Button>
        </div>
      )}

      {history.length === 0 ? (
        <EmptyState art="history"
          icon={<HistoryIcon size={28} />}
          title={t('library.history.emptyTitle')}
          description={saveHistory ? t('library.history.emptyHint') : t('library.history.emptyPausedHint')}
          action={
            <Link to="/subscriptions" className={styles.emptyLink}>
              {t('library.history.browse')}
            </Link>
          }
        />
      ) : (
        <>
          <section className={styles.stats} aria-label={t('library.history.statsLabel')}>
            {statTiles.map((s) => (
              <div key={s.label} className={styles.stat}>
                <span className={styles.statIcon}>{s.icon}</span>
                <div className={styles.statText}>
                  <span className={styles.statValue}>{s.value}</span>
                  <span className={styles.statLabel}>{s.label}</span>
                </div>
              </div>
            ))}
          </section>

          <div className={styles.toolbar}>
            <TextInput
              icon={<Search size={16} />}
              value={query}
              placeholder={t('library.history.searchPlaceholder')}
              aria-label={t('library.history.searchPlaceholder')}
              onChange={(e) => setQuery(e.target.value)}
              onClear={() => setQuery('')}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && query) {
                  e.stopPropagation()
                  setQuery('')
                }
              }}
              wrapperClassName={styles.search}
            />
            {query.trim() && filtered.length > 0 && (
              <span className={styles.matchInfo}>
                {t('library.history.matches', { count: formatNumber(filtered.length, lang) })}
                <Button size="sm" variant="ghost" icon={<Trash2 size={14} />} onClick={() => void removeMatches()}>
                  {t('library.history.removeMatches')}
                </Button>
              </span>
            )}
            <div className={styles.viewSwitch} role="group" aria-label={t('library.view')}>
              <IconButton label={t('common.layoutGrid')} icon={<LayoutGrid />} size="sm" active={layout === 'grid'} aria-pressed={layout === 'grid'} onClick={() => changeLayout('grid')} />
              <IconButton label={t('common.layoutList')} icon={<ListIcon />} size="sm" active={layout === 'list'} aria-pressed={layout === 'list'} onClick={() => changeLayout('list')} />
            </div>
          </div>

          {filtered.length === 0 ? (
            <EmptyState art="history"
              compact
              icon={<SearchX size={28} />}
              title={t('library.history.noMatchTitle')}
              description={t('library.history.noMatchHint', { query: query.trim() })}
              action={
                <Button variant="secondary" onClick={() => setQuery('')}>
                  {t('library.clearSearch')}
                </Button>
              }
            />
          ) : (
            <div className={styles.groups}>
              {groups.map((g) => (
                <section key={g.key} className={styles.group} aria-labelledby={`hist-day-${g.key}`}>
                  <header className={styles.groupHead}>
                    <h2 id={`hist-day-${g.key}`} className={styles.groupTitle}>
                      {g.label}
                    </h2>
                    <span className={styles.groupCount}>{t('library.videoCount', { count: g.items.length })}</span>
                  </header>
                  <div className={layout === 'grid' ? styles.grid : styles.list} style={layout === 'grid' ? gridStyle : undefined}>
                    {g.items.map((h) => (
                      <HistoryItem key={h.videoId} entry={h} layout={layout} onRemove={removeOne} />
                    ))}
                  </div>
                </section>
              ))}
              <InfiniteScroll onLoadMore={() => setLimit((l) => l + PAGE)} hasMore={limit < filtered.length} loading={false} />
              {limit >= filtered.length && filtered.length > PAGE && <p className={styles.end}>{t('library.history.end')}</p>}
            </div>
          )}
        </>
      )}
    </div>
  )
}
