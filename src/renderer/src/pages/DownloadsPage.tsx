import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Ban, Copy, Download, Folder, FolderCog, ListChecks, Search, SearchX } from 'lucide-react'
import type { DownloadItem } from '@shared/types'
import { useLibraryT } from '../components/library/useLibraryT'
import { useSetting } from '../store/settings'
import { confirmDialog, toast } from '../store/ui'
import { api, cleanIpcError } from '../lib/api'
import { copyText } from '../lib/clipboard'
import { formatBytes, formatNumber } from '../lib/format'
import { youtubeVideoUrl } from '../lib/links'
import { normalizeForMatch } from '../lib/filters'
import PageHeader from '../components/PageHeader'
import { EmptyState } from '../components/states/EmptyState'
import { ErrorState } from '../components/states/ErrorState'
import Button from '../components/ui/Button'
import Tabs from '../components/ui/Tabs'
import TextInput from '../components/ui/TextInput'
import DownloadRow from '../components/library/DownloadRow'
import NewDownloadForm from '../components/library/NewDownloadForm'
import {
  DOWNLOAD_FILTERS,
  isActiveDownload,
  isFailedDownload,
  matchesDownloadFilter,
  sortDownloads,
  type DownloadFilter
} from '../components/library/downloadUtils'
import { readPref, writePref } from '../components/library/libraryOps'
import styles from './DownloadsPage.module.css'

type LoadState = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready' }

