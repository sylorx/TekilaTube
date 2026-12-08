import { useMemo, type ReactNode } from 'react'
import { Cpu, Film, Gauge, Headphones, MonitorPlay, MousePointerClick, Navigation, Play, Settings, Volume2, Waves } from 'lucide-react'
import { type PlayerFormat, type Settings as AppSettings } from '@shared/settings'
import { useT } from '../../../i18n'
import { useSettings } from '../../../store/settings'
import ColorInput from '../../ui/ColorInput'
import Toggle from '../../ui/Toggle'
import OptionTiles from '../OptionTiles'
import SettingRow from '../SettingRow'
import SettingSection, { SectionShell } from '../SettingSection'
import { NumberSelectSetting, SegmentedSetting, SelectSetting, SliderSetting, ToggleSetting } from '../controls'
import { setLive, setSetting } from '../live'
import { sectionKeys } from '../registry'
import { TRACK_LANGUAGES, languageLabel, sortByLabel } from './options'
import styles from './sections.module.css'

type Quality = AppSettings['defaultQuality']
const QUALITIES: Quality[] = ['auto', '4320', '2160', '1440', '1080', '720', '480', '360', '240', '144']
const QUALITY_TAGS: Partial<Record<Quality, string>> = { '4320': '8K', '2160': '4K', '1440': 'QHD', '1080': 'Full HD', '720': 'HD' }

function formatSpeed(v: number): string {
  return `${Number(v.toFixed(2))}×`
}

