import type { CSSProperties, ReactNode } from 'react'
import { ExternalLink, Fingerprint, Layers, Link2, RotateCcw, Server, ShieldOff, SkipForward, X } from 'lucide-react'
import { updateSettings } from '../../../store/settings'
import { DEFAULT_SETTINGS, SPONSOR_CATEGORIES, type SponsorSkipMode } from '@shared/settings'
import type { SponsorCategory } from '@shared/types'
import { useT } from '../../../i18n'
import { openExternal } from '../../../lib/links'
import { useSettings } from '../../../store/settings'
import Button from '../../ui/Button'
import Select from '../../ui/Select'
import SettingRow from '../SettingRow'
import SettingSection, { SectionShell } from '../SettingSection'
import { SliderSetting, TextSetting, ToggleSetting } from '../controls'
import { deepEqual, setLive, setSetting } from '../live'
import { sectionKeys } from '../registry'
import { isHttpUrl, stripTrailingSlash } from './options'
import styles from './sections.module.css'

const MODES: SponsorSkipMode[] = ['auto', 'manual', 'show', 'off']

/** Sample timeline (fractions of a video) used for the segment bar preview. */
const SAMPLE_SEGMENTS: Array<{ cat: SponsorCategory; from: number; to: number }> = [
  { cat: 'intro', from: 0, to: 0.04 },
  { cat: 'sponsor', from: 0.1, to: 0.17 },
  { cat: 'poi_highlight', from: 0.32, to: 0.325 },
  { cat: 'interaction', from: 0.44, to: 0.47 },
  { cat: 'filler', from: 0.55, to: 0.61 },
  { cat: 'selfpromo', from: 0.7, to: 0.75 },
  { cat: 'music_offtopic', from: 0.8, to: 0.84 },
  { cat: 'preview', from: 0.86, to: 0.88 },
  { cat: 'outro', from: 0.92, to: 1 }
]

function SegmentBarPreview(): ReactNode {
  const t = useT()
  const s = useSettings()
  return (
    <div className={styles.sbPreview}>
      <div className={styles.sbBar} aria-hidden="true">
        <span className={styles.sbPlayed} />
        {SAMPLE_SEGMENTS.filter((seg) => s.sponsorBlockCategories[seg.cat] !== 'off').map((seg) => (
          <span
            key={seg.cat}
            className={`${styles.sbSeg} ${seg.cat === 'poi_highlight' ? styles.sbPoi : ''}`}
            style={{ left: `${seg.from * 100}%`, width: `${(seg.to - seg.from) * 100}%`, background: s.sponsorBlockColors[seg.cat] } as CSSProperties}
            title={t(`settings.sb.cat.${seg.cat}`)}
          />
        ))}
      </div>
      <span className={styles.sbCaption}>{t('settings.sb.previewCaption')}</span>
    </div>
  )
}

