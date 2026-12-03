import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import {
  FileDown,
  FileUp,
  AppWindow,
  Brush,
  Check,
  Code2,
  Columns3,
  Contrast,
  Eye,
  LayoutGrid,
  List,
  Moon,
  Monitor,
  Palette as PaletteIcon,
  PanelLeft,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  RotateCcw,
  Rows2,
  Rows3,
  Rows4,
  Sparkles,
  Square,
  Sun,
  TriangleAlert,
  Type,
  Wand2
} from 'lucide-react'
import { ACCENT_PRESETS, DEFAULT_SETTINGS, type CardStyle, type CustomTheme, type FontFamily, type Settings, type ThemeMode } from '@shared/settings'
import { useT } from '../../../i18n'
import { api, cleanIpcError } from '../../../lib/api'
import { useSystemDark } from '../../../layout/hooks'
import { useSettings } from '../../../store/settings'
import { confirmDialog, toast } from '../../../store/ui'
import { FONT_STACKS, THEME_PRESETS, contrastRatio, paletteFromCustom, resolvePalette, type Palette, type PresetName } from '../../../styles/themes'
import Button from '../../ui/Button'
import ColorInput from '../../ui/ColorInput'
import CodeEditor from '../CodeEditor'
import LivePreview from '../LivePreview'
import OptionTiles from '../OptionTiles'
import SettingRow from '../SettingRow'
import SettingSection, { SectionShell } from '../SettingSection'
import ThemeTile from '../ThemeTile'
import { ColorSetting, Segmented, SegmentedSetting, SliderSetting, ToggleSetting } from '../controls'
import { setLive, setSetting } from '../live'
import { sectionKeys } from '../registry'
import { LAUNCH_TITLEBAR } from './options'
import { exportThemeFile, importThemeFile } from '../../../lib/themeFile'
import styles from './sections.module.css'

// ---------------------------------------------------------------------------
// Theme gallery
// ---------------------------------------------------------------------------

const PRESET_ORDER: PresetName[] = ['dark', 'light', 'black', 'dracula', 'nord', 'solarized', 'catppuccin']