export default function PlayerSection(): ReactNode {
  const t = useT()
  const s = useSettings()

  const audioOptions = useMemo(
    () => [
      { value: '', label: t('settings.audioLanguage.original'), description: t('settings.audioLanguage.originalDesc') },
      ...sortByLabel(
        TRACK_LANGUAGES.map((code) => ({ value: code, label: languageLabel(code, s.language), description: code })),
        s.language
      )
    ],
    [t, s.language]
  )
  if (!audioOptions.some((o) => o.value === s.preferredAudioLanguage))
    audioOptions.push({ value: s.preferredAudioLanguage, label: s.preferredAudioLanguage, description: s.preferredAudioLanguage })

  const formatOptions: Array<{ value: PlayerFormat; label: string; description: string; icon: ReactNode }> = [
    { value: 'dash', label: t('settings.format.dash'), description: t('settings.format.dashDesc'), icon: <Film size={16} /> },
    { value: 'legacy', label: t('settings.format.legacy'), description: t('settings.format.legacyDesc'), icon: <Play size={16} /> },
    { value: 'audio', label: t('settings.format.audio'), description: t('settings.format.audioDesc'), icon: <Headphones size={16} /> }
  ]

  const useAppAccent = s.playerAccentColor === ''

  return (
    <SectionShell
      id="player"
      title={t('settings.section.player')}
      description={t('settings.section.playerDesc')}
      icon={<MonitorPlay size={20} />}
      keys={sectionKeys('player')}
      keywords="player oynatıcı"
    >
      <SettingSection title={t('settings.group.playback')} icon={<Play size={16} />}>
        <SegmentedSetting
          k="playerEngine"
          label={t('x.embed.engine')}
          description={t('x.embed.engineDesc')}
          keywords="youtube embed gömülü oynatıcı player engine"
          options={[
            { value: 'native', label: 'TekilaTube' },
            { value: 'youtube', label: t('x.embed.youtube') }
          ]}
        />
        <ToggleSetting
          k="youtubeFallback"
          label={t('x.embed.fallback')}
          description={t('x.embed.fallbackDesc')}
          keywords="youtube embed fallback 403 geçiş"
        />
        <SettingRow
          label={t('settings.playerFormat')}
          description={t('settings.playerFormatDesc')}
          keywords="format dash legacy eski audio ses only sadece"
          keys={['playerFormat']}
          layout="block"
        >
          <OptionTiles<PlayerFormat>
            value={s.playerFormat}
            options={formatOptions}
            onChange={(v) => void setSetting({ playerFormat: v })}
            ariaLabel={t('settings.playerFormat')}
            minWidth={180}
            compact
          />
        </SettingRow>
        <SelectSetting
          k="defaultQuality"
          label={t('settings.defaultQuality')}
          description={t('settings.defaultQualityDesc')}
          keywords="quality kalite çözünürlük resolution 1080p 4k"
          minWidth={200}
          options={QUALITIES.map((q) => ({
            value: q,
            label: q === 'auto' ? t('common.auto') : `${q}p`,
            description: q === 'auto' ? t('settings.quality.autoDesc') : QUALITY_TAGS[q]
          }))}
        />
        <ToggleSetting k="autoplay" label={t('settings.autoplay')} description={t('settings.autoplayDesc')} keywords="autoplay otomatik oynat başlat" />
        <ToggleSetting
          k="autoplayNext"
          label={t('settings.autoplayNext')}
          description={t('settings.autoplayNextDesc')}
          keywords="autoplay next sonraki otomatik önerilen"
        />
        <ToggleSetting
          k="autoplayPlaylists"
          label={t('settings.autoplayPlaylists')}
          description={t('settings.autoplayPlaylistsDesc')}
          keywords="playlist oynatma listesi otomatik"
        />
        <ToggleSetting k="loopByDefault" label={t('settings.loopByDefault')} description={t('settings.loopByDefaultDesc')} keywords="loop döngü tekrarla repeat" />
        <ToggleSetting
          k="defaultTheaterMode"
          label={t('settings.defaultTheaterMode')}
          description={t('settings.defaultTheaterModeDesc')}
          keywords="theater tiyatro geniş wide"
        />
        <ToggleSetting
          k="miniPlayerOnNavigate"
          label={t('settings.miniPlayerOnNavigate')}
          description={t('settings.miniPlayerOnNavigateDesc')}
          keywords="mini player küçük oynatıcı pip gezinme"
        />
        <SliderSetting
          k="skipIntroSeconds"
          label={t('settings.skipIntroSeconds')}
          description={t('settings.skipIntroSecondsDesc')}
          keywords="intro giriş atla skip"
          min={0}
          max={120}
          step={1}
          format={(v) => (v === 0 ? t('common.off') : t('settings.unit.seconds', { n: v }))}
        />
      </SettingSection>

      <SettingSection title={t('settings.group.speedVolume')} icon={<Gauge size={16} />}>
        <SliderSetting
          k="defaultSpeed"
          label={t('settings.defaultSpeed')}
          description={t('settings.defaultSpeedDesc')}
          keywords="speed hız oynatma hızı playback rate"
          min={0.25}
          max={Math.max(2, s.maxSpeed)}
          step={0.05}
          format={formatSpeed}
        />
        <NumberSelectSetting
          k="speedStep"
          label={t('settings.speedStep')}
          description={t('settings.speedStepDesc')}
          keywords="speed step hız adımı"
          options={[0.05, 0.1, 0.25, 0.5].map((v) => ({ value: v, label: formatSpeed(v) }))}
        />
        <NumberSelectSetting
          k="maxSpeed"
          label={t('settings.maxSpeed')}
          description={t('settings.maxSpeedDesc')}
          keywords="max speed azami hız"
          options={[2, 3, 4, 8, 16].map((v) => ({ value: v, label: formatSpeed(v) }))}
        />
        <SliderSetting
          k="defaultVolume"
          label={t('settings.defaultVolume')}
          description={t('settings.defaultVolumeDesc')}
          keywords="volume ses seviyesi"
          min={0}
          max={100}
          step={1}
          toSlider={(v) => Math.round(v * 100)}
          fromSlider={(v) => v / 100}
          format={(v) => `%${Math.round(v)}`}
        />
        <ToggleSetting k="rememberVolume" label={t('settings.rememberVolume')} description={t('settings.rememberVolumeDesc')} keywords="volume ses hatırla remember" />
        <ToggleSetting
          k="scrollVolume"
          label={t('settings.scrollVolume')}
          description={t('settings.scrollVolumeDesc')}
          keywords="scroll tekerlek fare mouse wheel ses"
          icon={<Volume2 size={14} />}
        />
        <SelectSetting
          k="preferredAudioLanguage"
          label={t('settings.preferredAudioLanguage')}
          description={t('settings.preferredAudioLanguageDesc')}
          keywords="audio ses dili track parça dublaj dub"
          options={audioOptions}
          minWidth={240}
        />
      </SettingSection>

      <SettingSection title={t('settings.group.positionSeek')} icon={<Navigation size={16} />}>
        <ToggleSetting
          k="rememberPosition"
          label={t('settings.rememberPosition')}
          description={t('settings.rememberPositionDesc')}
          keywords="resume devam kaldığın yer position konum"
        />
        <SliderSetting
          k="resumeThresholdSeconds"
          label={t('settings.resumeThresholdSeconds')}
          description={t('settings.resumeThresholdSecondsDesc')}
          keywords="resume eşik threshold"
          min={0}
          max={120}
          step={1}
          disabled={!s.rememberPosition}
          format={(v) => t('settings.unit.seconds', { n: v })}
        />
        <SliderSetting
          k="seekStepSeconds"
          label={t('settings.seekStepSeconds')}
          description={t('settings.seekStepSecondsDesc')}
          keywords="seek ileri geri sarma atlama arrow ok"
          min={1}
          max={60}
          step={1}
          format={(v) => t('settings.unit.seconds', { n: v })}
        />
      </SettingSection>

      <SettingSection title={t('settings.group.codecs')} icon={<Cpu size={16} />} description={t('settings.group.codecsDesc')}>
        <ToggleSetting k="preferVp9" label={t('settings.preferVp9')} description={t('settings.preferVp9Desc')} keywords="vp9 codec kodek webm" />
        <ToggleSetting k="preferAv1" label={t('settings.preferAv1')} description={t('settings.preferAv1Desc')} keywords="av1 codec kodek" />
        <ToggleSetting k="preferHdr" label={t('settings.preferHdr')} description={t('settings.preferHdrDesc')} keywords="hdr renk dynamic range" />
      </SettingSection>

      <SettingSection title={t('settings.group.playerUi')} icon={<Settings size={16} />}>
        <ToggleSetting
          k="enableStoryboardPreview"
          label={t('settings.enableStoryboardPreview')}
          description={t('settings.enableStoryboardPreviewDesc')}
          keywords="storyboard önizleme seek bar küçük resim"
        />
        <ToggleSetting
          k="showChaptersOnBar"
          label={t('settings.showChaptersOnBar')}
          description={t('settings.showChaptersOnBarDesc')}
          keywords="chapters bölümler seek bar ilerleme çubuğu"
        />
        <SettingRow
          label={t('settings.playerAccentColor')}
          description={t('settings.playerAccentColorDesc')}
          keywords="player accent oynatıcı rengi ilerleme progress"
          keys={['playerAccentColor']}
          layout="stacked"
        >
          <Toggle
            checked={useAppAccent}
            onChange={(v) => void setSetting({ playerAccentColor: v ? '' : s.accentColor })}
            label={t('settings.playerAccent.useApp')}
          />
          {!useAppAccent && (
            <ColorInput
              value={s.playerAccentColor}
              onChange={(v) => setLive({ playerAccentColor: v })}
              ariaLabel={t('settings.playerAccentColor')}
              presets={['#ff0033', '#ff4e45', '#f59e0b', '#22c55e', '#3b82f6', '#8b5cf6', '#ec4899', '#ffffff']}
            />
          )}
          <span className={styles.accentBar} aria-hidden="true">
            <span className={styles.accentBarFill} style={{ background: useAppAccent ? 'var(--accent)' : s.playerAccentColor }} />
          </span>
        </SettingRow>
        <ToggleSetting
          k="ambientMode"
          label={t('settings.ambientMode')}
          description={t('settings.ambientModeDesc')}
          keywords="ambient ortam ışığı glow parıltı"
          icon={<Waves size={14} />}
        />
        <ToggleSetting
          k="doubleClickFullscreen"
          label={t('settings.doubleClickFullscreen')}
          description={t('settings.doubleClickFullscreenDesc')}
          keywords="double click çift tıklama tam ekran fullscreen"
          icon={<MousePointerClick size={14} />}
        />
        <ToggleSetting
          k="pauseOnMinimize"
          label={t('settings.pauseOnMinimize')}
          description={t('settings.pauseOnMinimizeDesc')}
          keywords="minimize simge durumu küçült duraklat pause"
        />
        <SegmentedSetting
          k="screenshotFormat"
          label={t('settings.screenshotFormat')}
          description={t('settings.screenshotFormatDesc')}
          keywords="screenshot ekran görüntüsü png jpeg jpg"
          options={[
            { value: 'png', label: 'PNG' },
            { value: 'jpeg', label: 'JPEG' }
          ]}
        />
      </SettingSection>
    </SectionShell>
  )
}
