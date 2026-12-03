import type { ReactNode } from 'react'
import { ExternalLink, ImageIcon, Sparkles, ThumbsDown, Type } from 'lucide-react'
import { useT } from '../../../i18n'
import { openExternal } from '../../../lib/links'
import { useSettings } from '../../../store/settings'
import Button from '../../ui/Button'
import SettingRow from '../SettingRow'
import SettingSection, { SectionShell } from '../SettingSection'
import { ToggleSetting } from '../controls'
import { sectionKeys } from '../registry'
import styles from './sections.module.css'

export default function DeArrowSection(): ReactNode {
  const t = useT()
  const s = useSettings()

  return (
    <SectionShell
      id="dearrow"
      title={t('settings.section.dearrow')}
      description={t('settings.section.dearrowDesc')}
      icon={<Sparkles size={20} />}
      keys={sectionKeys('dearrow')}
      keywords="dearrow dislike"
    >
      <SettingSection
        title={t('settings.group.dearrow')}
        icon={<Type size={16} />}
        description={t('settings.group.dearrowDesc')}
        actions={
          <Button size="sm" variant="ghost" icon={<ExternalLink size={14} />} onClick={() => openExternal('https://dearrow.ajay.app')}>
            {t('settings.learnMore')}
          </Button>
        }
      >
        <ToggleSetting
          k="deArrowEnabled"
          label={t('settings.deArrowEnabled')}
          description={t('settings.deArrowEnabledDesc')}
          keywords="dearrow başlık title clickbait tık tuzağı"
        />
        <ToggleSetting
          k="deArrowThumbnails"
          label={t('settings.deArrowThumbnails')}
          description={t('settings.deArrowThumbnailsDesc')}
          keywords="dearrow thumbnail küçük resim"
          icon={<ImageIcon size={14} />}
          disabled={!s.deArrowEnabled}
        />
        <SettingRow label={t('settings.dearrow.example')} keywords="örnek example dearrow" layout="bare">
          <div className={styles.compare} aria-hidden="true">
            <div className={styles.compareItem}>
              <span className={styles.compareTag} data-tone="danger">
                {t('settings.dearrow.before')}
              </span>
              <span className={styles.compareTitle}>{t('settings.dearrow.beforeTitle')}</span>
            </div>
            <div className={styles.compareItem}>
              <span className={styles.compareTag} data-tone="success">
                {t('settings.dearrow.after')}
              </span>
              <span className={styles.compareTitle}>{t('settings.dearrow.afterTitle')}</span>
            </div>
          </div>
        </SettingRow>
      </SettingSection>

      <SettingSection
        title={t('settings.group.ryd')}
        icon={<ThumbsDown size={16} />}
        description={t('settings.group.rydDesc')}
        actions={
          <Button size="sm" variant="ghost" icon={<ExternalLink size={14} />} onClick={() => openExternal('https://returnyoutubedislike.com')}>
            {t('settings.learnMore')}
          </Button>
        }
      >
        <ToggleSetting
          k="returnDislikeEnabled"
          label={t('settings.returnDislikeEnabled')}
          description={t('settings.returnDislikeEnabledDesc')}
          keywords="dislike beğenmeme ryd return youtube dislike"
        />
      </SettingSection>
    </SectionShell>
  )
}
