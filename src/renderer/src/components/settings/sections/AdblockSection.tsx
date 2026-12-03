import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  Activity,
  BadgeCheck,
  Ban,
  Check,
  Clock,
  Copy,
  FileCode2,
  Filter,
  ListChecks,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  ShieldOff,
  Sparkles,
  Trash2
} from 'lucide-react'
import { DEFAULT_SETTINGS } from '@shared/settings'
import type { AdblockStats, FilterListInfo } from '@shared/types'
import { useT } from '../../../i18n'
import { api, cleanIpcError } from '../../../lib/api'
import { copyText } from '../../../lib/clipboard'
import { formatDateTime, formatNumber, timeAgo } from '../../../lib/format'
import { useSettings } from '../../../store/settings'
import { toast } from '../../../store/ui'
import ErrorState from '../../states/ErrorState'
import Button from '../../ui/Button'
import Spinner from '../../ui/Spinner'
import TextInput from '../../ui/TextInput'
import Toggle from '../../ui/Toggle'
import CodeEditor from '../CodeEditor'
import SettingRow from '../SettingRow'
import SettingSection, { SectionShell } from '../SettingSection'
import { NumberSelectSetting } from '../controls'
import { patchLocal } from '../live'
import { sectionKeys } from '../registry'
import styles from './sections.module.css'

const MAX_RECENT = 200
const KNOWN_LISTS = new Set([
  'ubo-filters',
  'ubo-privacy',
  'ubo-badware',
  'ubo-unbreak',
  'ubo-quick-fixes',
  'ubo-annoyances',
  'easylist',
  'easyprivacy',
  'peter-lowe',
  'easylist-cookie',
  'adguard-base',
  'adguard-turkish',
  'urlhaus'
])

function hostOf(url: string): string {
  try {
    return new URL(url).hostname
  } catch {
    return url
  }
}

function splitUrl(url: string): { host: string; rest: string } {
  try {
    const u = new URL(url)
    return { host: u.hostname, rest: `${u.pathname}${u.search}` }
  } catch {
    return { host: url, rest: '' }
  }
}

function countRules(text: string): number {
  return text.split('\n').filter((l) => {
    const s = l.trim()
    return s !== '' && !s.startsWith('!') && !(s.startsWith('[') && s.endsWith(']'))
  }).length
}

/** Lines that look broken for uBO syntax (whitespace inside a network filter, lone separators). */
function suspiciousLines(text: string): Set<number> {
  const bad = new Set<number>()
  text.split('\n').forEach((l, i) => {
    const s = l.trim()
    if (!s || s.startsWith('!') || (s.startsWith('#') && !s.startsWith('##') && !s.startsWith('#@#'))) return
    const cosmetic = /#[@?$%]?#/.test(s)
    if (!cosmetic && /\s/.test(s)) bad.add(i + 1)
    if (s === '||' || s === '@@' || s === '##' || s === '^') bad.add(i + 1)
  })
  return bad
}

