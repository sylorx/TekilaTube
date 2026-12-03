import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  Activity,
  Check,
  CircleCheck,
  CircleX,
  Copy,
  Cpu,
  Eraser,
  Globe,
  HardDrive,
  Info,
  KeyRound,
  ListFilter,
  RefreshCw,
  RotateCw,
  Search,
  Server,
  Users,
  Wrench
} from 'lucide-react'
import type { Backend } from '@shared/settings'
import type { AppInfo } from '@shared/types'
import { useT } from '../../../i18n'
import { api, cleanIpcError } from '../../../lib/api'
import { copyText } from '../../../lib/clipboard'
import { formatNumber } from '../../../lib/format'
import { useAsync } from '../../../lib/useAsync'
import { useSettings } from '../../../store/settings'
import { confirmDialog, toast } from '../../../store/ui'
import ErrorState from '../../states/ErrorState'
import Button from '../../ui/Button'
import IconButton from '../../ui/IconButton'
import Modal from '../../ui/Modal'
import TextInput from '../../ui/TextInput'
import OptionTiles from '../OptionTiles'
import SettingRow from '../SettingRow'
import SettingSection, { SectionShell } from '../SettingSection'
import { TextSetting, ToggleSetting } from '../controls'
import { setSetting } from '../live'
import { sectionKeys } from '../registry'
import { isHttpUrl, stripTrailingSlash } from './options'
import styles from './sections.module.css'

// ---------------------------------------------------------------------------
// Invidious instances
// ---------------------------------------------------------------------------

interface Instance {
  name: string
  uri: string
  region?: string
  flag?: string
  health?: number
  api?: boolean
  cors?: boolean
  users?: number
  version?: string
}

const INSTANCES_URL = 'https://api.invidious.io/instances.json?sort_by=health'

function num(v: unknown): number | undefined {
  const n = typeof v === 'string' ? parseFloat(v) : typeof v === 'number' ? v : NaN
  return Number.isFinite(n) ? n : undefined
}

function obj(v: unknown): Record<string, unknown> | undefined {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined
}

function parseInstances(raw: unknown): Instance[] {
  if (!Array.isArray(raw)) throw new Error('invalid response')
  const out: Instance[] = []
  for (const entry of raw) {
    if (!Array.isArray(entry) || typeof entry[0] !== 'string') continue
    const info = obj(entry[1])
    if (!info || info.type !== 'https' || typeof info.uri !== 'string') continue
    const monitor = obj(info.monitor)
    const ratio30 = obj(monitor?.['30dRatio'])
    const stats = obj(info.stats)
    const usage = obj(stats?.usage)
    const usersObj = obj(usage?.users)
    const software = obj(stats?.software)
    out.push({
      name: entry[0],
      uri: stripTrailingSlash(info.uri),
      region: typeof info.region === 'string' ? info.region : undefined,
      flag: typeof info.flag === 'string' ? info.flag : undefined,
      health: num(ratio30?.ratio) ?? num(monitor?.uptime),
      api: typeof info.api === 'boolean' ? info.api : undefined,
      cors: typeof info.cors === 'boolean' ? info.cors : undefined,
      users: num(usersObj?.total),
      version: typeof software?.version === 'string' ? software.version : undefined
    })
  }
  return out
}

async function fetchJson(url: string, timeoutMs: number): Promise<unknown> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch(url, { signal: ctrl.signal, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return await res.json()
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw new Error('timeout')
    throw err
  } finally {
    clearTimeout(timer)
  }
}

function healthTone(h?: number): string {
  if (h === undefined) return 'muted'
  if (h >= 95) return 'success'
  if (h >= 80) return 'warning'
  return 'danger'
}

