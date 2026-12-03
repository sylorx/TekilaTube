import { useMemo, type CSSProperties, type ReactNode } from 'react'
import { Eye, Subtitles, Type } from 'lucide-react'
import { DEFAULT_SETTINGS } from '@shared/settings'
import { useT } from '../../../i18n'
import { useSettings } from '../../../store/settings'
import { rgba } from '../../../styles/themes'
import SettingRow from '../SettingRow'
import SettingSection, { SectionShell } from '../SettingSection'
import { ColorSetting, SelectSetting, SliderSetting, ToggleSetting } from '../controls'
import { sectionKeys } from '../registry'
import { TRACK_LANGUAGES, languageLabel, sortByLabel } from './options'
import styles from './sections.module.css'

const CAPTION_COLORS = ['#ffffff', '#fff59d', '#ffeb3b', '#80deea', '#a5d6a7', '#f48fb1', '#e0e0e0']

function CaptionPreview(): ReactNode {
  const t = useT()
  const s = useSettings()
  const style: CSSProperties = {
    color: s.captionColor,
    background: rgba('#000000', s.captionBackgroundOpacity),
    // the preview frame is ~45% of a typical player height, scale accordingly
    fontSize: `calc(var(--fs-lg) * ${s.captionFontSize / 100})`
  }
  return (
    <div className={styles.captionStage} aria-label={t('settings.captions.previewAria')} role="img">
      <span className={styles.captionScene} aria-hidden="true" />
      <span className={styles.captionBadge}>{s.captionsEnabled ? t('settings.captions.on') : t('settings.captions.off')}</span>
      <span className={styles.captionText} style={style}>
        {t('settings.captions.sampleLine1')}
        <br />
        {t('settings.captions.sampleLine2')}
      </span>
    </div>
  )
}

export default function CaptionsSection(): ReactNode {
  const t = useT()
  const lang = useSettings().language
  const preferred = useSettings().preferredCaptionLanguage

  const options = useMemo(
    () => [
      { value: '', label: t('settings.captionLanguage.none'), description: t('settings.captionLanguage.noneDesc') },
      ...sortByLabel(
        TRACK_LANGUAGES.map((code) => ({ value: code, label: languageLabel(code, lang), description: code })),
        lang
      )
    ],
    [t, lang]
  )
  if (!options.some((o) => o.value === preferred)) options.push({ value: preferred, label: preferred, description: preferred })

  return (
    <SectionShell
      id="captions"
      title={t('settings.section.captions')}
      description={t('settings.section.captionsDesc')}
      icon={<Subtitles size={20} />}
      keys={sectionKeys('captions')}
      keywords="captions altyazı subtitles"
    >
      <SettingSection title={t('settings.group.captionPreview')} icon={<Eye size={16} />}>
        <SettingRow label={t('settings.captions.preview')} keywords="preview önizleme" layout="bare">
          <CaptionPreview />
        </SettingRow>
      </SettingSection>

      <SettingSection title={t('settings.group.captionBehaviour')} icon={<Subtitles size={16} />}>
        <ToggleSetting
          k="captionsEnabled"
          label={t('settings.captionsEnabled')}
          description={t('settings.captionsEnabledDesc')}
          keywords="captions altyazı aç enable cc"
        />
        <SelectSetting
          k="preferredCaptionLanguage"
          label={t('settings.preferredCaptionLanguage')}
          description={t('settings.preferredCaptionLanguageDesc')}
          keywords="caption language altyazı dili"
          options={options}
          minWidth={240}
        />
      </SettingSection>

      <SettingSection title={t('settings.group.captionStyle')} icon={<Type size={16} />}>
        <SliderSetting
          k="captionFontSize"
          label={t('settings.captionFontSize')}
          description={t('settings.captionFontSizeDesc')}
          keywords="font size yazı boyutu büyüklük"
          min={50}
          max={300}
          step={5}
          format={(v) => `%${v}`}
        />
        <ColorSetting
          k="captionColor"
          label={t('settings.captionColor')}
          description={t('settings.captionColorDesc')}
          keywords="color renk metin text"
          presets={CAPTION_COLORS}
          resetValue={DEFAULT_SETTINGS.captionColor}
        />
        <SliderSetting
          k="captionBackgroundOpacity"
          label={t('settings.captionBackgroundOpacity')}
          description={t('settings.captionBackgroundOpacityDesc')}
          keywords="background arka plan opacity saydamlık opaklık"
          min={0}
          max={100}
          step={5}
          toSlider={(v) => Math.round(v * 100)}
          fromSlider={(v) => v / 100}
          format={(v) => `%${Math.round(v)}`}
        />
      </SettingSection>
    </SectionShell>
  )
}