function timeOfDay(ms: number, lang: 'tr' | 'en'): string {
  return new Date(ms).toLocaleTimeString(lang === 'tr' ? 'tr-TR' : 'en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

// ---------------------------------------------------------------------------

function ListRow({
  list,
  busy,
  pending,
  disabled,
  onToggle
}: {
  list: FilterListInfo
  busy: boolean
  pending: boolean
  disabled: boolean
  onToggle(v: boolean): void
}): ReactNode {
  const t = useT()
  const descKey = `settings.adblock.list.${list.id}`
  const desc = KNOWN_LISTS.has(list.id) ? t(descKey) : hostOf(list.url)
  return (
    <SettingRow label={list.name} description={desc} keywords={`${list.id} ${hostOf(list.url)}`} layout="bare">
      <div className={`${styles.listRow} ${list.enabled ? styles.listOn : ''}`}>
        <div className={styles.listText}>
          <span className={styles.listName}>
            {list.name}
            {list.id.startsWith('ubo-') && (
              <span className={styles.tag} data-tone="accent">
                uBO
              </span>
            )}
          </span>
          <span className={styles.listDesc}>{desc}</span>
          <span className={styles.listMeta}>
            <span className="truncate">{hostOf(list.url)}</span>
            {list.ruleCount !== undefined && (
              <span className={styles.listRules}>{t('settings.adblock.rules', { count: formatNumber(list.ruleCount) })}</span>
            )}
            {list.enabled && list.ruleCount === undefined && <span className={styles.listRules}>{t('settings.adblock.notLoaded')}</span>}
          </span>
        </div>
        <div className={styles.listControl}>
          {pending && <Spinner size={16} />}
          <Toggle checked={list.enabled} onChange={onToggle} disabled={disabled || busy} ariaLabel={list.name} />
        </div>
      </div>
    </SettingRow>
  )
}

// ---------------------------------------------------------------------------

function CustomFilters({ onSaved }: { onSaved(stats: AdblockStats): void }): ReactNode {
  const t = useT()
  const saved = useSettings().adblockCustomFilters
  const [draft, setDraft] = useState(saved)
  const [saving, setSaving] = useState(false)
  const lastSaved = useRef(saved)

  useEffect(() => {
    setDraft((d) => (d === lastSaved.current ? saved : d))
    lastSaved.current = saved
  }, [saved])

  const dirty = draft !== saved
  const bad = useMemo(() => suspiciousLines(draft), [draft])
  const rules = useMemo(() => countRules(draft), [draft])

  const save = async (): Promise<void> => {
    if (!dirty || saving) return
    setSaving(true)
    try {
      const stats = await api.adblock.setCustomFilters(draft)
      lastSaved.current = draft
      patchLocal({ adblockCustomFilters: draft })
      onSaved(stats)
      toast(t('settings.adblock.customSaved', { count: rules }), { type: 'success' })
    } catch (err) {
      toast(`${t('settings.adblock.customFailed')}: ${cleanIpcError(err)}`, { type: 'error' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className={styles.cssEditor}>
      <details className={styles.syntax}>
        <summary>
          <FileCode2 size={14} /> {t('settings.adblock.syntaxTitle')}
        </summary>
        <div className={styles.syntaxBody}>
          <p>{t('settings.adblock.syntaxIntro')}</p>
          <ul>
            <li>
              <code>||ads.example.com^</code> — {t('settings.adblock.syntaxBlock')}
            </li>
            <li>
              <code>@@||example.com^</code> — {t('settings.adblock.syntaxAllow')}
            </li>
            <li>
              <code>||example.com/track.js$script,third-party</code> — {t('settings.adblock.syntaxOptions')}
            </li>
            <li>
              <code>example.com##.banner</code> — {t('settings.adblock.syntaxCosmetic')}
            </li>
            <li>
              <code>! …</code> — {t('settings.adblock.syntaxComment')}
            </li>
          </ul>
        </div>
      </details>
      <CodeEditor
        value={draft}
        onChange={setDraft}
        onSave={() => void save()}
        rows={10}
        ariaLabel={t('settings.adblockCustomFilters')}
        placeholder={'! ' + t('settings.adblock.customPlaceholder') + '\n||ads.example.com^'}
        invalidLines={bad.size ? bad : undefined}
      />
      <div className={styles.editorFooter}>
        <span className={styles.editorStatus} data-tone={bad.size ? 'warning' : dirty ? 'accent' : 'muted'}>
          {bad.size > 0
            ? t('settings.adblock.suspicious', { lines: [...bad].slice(0, 5).join(', ') })
            : dirty
              ? t('settings.css.unsaved')
              : t('settings.adblock.customCount', { count: countRules(saved) })}
          <span className={styles.kbdHint}>{t('settings.css.shortcutHint')}</span>
        </span>
        <div className={styles.inlineActions}>
          {dirty && (
            <Button size="sm" variant="ghost" icon={<RotateCcw size={14} />} onClick={() => setDraft(saved)} disabled={saving}>
              {t('settings.css.revert')}
            </Button>
          )}
          <Button size="sm" variant="primary" icon={<Check size={14} />} loading={saving} onClick={() => void save()} disabled={!dirty}>
            {t('common.save')}
          </Button>
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------

function RecentLog({ items, onClear }: { items: AdblockStats['recentBlocked']; onClear(): void }): ReactNode {
  const t = useT()
  const lang = useSettings().language
  const [query, setQuery] = useState('')
  const q = query.trim().toLowerCase()
  const shown = useMemo(
    () => (q ? items.filter((i) => i.url.toLowerCase().includes(q) || (i.filter ?? '').toLowerCase().includes(q)) : items).slice(0, 100),
    [items, q]
  )

  if (items.length === 0) {
    return (
      <div className={styles.emptyInline}>
        <Ban size={18} />
        <span>{t('settings.adblock.recentEmpty')}</span>
      </div>
    )
  }

  return (
    <div className={styles.log}>
      <div className={styles.logToolbar}>
        <TextInput
          size="sm"
          icon={<Search size={14} />}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onClear={() => setQuery('')}
          placeholder={t('settings.adblock.recentFilter')}
          aria-label={t('settings.adblock.recentFilter')}
          wrapperClassName={styles.logSearch}
        />
        <span className={styles.logCount}>{t('settings.adblock.recentCount', { count: items.length })}</span>
        <Button size="sm" variant="ghost" icon={<Trash2 size={14} />} onClick={onClear}>
          {t('settings.adblock.recentClear')}
        </Button>
      </div>
      <ul className={styles.logList}>
        {shown.map((item, i) => {
          const { host, rest } = splitUrl(item.url)
          return (
            <li key={`${item.time}-${i}`}>
              <button
                type="button"
                className={styles.logItem}
                title={`${item.url}\n${t('settings.adblock.clickToCopy')}`}
                onClick={() =>
                  void copyText(item.url).then(
                    () => toast(t('common.copied'), { type: 'success', duration: 1500 }),
                    () => toast(t('menu.copyFailed'), { type: 'error' })
                  )
                }
              >
                <span className={styles.logTime}>{timeOfDay(item.time, lang)}</span>
                <span className={styles.logUrl}>
                  <strong>{host}</strong>
                  <span className={styles.logPath}>{rest}</span>
                </span>
                {item.filter && <code className={styles.logFilter}>{item.filter}</code>}
                <Copy size={13} className={styles.logCopy} />
              </button>
            </li>
          )
        })}
        {shown.length === 0 && <li className={styles.logNone}>{t('states.noResults')}</li>}
      </ul>
    </div>
  )
}

// ---------------------------------------------------------------------------

export default function AdblockSection(): ReactNode {
  const t = useT()
  const s = useSettings()
  const [stats, setStats] = useState<AdblockStats | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [pendingList, setPendingList] = useState<string | null>(null)
  const [toggling, setToggling] = useState(false)
  const [updating, setUpdating] = useState(false)
  const reqRef = useRef(0)

  const load = useCallback(async (quiet = false) => {
    const id = ++reqRef.current
    if (!quiet) setLoading(true)
    try {
      const st = await api.adblock.stats()
      if (id !== reqRef.current) return
      setStats(st)
      setError(null)
    } catch (err) {
      if (id !== reqRef.current) return
      setError(cleanIpcError(err))
    } finally {
      if (id === reqRef.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  // settings changed elsewhere (reset, import, other window): refresh, and again once main rebuilt the engine
  const listKey = `${s.adblockEnabled}|${s.adblockLists.join(',')}|${s.adblockCustomFilters.length}`
  const firstKey = useRef(listKey)
  useEffect(() => {
    if (listKey === firstKey.current) return
    firstKey.current = listKey
    const a = setTimeout(() => void load(true), 300)
    const b = setTimeout(() => void load(true), 4000)
    return () => {
      clearTimeout(a)
      clearTimeout(b)
    }
  }, [listKey, load])

  useEffect(
    () =>
      api.on('adblock:blocked', (p) => {
        setStats((prev) =>
          prev
            ? {
                ...prev,
                blockedTotal: p.total,
                blockedSession: prev.blockedSession + 1,
                recentBlocked: [{ url: p.url, filter: p.filter, time: Date.now() }, ...prev.recentBlocked].slice(0, MAX_RECENT)
              }
            : prev
        )
      }),
    []
  )

  const recent = useMemo(() => (stats ? [...stats.recentBlocked].sort((a, b) => b.time - a.time) : []), [stats])

  const setEnabled = async (v: boolean): Promise<void> => {
    setToggling(true)
    patchLocal({ adblockEnabled: v })
    try {
      const st = await api.adblock.setEnabled(v)
      setStats(st)
      patchLocal({ adblockEnabled: st.enabled })
    } catch (err) {
      patchLocal({ adblockEnabled: !v })
      toast(cleanIpcError(err), { type: 'error' })
    } finally {
      setToggling(false)
    }
  }

  const applyLists = async (ids: string[], pendingId: string): Promise<void> => {
    setPendingList(pendingId)
    const prevStats = stats
    if (stats) setStats({ ...stats, lists: stats.lists.map((l) => ({ ...l, enabled: ids.includes(l.id) })) })
    try {
      const st = await api.adblock.setLists(ids)
      setStats(st)
      patchLocal({ adblockLists: st.lists.filter((l) => l.enabled).map((l) => l.id) })
    } catch (err) {
      setStats(prevStats)
      toast(`${t('settings.adblock.listsFailed')}: ${cleanIpcError(err)}`, { type: 'error' })
    } finally {
      setPendingList(null)
    }
  }

  const toggleList = (id: string, on: boolean): void => {
    const current = stats ? stats.lists.filter((l) => l.enabled).map((l) => l.id) : s.adblockLists
    const next = on ? [...new Set([...current, id])] : current.filter((x) => x !== id)
    void applyLists(next, id)
  }

  const updateNow = async (): Promise<void> => {
    setUpdating(true)
    try {
      const st = await api.adblock.updateLists()
      setStats(st)
      const total = st.lists.filter((l) => l.enabled).reduce((n, l) => n + (l.ruleCount ?? 0), 0)
      toast(t('settings.adblock.updated', { count: formatNumber(total) }), { type: 'success' })
    } catch (err) {
      toast(`${t('settings.adblock.updateFailed')}: ${cleanIpcError(err)}`, { type: 'error' })
    } finally {
      setUpdating(false)
    }
  }

  const enabledLists = stats ? stats.lists.filter((l) => l.enabled) : []
  const totalRules = enabledLists.reduce((n, l) => n + (l.ruleCount ?? 0), 0)
  const isRecommended =
    [...s.adblockLists].sort().join(',') === [...DEFAULT_SETTINGS.adblockLists].sort().join(',')
  const busy = pendingList !== null || updating
  const off = !s.adblockEnabled

  return (
    <SectionShell
      id="adblock"
      title={t('settings.section.adblock')}
      description={t('settings.section.adblockDesc')}
      icon={<ShieldCheck size={20} />}
      keys={sectionKeys('adblock')}
      keywords="adblock reklam engelleyici ublock origin"
    >
      <SettingSection title={t('settings.group.adblockStatus')} icon={<Activity size={16} />}>
        <SettingRow
          label={t('settings.adblockEnabled')}
          description={t('settings.adblockEnabledDesc')}
          keywords="adblock enable reklam engelle aç kapat ublock"
          keys={['adblockEnabled']}
          icon={s.adblockEnabled ? <ShieldCheck size={14} /> : <ShieldOff size={14} />}
          onRowClick={toggling ? undefined : () => void setEnabled(!s.adblockEnabled)}
        >
          {toggling && <Spinner size={16} />}
          <Toggle checked={s.adblockEnabled} onChange={(v) => void setEnabled(v)} disabled={toggling} ariaLabel={t('settings.adblockEnabled')} />
        </SettingRow>
        <SettingRow label={t('settings.adblock.stats')} keywords="stats istatistik engellenen blocked sayaç counter" layout="bare">
          {error && !stats ? (
            <ErrorState compact message={error} onRetry={() => void load()} />
          ) : (
            <div className={`${styles.statGrid} ${off ? styles.statGridOff : ''}`}>
              <div className={styles.stat}>
                <span className={styles.statIcon} data-tone="accent">
                  <ShieldCheck size={18} />
                </span>
                <span className={styles.statText}>
                  <span className={styles.statValue}>{stats ? formatNumber(stats.blockedTotal) : <span className={`skeleton ${styles.statSkel}`} />}</span>
                  <span className={styles.statLabel}>{t('settings.adblock.totalBlocked')}</span>
                </span>
              </div>
              <div className={styles.stat}>
                <span className={styles.statIcon} data-tone="success">
                  <Activity size={18} />
                </span>
                <span className={styles.statText}>
                  <span className={styles.statValue}>{stats ? formatNumber(stats.blockedSession) : <span className={`skeleton ${styles.statSkel}`} />}</span>
                  <span className={styles.statLabel}>{t('settings.adblock.sessionBlocked')}</span>
                </span>
              </div>
              <div className={styles.stat}>
                <span className={styles.statIcon} data-tone="secondary">
                  <ListChecks size={18} />
                </span>
                <span className={styles.statText}>
                  <span className={styles.statValue}>
                    {stats ? `${enabledLists.length} / ${stats.lists.length}` : <span className={`skeleton ${styles.statSkel}`} />}
                  </span>
                  <span className={styles.statLabel}>
                    {stats && totalRules > 0 ? t('settings.adblock.activeListsRules', { count: formatNumber(totalRules) }) : t('settings.adblock.activeLists')}
                  </span>
                </span>
              </div>
              <div className={styles.stat}>
                <span className={styles.statIcon} data-tone="warning">
                  <Clock size={18} />
                </span>
                <span className={styles.statText}>
                  <span className={styles.statValue} title={stats?.lastUpdated ? formatDateTime(stats.lastUpdated, s.language) : undefined}>
                    {stats ? (stats.lastUpdated ? timeAgo(stats.lastUpdated, s.language) : t('settings.adblock.never')) : <span className={`skeleton ${styles.statSkel}`} />}
                  </span>
                  <span className={styles.statLabel}>{t('settings.adblock.lastUpdate')}</span>
                </span>
              </div>
            </div>
          )}
        </SettingRow>
        <SettingRow
          label={t('settings.adblock.updateNow')}
          description={t('settings.adblock.updateNowDesc')}
          keywords="update güncelle listeler lists refresh yenile"
        >
          <Button variant="soft" size="sm" icon={<RefreshCw size={14} />} loading={updating} disabled={busy || off} onClick={() => void updateNow()}>
            {updating ? t('settings.adblock.updating') : t('settings.adblock.updateNow')}
          </Button>
        </SettingRow>
        <NumberSelectSetting
          k="adblockAutoUpdateHours"
          label={t('settings.adblockAutoUpdateHours')}
          description={t('settings.adblockAutoUpdateHoursDesc')}
          keywords="auto update otomatik güncelleme aralık interval"
          options={[6, 12, 24, 48, 72, 168].map((h) => ({
            value: h,
            label: h % 24 === 0 ? t('settings.unit.days', { n: h / 24 }) : t('settings.unit.hours', { n: h })
          }))}
        />
      </SettingSection>

      <SettingSection
        title={t('settings.group.adblockLists')}
        icon={<Filter size={16} />}
        description={t('settings.group.adblockListsDesc')}
        keywords="list liste filtre filter easylist easyprivacy ublock"
        actions={
          !isRecommended ? (
            <Button
              size="sm"
              variant="ghost"
              icon={<Sparkles size={14} />}
              disabled={busy || !stats}
              onClick={() => void applyLists([...DEFAULT_SETTINGS.adblockLists], '__recommended')}
            >
              {t('settings.adblock.recommended')}
            </Button>
          ) : (
            <span className={styles.tag} data-tone="success">
              <BadgeCheck size={12} /> {t('settings.adblock.recommendedActive')}
            </span>
          )
        }
      >
        {stats ? (
          stats.lists.map((l) => (
            <ListRow
              key={l.id}
              list={l}
              busy={busy}
              pending={pendingList === l.id || (pendingList === '__recommended' && DEFAULT_SETTINGS.adblockLists.includes(l.id))}
              disabled={false}
              onToggle={(v) => toggleList(l.id, v)}
            />
          ))
        ) : (
          <SettingRow label={t('settings.group.adblockLists')} keywords="list liste" layout="bare">
            {loading ? (
              <div className={styles.skelList} aria-busy="true">
                {[0, 1, 2, 3, 4].map((i) => (
                  <span key={i} className={`skeleton ${styles.skelRow}`} />
                ))}
              </div>
            ) : (
              <ErrorState compact message={error ?? undefined} onRetry={() => void load()} />
            )}
          </SettingRow>
        )}
      </SettingSection>

      <SettingSection title={t('settings.group.adblockCustom')} icon={<FileCode2 size={16} />} description={t('settings.group.adblockCustomDesc')}>
        <SettingRow
          label={t('settings.adblockCustomFilters')}
          keywords="custom özel filtre filter kural rule ubo syntax sözdizimi"
          keys={['adblockCustomFilters']}
          layout="block"
        >
          <CustomFilters onSaved={setStats} />
        </SettingRow>
      </SettingSection>

      <SettingSection title={t('settings.group.adblockRecent')} icon={<Ban size={16} />} description={t('settings.group.adblockRecentDesc')}>
        <SettingRow label={t('settings.adblock.recent')} keywords="recent son engellenen blocked log günlük kayıt" layout="bare">
          {stats ? (
            <RecentLog items={recent} onClear={() => setStats({ ...stats, recentBlocked: [] })} />
          ) : loading ? (
            <div className={styles.skelList}>
              {[0, 1, 2].map((i) => (
                <span key={i} className={`skeleton ${styles.skelRow}`} />
              ))}
            </div>
          ) : (
            <ErrorState compact message={error ?? undefined} onRetry={() => void load()} />
          )}
        </SettingRow>
      </SettingSection>
    </SectionShell>
  )
}