function InstancePicker({ open, onClose, current }: { open: boolean; onClose(): void; current: string }): ReactNode {
  const t = useT()
  const [query, setQuery] = useState('')
  const [apiOnly, setApiOnly] = useState(true)
  const list = useAsync(async () => (open ? parseInstances(await fetchJson(INSTANCES_URL, 12000)) : []), [open])

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (list.data ?? []).filter(
      (i) => (!apiOnly || i.api !== false) && (!q || i.name.toLowerCase().includes(q) || (i.region ?? '').toLowerCase().includes(q))
    )
  }, [list.data, query, apiOnly])

  const pick = (inst: Instance): void => {
    void setSetting({ invidiousInstance: inst.uri })
    toast(t('settings.invidious.picked', { name: inst.name }), { type: 'success' })
    onClose()
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('settings.invidious.pickerTitle')}
      subtitle={t('settings.invidious.pickerSubtitle')}
      icon={<Server size={18} />}
      width={640}
      initialFocus="input"
    >
      <div className={styles.pickerToolbar}>
        <TextInput
          icon={<Search size={15} />}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onClear={() => setQuery('')}
          placeholder={t('settings.invidious.search')}
          aria-label={t('settings.invidious.search')}
          wrapperClassName={styles.pickerSearch}
        />
        <Button size="sm" variant={apiOnly ? 'soft' : 'ghost'} icon={<ListFilter size={14} />} onClick={() => setApiOnly((v) => !v)} aria-pressed={apiOnly}>
          {t('settings.invidious.apiOnly')}
        </Button>
        <IconButton size="sm" icon={<RefreshCw size={15} />} label={t('common.refresh')} onClick={list.reload} disabled={list.loading} />
      </div>
      <div className={styles.pickerList}>
        {list.loading ? (
          Array.from({ length: 6 }, (_, i) => <span key={i} className={`skeleton ${styles.skelRow}`} />)
        ) : list.error ? (
          <ErrorState compact message={list.error} onRetry={list.reload} />
        ) : shown.length === 0 ? (
          <div className={styles.emptyInline}>
            <Server size={18} />
            <span>{t('states.noResults')}</span>
          </div>
        ) : (
          shown.map((inst) => {
            const selected = stripTrailingSlash(current) === inst.uri
            return (
              <button key={inst.uri} type="button" className={`${styles.instance} ${selected ? styles.instanceOn : ''}`} onClick={() => pick(inst)}>
                <span className={styles.instanceFlag} aria-hidden="true">
                  {inst.region ?? '—'}
                </span>
                <span className={styles.instanceText}>
                  <span className={styles.instanceName}>
                    {inst.name}
                    {selected && <Check size={14} />}
                  </span>
                  <span className={styles.instanceMeta}>
                    {inst.version && <span>v{inst.version.split('-')[0]}</span>}
                    {inst.users !== undefined && (
                      <span>
                        <Users size={11} /> {formatNumber(inst.users)}
                      </span>
                    )}
                    {inst.api === false && <span data-tone="danger">{t('settings.invidious.noApi')}</span>}
                    {inst.cors === true && <span>CORS</span>}
                  </span>
                </span>
                <span className={styles.health} data-tone={healthTone(inst.health)}>
                  <Activity size={12} />
                  {inst.health !== undefined ? `%${inst.health.toFixed(1)}` : '—'}
                </span>
              </button>
            )
          })
        )}
      </div>
    </Modal>
  )
}

type TestState = { status: 'idle' } | { status: 'testing' } | { status: 'ok'; ms: number; version?: string } | { status: 'error'; message: string }

