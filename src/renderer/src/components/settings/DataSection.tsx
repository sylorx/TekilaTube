import { useMemo, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Archive,
  ArchiveRestore,
  Ban,
  Database,
  Download,
  Eraser,
  History,
  ListVideo,
  RotateCcw,
  Rss,
  TriangleAlert,
  Upload,
  UserRound,
  Users
} from 'lucide-react'
import type { Profile } from '@shared/types'
import { useT, type TFunction } from '../../i18n'
import { getSettings, updateSettings, useSettingsStore } from '../../store/settings'
import { useLibrary } from '../../store/library'
import { confirmDialog, toast } from '../../store/ui'
import { formatDateTime, formatNumber } from '../../lib/format'
import {
  clearFeedCaches,
  resetLibraryData,
  runBackupExport,
  runBackupRestore,
  runHistoryExport,
  runHistoryImport,
  runPlaylistExport,
  runPlaylistImport,
  runSubscriptionExport,
  runSubscriptionImport,
  summarizeLibrary,
  type BackupSummary,
  type HistoryExportFormat,
  type PlaylistExportFormat,
  type SubscriptionExportFormat
} from '../../lib/importExport'
import Button from '../ui/Button'
import Select from '../ui/Select'
import SettingSection, { SectionShell } from './SettingSection'
import SettingRow from './SettingRow'
import { useSettingsSearch } from './context'
import styles from './DataSection.module.css'

// ============================================================================
// Settings → Veri: import / export of subscriptions, history and playlists,
// full backup / restore and data reset.
// ============================================================================

type Busy =
  | 'subsImport'
  | 'subsExport'
  | 'historyImport'
  | 'historyExport'
  | 'playlistImport'
  | 'playlistExport'
  | 'backupExport'
  | 'backupRestore'
  | 'reset'
  | null

type SubsScope = 'active' | 'all'

function askImportProfiles(t: TFunction, count: number): Promise<boolean> {
  return confirmDialog({
    title: t('subscriptions.import.profilesTitle'),
    message: t('subscriptions.import.profilesMessage', { count }),
    confirmLabel: t('subscriptions.import.profilesConfirm'),
    cancelLabel: t('subscriptions.import.profilesCancel')
  })
}