function CategoryRow({ cat }: { cat: SponsorCategory }): ReactNode {
  const t = useT()
  const s = useSettings()
  const mode = s.sponsorBlockCategories[cat]
  const color = s.sponsorBlockColors[cat]
  const name = t(`settings.sb.cat.${cat}`)
  const desc = t(`settings.sb.cat.${cat}Desc`)
  const modified = mode !== DEFAULT_SETTINGS.sponsorBlockCategories[cat] || color.toLowerCase() !== DEFAULT_SETTINGS.sponsorBlockColors[cat]
  const disabled = !s.sponsorBlockEnabled

  return (
    <SettingRow label={name} description={desc} keywords={`${cat} segment kategori category`} layout="bare" className={styles.sbRowWrap}>
      <div className={`${styles.sbRow} ${mode === 'off' ? styles.sbRowOff : ''} ${disabled ? styles.sbRowDisabled : ''}`}>
        <label className={styles.sbSwatch} style={{ background: color }} title={t('common.pickColor')}>
          <input
            type="color"
            value={/^#[0-9a-f]{6}$/i.test(color) ? color : '#000000'}
            disabled={disabled}
            aria-label={t('settings.sb.colorFor', { category: name })}
            onChange={(e) => setLive({ sponsorBlockColors: { ...s.sponsorBlockColors, [cat]: e.target.value } })}
          />
        </label>
        <div className={styles.sbText}>
          <span className={styles.sbName}>
            {name}
            {modified && <span className={styles.modDot} aria-label={t('settings.modified')} role="img" />}
          </span>
          <span className={styles.sbDesc}>{desc}</span>
        </div>
        <div className={styles.sbControls}>
          <Select<SponsorSkipMode>
            value={mode}
            size="sm"
            minWidth={220}
            disabled={disabled}
            ariaLabel={t('settings.sb.modeFor', { category: name })}
            options={MODES.map((m) => ({
              value: m,
              label: t(`settings.sb.mode.${m}`),
              description: t(`settings.sb.mode.${m}Desc`),
              disabled: cat === 'poi_highlight' && m === 'auto'
            }))}
            onChange={(v) => void setSetting({ sponsorBlockCategories: { ...s.sponsorBlockCategories, [cat]: v } })}
          />
        </div>
      </div>
    </SettingRow>
  )
}

export default function SponsorBlockSection(): ReactNode {
  const t = useT()
  const s = useSettings()
  const off = !s.sponsorBlockEnabled
  const categoriesModified =
    !deepEqual(s.sponsorBlockCategories, DEFAULT_SETTINGS.sponsorBlockCategories) || !deepEqual(s.sponsorBlockColors, DEFAULT_SETTINGS.sponsorBlockColors)

  const setAll = (mode: SponsorSkipMode): void => {
    const next = { ...s.sponsorBlockCategories }
    for (const c of SPONSOR_CATEGORIES) next[c] = c === 'poi_highlight' && mode === 'auto' ? 'show' : mode
    void setSetting({ sponsorBlockCategories: next })
  }

  return (
    <SectionShell
      id="sponsorblock"
      title={t('settings.section.sponsorblock')}
      description={t('settings.section.sponsorblockDesc')}
      icon={<SkipForward size={20} />}
      keys={sectionKeys('sponsorblock')}
      keywords="sponsorblock sponsor"
      actions={
        <Button size="sm" variant="ghost" icon={<ExternalLink size={14} />} onClick={() => openExternal('https://sponsor.ajay.app')}>
          {t('settings.sb.website')}
        </Button>
      }
    >
      <SettingSection title={t('settings.group.sbGeneral')} icon={<SkipForward size={16} />}>
        <ToggleSetting
          k="sponsorBlockEnabled"
          label={t('settings.sponsorBlockEnabled')}
          description={t('settings.sponsorBlockEnabledDesc')}
          keywords="sponsorblock enable etkinleştir aç"
        />
        <ToggleSetting
          k="sponsorBlockShowNotice"
          label={t('settings.sponsorBlockShowNotice')}
          description={t('settings.sponsorBlockShowNoticeDesc')}
          keywords="notice bildirim uyarı toast"
          disabled={off}
        />
        <SliderSetting
          k="sponsorBlockMinDuration"
          label={t('settings.sponsorBlockMinDuration')}
          description={t('settings.sponsorBlockMinDurationDesc')}
          keywords="minimum süre duration kısa short"
          min={0}
          max={10}
          step={0.5}
          disabled={off}
          format={(v) => (v === 0 ? t('common.off') : t('settings.unit.seconds', { n: v }))}
        />
        <ToggleSetting
          k="sponsorBlockPrivacyHash"
          label={t('settings.sponsorBlockPrivacyHash')}
          description={t('settings.sponsorBlockPrivacyHashDesc')}
          keywords="privacy gizlilik hash sha256 önek prefix"
          icon={<Fingerprint size={14} />}
          disabled={off}
        />
        <TextSetting
          k="sponsorBlockServer"
          label={t('settings.sponsorBlockServer')}
          description={t('settings.sponsorBlockServerDesc')}
          keywords="server sunucu api url"
          icon={<Server size={15} />}
          placeholder="https://sponsor.ajay.app"
          normalize={stripTrailingSlash}
          validate={(v) => (isHttpUrl(v) ? null : 'settings.invalidUrl')}
          mono
          disabled={off}
          extra={
            s.sponsorBlockServer !== DEFAULT_SETTINGS.sponsorBlockServer ? (
              <Button size="sm" variant="ghost" icon={<Link2 size={14} />} onClick={() => void setSetting({ sponsorBlockServer: DEFAULT_SETTINGS.sponsorBlockServer })}>
                {t('settings.sb.officialServer')}
              </Button>
            ) : undefined
          }
        />
      </SettingSection>

      <SettingSection
        title={t('settings.group.sbCategories')}
        icon={<Layers size={16} />}
        description={t('settings.group.sbCategoriesDesc')}
        keywords="kategori category segment"
        actions={
          categoriesModified ? (
            <Button
              size="sm"
              variant="ghost"
              icon={<RotateCcw size={14} />}
              onClick={() =>
                void setSetting({
                  sponsorBlockCategories: { ...DEFAULT_SETTINGS.sponsorBlockCategories },
                  sponsorBlockColors: { ...DEFAULT_SETTINGS.sponsorBlockColors }
                })
              }
            >
              {t('common.reset')}
            </Button>
          ) : undefined
        }
      >
        <SettingRow label={t('settings.sb.preview')} keywords="preview önizleme bar çubuk" layout="bare">
          <SegmentBarPreview />
        </SettingRow>
        <SettingRow label={t('settings.sb.bulk')} keywords="all hepsi toplu bulk" layout="bare">
          <div className={styles.bulkBar}>
            <span className={styles.bulkLabel}>{t('settings.sb.bulk')}</span>
            {MODES.map((m) => (
              <Button key={m} size="sm" variant="soft" disabled={off} onClick={() => setAll(m)}>
                {t(`settings.sb.mode.${m}`)}
              </Button>
            ))}
          </div>
        </SettingRow>
        {SPONSOR_CATEGORIES.map((cat) => (
          <CategoryRow key={cat} cat={cat} />
        ))}
      </SettingSection>

      <SettingSection title={t('x.sbx.title')} icon={<ShieldOff size={16} />} description={t('x.sbx.desc')}>
        <SettingRow label={t('x.sbx.title')} keywords="exception istisna kanal channel whitelist beyaz liste" layout="bare">
          {Object.keys(s.sponsorBlockExceptions ?? {}).length === 0 ? (
            <p className={styles.sbxEmpty}>{t('x.sbx.empty')}</p>
          ) : (
            <div className={styles.sbxList}>
              {Object.entries(s.sponsorBlockExceptions).map(([id, name]) => (
                <span key={id} className={styles.sbxChip}>
                  {name || id}
                  <button
                    type="button"
                    aria-label={t('x.sbx.enable')}
                    onClick={() => {
                      const next = { ...s.sponsorBlockExceptions }
                      delete next[id]
                      void updateSettings({ sponsorBlockExceptions: next })
                    }}
                  >
                    <X size={13} />
                  </button>
                </span>
              ))}
            </div>
          )}
        </SettingRow>
      </SettingSection>
    </SectionShell>
  )
}
