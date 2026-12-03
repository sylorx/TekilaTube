import { useMemo, type ReactNode } from 'react'
import { AppWindow, Flame, Globe2, History, Home, Languages, ListVideo, Search, Settings2, TriangleAlert, Users, WandSparkles } from 'lucide-react'
import type { StartPage } from '@shared/settings'
import { useT } from '../../../i18n'
import { useSettings } from '../../../store/settings'
import OptionTiles from '../OptionTiles'
import SettingRow from '../SettingRow'
import SettingSection, { SectionShell } from '../SettingSection'
import { SelectSetting, ToggleSetting } from '../controls'
import { setSetting } from '../live'
import { sectionKeys } from '../registry'
import { CONTENT_LANGUAGES, REGION_CODES, languageLabel, nativeLanguageLabel, regionLabel, sortByLabel } from './options'
import styles from './sections.module.css'

export default function GeneralSection(): ReactNode {
  const t = useT()
  const s = useSettings()
  const lang = s.language

  const regionOptions = useMemo(
    () => sortByLabel(REGION_CODES.map((code) => ({ value: code, label: regionLabel(code, lang), description: code })), lang),
    [lang]
  )
  const contentOptions = useMemo(
    () =>
      sortByLabel(
        CONTENT_LANGUAGES.map((code) => {
          const native = nativeLanguageLabel(code)
          const label = languageLabel(code, lang)
          return { value: code, label, description: native !== label ? `${native} · ${code}` : code }
        }),
        lang
      ),
    [lang]
  )
  // keep an unusual persisted value selectable
  if (!regionOptions.some((o) => o.value === s.region)) regionOptions.push({ value: s.region, label: s.region, description: s.region })
  if (!contentOptions.some((o) => o.value === s.contentLanguage))
    contentOptions.push({ value: s.contentLanguage, label: s.contentLanguage, description: s.contentLanguage })

  const startOptions: Array<{ value: StartPage; label: string; icon: ReactNode; disabled?: boolean }> = [
    { value: 'subscriptions', label: t('settings.start.subscriptions'), icon: <Users size={16} /> },
    { value: 'foryou', label: t('x.foryou.title'), icon: <WandSparkles size={16} /> },
    { value: 'trending', label: t('settings.start.trending'), icon: <Flame size={16} /> },
    { value: 'popular', label: t('settings.start.popular'), icon: <Globe2 size={16} /> },
    { value: 'history', label: t('settings.start.history'), icon: <History size={16} /> },
    { value: 'playlists', label: t('settings.start.playlists'), icon: <ListVideo size={16} /> },
    { value: 'search', label: t('settings.start.search'), icon: <Search size={16} /> }
  ]
  const startHidden = (s.startPage === 'trending' && s.hideTrending) || (s.startPage === 'popular' && s.hidePopular)

  return (
    <SectionShell
      id="general"
      title={t('settings.section.general')}
      description={t('settings.section.generalDesc')}
      icon={<Settings2 size={20} />}
      keys={sectionKeys('general')}
      keywords="general genel"
    >
      <SettingSection title={t('settings.group.languageRegion')} icon={<Languages size={16} />}>
        <SelectSetting
          k="language"
          label={t('settings.language')}
          description={t('settings.languageDesc')}
          keywords="dil language arayüz interface türkçe english"
          options={[
            { value: 'tr', label: 'Türkçe', description: 'Turkish' },
            { value: 'en', label: 'English', description: 'İngilizce' }
          ]}
        />
        <SelectSetting
          k="region"
          label={t('settings.region')}
          description={t('settings.regionDesc')}
          keywords="region bölge ülke country gl trend"
          options={regionOptions}
          minWidth={260}
        />
        <SelectSetting
          k="contentLanguage"
          label={t('settings.contentLanguage')}
          description={t('settings.contentLanguageDesc')}
          keywords="content language içerik dili hl"
          options={contentOptions}
          minWidth={260}
        />
      </SettingSection>

      <SettingSection title={t('settings.group.startup')} icon={<Home size={16} />}>
        <SettingRow
          label={t('settings.startPage')}
          description={t('settings.startPageDesc')}
          keywords="start page başlangıç sayfası açılış home ana sayfa"
          keys={['startPage']}
          layout="block"
          footer={
            startHidden ? (
              <p className={styles.note} data-tone="warning">
                <TriangleAlert size={14} /> {t('settings.startPageHidden')}
              </p>
            ) : undefined
          }
        >
          <OptionTiles<StartPage>
            value={s.startPage}
            options={startOptions}
            onChange={(v) => void setSetting({ startPage: v })}
            ariaLabel={t('settings.startPage')}
            minWidth={150}
            compact
          />
        </SettingRow>
      </SettingSection>

      <SettingSection title={t('settings.group.window')} icon={<AppWindow size={16} />}>
        <ToggleSetting
          k="openLinksExternally"
          label={t('settings.openLinksExternally')}
          description={t('settings.openLinksExternallyDesc')}
          keywords="links bağlantı tarayıcı browser external harici"
        />
        <ToggleSetting
          k="closeToTray"
          label={t('settings.closeToTray')}
          description={t('settings.closeToTrayDesc')}
          keywords="tray tepsi sistem background arka plan kapat close"
        />
        <ToggleSetting
          k="trayControls"
          label={t('x.tray.controls')}
          description={t('x.tray.controlsDesc')}
          keywords="tray tepsi media medya kontrol control now playing oynatılan"
        />
        <SelectSetting
          k="middleClickAction"
          label={t('x.tabs.middleClick')}
          description={t('x.tabs.middleClickDesc')}
          keywords="sekme tab orta tık middle click pencere window"
          options={[
            { value: 'tab', label: t('x.tabs.optTab') },
            { value: 'window', label: t('x.tabs.optWindow') }
          ]}
        />
        <ToggleSetting
          k="alwaysShowTabs"
          label={t('x.tabs.always')}
          description={t('x.tabs.alwaysDesc')}
          keywords="sekme tab çubuk bar"
        />
        <ToggleSetting
          k="confirmOnExit"
          label={t('settings.confirmOnExit')}
          description={t('settings.confirmOnExitDesc')}
          keywords="exit çıkış onay confirm quit"
        />
      </SettingSection>
    </SectionShell>
  )
}