function ConnectionTest({ instance }: { instance: string }): ReactNode {
  const t = useT()
  const [state, setState] = useState<TestState>({ status: 'idle' })

  useEffect(() => setState({ status: 'idle' }), [instance])

  const run = async (): Promise<void> => {
    setState({ status: 'testing' })
    const started = performance.now()
    try {
      const data = obj(await fetchJson(`${stripTrailingSlash(instance)}/api/v1/stats`, 10000))
      const ms = Math.round(performance.now() - started)
      const software = obj(data?.software)
      setState({ status: 'ok', ms, version: typeof software?.version === 'string' ? software.version : undefined })
    } catch (err) {
      setState({ status: 'error', message: err instanceof Error ? err.message : String(err) })
    }
  }

  return (
    <div className={styles.testRow}>
      <Button size="sm" variant="soft" icon={<Activity size={14} />} loading={state.status === 'testing'} onClick={() => void run()}>
        {t('settings.invidious.test')}
      </Button>
      {state.status === 'ok' && (
        <span className={styles.testResult} data-tone="success" role="status">
          <CircleCheck size={14} /> {t('settings.invidious.testOk', { ms: state.ms })}
          {state.version && <span className={styles.testVersion}>v{state.version.split('-')[0]}</span>}
        </span>
      )}
      {state.status === 'error' && (
        <span className={styles.testResult} data-tone="danger" role="alert">
          <CircleX size={14} /> {t('settings.invidious.testFailed', { error: state.message === 'timeout' ? t('settings.invidious.timeout') : state.message })}
        </span>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// App info
// ---------------------------------------------------------------------------

function AppInfoTable(): ReactNode {
  const t = useT()
  const info = useAsync<AppInfo>(() => api.app.info(), [])
  if (info.error) return <ErrorState compact message={info.error} onRetry={info.reload} />
  const d = info.data
  const rows: Array<[string, string | undefined]> = [
    [t('settings.info.version'), d?.version],
    ['Electron', d?.electron],
    ['Chromium', d?.chrome],
    ['Node.js', d?.node],
    [t('settings.info.platform'), d?.platform],
    [t('settings.info.userData'), d?.userDataPath]
  ]
  const copyAll = (): void => {
    if (!d) return
    const text = rows.map(([k, v]) => `${k}: ${v ?? ''}`).join('\n')
    void copyText(`TekilaTube\n${text}`).then(() => toast(t('common.copied'), { type: 'success', duration: 1500 }))
  }
  return (
    <div className={styles.infoWrap}>
      <dl className={styles.infoGrid}>
        {rows.map(([k, v]) => (
          <div key={k} className={styles.infoItem}>
            <dt>{k}</dt>
            <dd title={v}>{v ?? <span className={`skeleton ${styles.infoSkel}`} />}</dd>
          </div>
        ))}
      </dl>
      <div className={styles.inlineActions}>
        <Button size="sm" variant="ghost" icon={<Copy size={14} />} disabled={!d} onClick={copyAll}>
          {t('settings.info.copy')}
        </Button>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Section
// ---------------------------------------------------------------------------

export default function AdvancedSection(): ReactNode {
  const t = useT()
  const s = useSettings()
  const [pickerOpen, setPickerOpen] = useState(false)
  const [busy, setBusy] = useState<'session' | 'cache' | 'relaunch' | 'update' | null>(null)

  const run = useCallback(
    async (kind: 'session' | 'cache' | 'relaunch', fn: () => Promise<void>, success?: string): Promise<void> => {
      setBusy(kind)
      try {
        await fn()
        if (success) toast(success, { type: 'success' })
      } catch (err) {
        toast(cleanIpcError(err), { type: 'error' })
      } finally {
        setBusy(null)
      }
    },
    []
  )

  const clearCache = async (): Promise<void> => {
    const ok = await confirmDialog({
      title: t('settings.advanced.clearCacheTitle'),
      message: t('settings.advanced.clearCacheMessage'),
      confirmLabel: t('settings.advanced.clearCache')
    })
    if (ok) await run('cache', () => api.app.clearCache(), t('settings.advanced.cacheCleared'))
  }

  const checkUpdates = async (): Promise<void> => {
    setBusy('update')
    try {
      const info = await api.app.checkUpdates()
      if (info.error) toast(t('x.update.failed', { error: info.error }), { type: 'error' })
      else if (info.available)
        toast(t('x.update.available', { version: info.latest ?? '' }), {
          type: 'info',
          duration: 15000,
          action: info.url ? { label: t('x.update.download'), onClick: () => void api.app.openExternal(info.url!) } : undefined
        })
      else toast(t('x.update.upToDate', { version: info.current }), { type: 'success' })
    } catch (err) {
      toast(t('x.update.failed', { error: cleanIpcError(err) }), { type: 'error' })
    } finally {
      setBusy(null)
    }
  }

  const relaunch = async (): Promise<void> => {
    const ok = await confirmDialog({
      title: t('settings.advanced.relaunchTitle'),
      message: t('settings.advanced.relaunchMessage'),
      confirmLabel: t('settings.relaunchNow')
    })
    if (ok) await run('relaunch', () => api.app.relaunch())
  }

  return (
    <SectionShell
      id="advanced"
      title={t('settings.section.advanced')}
      description={t('settings.section.advancedDesc')}
      icon={<Wrench size={20} />}
      keys={sectionKeys('advanced')}
      keywords="advanced gelişmiş"
    >
      <SettingSection title={t('settings.group.backend')} icon={<Cpu size={16} />}>
        <SettingRow
          label={t('settings.backend')}
          description={t('settings.backendDesc')}
          keywords="backend arka uç local yerel innertube invidious api"
          keys={['backend']}
          layout="block"
        >
          <OptionTiles<Backend>
            value={s.backend}
            onChange={(v) => void setSetting({ backend: v })}
            ariaLabel={t('settings.backend')}
            minWidth={220}
            compact
            options={[
              { value: 'local', label: t('settings.backend.local'), description: t('settings.backend.localDesc'), icon: <HardDrive size={16} /> },
              { value: 'invidious', label: t('settings.backend.invidious'), description: t('settings.backend.invidiousDesc'), icon: <Globe size={16} /> }
            ]}
          />
        </SettingRow>
        <ToggleSetting
          k="backendFallback"
          label={t('settings.backendFallback')}
          description={t('settings.backendFallbackDesc')}
          keywords="fallback yedek hata error"
        />
        <TextSetting
          k="invidiousInstance"
          label={t('settings.invidiousInstance')}
          description={t('settings.invidiousInstanceDesc')}
          keywords="invidious instance sunucu örnek url"
          icon={<Server size={15} />}
          placeholder="https://inv.nadeko.net"
          mono
          normalize={stripTrailingSlash}
          validate={(v) => (isHttpUrl(v) ? null : 'settings.invalidUrl')}
          extra={
            <Button size="sm" variant="ghost" icon={<ListFilter size={14} />} onClick={() => setPickerOpen(true)}>
              {t('settings.invidious.pick')}
            </Button>
          }
          footer={<ConnectionTest instance={s.invidiousInstance} />}
        />
      </SettingSection>

      <SettingSection title={t('settings.group.maintenance')} icon={<Wrench size={16} />}>
        <SettingRow
          label={t('settings.advanced.resetSession')}
          description={t('settings.advanced.resetSessionDesc')}
          keywords="innertube session oturum sıfırla reset"
          icon={<KeyRound size={14} />}
        >
          <Button
            size="sm"
            variant="soft"
            icon={<RotateCw size={14} />}
            loading={busy === 'session'}
            disabled={busy !== null}
            onClick={() => void run('session', () => api.yt.resetSession(), t('settings.advanced.sessionReset'))}
          >
            {t('settings.advanced.resetSessionButton')}
          </Button>
        </SettingRow>
        <SettingRow
          label={t('settings.advanced.clearCache')}
          description={t('settings.advanced.clearCacheDesc')}
          keywords="cache önbellek temizle clear"
          icon={<Eraser size={14} />}
        >
          <Button size="sm" variant="soft" icon={<Eraser size={14} />} loading={busy === 'cache'} disabled={busy !== null} onClick={() => void clearCache()}>
            {t('settings.advanced.clearCache')}
          </Button>
        </SettingRow>
        <SettingRow
          label={t('settings.advanced.relaunch')}
          description={t('settings.advanced.relaunchDesc')}
          keywords="relaunch yeniden başlat restart"
          icon={<RefreshCw size={14} />}
        >
          <Button size="sm" variant="soft" icon={<RefreshCw size={14} />} loading={busy === 'relaunch'} disabled={busy !== null} onClick={() => void relaunch()}>
            {t('settings.relaunchNow')}
          </Button>
        </SettingRow>
        <ToggleSetting
          k="checkForUpdates"
          label={t('settings.checkForUpdates')}
          description={t('settings.checkForUpdatesDesc')}
          keywords="update güncelleme denetle check"
        />
        <TextSetting
          k="updateRepo"
          label={t('x.update.repo')}
          description={t('x.update.repoDesc')}
          keywords="update güncelleme github repo depo"
          placeholder="kullanici/tekilatube"
          mono
          normalize={(v) => v.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\/+$/, '')}
          extra={
            <Button size="sm" variant="soft" icon={<RefreshCw size={14} />} loading={busy === 'update'} disabled={busy !== null} onClick={() => void checkUpdates()}>
              {t('x.update.checkNow')}
            </Button>
          }
        />
      </SettingSection>

      <SettingSection title={t('settings.group.appInfo')} icon={<Info size={16} />}>
        <SettingRow label={t('settings.group.appInfo')} keywords="version sürüm electron chromium node platform bilgi info" layout="bare">
          <AppInfoTable />
        </SettingRow>
      </SettingSection>

      <InstancePicker open={pickerOpen} onClose={() => setPickerOpen(false)} current={s.invidiousInstance} />
    </SectionShell>
  )
}
