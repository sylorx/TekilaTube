import type { ReactNode } from 'react'
import { Database } from 'lucide-react'
import { useT } from '../../../i18n'
import DataSection from '../DataSection'
import BackupSettings from './BackupSettings'
import SettingRow from '../SettingRow'
import { SectionShell } from '../SettingSection'
import styles from './sections.module.css'

/** "Veri" section: the import/export UI is provided by DataSection (subscriptions area). */
export default function DataSectionShell(): ReactNode {
  const t = useT()
  return (
    <SectionShell id="data" title={t('settings.section.data')} description={t('settings.section.dataDesc')} icon={<Database size={20} />} keywords="data veri">
      <SettingRow
        label={t('settings.section.data')}
        keywords="import içe aktar export dışa aktar yedek backup geri yükle restore freetube newpipe takeout opml csv json abonelik subscriptions geçmiş history oynatma listesi playlist"
        layout="bare"
        className={styles.flushRow}
      >
        <DataSection />
      </SettingRow>
      <BackupSettings />
    </SectionShell>
  )
}
