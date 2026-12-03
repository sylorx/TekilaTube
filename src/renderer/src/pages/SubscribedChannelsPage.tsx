import { memo, useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  ArrowRightLeft,
  Bell,
  BellOff,
  BellRing,
  Tag,
  VolumeX,
  Volume2,
  Check,
  Copy,
  Download,
  EllipsisVertical,
  ExternalLink,
  FileJson,
  FileSpreadsheet,
  FileText,
  Database,
  LayoutGrid,
  List,
  RefreshCw,
  Rss,
  Search,
  SearchX,
  Upload,
  UserMinus,
  Users,
  X
} from 'lucide-react'
import type { Profile, Subscription } from '@shared/types'
import { useT, type TFunction } from '../i18n'
import { api, cleanIpcError } from '../lib/api'
import { updateSettings, useSetting } from '../store/settings'
import { useLibrary } from '../store/library'
import { confirmDialog, openContextMenu, openContextMenuAt, promptDialog, toast, type MenuItem } from '../store/ui'
import { normalizeForMatch } from '../lib/filters'
import { formatDate, localeOf, timeAgo } from '../lib/format'
import { useGridStyle } from '../lib/grid'
import { useChannelMenu } from '../lib/menus'
import { runPool, runSubscriptionExport, runSubscriptionImport, type SubscriptionExportFormat } from '../lib/importExport'
import { focusSearch, isTypingTarget } from '../layout/ShortcutManager'
import PageHeader from '../components/PageHeader'
import Avatar from '../components/Avatar'
import EmptyState from '../components/states/EmptyState'
import Button from '../components/ui/Button'
import IconButton from '../components/ui/IconButton'
import TextInput from '../components/ui/TextInput'
import Select from '../components/ui/Select'
import styles from './SubscribedChannelsPage.module.css'

// ============================================================================
// /channels — manage the subscriptions of a profile: search, sort, bulk
// unsubscribe, copy / move between profiles, import / export, refresh info.
// ============================================================================

type SortKey = 'name' | 'nameDesc' | 'newest' | 'oldest'
const SORT_STORAGE = 'tubes.channels.sort'
const ICON = 16

/** channel ids whose metadata we already tried to fetch in this session */
const metaAttempted = new Set<string>()

const MUTED_FILTER = '\u0000muted'

// ---- library helpers (preserve subscribedAt, unlike importSubscriptions) ----
function addToProfile(profileId: string, list: Subscription[]): number {
  const lib = useLibrary.getState()
  let added = 0
  lib.replace({
    ...lib.data,
    profiles: lib.data.profiles.map((p) => {
      if (p.id !== profileId) return p
      const have = new Set(p.subscriptions.map((s) => s.id))
      const fresh = list.filter((s) => !have.has(s.id) && (have.add(s.id), true))
      added = fresh.length
      return fresh.length ? { ...p, subscriptions: [...p.subscriptions, ...fresh] } : p
    })
  })
  return added
}

function removeFromProfile(profileId: string, ids: Set<string>): void {
  const lib = useLibrary.getState()
  lib.replace({
    ...lib.data,
    profiles: lib.data.profiles.map((p) => (p.id === profileId ? { ...p, subscriptions: p.subscriptions.filter((s) => !ids.has(s.id)) } : p))
  })
}

function exportFormats(t: TFunction): Array<{ format: SubscriptionExportFormat; label: string; icon: ReactNode }> {
  return [
    { format: 'freetube', label: t('subscriptions.export.freetube'), icon: <Database size={ICON} /> },
    { format: 'newpipe', label: t('subscriptions.export.newpipe'), icon: <FileJson size={ICON} /> },
    { format: 'opml', label: t('subscriptions.export.opml'), icon: <Rss size={ICON} /> },
    { format: 'csv', label: t('subscriptions.export.csv'), icon: <FileSpreadsheet size={ICON} /> }
  ]
}

