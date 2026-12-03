import { useState, type ReactNode } from 'react'
import { ArchiveRestore, FolderOpen, HardDriveDownload, History } from 'lucide-react'
import { useT } from '../../../i18n'
import { api, cleanIpcError } from '../../../lib/api'
import { useAsync } from '../../../lib/useAsync'
import { confirmDialog, toast } from '../../../store/ui'
import Button from '../../ui/Button'
import SettingRow from '../SettingRow'
import SettingSection from '../SettingSection'
import { SliderSetting, ToggleSetting } from '../controls'
import styles from './sections.module.css'

function fmtSize(n: number): string {
  return n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`
}

export default function BackupSettings(): ReactNode {
  const t = useT()
  const list = useAsync(() => api.app.listBackups(), [])
  const [busy, setBusy] = useState(false)

  const now = async (): Promise<void> => {
    setBusy(true)
    try {
      await api.app.backupNow()
      toast(t('x.backup.done'), { type: 'success' })
      list.reload()
    } catch (err) {
      toast(cleanIpcError(err), { type: 'error' })
    } finally {
      setBusy(false)
    }
  }

  const restore = async (name: string, when: string): Promise<void> => {
    const ok = await confirmDialog({ title: t('x.backup.restoreTitle'), message: t('x.backup.restoreMsg', { date: when }), confirmLabel: t('x.backup.restore'), danger: true })
    if (!ok) return
    try {
      await api.app.restoreBackup(name)
      toast(t('x.backup.restored'), { type: 'success' })
      setTimeout(() => window.location.reload(), 600)
    } catch (err) {
      toast(cleanIpcError(err), { type: 'error' })
    }
  }

  return (
    <SettingSection title={t('x.backup.title')} icon={<History size={16} />} description={t('x.backup.desc')}>
      <ToggleSetting k="autoBackup" label={t('x.backup.auto')} description={t('x.backup.autoDesc')} keywords="yedek backup otomatik auto" />
      <SliderSetting
        k="autoBackupKeep"
        label={t('x.backup.keep')}
        description={t('x.backup.keepDesc')}
        keywords="yedek backup sayı count keep sakla"
        min={1}
        max={30}
        step={1}
        format={(v) => String(v)}
      />
      <SettingRow label={t('x.backup.list')} keywords="yedek backup geri yükle restore" layout="stacked">
        <div className={styles.backupBar}>
          <Button size="sm" variant="soft" icon={<HardDriveDownload size={14} />} loading={busy} onClick={() => void now()}>
            {t('x.backup.now')}
          </Button>
          <Button size="sm" variant="ghost" icon={<FolderOpen size={14} />} onClick={() => void api.app.openBackups()}>
            {t('x.backup.open')}
          </Button>
        </div>
        {(list.data ?? []).length === 0 ? (
          <p className={styles.sbxEmpty}>{t('x.backup.empty')}</p>
        ) : (
          <ul className={styles.backupList}>
            {(list.data ?? []).map((b) => {
              const when = new Date(b.createdAt).toLocaleString()
              return (
                <li key={b.name}>
                  <span className={styles.backupWhen}>{when}</span>
                  <span className={styles.backupSize}>{fmtSize(b.size)}</span>
                  <Button size="sm" variant="ghost" icon={<ArchiveRestore size={14} />} onClick={() => void restore(b.name, when)}>
                    {t('x.backup.restore')}
                  </Button>
                </li>
              )
            })}
          </ul>
        )}
      </SettingRow>
    </SettingSection>
  )
}