export default function DataSection(): ReactNode {
  const t = useT()
  const navigate = useNavigate()
  const lang = useSettingsStore((s) => s.settings.language)
  const data = useLibrary((s) => s.data)
  const search = useSettingsSearch()

  const [busy, setBusy] = useState<Busy>(null)
  const [targetProfile, setTargetProfile] = useState<string>('')
  const [subsFormat, setSubsFormat] = useState<SubscriptionExportFormat>('freetube')
  const [subsScope, setSubsScope] = useState<SubsScope>('all')
  const [historyFormat, setHistoryFormat] = useState<HistoryExportFormat>('freetube')
  const [playlistFormat, setPlaylistFormat] = useState<PlaylistExportFormat>('freetube')

  const activeProfile: Profile = data.profiles.find((p) => p.id === data.activeProfileId) ?? data.profiles[0]
  const importTarget = data.profiles.some((p) => p.id === targetProfile) ? targetProfile : activeProfile.id
  const summary = useMemo(() => summarizeLibrary(data), [data])
  const userPlaylists = data.playlists.filter((p) => !p.protected).length
  const playlistVideos = data.playlists.reduce((n, p) => n + p.videos.length, 0)

  /** runs one action at a time and always clears the busy flag */
  const run = async (key: Exclude<Busy, null>, fn: () => Promise<unknown>): Promise<void> => {
    if (busy) return
    setBusy(key)
    try {
      await fn()
    } catch (err) {
      toast(t('subscriptions.importError.generic', { error: err instanceof Error ? err.message : String(err) }), { type: 'error' })
    } finally {
      setBusy(null)
    }
  }

  // ---- actions ---------------------------------------------------------------
  const importSubs = (): Promise<void> =>
    run('subsImport', () => runSubscriptionImport(t, { profileId: importTarget, askProfiles: (count) => askImportProfiles(t, count) }))

  const exportSubs = (): Promise<void> =>
    run('subsExport', () => {
      const profiles = subsScope === 'all' ? data.profiles : [activeProfile]
      return runSubscriptionExport(t, subsFormat, profiles)
    })

  const confirmRestore = (s: BackupSummary): Promise<boolean> => {
    const lines = [
      t('subscriptions.backup.summary', {
        profiles: formatNumber(s.profiles, lang),
        subscriptions: formatNumber(s.subscriptions, lang),
        history: formatNumber(s.history, lang),
        playlists: formatNumber(s.playlists, lang)
      })
    ]
    if (s.exportedAt) lines.push(t('subscriptions.backup.createdAt', { date: formatDateTime(s.exportedAt, lang) }))
    if (s.appVersion) lines.push(t('subscriptions.backup.appVersion', { version: s.appVersion }))
    lines.push(t('subscriptions.backup.restoreWarning'))
    return confirmDialog({
      title: t('subscriptions.backup.restoreTitle'),
      message: lines.join('\n'),
      confirmLabel: t('subscriptions.backup.restoreConfirm'),
      danger: true
    })
  }

  const restore = (): Promise<void> => run('backupRestore', () => runBackupRestore(t, confirmRestore, (settings) => updateSettings(settings)))

  const clearCache = async (): Promise<void> => {
    await clearFeedCaches(data.profiles.map((p) => p.id))
    toast(t('subscriptions.danger.cacheCleared'), { type: 'success' })
  }

  const clearHistory = async (): Promise<void> => {
    if (data.history.length === 0) return
    const ok = await confirmDialog({
      title: t('subscriptions.danger.clearHistoryTitle'),
      message: t('subscriptions.danger.clearHistoryMessage', { count: formatNumber(data.history.length, lang) }),
      confirmLabel: t('subscriptions.danger.clearHistoryConfirm'),
      danger: true
    })
    if (!ok) return
    const backup = useLibrary.getState().data.history
    useLibrary.getState().clearHistory()
    toast(t('subscriptions.danger.historyCleared'), {
      type: 'success',
      action: { label: t('common.undo'), onClick: () => useLibrary.getState().replace({ ...useLibrary.getState().data, history: backup }) }
    })
  }

  const resetAll = (): Promise<void> =>
    run('reset', async () => {
      const ok = await confirmDialog({
        title: t('subscriptions.danger.resetTitle'),
        message: t('subscriptions.danger.resetMessage'),
        confirmLabel: t('subscriptions.danger.resetConfirm'),
        danger: true
      })
      if (!ok) return
      await resetLibraryData()
      await useSettingsStore.getState().reset()
      setTargetProfile('')
      toast(t('subscriptions.danger.resetDone'), { type: 'success', duration: 6000 })
    })

  // ---- options -----------------------------------------------------------------
  const profileOptions = data.profiles.map((p) => ({
    value: p.id,
    label: p.name,
    description: t('subscriptions.channels.profileSubs', { count: p.subscriptions.length }),
    icon: <span className={styles.profileDot} style={{ background: p.color }} />
  }))
  const subsFormatOptions: Array<{ value: SubscriptionExportFormat; label: string; description: string }> = [
    { value: 'freetube', label: t('subscriptions.export.freetube'), description: t('subscriptions.data.fmtFreetubeSubs') },
    { value: 'newpipe', label: t('subscriptions.export.newpipe'), description: t('subscriptions.data.fmtNewpipe') },
    { value: 'opml', label: t('subscriptions.export.opml'), description: t('subscriptions.data.fmtOpml') },
    { value: 'csv', label: t('subscriptions.export.csv'), description: t('subscriptions.data.fmtCsv') }
  ]
  const scopeOptions: Array<{ value: SubsScope; label: string }> = [
    { value: 'all', label: t('subscriptions.data.scopeAll') },
    { value: 'active', label: t('subscriptions.data.scopeActive', { profile: activeProfile.name }) }
  ]
  const simpleFormatOptions = (kind: 'history' | 'playlists'): Array<{ value: 'freetube' | 'tubes'; label: string; description: string }> => [
    { value: 'freetube', label: t('subscriptions.data.fmtFreetubeDb'), description: t(`subscriptions.data.fmtFreetube.${kind}`) },
    { value: 'tubes', label: t('subscriptions.data.fmtTubesJson'), description: t('subscriptions.data.fmtTubes') }
  ]

  const stats: Array<{ icon: ReactNode; label: string; value: number }> = [
    { icon: <UserRound size={16} />, label: t('subscriptions.data.statProfiles'), value: summary.profiles },
    { icon: <Users size={16} />, label: t('subscriptions.data.statSubscriptions'), value: summary.subscriptions },
    { icon: <History size={16} />, label: t('subscriptions.data.statHistory'), value: summary.history },
    { icon: <ListVideo size={16} />, label: t('subscriptions.data.statPlaylists'), value: summary.playlists },
    { icon: <Ban size={16} />, label: t('subscriptions.data.statBlocked'), value: data.blockedChannels.length }
  ]

  const disabled = busy !== null

  return (
    <SectionShell
      id="data"
      title={t('subscriptions.data.title')}
      description={t('subscriptions.data.description')}
      icon={<Database size={20} />}
      keywords="data veri import export içe dışa aktar yedek backup freetube newpipe takeout opml csv"
    >
      {search.tokens.length === 0 && (
        <div className={styles.stats} aria-label={t('subscriptions.data.statsLabel')}>
          {stats.map((s) => (
            <div key={s.label} className={styles.stat}>
              <span className={styles.statIcon}>{s.icon}</span>
              <span className={styles.statText}>
                <span className={`${styles.statValue} tabular-nums`}>{formatNumber(s.value, lang)}</span>
                <span className={styles.statLabel}>{s.label}</span>
              </span>
            </div>
          ))}
        </div>
      )}

      {/* ---- subscriptions ---- */}
      <SettingSection title={t('subscriptions.data.subsTitle')} icon={<Rss size={16} />} keywords="abonelik subscription kanal channel">
        <SettingRow
          label={t('subscriptions.data.subsImport')}
          description={t('subscriptions.data.subsImportDesc')}
          keywords="freetube newpipe youtube google takeout opml csv db json"
          icon={<Upload size={16} />}
        >
          {data.profiles.length > 1 && (
            <Select value={importTarget} options={profileOptions} onChange={setTargetProfile} ariaLabel={t('subscriptions.data.targetProfile')} size="sm" minWidth={220} />
          )}
          <Button variant="primary" icon={<Upload size={16} />} loading={busy === 'subsImport'} disabled={disabled} onClick={() => void importSubs()}>
            {t('common.import')}
          </Button>
        </SettingRow>
        <SettingRow
          label={t('subscriptions.data.subsExport')}
          description={t('subscriptions.data.subsExportDesc', { count: formatNumber(summary.subscriptions, lang) })}
          keywords="freetube newpipe opml csv takeout"
          icon={<Download size={16} />}
        >
          {data.profiles.length > 1 ? (
            <Select<SubsScope> value={subsScope} options={scopeOptions} onChange={setSubsScope} ariaLabel={t('subscriptions.data.scope')} size="sm" minWidth={220} />
          ) : null}
          <Select<SubscriptionExportFormat> value={subsFormat} options={subsFormatOptions} onChange={setSubsFormat} ariaLabel={t('subscriptions.data.format')} size="sm" minWidth={260} />
          <Button icon={<Download size={16} />} loading={busy === 'subsExport'} disabled={disabled || summary.subscriptions === 0} onClick={() => void exportSubs()}>
            {t('common.export')}
          </Button>
        </SettingRow>
        <SettingRow label={t('subscriptions.data.manage')} description={t('subscriptions.data.manageDesc')} icon={<Users size={16} />}>
          <Button variant="ghost" onClick={() => navigate('/channels')}>
            {t('subscriptions.data.manageOpen')}
          </Button>
        </SettingRow>
      </SettingSection>

      {/* ---- history ---- */}
      <SettingSection title={t('subscriptions.data.historyTitle')} icon={<History size={16} />} keywords="geçmiş history izleme watch">
        <SettingRow
          label={t('subscriptions.data.historyImport')}
          description={t('subscriptions.data.historyImportDesc')}
          keywords="freetube takeout watch-history.json db"
          icon={<Upload size={16} />}
        >
          <Button variant="primary" icon={<Upload size={16} />} loading={busy === 'historyImport'} disabled={disabled} onClick={() => void run('historyImport', () => runHistoryImport(t))}>
            {t('common.import')}
          </Button>
        </SettingRow>
        <SettingRow
          label={t('subscriptions.data.historyExport')}
          description={t('subscriptions.data.historyExportDesc', { count: formatNumber(data.history.length, lang) })}
          icon={<Download size={16} />}
        >
          <Select<HistoryExportFormat> value={historyFormat} options={simpleFormatOptions('history')} onChange={setHistoryFormat} ariaLabel={t('subscriptions.data.format')} size="sm" minWidth={240} />
          <Button
            icon={<Download size={16} />}
            loading={busy === 'historyExport'}
            disabled={disabled || data.history.length === 0}
            onClick={() => void run('historyExport', () => runHistoryExport(t, historyFormat))}
          >
            {t('common.export')}
          </Button>
        </SettingRow>
      </SettingSection>

      {/* ---- playlists ---- */}
      <SettingSection title={t('subscriptions.data.playlistsTitle')} icon={<ListVideo size={16} />} keywords="oynatma listesi playlist favoriler favorites">
        <SettingRow
          label={t('subscriptions.data.playlistsImport')}
          description={t('subscriptions.data.playlistsImportDesc')}
          keywords="freetube playlists.db json"
          icon={<Upload size={16} />}
        >
          <Button variant="primary" icon={<Upload size={16} />} loading={busy === 'playlistImport'} disabled={disabled} onClick={() => void run('playlistImport', () => runPlaylistImport(t))}>
            {t('common.import')}
          </Button>
        </SettingRow>
        <SettingRow
          label={t('subscriptions.data.playlistsExport')}
          description={t('subscriptions.data.playlistsExportDesc', { count: formatNumber(userPlaylists, lang), videos: formatNumber(playlistVideos, lang) })}
          icon={<Download size={16} />}
        >
          <Select<PlaylistExportFormat> value={playlistFormat} options={simpleFormatOptions('playlists')} onChange={setPlaylistFormat} ariaLabel={t('subscriptions.data.format')} size="sm" minWidth={240} />
          <Button
            icon={<Download size={16} />}
            loading={busy === 'playlistExport'}
            disabled={disabled || (userPlaylists === 0 && playlistVideos === 0)}
            onClick={() => void run('playlistExport', () => runPlaylistExport(t, playlistFormat))}
          >
            {t('common.export')}
          </Button>
        </SettingRow>
      </SettingSection>

      {/* ---- backup ---- */}
      <SettingSection title={t('subscriptions.data.backupTitle')} description={t('subscriptions.data.backupDesc')} icon={<Archive size={16} />} keywords="yedek backup geri yükle restore">
        <SettingRow label={t('subscriptions.data.backupExport')} description={t('subscriptions.data.backupExportDesc')} icon={<Archive size={16} />}>
          <Button variant="primary" icon={<Archive size={16} />} loading={busy === 'backupExport'} disabled={disabled} onClick={() => void run('backupExport', () => runBackupExport(t, getSettings()))}>
            {t('subscriptions.data.backupExportButton')}
          </Button>
        </SettingRow>
        <SettingRow label={t('subscriptions.data.backupRestore')} description={t('subscriptions.data.backupRestoreDesc')} icon={<ArchiveRestore size={16} />}>
          <Button icon={<ArchiveRestore size={16} />} loading={busy === 'backupRestore'} disabled={disabled} onClick={() => void restore()}>
            {t('subscriptions.data.backupRestoreButton')}
          </Button>
        </SettingRow>
      </SettingSection>

      {/* ---- danger zone ---- */}
      <SettingSection title={t('subscriptions.danger.title')} icon={<TriangleAlert size={16} />} className={styles.danger} keywords="sıfırla reset sil delete temizle clear">
        <SettingRow label={t('subscriptions.danger.cache')} description={t('subscriptions.danger.cacheDesc')} icon={<Eraser size={16} />}>
          <Button variant="ghost" icon={<Eraser size={16} />} disabled={disabled} onClick={() => void clearCache()}>
            {t('subscriptions.danger.cacheButton')}
          </Button>
        </SettingRow>
        <SettingRow label={t('subscriptions.danger.clearHistory')} description={t('subscriptions.danger.clearHistoryDesc')} icon={<History size={16} />}>
          <Button variant="ghost" icon={<Eraser size={16} />} disabled={disabled || data.history.length === 0} onClick={() => void clearHistory()}>
            {t('subscriptions.danger.clearHistoryButton')}
          </Button>
        </SettingRow>
        <SettingRow label={t('subscriptions.danger.reset')} description={t('subscriptions.danger.resetDesc')} icon={<RotateCcw size={16} />}>
          <Button variant="danger" icon={<RotateCcw size={16} />} loading={busy === 'reset'} disabled={disabled} onClick={() => void resetAll()}>
            {t('subscriptions.danger.resetButton')}
          </Button>
        </SettingRow>
      </SettingSection>
    </SectionShell>
  )
}