function readSort(): SortKey {
  try {
    const v = sessionStorage.getItem(SORT_STORAGE)
    if (v === 'name' || v === 'nameDesc' || v === 'newest' || v === 'oldest') return v
  } catch {
    /* storage unavailable */
  }
  return 'name'
}

export default function SubscribedChannelsPage(): ReactNode {
  const t = useT()
  const lang = useSetting('language')
  const layout = useSetting('layoutMode')
  const profiles = useLibrary((s) => s.data.profiles)
  const activeId = useLibrary((s) => s.data.activeProfileId)
  const channelMenu = useChannelMenu()
  const grid = useGridStyle('calc(var(--card-min, 280px) * 0.62)')

  const [pickedProfile, setPickedProfile] = useState<string | null>(null)
  const profileId = pickedProfile && profiles.some((p) => p.id === pickedProfile) ? pickedProfile : activeId
  const profile: Profile = profiles.find((p) => p.id === profileId) ?? profiles[0]
  const otherProfiles = profiles.filter((p) => p.id !== profile.id)

  const [params, setParams] = useSearchParams()
  const groupFilter = params.get('muted') === '1' ? MUTED_FILTER : params.get('group')
  const setGroupFilter = (g: string | null): void =>
    setParams(
      (p) => {
        const np = new URLSearchParams(p)
        np.delete('muted')
        np.delete('group')
        if (g === MUTED_FILTER) np.set('muted', '1')
        else if (g) np.set('group', g)
        return np
      },
      { replace: true }
    )
  const allGroups = useMemo(() => {
    const set = new Set<string>()
    for (const s of profile.subscriptions) for (const g of s.groups ?? []) set.add(g)
    return [...set].sort((a, b) => a.localeCompare(b, localeOf(lang)))
  }, [profile.subscriptions, lang])
  const mutedCount = profile.subscriptions.filter((s) => s.muted).length

  const [query, setQuery] = useState('')
  const [sort, setSortState] = useState<SortKey>(readSort)
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const [meta, setMeta] = useState<{ done: number; total: number; manual: boolean } | null>(null)
  const lastIndex = useRef<number | null>(null)
  const metaRunning = useRef(false)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  const setSort = (s: SortKey): void => {
    setSortState(s)
    try {
      sessionStorage.setItem(SORT_STORAGE, s)
    } catch {
      /* ignore */
    }
  }

  // ---- list --------------------------------------------------------------------
  const list = useMemo(() => {
    const q = normalizeForMatch(query.trim())
    const locale = localeOf(lang)
    const inGroup = (s: Subscription): boolean =>
      !groupFilter ? true : groupFilter === MUTED_FILTER ? !!s.muted : !!s.groups?.includes(groupFilter)
    const filtered = profile.subscriptions.filter((s) => inGroup(s) && (!q || normalizeForMatch(s.name).includes(q) || s.id.toLowerCase() === q))
    const byName = (a: Subscription, b: Subscription): number => a.name.localeCompare(b.name, locale, { sensitivity: 'base' })
    switch (sort) {
      case 'name':
        return filtered.sort(byName)
      case 'nameDesc':
        return filtered.sort((a, b) => byName(b, a))
      case 'newest':
        return filtered.sort((a, b) => b.subscribedAt - a.subscribedAt || byName(a, b))
      case 'oldest':
        return filtered.sort((a, b) => a.subscribedAt - b.subscribedAt || byName(a, b))
    }
  }, [profile.subscriptions, query, sort, lang, groupFilter])

  // drop selections that disappeared (profile switch, unsubscribe elsewhere)
  useEffect(() => {
    setSelected((prev) => {
      if (prev.size === 0) return prev
      const ids = new Set(profile.subscriptions.map((s) => s.id))
      const next = new Set([...prev].filter((id) => ids.has(id)))
      return next.size === prev.size ? prev : next
    })
  }, [profile.subscriptions])

  useEffect(() => {
    setSelected(new Set())
    lastIndex.current = null
  }, [profile.id])

  const selectedSubs = useMemo(() => profile.subscriptions.filter((s) => selected.has(s.id)), [profile.subscriptions, selected])
  const selectionMode = selected.size > 0
  const allVisibleSelected = list.length > 0 && list.every((s) => selected.has(s.id))

  // ---- channel info refresh ---------------------------------------------------------
  const fetchMeta = useCallback(
    async (subs: Subscription[], manual: boolean) => {
      if (metaRunning.current || subs.length === 0) return
      metaRunning.current = true
      let done = 0
      let updated = 0
      let failed = 0
      setMeta({ done: 0, total: subs.length, manual })
      await runPool(
        subs,
        3,
        async (sub) => {
          metaAttempted.add(sub.id)
          try {
            const ch = await api.yt.channel(sub.id)
            const patch: { name?: string; avatar?: string } = {}
            if (ch.name && ch.name !== sub.name) patch.name = ch.name
            if (ch.avatar && ch.avatar !== sub.avatar) patch.avatar = ch.avatar
            if (patch.name || patch.avatar) {
              useLibrary.getState().updateSubscriptionMeta(sub.id, patch)
              updated++
            }
          } catch {
            failed++
          }
          done++
          if (alive.current) setMeta({ done, total: subs.length, manual })
        },
        () => !alive.current
      )
      metaRunning.current = false
      if (!alive.current) return
      setMeta(null)
      if (manual) {
        toast(
          failed > 0 ? t('subscriptions.channels.infoUpdatedPartial', { count: updated, failed }) : t('subscriptions.channels.infoUpdated', { count: updated }),
          { type: failed > 0 ? 'warning' : 'success' }
        )
      }
    },
    [t]
  )

  // quietly fill in missing avatars once per session
  const missingKey = profile.subscriptions
    .filter((s) => !s.avatar && !metaAttempted.has(s.id))
    .map((s) => s.id)
    .join(',')
  useEffect(() => {
    if (!missingKey) return
    const ids = new Set(missingKey.split(','))
    const subs = useLibrary
      .getState()
      .data.profiles.flatMap((p) => p.subscriptions)
      .filter((s, i, arr) => ids.has(s.id) && arr.findIndex((x) => x.id === s.id) === i)
    void fetchMeta(subs, false)
  }, [missingKey, fetchMeta])

  // ---- actions ----------------------------------------------------------------------
  const toggle = useCallback(
    (id: string, index: number, range: boolean) => {
      setSelected((prev) => {
        const next = new Set(prev)
        if (range && lastIndex.current !== null) {
          const [a, b] = [Math.min(lastIndex.current, index), Math.max(lastIndex.current, index)]
          const value = !prev.has(id)
          for (let i = a; i <= b; i++) {
            const sid = list[i]?.id
            if (!sid) continue
            if (value) next.add(sid)
            else next.delete(sid)
          }
        } else if (next.has(id)) next.delete(id)
        else next.add(id)
        return next
      })
      lastIndex.current = index
    },
    [list]
  )

  const selectAll = useCallback(() => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (list.every((s) => next.has(s.id))) for (const s of list) next.delete(s.id)
      else for (const s of list) next.add(s.id)
      return next
    })
  }, [list])

  const clearSelection = useCallback(() => {
    setSelected(new Set())
    lastIndex.current = null
  }, [])

  const unsubscribe = useCallback(
    async (subs: Subscription[], confirm: boolean) => {
      if (subs.length === 0) return
      const pid = profile.id
      if (confirm) {
        const ok = await confirmDialog({
          title: subs.length === 1 ? t('subscriptions.channels.unsubscribeOneTitle', { name: subs[0].name }) : t('subscriptions.channels.unsubscribeManyTitle', { count: subs.length }),
          message: t('subscriptions.channels.unsubscribeMessage', { profile: profile.name }),
          confirmLabel: t('subscriptions.channels.unsubscribe'),
          danger: true
        })
        if (!ok) return
      }
      const ids = new Set(subs.map((s) => s.id))
      removeFromProfile(pid, ids)
      setSelected((prev) => new Set([...prev].filter((id) => !ids.has(id))))
      toast(subs.length === 1 ? t('subscriptions.channels.unsubscribedOne', { name: subs[0].name }) : t('subscriptions.channels.unsubscribedMany', { count: subs.length }), {
        action: { label: t('common.undo'), onClick: () => addToProfile(pid, subs) }
      })
    },
    [profile.id, profile.name, t]
  )

  const copyTo = useCallback(
    (subs: Subscription[], target: Profile, move: boolean) => {
      if (subs.length === 0) return
      const added = addToProfile(target.id, subs)
      if (move) {
        const ids = new Set(subs.map((s) => s.id))
        removeFromProfile(profile.id, ids)
        setSelected(new Set())
      }
      const key = move ? 'subscriptions.channels.moved' : 'subscriptions.channels.copied'
      toast(t(key, { count: subs.length, profile: target.name, added }), { type: 'success' })
    },
    [profile.id, t]
  )

  const profileMenu = useCallback(
    (subs: Subscription[], move: boolean): MenuItem[] =>
      otherProfiles.map((p) => ({
        label: p.name,
        icon: <span className={styles.profileDot} style={{ background: p.color }} />,
        hint: t('subscriptions.channels.profileSubs', { count: p.subscriptions.length }),
        onClick: () => copyTo(subs, p, move)
      })),
    [otherProfiles, copyTo, t]
  )

  // ---- groups / mute / bell -------------------------------------------------------
  const prefs = useCallback(
    (subs: Subscription[], fn: (s: Subscription) => Partial<Pick<Subscription, 'groups' | 'muted' | 'notify'>>) =>
      useLibrary.getState().updateSubscriptionPrefs(
        subs.map((s) => s.id),
        fn,
        profile.id
      ),
    [profile.id]
  )

  const editGroups = useCallback(
    async (subs: Subscription[], append: boolean): Promise<void> => {
      const common = subs.length === 1 ? (subs[0].groups ?? []) : []
      const text = await promptDialog({
        title: append ? t('x.groups.add') : t('x.groups.edit').replace('…', ''),
        message: t('x.groups.promptDesc'),
        confirmLabel: t('x.groups.save'),
        input: { defaultValue: append ? '' : common.join(', '), placeholder: t('x.groups.placeholder'), suggestions: allGroups }
      })
      if (text === null) return
      const names = [...new Set(text.split(',').map((g) => g.trim()).filter(Boolean))]
      prefs(subs, (s) => {
        const next = append ? [...new Set([...(s.groups ?? []), ...names])] : names
        return { groups: next.length ? next : undefined }
      })
    },
    [allGroups, prefs, t]
  )

  const toggleMute = useCallback(
    (subs: Subscription[]) => {
      const mute = subs.some((s) => !s.muted)
      prefs(subs, () => ({ muted: mute || undefined }))
      if (mute && subs.length === 1) toast(t('x.mute.toast', { name: subs[0].name }))
    },
    [prefs, t]
  )

  const toggleBell = useCallback(
    (subs: Subscription[]) => {
      const on = subs.some((s) => !s.notify)
      prefs(subs, () => ({ notify: on || undefined }))
    },
    [prefs]
  )

  const buildMenu = useCallback(
    (sub: Subscription): MenuItem[] => {
      const items: MenuItem[] = [
        { label: t('x.groups.edit'), icon: <Tag size={ICON} />, onClick: () => void editGroups([sub], false) },
        { label: sub.muted ? t('x.mute.off') : t('x.mute.on'), icon: sub.muted ? <Volume2 size={ICON} /> : <VolumeX size={ICON} />, onClick: () => toggleMute([sub]) },
        { label: sub.notify ? t('x.notify.bellOff') : t('x.notify.bellOn'), icon: sub.notify ? <BellOff size={ICON} /> : <Bell size={ICON} />, onClick: () => toggleBell([sub]) },
        { label: '', divider: true },
        ...channelMenu({ id: sub.id, name: sub.name })
      ]
      if (otherProfiles.length > 0) {
        otherProfiles.forEach((p, i) => {
          items.push({
            label: t('subscriptions.channels.copyToNamed', { profile: p.name }),
            icon: <Copy size={ICON} />,
            divider: i === 0,
            onClick: () => copyTo([sub], p, false)
          })
        })
        otherProfiles.forEach((p) => {
          items.push({ label: t('subscriptions.channels.moveToNamed', { profile: p.name }), icon: <ArrowRightLeft size={ICON} />, onClick: () => copyTo([sub], p, true) })
        })
      }
      items.push({ label: t('subscriptions.channels.unsubscribe'), icon: <UserMinus size={ICON} />, danger: true, divider: true, onClick: () => void unsubscribe([sub], false) })
      return items
    },
    [channelMenu, otherProfiles, copyTo, unsubscribe, t, editGroups, toggleMute, toggleBell]
  )

  const exportMenu = (subs: Subscription[]): MenuItem[] =>
    exportFormats(t).map((f) => ({
      label: f.label,
      icon: f.icon,
      onClick: () => void runSubscriptionExport(t, f.format, [{ ...profile, subscriptions: subs }])
    }))

  const onImport = async (): Promise<void> => {
    await runSubscriptionImport(t, {
      profileId: profile.id,
      askProfiles: (count) =>
        confirmDialog({
          title: t('subscriptions.import.profilesTitle'),
          message: t('subscriptions.import.profilesMessage', { count }),
          confirmLabel: t('subscriptions.import.profilesConfirm'),
          cancelLabel: t('subscriptions.import.profilesCancel')
        })
    })
  }

  // ---- keyboard ----------------------------------------------------------------------
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (isTypingTarget(e.target)) return
      if (document.querySelector('[role="dialog"], [role="menu"]')) return
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'a') {
        e.preventDefault()
        setSelected(new Set(list.map((s) => s.id)))
      } else if (e.key === 'Escape' && selected.size > 0) {
        e.preventDefault()
        clearSelection()
      } else if (e.key === 'Delete' && selected.size > 0) {
        e.preventDefault()
        void unsubscribe(selectedSubs, true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [list, selected, selectedSubs, clearSelection, unsubscribe])

  // ---- render --------------------------------------------------------------------------
  const sortOptions: Array<{ value: SortKey; label: string }> = [
    { value: 'name', label: t('subscriptions.channels.sortName') },
    { value: 'nameDesc', label: t('subscriptions.channels.sortNameDesc') },
    { value: 'newest', label: t('subscriptions.channels.sortNewest') },
    { value: 'oldest', label: t('subscriptions.channels.sortOldest') }
  ]

  const subtitle = (
    <span className={styles.subtitle}>
      <span>{t('subscriptions.channels.count', { count: profile.subscriptions.length })}</span>
      <span className={styles.dot} aria-hidden="true">
        ·
      </span>
      <span className={styles.profileName}>
        <span className={styles.profileDot} style={{ background: profile.color }} />
        {profile.name}
      </span>
      {meta && (
        <>
          <span className={styles.dot} aria-hidden="true">
            ·
          </span>
          <span className={`${styles.metaProgress} tabular-nums`}>{t('subscriptions.channels.fetchingInfo', { done: meta.done, total: meta.total })}</span>
        </>
      )}
    </span>
  )

  const headerActions = (
    <>
      <div className={styles.segment} role="group" aria-label={t('subscriptions.feed.layout')}>
        <IconButton label={t('common.layoutGrid')} icon={<LayoutGrid size={18} />} active={layout === 'grid'} aria-pressed={layout === 'grid'} onClick={() => void updateSettings({ layoutMode: 'grid' })} />
        <IconButton label={t('common.layoutList')} icon={<List size={18} />} active={layout === 'list'} aria-pressed={layout === 'list'} onClick={() => void updateSettings({ layoutMode: 'list' })} />
      </div>
      <IconButton
        label={t('subscriptions.channels.refreshInfo')}
        icon={<RefreshCw size={18} className={meta ? styles.spin : undefined} />}
        disabled={!!meta || profile.subscriptions.length === 0}
        onClick={() => void fetchMeta(profile.subscriptions, true)}
      />
      <Button variant="secondary" icon={<Upload size={16} />} onClick={() => void onImport()}>
        {t('common.import')}
      </Button>
      <Button
        variant="secondary"
        icon={<Download size={16} />}
        disabled={profile.subscriptions.length === 0}
        onClick={(e) => openContextMenuAt(e.currentTarget, exportMenu(profile.subscriptions))}
      >
        {t('common.export')}
      </Button>
    </>
  )

  const profileOptions = profiles.map((p) => ({ value: p.id, label: p.id === activeId ? `${p.name} · ${t('subscriptions.channels.active')}` : p.name }))

  return (
    <div className={styles.page}>
      <PageHeader title={t('subscriptions.channels.title')} icon={<Users />} subtitle={subtitle} actions={headerActions}>
        {profile.subscriptions.length > 0 && (
          <div className={styles.toolbar}>
            <TextInput
              icon={<Search size={16} />}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onClear={() => setQuery('')}
              placeholder={t('subscriptions.channels.searchPlaceholder')}
              aria-label={t('subscriptions.channels.searchPlaceholder')}
              wrapperClassName={styles.search}
            />
            {profiles.length > 1 && (
              <Select value={profile.id} options={profileOptions} onChange={(v) => setPickedProfile(v)} ariaLabel={t('subscriptions.channels.profile')} minWidth={180} />
            )}
            <Select value={sort} options={sortOptions} onChange={setSort} ariaLabel={t('common.sortBy')} minWidth={180} />
            {(allGroups.length > 0 || mutedCount > 0) && (
              <div className={styles.groupChips}>
                <button type="button" className={`${styles.groupChip} ${!groupFilter ? styles.groupChipOn : ''}`} aria-pressed={!groupFilter} onClick={() => setGroupFilter(null)}>
                  {t('x.groups.all')}
                </button>
                {allGroups.map((g) => (
                  <button key={g} type="button" className={`${styles.groupChip} ${groupFilter === g ? styles.groupChipOn : ''}`} aria-pressed={groupFilter === g} onClick={() => setGroupFilter(groupFilter === g ? null : g)}>
                    <Tag size={12} />
                    {g}
                  </button>
                ))}
                {mutedCount > 0 && (
                  <button
                    type="button"
                    className={`${styles.groupChip} ${groupFilter === MUTED_FILTER ? styles.groupChipOn : ''}`}
                    aria-pressed={groupFilter === MUTED_FILTER}
                    onClick={() => setGroupFilter(groupFilter === MUTED_FILTER ? null : MUTED_FILTER)}
                  >
                    <VolumeX size={12} />
                    {t('x.groups.muted')} ({mutedCount})
                  </button>
                )}
              </div>
            )}
            <button type="button" className={styles.selectAll} role="checkbox" aria-checked={allVisibleSelected ? true : selectionMode ? 'mixed' : false} onClick={selectAll} disabled={list.length === 0}>
              <span className={`${styles.box} ${allVisibleSelected ? styles.boxOn : selectionMode ? styles.boxMixed : ''}`}>
                {allVisibleSelected ? <Check size={13} strokeWidth={3} /> : selectionMode ? <span className={styles.mixedBar} /> : null}
              </span>
              <span>{t('common.selectAll')}</span>
            </button>
          </div>
        )}
      </PageHeader>

      {profile.subscriptions.length === 0 ? (
        <EmptyState art="subscriptions"
          icon={<Users size={30} />}
          title={t('subscriptions.channels.emptyTitle')}
          description={t('subscriptions.channels.emptyText', { profile: profile.name })}
          action={
            <div className={styles.emptyActions}>
              <Button variant="primary" icon={<Search size={16} />} onClick={() => focusSearch()}>
                {t('subscriptions.feed.searchChannels')}
              </Button>
              <Button variant="secondary" icon={<Upload size={16} />} onClick={() => void onImport()}>
                {t('subscriptions.feed.importSubscriptions')}
              </Button>
            </div>
          }
        />
      ) : list.length === 0 ? (
        <EmptyState art="subscriptions"
          icon={<SearchX size={28} />}
          title={t('subscriptions.channels.noResults')}
          description={t('subscriptions.channels.noResultsText', { query: query.trim() })}
          action={
            <Button
              variant="secondary"
              icon={<X size={16} />}
              onClick={() => {
                setQuery('')
                setGroupFilter(null)
              }}
            >
              {t('subscriptions.channels.clearSearch')}
            </Button>
          }
        />
      ) : (
        <div className={layout === 'list' ? styles.list : styles.grid} style={layout === 'list' ? undefined : grid} role="list">
          {list.map((sub, i) => (
            <ChannelTile
              key={sub.id}
              sub={sub}
              index={i}
              layout={layout}
              lang={lang}
              t={t}
              selected={selected.has(sub.id)}
              selectionMode={selectionMode}
              onToggle={toggle}
              onMenu={buildMenu}
              onUnsubscribe={(s) => void unsubscribe([s], false)}
            />
          ))}
        </div>
      )}

      {selectionMode && (
        <div className={styles.bulkWrap}>
          <div className={styles.bulk} role="toolbar" aria-label={t('subscriptions.channels.bulkLabel')}>
            <IconButton size="sm" label={t('common.deselectAll')} icon={<X size={16} />} onClick={clearSelection} />
            <span className={`${styles.bulkCount} tabular-nums`}>{t('common.selected', { count: selected.size })}</span>
            <span className={styles.bulkSpacer} />
            {otherProfiles.length > 0 && (
              <>
                <Button size="sm" variant="ghost" icon={<Copy size={15} />} onClick={(e) => openContextMenuAt(e.currentTarget, profileMenu(selectedSubs, false), 'left')}>
                  {t('subscriptions.channels.copyTo')}
                </Button>
                <Button size="sm" variant="ghost" icon={<ArrowRightLeft size={15} />} onClick={(e) => openContextMenuAt(e.currentTarget, profileMenu(selectedSubs, true), 'left')}>
                  {t('subscriptions.channels.moveTo')}
                </Button>
              </>
            )}
            <Button size="sm" variant="ghost" icon={<Tag size={15} />} onClick={() => void editGroups(selectedSubs, true)}>
              {t('x.groups.add')}
            </Button>
            <Button size="sm" variant="ghost" icon={<VolumeX size={15} />} onClick={() => toggleMute(selectedSubs)}>
              {selectedSubs.every((s) => s.muted) ? t('x.mute.off') : t('x.mute.on')}
            </Button>
            <Button size="sm" variant="ghost" icon={<BellRing size={15} />} onClick={() => toggleBell(selectedSubs)}>
              {selectedSubs.every((s) => s.notify) ? t('x.notify.bellOff') : t('x.notify.bellOn')}
            </Button>
            <Button size="sm" variant="ghost" icon={<FileText size={15} />} onClick={(e) => openContextMenuAt(e.currentTarget, exportMenu(selectedSubs), 'left')}>
              {t('subscriptions.channels.exportSelected')}
            </Button>
            <Button size="sm" variant="danger" icon={<UserMinus size={15} />} onClick={() => void unsubscribe(selectedSubs, true)}>
              {t('subscriptions.channels.unsubscribe')}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------

interface ChannelTileProps {
  sub: Subscription
  index: number
  layout: 'grid' | 'list'
  lang: ReturnType<typeof useSetting<'language'>>
  t: TFunction
  selected: boolean
  selectionMode: boolean
  onToggle(id: string, index: number, range: boolean): void
  onMenu(sub: Subscription): MenuItem[]
  onUnsubscribe(sub: Subscription): void
}

const ChannelTile = memo(function ChannelTile({ sub, index, layout, lang, t, selected, selectionMode, onToggle, onMenu, onUnsubscribe }: ChannelTileProps): ReactNode {
  const route = `/channel/${encodeURIComponent(sub.id)}`
  const onLinkClick = (e: MouseEvent): void => {
    if (selectionMode || e.ctrlKey || e.metaKey || e.shiftKey) {
      e.preventDefault()
      onToggle(sub.id, index, e.shiftKey)
    }
  }
  const onAux = (e: MouseEvent): void => {
    if (e.button === 1) {
      e.preventDefault()
      void api.app.newWindow(route).catch((err: unknown) => toast(cleanIpcError(err), { type: 'error' }))
    }
  }
  const since = sub.subscribedAt ? t('subscriptions.channels.since', { time: timeAgo(sub.subscribedAt, lang) }) : ''
  const sinceTitle = sub.subscribedAt ? formatDate(sub.subscribedAt, lang) : undefined

  return (
    <article
      role="listitem"
      className={`${styles.tile} ${layout === 'list' ? styles.tileList : styles.tileGrid} ${selected ? styles.selected : ''} ${selectionMode ? styles.selecting : ''}`}
      onContextMenu={(e) => openContextMenu(e, onMenu(sub))}
    >
      <button
        type="button"
        role="checkbox"
        aria-checked={selected}
        aria-label={t('subscriptions.channels.selectChannel', { name: sub.name })}
        className={styles.check}
        onClick={(e) => onToggle(sub.id, index, e.shiftKey)}
      >
        <span className={`${styles.box} ${selected ? styles.boxOn : ''}`}>{selected && <Check size={13} strokeWidth={3} />}</span>
      </button>
      <Link to={route} className={styles.tileLink} onClick={onLinkClick} onAuxClick={onAux} draggable={false}>
        <span className={styles.avatarRing}>
          <Avatar src={sub.avatar} name={sub.name} size={layout === 'list' ? 48 : 84} />
        </span>
        <span className={styles.tileText}>
          <span className={styles.tileName} title={sub.name}>
            {sub.name}
          </span>
          {since && (
            <span className={styles.tileMeta} title={sinceTitle}>
              {since}
            </span>
          )}
          {(sub.muted || sub.notify || !!sub.groups?.length) && (
            <span className={styles.tileBadges}>
              {sub.notify && (
                <span className={styles.tileBadge} title={t('x.notify.bellOff')}>
                  <BellRing size={11} />
                </span>
              )}
              {sub.muted && (
                <span className={`${styles.tileBadge} ${styles.tileBadgeMuted}`}>
                  <VolumeX size={11} />
                  {t('x.mute.badge')}
                </span>
              )}
              {sub.groups?.map((g) => (
                <span key={g} className={styles.tileBadge}>
                  {g}
                </span>
              ))}
            </span>
          )}
        </span>
      </Link>
      <div className={styles.tileActions}>
        {layout === 'list' && (
          <>
            <IconButton size="sm" label={t('menu.openOnYoutube')} icon={<ExternalLink size={15} />} onClick={() => void api.app.openExternal(`https://www.youtube.com/channel/${sub.id}`)} />
            <IconButton size="sm" label={t('subscriptions.channels.unsubscribe')} icon={<UserMinus size={15} />} onClick={() => onUnsubscribe(sub)} />
          </>
        )}
        <IconButton size="sm" label={t('card.moreActions')} icon={<EllipsisVertical size={16} />} onClick={(e) => openContextMenuAt(e.currentTarget, onMenu(sub))} />
      </div>
    </article>
  )
})

