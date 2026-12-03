import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Copy, Download, FolderOpen, HardDrive } from 'lucide-react'
import { useT } from '../../../i18n'
import { api, cleanIpcError } from '../../../lib/api'
import { copyText } from '../../../lib/clipboard'
import { useAsync } from '../../../lib/useAsync'
import { toast } from '../../../store/ui'
import ErrorState from '../../states/ErrorState'
import Button from '../../ui/Button'
import IconButton from '../../ui/IconButton'
import SettingRow from '../SettingRow'
import SettingSection, { SectionShell } from '../SettingSection'
import styles from './sections.module.css'

export default function DownloadsSection(): ReactNode {
  const t = useT()
  const folder = useAsync(() => api.downloads.getFolder(), [])
  const [override, setOverride] = useState<string | null>(null)
  const [choosing, setChoosing] = useState(false)
  const path = override ?? folder.data

  const choose = async (): Promise<void> => {
    setChoosing(true)
    try {
      const picked = await api.downloads.chooseFolder()
      if (picked) {
        setOverride(picked)
        toast(t('settings.downloads.changed'), { type: 'success' })
      }
    } catch (err) {
      toast(cleanIpcError(err), { type: 'error' })
    } finally {
      setChoosing(false)
    }
  }

  return (
    <SectionShell
      id="downloads"
      title={t('settings.section.downloads')}
      description={t('settings.section.downloadsDesc')}
      icon={<Download size={20} />}
      keywords="downloads indirmeler"
      actions={
        <Link to="/downloads" className={styles.linkButton}>
          {t('settings.downloads.open')} <ArrowRight size={14} />
        </Link>
      }
    >
      <SettingSection title={t('settings.group.downloadLocation')} icon={<HardDrive size={16} />}>
        <SettingRow
          label={t('settings.downloads.folder')}
          description={t('settings.downloads.folderDesc')}
          keywords="folder klasör konum location path yol kaydet save"
          layout="stacked"
        >
          {folder.error && !path ? (
            <ErrorState compact message={folder.error} onRetry={folder.reload} />
          ) : (
            <div className={styles.pathBox}>
              <FolderOpen size={16} className={styles.pathIcon} />
              {path ? (
                <span className={styles.pathText} title={path}>
                  {path}
                </span>
              ) : (
                <span className={`skeleton ${styles.pathSkel}`} />
              )}
              {path && (
                <IconButton
                  size="xs"
                  icon={<Copy size={13} />}
                  label={t('common.copy')}
                  onClick={() => void copyText(path).then(() => toast(t('common.copied'), { type: 'success', duration: 1500 }))}
                />
              )}
            </div>
          )}
          <Button size="sm" variant="soft" icon={<FolderOpen size={14} />} loading={choosing} onClick={() => void choose()}>
            {t('settings.downloads.change')}
          </Button>
        </SettingRow>
        <SettingRow label={t('settings.downloads.howTitle')} keywords="ffmpeg mp3 m4a kalite quality" layout="bare">
          <p className={styles.note}>{t('settings.downloads.how')}</p>
        </SettingRow>
      </SettingSection>
    </SectionShell>
  )
}