function ThemeGallery(): ReactNode {
  const t = useT()
  const s = useSettings()
  const systemDark = useSystemDark()
  const refs = useRef<Array<HTMLButtonElement | null>>([])

  const entries: Array<{ mode: ThemeMode; label: string; palette: Palette | [Palette, Palette]; icon?: ReactNode }> = [
    ...PRESET_ORDER.map((mode) => ({ mode, label: t(`settings.theme.${mode}`), palette: THEME_PRESETS[mode] as Palette })),
    {
      mode: 'system' as ThemeMode,
      label: t('settings.theme.system'),
      palette: [THEME_PRESETS.light, THEME_PRESETS.dark] as [Palette, Palette],
      icon: <Monitor size={13} />
    },
    { mode: 'custom' as ThemeMode, label: t('settings.theme.custom'), palette: paletteFromCustom(s.customTheme), icon: <Brush size={13} /> }
  ]

  const select = (mode: ThemeMode): void => void setSetting({ theme: mode })

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    const idx = entries.findIndex((en) => en.mode === s.theme)
    let next = -1
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (idx + 1) % entries.length
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (idx - 1 + entries.length) % entries.length
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = entries.length - 1
    if (next < 0) return
    e.preventDefault()
    select(entries[next].mode)
    requestAnimationFrame(() => refs.current[next]?.focus())
  }

  return (
    <div className={styles.themeGrid} role="radiogroup" aria-label={t('settings.theme')} onKeyDown={onKeyDown}>
      {entries.map((en, i) => (
        <ThemeTile
          key={en.mode}
          ref={(el) => {
            refs.current[i] = el
          }}
          label={en.label}
          palette={en.palette}
          accent={s.accentColor}
          icon={en.icon ?? (Array.isArray(en.palette) ? undefined : en.palette.dark ? <Moon size={13} /> : <Sun size={13} />)}
          selected={s.theme === en.mode}
          tabIndex={s.theme === en.mode ? 0 : -1}
          description={en.mode === 'system' ? t('settings.theme.systemDesc', { current: systemDark ? t('settings.theme.dark') : t('settings.theme.light') }) : undefined}
          onSelect={() => select(en.mode)}
        />
      ))}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Custom theme editor
// ---------------------------------------------------------------------------

const CUSTOM_FIELDS: Array<keyof CustomTheme> = ['background', 'surface', 'surfaceAlt', 'text', 'textMuted', 'border']

function CustomThemeEditor(): ReactNode {
  const t = useT()
  const s = useSettings()
  const systemDark = useSystemDark()
  const ct = s.customTheme
  const isCustom = s.theme === 'custom'

  const update = (field: keyof CustomTheme, value: string): void => {
    const patch: Partial<Settings> = { customTheme: { ...ct, [field]: value } }
    if (!isCustom) patch.theme = 'custom'
    setLive(patch)
  }

  const copyFrom = (mode: ThemeMode): void => {
    const p = resolvePalette(mode, ct, systemDark)
    void setSetting({
      theme: 'custom',
      customTheme: { background: p.bg, surface: p.surface, surfaceAlt: p.surface2, text: p.text, textMuted: p.textMuted, border: p.border }
    })
  }

  const ratio = contrastRatio(ct.text, ct.background)
  const mutedRatio = contrastRatio(ct.textMuted, ct.surface)

  return (
    <div className={styles.customTheme}>
      <div className={styles.customGrid}>
        {CUSTOM_FIELDS.map((f) => (
          <div key={f} className={styles.customField}>
            <span className={styles.customLabel}>{t(`settings.customTheme.${f}`)}</span>
            <ColorInput
              value={ct[f]}
              onChange={(v) => update(f, v)}
              resetValue={DEFAULT_SETTINGS.customTheme[f]}
              ariaLabel={t(`settings.customTheme.${f}`)}
            />
          </div>
        ))}
      </div>
      <div className={styles.customFooter}>
        <span className={styles.contrast} data-tone={ratio < 4.5 ? 'warning' : 'ok'}>
          {ratio < 4.5 ? <TriangleAlert size={14} /> : <Contrast size={14} />}
          {t('settings.customTheme.contrast', { ratio: ratio.toFixed(1) })}
          {ratio < 4.5 && <span>· {t('settings.customTheme.lowContrast')}</span>}
          {ratio >= 4.5 && mutedRatio < 3 && <span>· {t('settings.customTheme.lowMuted')}</span>}
        </span>
        <div className={styles.inlineActions}>
          {!isCustom && (
            <Button size="sm" variant="soft" icon={<Wand2 size={14} />} onClick={() => copyFrom(s.theme)}>
              {t('settings.customTheme.fromCurrent')}
            </Button>
          )}
          <Button size="sm" variant="ghost" icon={<Moon size={14} />} onClick={() => copyFrom('dark')}>
            {t('settings.customTheme.fromDark')}
          </Button>
          <Button size="sm" variant="ghost" icon={<Sun size={14} />} onClick={() => copyFrom('light')}>
            {t('settings.customTheme.fromLight')}
          </Button>
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Card style previews
// ---------------------------------------------------------------------------

function CardStylePreview({ style }: { style: CardStyle }): ReactNode {
  return (
    <span className={styles.cardStage} aria-hidden="true">
      <span className={`${styles.miniCard} ${styles[`mini-${style}`]}`}>
        <span className={styles.miniThumb} />
        <span className={styles.miniLine} />
        <span className={`${styles.miniLine} ${styles.miniLineShort}`} />
      </span>
    </span>
  )
}

// ---------------------------------------------------------------------------
// Custom CSS
// ---------------------------------------------------------------------------

interface Snippet {
  id: string
  css: string
}

const SNIPPETS: Snippet[] = [
  { id: 'wide', css: ':root {\n  --content-max: 2400px;\n}' },
  { id: 'flatShadows', css: ':root {\n  --shadow-sm: none;\n  --shadow: none;\n  --shadow-lg: none;\n}' },
  { id: 'thickScrollbar', css: '::-webkit-scrollbar {\n  width: 12px;\n  height: 12px;\n}' },
  { id: 'selection', css: '::selection {\n  background: var(--secondary);\n  color: #fff;\n}' },
  { id: 'smoothText', css: 'body {\n  -webkit-font-smoothing: antialiased;\n  text-rendering: optimizeLegibility;\n}' },
  { id: 'grayscaleThumbs', css: 'img {\n  filter: grayscale(1);\n  transition: filter 0.3s ease;\n}\n\nimg:hover {\n  filter: none;\n}' },
  { id: 'pillButtons', css: 'button {\n  border-radius: var(--radius-pill) !important;\n}' }
]

/** Very small structural check: unbalanced braces / comments / strings. Returns 1-based line of the first problem. */
function checkCss(css: string): number | null {
  const stack: number[] = []
  let line = 1
  let inComment = false
  let quote: string | null = null
  for (let i = 0; i < css.length; i++) {
    const c = css[i]
    if (c === '\n') line++
    if (inComment) {
      if (c === '*' && css[i + 1] === '/') {
        inComment = false
        i++
      }
      continue
    }
    if (quote) {
      if (c === '\\') i++
      else if (c === quote) quote = null
      continue
    }
    if (c === '/' && css[i + 1] === '*') {
      inComment = true
      i++
    } else if (c === '"' || c === "'") quote = c
    else if (c === '{') stack.push(line)
    else if (c === '}') {
      if (stack.length === 0) return line
      stack.pop()
    }
  }
  if (inComment || quote) return line
  return stack.length > 0 ? stack[stack.length - 1] : null
}

function CustomCssEditor(): ReactNode {
  const t = useT()
  const saved = useSettings().customCss
  const [draft, setDraft] = useState(saved)
  const lastSaved = useRef(saved)

  // follow external changes (reset, import, other window) unless the user is editing
  useEffect(() => {
    setDraft((d) => (d === lastSaved.current ? saved : d))
    lastSaved.current = saved
  }, [saved])

  const dirty = draft !== saved
  const badLine = useMemo(() => checkCss(draft), [draft])
  const invalidLines = useMemo(() => (badLine ? new Set([badLine]) : undefined), [badLine])

  const apply = (): void => {
    if (!dirty) return
    void setSetting({ customCss: draft }).then(() => toast(t('settings.css.applied'), { type: 'success', duration: 2200 }))
  }

  const addSnippet = (sn: Snippet): void => {
    const sep = draft.trim() ? '\n\n' : ''
    setDraft(`${draft.replace(/\s+$/, '')}${sep}/* ${t(`settings.css.snippet.${sn.id}`)} */\n${sn.css}\n`)
  }

  const clear = async (): Promise<void> => {
    const ok = await confirmDialog({
      title: t('settings.css.clearTitle'),
      message: t('settings.css.clearMessage'),
      confirmLabel: t('common.clear'),
      danger: true
    })
    if (!ok) return
    setDraft('')
    void setSetting({ customCss: '' })
  }

  return (
    <div className={styles.cssEditor}>
      <div className={styles.snippets}>
        <span className={styles.snippetsLabel}>{t('settings.css.snippets')}</span>
        {SNIPPETS.map((sn) => (
          <button key={sn.id} type="button" className={styles.snippet} onClick={() => addSnippet(sn)} title={sn.css}>
            <Sparkles size={12} />
            {t(`settings.css.snippet.${sn.id}`)}
          </button>
        ))}
      </div>
      <CodeEditor
        value={draft}
        onChange={setDraft}
        onSave={apply}
        rows={12}
        ariaLabel={t('settings.customCss')}
        placeholder={t('settings.css.placeholder')}
        invalidLines={invalidLines}
      />
      <div className={styles.editorFooter}>
        <span className={styles.editorStatus} data-tone={badLine ? 'warning' : dirty ? 'accent' : 'muted'}>
          {badLine ? (
            <>
              <TriangleAlert size={14} /> {t('settings.css.syntax', { line: badLine })}
            </>
          ) : dirty ? (
            t('settings.css.unsaved')
          ) : saved.trim() ? (
            <>
              <Check size={14} /> {t('settings.css.active')}
            </>
          ) : (
            t('settings.css.empty')
          )}
          <span className={styles.kbdHint}>{t('settings.css.shortcutHint')}</span>
        </span>
        <div className={styles.inlineActions}>
          {dirty && (
            <Button size="sm" variant="ghost" icon={<RotateCcw size={14} />} onClick={() => setDraft(saved)}>
              {t('settings.css.revert')}
            </Button>
          )}
          {saved.trim() !== '' && (
            <Button size="sm" variant="ghost" onClick={() => void clear()}>
              {t('common.clear')}
            </Button>
          )}
          <Button size="sm" variant="primary" icon={<Check size={14} />} onClick={apply} disabled={!dirty}>
            {t('common.apply')}
          </Button>
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Section
// ---------------------------------------------------------------------------

const FONT_ORDER: FontFamily[] = ['inter', 'system', 'roboto', 'nunito', 'serif', 'mono']
const CARD_STYLES: CardStyle[] = ['flat', 'elevated', 'outlined', 'glass']

function ThemeFileRow(): ReactNode {
  const t = useT()
  const doExport = async (): Promise<void> => {
    const { promptDialog } = await import('../../../store/ui')
    const name = await promptDialog({ title: t('x.theme.exportTitle'), confirmLabel: t('x.theme.export'), input: { placeholder: t('x.theme.namePlaceholder'), defaultValue: '' } })
    if (name === null) return
    try {
      if (await exportThemeFile(name.trim())) toast(t('x.theme.exported'), { type: 'success' })
    } catch (err) {
      toast(cleanIpcError(err), { type: 'error' })
    }
  }
  const doImport = async (): Promise<void> => {
    try {
      const name = await importThemeFile()
      if (name) toast(t('x.theme.imported', { name }), { type: 'success' })
    } catch {
      toast(t('x.theme.invalid'), { type: 'error' })
    }
  }
  return (
    <SettingRow label={t('x.theme.file')} description={t('x.theme.fileDesc')} keywords="tema dosyası theme file paylaş share içe aktar import dışa aktar export json">
      <div className={styles.backupBar}>
        <Button size="sm" variant="soft" icon={<FileDown size={14} />} onClick={() => void doExport()}>
          {t('x.theme.export')}
        </Button>
        <Button size="sm" variant="ghost" icon={<FileUp size={14} />} onClick={() => void doImport()}>
          {t('x.theme.import')}
        </Button>
      </div>
    </SettingRow>
  )
}

export default function AppearanceSection(): ReactNode {
  const t = useT()
  const s = useSettings()
  const [relaunching, setRelaunching] = useState(false)
  // title bar changes need a relaunch, so a section reset leaves it alone (like the global reset in main)
  const resetKeys = useMemo(() => sectionKeys('appearance').filter((k) => k !== 'titleBarStyle'), [])
  const needsRelaunch = s.titleBarStyle !== LAUNCH_TITLEBAR

  const relaunch = async (): Promise<void> => {
    setRelaunching(true)
    try {
      await api.app.relaunch()
    } catch (err) {
      setRelaunching(false)
      toast(cleanIpcError(err), { type: 'error' })
    }
  }

  const columnOptions = [
    { value: '0', label: t('common.auto') },
    ...[2, 3, 4, 5, 6, 7, 8].map((n) => ({ value: String(n), label: String(n) }))
  ]

  return (
    <SectionShell
      id="appearance"
      title={t('settings.section.appearance')}
      description={t('settings.section.appearanceDesc')}
      icon={<PaletteIcon size={20} />}
      keys={resetKeys}
      keywords="appearance görünüm"
    >
      <SettingSection title={t('settings.group.preview')} icon={<Eye size={16} />} className={styles.previewGroup}>
        <SettingRow label={t('settings.preview.title')} keywords="preview önizleme canlı live" layout="bare">
          <LivePreview />
        </SettingRow>
      </SettingSection>

      <SettingSection title={t('settings.group.theme')} icon={<PaletteIcon size={16} />}>
        <SettingRow
          label={t('settings.theme')}
          description={t('settings.themeDesc')}
          keywords="theme tema dark koyu light açık black siyah oled dracula nord solarized catppuccin system sistem"
          keys={['theme']}
          layout="block"
        >
          <ThemeGallery />
        </SettingRow>
        <SettingRow
          label={t('settings.customTheme')}
          description={s.theme === 'custom' ? t('settings.customThemeDesc') : t('settings.customThemeInactive')}
          keywords="custom özel renk color background arka plan yüzey surface metin text kenarlık border"
          keys={['customTheme']}
          layout="block"
        >
          <CustomThemeEditor />
        </SettingRow>
        <ColorSetting
          k="accentColor"
          label={t('settings.accentColor')}
          description={t('settings.accentColorDesc')}
          keywords="accent vurgu rengi color"
          presets={ACCENT_PRESETS}
          resetValue={DEFAULT_SETTINGS.accentColor}
        />
        <ColorSetting
          k="secondaryColor"
          label={t('settings.secondaryColor')}
          description={t('settings.secondaryColorDesc')}
          keywords="secondary ikincil renk color"
          presets={ACCENT_PRESETS}
          resetValue={DEFAULT_SETTINGS.secondaryColor}
        />
        <ToggleSetting
          k="accentFromVideo"
          label={t('x.theme.fromVideo')}
          description={t('x.theme.fromVideoDesc')}
          keywords="kapak cover video renk color dinamik dynamic vurgu accent"
        />
        <ThemeFileRow />
      </SettingSection>

      <SettingSection title={t('settings.group.typography')} icon={<Type size={16} />}>
        <SettingRow
          label={t('settings.fontFamily')}
          description={t('settings.fontFamilyDesc')}
          keywords="font yazı tipi typeface inter roboto nunito serif mono"
          keys={['fontFamily']}
          layout="block"
        >
          <OptionTiles<FontFamily>
            value={s.fontFamily}
            onChange={(v) => void setSetting({ fontFamily: v })}
            ariaLabel={t('settings.fontFamily')}
            minWidth={140}
            options={FONT_ORDER.map((f) => ({
              value: f,
              label: t(`settings.font.${f}`),
              preview: (
                <span className={styles.fontPreview} style={{ fontFamily: FONT_STACKS[f] }}>
                  <span className={styles.fontBig}>Aa</span>
                  <span className={styles.fontSample}>Ğğ Şş İı Çç</span>
                </span>
              )
            }))}
          />
        </SettingRow>
        <SliderSetting
          k="uiScale"
          label={t('settings.uiScale')}
          description={t('settings.uiScaleDesc')}
          keywords="scale ölçek zoom yakınlaştır boyut size"
          min={0.8}
          max={1.4}
          step={0.05}
          commitOnly
          format={(v) => `%${Math.round(v * 100)}`}
        />
        <SliderSetting
          k="baseFontSize"
          label={t('settings.baseFontSize')}
          description={t('settings.baseFontSizeDesc')}
          keywords="font size yazı boyutu punto"
          min={12}
          max={20}
          step={1}
          format={(v) => `${v} px`}
        />
        <SegmentedSetting
          k="density"
          label={t('settings.density')}
          description={t('settings.densityDesc')}
          keywords="density yoğunluk sıkı compact geniş spacious boşluk spacing"
          options={[
            { value: 'compact', label: t('settings.density.compact'), icon: <Rows4 size={14} /> },
            { value: 'comfortable', label: t('settings.density.comfortable'), icon: <Rows3 size={14} /> },
            { value: 'spacious', label: t('settings.density.spacious'), icon: <Rows2 size={14} /> }
          ]}
        />
        <SliderSetting
          k="cornerRadius"
          label={t('settings.cornerRadius')}
          description={t('settings.cornerRadiusDesc')}
          keywords="radius köşe yuvarlak rounded corner"
          min={0}
          max={24}
          step={1}
          format={(v) => `${v} px`}
          footer={
            <div className={styles.radiusPreview} aria-hidden="true">
              <span className={styles.radiusBox} style={{ borderRadius: 'var(--radius-sm)' }} />
              <span className={styles.radiusBox} style={{ borderRadius: 'var(--radius)' }} />
              <span className={`${styles.radiusBox} ${styles.radiusWide}`} style={{ borderRadius: 'var(--radius-lg)' }}>
                <Square size={14} />
              </span>
              <span className={styles.radiusPill}>{t('settings.radiusSample')}</span>
            </div>
          }
        />
      </SettingSection>

      <SettingSection title={t('settings.group.cards')} icon={<LayoutGrid size={16} />}>
        <SettingRow
          label={t('settings.cardStyle')}
          description={t('settings.cardStyleDesc')}
          keywords="card kart style stil flat düz elevated yükseltilmiş outlined çerçeveli glass cam"
          keys={['cardStyle']}
          layout="block"
        >
          <OptionTiles<CardStyle>
            value={s.cardStyle}
            onChange={(v) => void setSetting({ cardStyle: v })}
            ariaLabel={t('settings.cardStyle')}
            minWidth={140}
            options={CARD_STYLES.map((cs) => ({
              value: cs,
              label: t(`settings.cardStyle.${cs}`),
              description: t(`settings.cardStyle.${cs}Desc`),
              preview: <CardStylePreview style={cs} />
            }))}
          />
        </SettingRow>
        <SettingRow
          label={t('settings.gridColumns')}
          description={t('settings.gridColumnsDesc')}
          keywords="grid ızgara columns sütun kolon"
          keys={['gridColumns']}
          icon={<Columns3 size={14} />}
        >
          <Segmented<string>
            value={String(s.gridColumns)}
            options={columnOptions}
            ariaLabel={t('settings.gridColumns')}
            size="sm"
            onChange={(v) => void setSetting({ gridColumns: Number(v) })}
          />
        </SettingRow>
        <SliderSetting
          k="cardMinWidth"
          label={t('settings.cardMinWidth')}
          description={s.gridColumns > 0 ? t('settings.cardMinWidthFixed') : t('settings.cardMinWidthDesc')}
          keywords="card width kart genişliği boyut"
          min={180}
          max={420}
          step={10}
          format={(v) => `${v} px`}
          disabled={s.gridColumns > 0}
        />
        <SegmentedSetting
          k="layoutMode"
          label={t('settings.layoutMode')}
          description={t('settings.layoutModeDesc')}
          keywords="layout düzen grid ızgara list liste"
          options={[
            { value: 'grid', label: t('settings.layout.grid'), icon: <LayoutGrid size={14} /> },
            { value: 'list', label: t('settings.layout.list'), icon: <List size={14} /> }
          ]}
        />
        <SegmentedSetting
          k="sidebarMode"
          label={t('settings.sidebarMode')}
          description={t('settings.sidebarModeDesc')}
          keywords="sidebar kenar çubuğu menü menu"
          options={[
            { value: 'expanded', label: t('settings.sidebar.expanded'), icon: <PanelLeftOpen size={14} /> },
            { value: 'collapsed', label: t('settings.sidebar.collapsed'), icon: <PanelLeft size={14} /> },
            { value: 'hidden', label: t('settings.sidebar.hidden'), icon: <PanelLeftClose size={14} /> }
          ]}
        />
        <ToggleSetting
          k="showChannelAvatarsInCards"
          label={t('settings.showChannelAvatarsInCards')}
          description={t('settings.showChannelAvatarsInCardsDesc')}
          keywords="avatar kanal resmi profil"
        />
        <ToggleSetting
          k="roundedThumbnails"
          label={t('settings.roundedThumbnails')}
          description={t('settings.roundedThumbnailsDesc')}
          keywords="thumbnail küçük resim yuvarlak rounded köşe"
        />
        <ToggleSetting
          k="thumbnailHoverPreview"
          label={t('settings.thumbnailHoverPreview')}
          description={t('settings.thumbnailHoverPreviewDesc')}
          keywords="hover önizleme preview fare üzerine"
        />
        <ToggleSetting
          k="longPressPreview"
          label={t('x.lp.setting')}
          description={t('x.lp.settingDesc')}
          keywords="basılı tut long press önizleme preview peek"
        />
        <ToggleSetting
          k="tvMode"
          label={t('x.tv.setting')}
          description={t('x.tv.settingDesc')}
          keywords="tv televizyon büyük ekran kumanda uzaktan remote 10-foot"
        />
        <ToggleSetting
          k="gamepadEnabled"
          label={t('x.tv.gamepad')}
          description={t('x.tv.gamepadDesc')}
          keywords="gamepad oyun kolu kumanda controller xbox playstation joystick"
        />
      </SettingSection>

      <SettingSection title={t('settings.group.effects')} icon={<Sparkles size={16} />}>
        <ToggleSetting
          k="animations"
          label={t('settings.animations')}
          description={t('settings.animationsDesc')}
          keywords="animation animasyon geçiş transition hareket motion"
        />
        <ToggleSetting
          k="blurEffects"
          label={t('settings.blurEffects')}
          description={t('settings.blurEffectsDesc')}
          keywords="blur bulanık cam glass saydam"
        />
      </SettingSection>

      <SettingSection title={t('settings.group.windowChrome')} icon={<AppWindow size={16} />}>
        <SegmentedSetting
          k="titleBarStyle"
          label={t('settings.titleBarStyle')}
          description={t('settings.titleBarStyleDesc')}
          keywords="title bar başlık çubuğu pencere window native yerel çerçeve frame"
          options={[
            { value: 'custom', label: t('settings.titleBar.custom') },
            { value: 'native', label: t('settings.titleBar.native') }
          ]}
          footer={
            needsRelaunch ? (
              <div className={styles.banner} data-tone="accent" role="status">
                <RefreshCw size={16} />
                <span className={styles.bannerText}>{t('settings.titleBar.restart')}</span>
                <Button size="sm" variant="primary" loading={relaunching} onClick={() => void relaunch()}>
                  {t('settings.relaunchNow')}
                </Button>
              </div>
            ) : undefined
          }
        />
      </SettingSection>

      <SettingSection title={t('settings.group.customCss')} icon={<Code2 size={16} />}>
        <SettingRow
          label={t('settings.customCss')}
          description={t('settings.customCssDesc')}
          keywords="css stil style özel custom kod code"
          keys={['customCss']}
          layout="block"
        >
          <CustomCssEditor />
        </SettingRow>
      </SettingSection>
    </SectionShell>
  )
}