export default function DownloadsPage(): ReactNode {
  const t = useLibraryT()
  const lang = useSetting('language')

  const [items, setItems] = useState<Record<string, DownloadItem>>({})
  const [load, setLoad] = useState<LoadState>({ status: 'loading' })
  const [nonce, setNonce] = useState(0)
  const [folder, setFolder] = useState<string | null>(null)
  const [folderError, setFolderError] = useState<string | null>(null)
  const [filter, setFilter] = useState<DownloadFilter>(() => readPref('downloadsFilter', DOWNLOAD_FILTERS, 'all'))
  const [query, setQuery] = useState('')
  /** ids removed locally — late progress events for them must not resurrect the row */
  const removed = useRef(new Set<string>())

  // ---- data: initial list + live updates -------------------------------------------
  useEffect(() => {
    let alive = true
    const off = api.on('downloads:update', (d) => {
      if (removed.current.has(d.id)) return
      setItems((prev) => ({ ...prev, [d.id]: d }))
    })
    setLoad((s) => (s.status === 'ready' ? s : { status: 'loading' }))
    api.downloads
      .list()
      .then((list) => {
        if (!alive) return
        const map: Record<string, DownloadItem> = {}
        for (const d of list) map[d.id] = d
        // events that arrived while listing are newer than the snapshot
        setItems((prev) => ({ ...map, ...prev }))
        setLoad({ status: 'ready' })
      })
      .catch((err: unknown) => {
        if (alive) setLoad({ status: 'error', message: cleanIpcError(err) })
      })
    return () => {
      alive = false
      off()
    }
  }, [nonce])

  useEffect(() => {
    let alive = true
    api.downloads
      .getFolder()
      .then((f) => alive && setFolder(f))
      .catch((err: unknown) => alive && setFolderError(cleanIpcError(err)))
    return () => {
      alive = false
    }
  }, [])

  const all = useMemo(() => sortDownloads(Object.values(items)), [items])

  const counts = useMemo(() => {
    const c: Record<DownloadFilter, number> = { all: all.length, active: 0, done: 0, failed: 0 }
    let bytes = 0
    for (const d of all) {
      if (isActiveDownload(d)) c.active++
      else if (d.status === 'done') {
        c.done++
        bytes += d.bytesTotal ?? 0
      } else if (isFailedDownload(d)) c.failed++
    }
    return { ...c, bytes }
  }, [all])

  const visible = useMemo(() => {
    const q = normalizeForMatch(query.trim())
    return all.filter((d) => matchesDownloadFilter(d, filter) && (!q || normalizeForMatch(d.title).includes(q)))
  }, [all, filter, query])

  const changeFilter = (f: DownloadFilter): void => {
    setFilter(f)
    writePref('downloadsFilter', f)
  }

  // ---- actions ------------------------------------------------------------------------------
  const dropLocal = useCallback((ids: string[]) => {
    for (const id of ids) removed.current.add(id)
    setItems((prev) => {
      const next = { ...prev }
      for (const id of ids) delete next[id]
      return next
    })
  }, [])

  const run = useCallback(
    async (fn: () => Promise<unknown>, errKey = 'library.downloads.actionFailed'): Promise<boolean> => {
      try {
        await fn()
        return true
      } catch (err) {
        toast(t(errKey, { error: cleanIpcError(err) }), { type: 'error' })
        return false
      }
    },
    [t]
  )

  const onCancel = useCallback((d: DownloadItem) => void run(() => api.downloads.cancel(d.id)), [run])

  const onRemove = useCallback(
    (d: DownloadItem) => {
      void run(async () => {
        await api.downloads.remove(d.id)
        dropLocal([d.id])
      })
    },
    [run, dropLocal]
  )

  const onOpen = useCallback((d: DownloadItem) => void run(() => api.downloads.openFile(d.id), 'library.downloads.openFailed'), [run])
  const onShowInFolder = useCallback(
    (d: DownloadItem) => void run(() => api.downloads.showInFolder(d.id), 'library.downloads.openFailed'),
    [run]
  )

  const onRetry = useCallback(
    (d: DownloadItem) => {
      void run(async () => {
        const item = await api.downloads.start({ videoId: d.videoId, title: d.title, kind: d.kind })
        setItems((prev) => ({ ...prev, [item.id]: item }))
        // the failed entry is replaced by the new attempt
        await api.downloads.remove(d.id).catch(() => undefined)
        dropLocal([d.id])
      })
    },
    [run, dropLocal]
  )

  const onCopyLink = useCallback(
    (d: DownloadItem) => {
      void copyText(youtubeVideoUrl(d.videoId)).then(
        () => toast(t('library.downloads.linkCopied'), { type: 'success', duration: 2000 }),
        () => toast(t('library.downloads.copyFailed'), { type: 'error' })
      )
    },
    [t]
  )

  const onCopyPath = useCallback(
    (d: DownloadItem) => {
      if (!d.filePath) return
      void copyText(d.filePath).then(
        () => toast(t('library.downloads.pathCopied'), { type: 'success', duration: 2000 }),
        () => toast(t('library.downloads.copyFailed'), { type: 'error' })
      )
    },
    [t]
  )

  const onStarted = useCallback((item: DownloadItem) => {
    removed.current.delete(item.id)
    setItems((prev) => ({ ...prev, [item.id]: item }))
  }, [])

  const chooseFolder = async (): Promise<void> => {
    try {
      const f = await api.downloads.chooseFolder()
      if (f) {
        setFolder(f)
        setFolderError(null)
        toast(t('library.downloads.folderChanged'), { type: 'success', duration: 2500 })
      }
    } catch (err) {
      toast(t('library.downloads.actionFailed', { error: cleanIpcError(err) }), { type: 'error' })
    }
  }

  const copyFolder = (): void => {
    if (!folder) return
    void copyText(folder).then(
      () => toast(t('library.downloads.pathCopied'), { type: 'success', duration: 2000 }),
      () => toast(t('library.downloads.copyFailed'), { type: 'error' })
    )
  }

  const clearFinished = async (): Promise<void> => {
    const finished = all.filter((d) => !isActiveDownload(d))
    if (!finished.length) return
    const ok = await confirmDialog({
      title: t('library.downloads.clearTitle'),
      message: t('library.downloads.clearMessage', { count: finished.length }),
      confirmLabel: t('library.downloads.clearConfirm')
    })
    if (!ok) return
    const results = await Promise.allSettled(finished.map((d) => api.downloads.remove(d.id)))
    const okIds = finished.filter((_, i) => results[i].status === 'fulfilled').map((d) => d.id)
    dropLocal(okIds)
    if (okIds.length < finished.length) {
      toast(t('library.downloads.clearPartial', { count: finished.length - okIds.length }), { type: 'warning' })
    } else {
      toast(t('library.downloads.cleared', { count: okIds.length }), { type: 'success', duration: 2500 })
    }
  }

  const cancelAll = async (): Promise<void> => {
    const active = all.filter(isActiveDownload)
    if (!active.length) return
    const ok = await confirmDialog({
      title: t('library.downloads.cancelAllTitle', { count: active.length }),
      message: t('library.downloads.cancelAllMessage'),
      confirmLabel: t('library.downloads.cancelAll'),
      cancelLabel: t('library.downloads.keepGoing'),
      danger: true
    })
    if (!ok) return
    await Promise.allSettled(active.map((d) => api.downloads.cancel(d.id)))
  }

  // ---- render -----------------------------------------------------------------------------------
  const subtitleParts: string[] = []
  if (counts.active) subtitleParts.push(t('library.downloads.summaryActive', { count: counts.active }))
  if (counts.done) subtitleParts.push(t('library.downloads.summaryDone', { count: formatNumber(counts.done, lang) }))
  if (counts.bytes) subtitleParts.push(formatBytes(counts.bytes, lang))
  const subtitle = subtitleParts.length ? subtitleParts.join(' · ') : t('library.downloads.subtitle')

  const finishedCount = counts.all - counts.active

  return (
    <div className={styles.page}>
      <PageHeader
        icon={<Download />}
        title={t('library.downloads.title')}
        subtitle={subtitle}
        actions={
          <>
            {counts.active > 1 && (
              <Button variant="ghost" icon={<Ban size={16} />} onClick={() => void cancelAll()}>
                {t('library.downloads.cancelAll')}
              </Button>
            )}
            <Button variant="ghost" icon={<ListChecks size={16} />} disabled={finishedCount === 0} onClick={() => void clearFinished()}>
              {t('library.downloads.clearFinished')}
            </Button>
          </>
        }
      />

      <section className={styles.panels}>
        <div className={styles.panel}>
          <div className={styles.panelHead}>
            <span className={styles.panelIcon}>
              <Folder size={18} />
            </span>
            <div className={styles.panelText}>
              <span className={styles.panelTitle}>{t('library.downloads.folder')}</span>
              {folderError ? (
                <span className={styles.folderError}>{folderError}</span>
              ) : folder ? (
                <span className={styles.folderPath} title={folder}>
                  {folder}
                </span>
              ) : (
                <span className={`skeleton ${styles.folderSkeleton}`} />
              )}
            </div>
          </div>
          <div className={styles.panelActions}>
            <Button size="sm" variant="ghost" icon={<Copy size={14} />} disabled={!folder} onClick={copyFolder}>
              {t('library.downloads.copyPath')}
            </Button>
            <Button size="sm" variant="secondary" icon={<FolderCog size={14} />} onClick={() => void chooseFolder()}>
              {t('library.downloads.changeFolder')}
            </Button>
          </div>
        </div>

        <div className={styles.panel}>
          <div className={styles.panelHead}>
            <span className={styles.panelIcon}>
              <Download size={18} />
            </span>
            <div className={styles.panelText}>
              <span className={styles.panelTitle}>{t('library.downloads.new.title')}</span>
              <span className={styles.panelHint}>{t('library.downloads.new.hint')}</span>
            </div>
          </div>
          <NewDownloadForm onStarted={onStarted} />
        </div>
      </section>

      {load.status === 'loading' ? (
        <ul className={styles.list} aria-busy="true">
          {Array.from({ length: 4 }, (_, i) => (
            <li key={i} className={styles.skeletonRow}>
              <span className={`skeleton ${styles.skThumb}`} />
              <span className={styles.skLines}>
                <span className="skeleton" style={{ width: '55%', height: 16 }} />
                <span className="skeleton" style={{ width: '30%', height: 12 }} />
              </span>
            </li>
          ))}
        </ul>
      ) : load.status === 'error' ? (
        <ErrorState message={load.message} onRetry={() => setNonce((n) => n + 1)} />
      ) : all.length === 0 ? (
        <EmptyState art="library"
          icon={<Download size={28} />}
          title={t('library.downloads.emptyTitle')}
          description={t('library.downloads.emptyHint')}
          action={
            <Link to="/subscriptions" className={styles.ctaLink}>
              {t('library.discover')}
            </Link>
          }
        />
      ) : (
        <>
          <div className={styles.toolbar}>
            <Tabs<DownloadFilter>
              variant="pill"
              size="sm"
              value={filter}
              onChange={changeFilter}
              ariaLabel={t('library.downloads.filterLabel')}
              tabs={DOWNLOAD_FILTERS.map((f) => ({
                value: f,
                label: t(`library.downloads.filter.${f}`),
                badge: counts[f] > 0 ? counts[f] : undefined
              }))}
            />
            {all.length > 6 && (
              <TextInput
                icon={<Search size={16} />}
                size="sm"
                value={query}
                placeholder={t('library.downloads.search')}
                aria-label={t('library.downloads.search')}
                onChange={(e) => setQuery(e.target.value)}
                onClear={() => setQuery('')}
                wrapperClassName={styles.search}
              />
            )}
          </div>

          {visible.length === 0 ? (
            <EmptyState art="library"
              compact
              icon={<SearchX size={28} />}
              title={query.trim() ? t('library.downloads.noMatchTitle') : t(`library.downloads.filterEmpty.${filter}`)}
              description={query.trim() ? t('library.noMatchHint', { query: query.trim() }) : undefined}
              action={
                query.trim() ? (
                  <Button variant="secondary" onClick={() => setQuery('')}>
                    {t('library.clearSearch')}
                  </Button>
                ) : (
                  <Button variant="secondary" onClick={() => changeFilter('all')}>
                    {t('library.downloads.showAll')}
                  </Button>
                )
              }
            />
          ) : (
            <ul className={styles.list} aria-label={t('library.downloads.title')}>
              {visible.map((d) => (
                <DownloadRow
                  key={d.id}
                  item={d}
                  onCancel={onCancel}
                  onRemove={onRemove}
                  onOpen={onOpen}
                  onShowInFolder={onShowInFolder}
                  onRetry={onRetry}
                  onCopyLink={onCopyLink}
                  onCopyPath={onCopyPath}
                />
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  )
}
