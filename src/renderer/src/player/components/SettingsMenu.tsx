import { useEffect, useMemo, useRef, type ReactNode } from 'react'
import {
  AudioLines,
  AudioWaveform,
  Bookmark,
  Flag,
  FlagOff,
  Repeat1,
  Scissors,
  ShieldOff,
  Film,
  Volume2,
  Wrench,
  Camera,
  Captions,
  ChartBar,
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Gauge,
  Headphones,
  MoonStar,
  ListOrdered,
  Languages,
  Repeat,
  SlidersHorizontal,
  Sparkles,
  Type
} from 'lucide-react'
import { updateSettings } from '../../store/settings'
import { api, cleanIpcError } from '../../lib/api'
import { toast } from '../notify'
import { usePlayer, type MenuPage } from '../context'
import { SLEEP_PRESETS, formatRemaining, toggleAudioOnly, useTools } from '../tools'
import { EQ_BANDS, EQ_LIMIT, EQ_PRESETS, matchPreset } from '../audio'
import { cx, formatTime } from '../utils'
import styles from './SettingsMenu.module.css'

const CAPTION_COLORS = ['#ffffff', '#ffeb3b', '#00e5ff', '#69f0ae', '#ff80ab', '#ffab40']

function Switch({ on }: { on: boolean }) {
  return <span className={cx(styles.switch, on && styles.switchOn)} aria-hidden />
}

interface RowProps {
  icon: ReactNode
  label: string
  value?: ReactNode
  onClick(): void
  chevron?: boolean
  toggle?: boolean
}

function Row({ icon, label, value, onClick, chevron, toggle }: RowProps) {
  return (
    <button
      type="button"
      role={toggle !== undefined ? 'menuitemcheckbox' : 'menuitem'}
      aria-checked={toggle}
      className={styles.row}
      onClick={onClick}
    >
      <span className={styles.rowIcon}>{icon}</span>
      <span className={styles.rowLabel}>{label}</span>
      {value !== undefined && <span className={styles.rowValue}>{value}</span>}
      {toggle !== undefined && <Switch on={toggle} />}
      {chevron && <ChevronRight size={16} className={styles.chevron} />}
    </button>
  )
}

function Option({ selected, onClick, children, extra }: { selected: boolean; onClick(): void; children: ReactNode; extra?: ReactNode }) {
  return (
    <button type="button" role="menuitemradio" aria-checked={selected} className={cx(styles.option, selected && styles.optionSelected)} onClick={onClick}>
      <span className={styles.check}>{selected && <Check size={16} />}</span>
      <span className={styles.optionLabel}>{children}</span>
      {extra}
    </button>
  )
}

export default function SettingsMenu() {
  const p = usePlayer()
  const { ui, t, engine, media, actions, captions, settings, chapters, currentChapter } = p
  const sleep = useTools((s) => s.sleep)
  const ab = useTools((s) => s.ab)
  const ref = useRef<HTMLDivElement>(null)
  const page = ui.menu

  // Close on outside pointer / Escape.
  useEffect(() => {
    if (!page) return
    const onDown = (e: PointerEvent): void => {
      const el = ref.current
      const target = e.target as Node
      if (el && !el.contains(target) && !(target instanceof Element && target.closest('[aria-expanded]'))) ui.setMenu(null)
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        if (page === 'main') ui.setMenu(null)
        else ui.setMenu(page === 'captionStyle' || page === 'captions2' ? 'captions' : 'main')
      }
    }
    document.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [page, ui])

  // Focus the first item for keyboard users.
  useEffect(() => {
    if (!page) return
    const first = ref.current?.querySelector<HTMLElement>('button, input')
    first?.focus({ preventScroll: true })
  }, [page])

  const speeds = useMemo(() => {
    const step = settings.speedStep > 0 ? settings.speedStep : 0.25
    const max = Math.max(1, settings.maxSpeed || 2)
    const out: number[] = []
    for (let v = step; v <= max + 1e-9 && out.length < 64; v += step) out.push(Math.round(v * 100) / 100)
    if (!out.includes(1)) out.push(1)
    if (!out.includes(0.25) && step > 0.25) out.unshift(0.25)
    return [...new Set(out)].sort((a, b) => a - b)
  }, [settings.speedStep, settings.maxSpeed])

  if (!page) return null

  const speedLabel = (r: number): string => (Math.abs(r - 1) < 1e-6 ? t('player.speed.normal') : `${r}×`)
  const qualityValue =
    engine.quality === 'auto'
      ? engine.activeQuality
        ? t('player.quality.autoWith', { q: engine.activeQuality.label })
        : t('player.quality.auto')
      : (engine.qualities.find((q) => q.key === engine.quality)?.label ?? engine.quality)
  const activeAudio = engine.audioTracks.find((a) => a.active)

  const header = (title: string, back: MenuPage = 'main') => (
    <div className={styles.header}>
      <button type="button" className={styles.back} onClick={() => ui.setMenu(back)} aria-label={t('player.menu.back')}>
        <ChevronLeft size={18} />
      </button>
      <span className={styles.headerTitle}>{title}</span>
    </div>
  )

  let body: ReactNode = null
  switch (page) {
    case 'main':
      body = (
        <div className={styles.list} role="menu">
          {!engine.audioOnly && engine.qualities.length > 0 && (
            <Row icon={<SlidersHorizontal size={18} />} label={t('player.quality')} value={qualityValue} chevron onClick={() => ui.setMenu('quality')} />
          )}
          <Row icon={<Gauge size={18} />} label={t('player.speed')} value={speedLabel(media.rate)} chevron onClick={() => ui.setMenu('speed')} />
          {engine.audioTracks.length > 1 && (
            <Row
              icon={<AudioLines size={18} />}
              label={t('player.audioTrack')}
              value={activeAudio?.label ?? '—'}
              chevron
              onClick={() => ui.setMenu('audio')}
            />
          )}
          {captions.tracks.length > 0 && (
            <Row
              icon={<Captions size={18} />}
              label={t('player.captions')}
              value={captions.active ? captions.active.label : t('player.captions.offShort')}
              chevron
              onClick={() => ui.setMenu('captions')}
            />
          )}
          {chapters.length > 0 && (
            <Row
              icon={<ListOrdered size={18} />}
              label={t('player.chapters')}
              value={currentChapter?.title}
              chevron
              onClick={() => ui.setMenu('chapters')}
            />
          )}
          <Row
            icon={<MoonStar size={18} />}
            label={t('x.sleep.title')}
            value={
              sleep.kind === 'time' && p.sleepRemaining !== null
                ? formatRemaining(p.sleepRemaining)
                : sleep.kind === 'video'
                  ? t('x.sleep.endOfVideoShort')
                  : t('x.sleep.off')
            }
            chevron
            onClick={() => ui.setMenu('sleep')}
          />
          <Row
            icon={<Wrench size={18} />}
            label={t('x.tools.title')}
            value={ab.a !== null && ab.b !== null ? `${formatTime(ab.a)}–${formatTime(ab.b)}` : undefined}
            chevron
            onClick={() => ui.setMenu('tools')}
          />
          <Row
            icon={<AudioWaveform size={18} />}
            label={t('x.eq.title')}
            value={
              settings.audioEqEnabled || settings.audioNormalize
                ? [settings.audioEqEnabled ? t(`x.eq.preset.${matchPreset(settings.audioEqGains) ?? 'custom'}`) : null, settings.audioNormalize ? t('x.eq.normalizeShort') : null]
                    .filter(Boolean)
                    .join(' · ')
                : t('x.sleep.off')
            }
            chevron
            onClick={() => ui.setMenu('eq')}
          />
          <div className={styles.divider} />
          <Row
            icon={<Headphones size={18} />}
            label={t('x.audioOnly')}
            toggle={settings.playerFormat === 'audio'}
            onClick={() => {
              ui.setMenu(null)
              toggleAudioOnly()
            }}
          />
          <Row icon={<Repeat size={18} />} label={t('player.loop')} toggle={p.loop} onClick={actions.toggleLoop} />
          {!engine.audioOnly && (
            <Row
              icon={<Sparkles size={18} />}
              label={t('player.ambient')}
              toggle={settings.ambientMode}
              onClick={() => void updateSettings({ ambientMode: !settings.ambientMode })}
            />
          )}
          <Row icon={<ChartBar size={18} />} label={t('player.stats')} toggle={ui.statsOpen} onClick={actions.toggleStats} />
          {!engine.audioOnly && (
            <Row
              icon={<Camera size={18} />}
              label={t('player.screenshot')}
              onClick={() => {
                ui.setMenu(null)
                actions.screenshot()
              }}
            />
          )}
          <Row
            icon={<ExternalLink size={18} />}
            label={t('player.openYoutube')}
            onClick={() => {
              ui.setMenu(null)
              actions.openOnYouTube()
            }}
          />
        </div>
      )
      break

    case 'quality':
      body = (
        <>
          {header(t('player.quality'))}
          <div className={styles.list} role="menu">
            {engine.qualities.map((q) => (
              <Option
                key={q.key}
                selected={engine.quality === q.key}
                onClick={() => {
                  engine.selectQuality(q.key)
                  ui.setMenu(null)
                }}
                extra={q.badge ? <span className={styles.badge}>{q.badge}</span> : undefined}
              >
                {q.label}
              </Option>
            ))}
            <Option
              selected={engine.quality === 'auto'}
              onClick={() => {
                engine.selectQuality('auto')
                ui.setMenu(null)
              }}
              extra={engine.quality === 'auto' && engine.activeQuality ? <span className={styles.dim}>{engine.activeQuality.label}</span> : undefined}
            >
              {t('player.quality.auto')}
            </Option>
          </div>
        </>
      )
      break

    case 'speed':
      body = (
        <>
          {header(t('player.speed'))}
          <div className={styles.custom}>
            <div className={styles.customTop}>
              <span>{t('player.speed.custom')}</span>
              <span className={styles.customValue}>{media.rate.toFixed(2)}×</span>
            </div>
            <input
              type="range"
              className={styles.range}
              min={0.1}
              max={Math.max(2, settings.maxSpeed || 2)}
              step={0.05}
              value={media.rate}
              onChange={(e) => actions.setRate(Number(e.target.value))}
              aria-label={t('player.speed.custom')}
            />
          </div>
          {p.details.channelId && (
            <div className={styles.list} role="menu">
              <Row
                icon={<Bookmark size={18} />}
                label={t('x.speed.remember', { channel: p.details.channelName })}
                toggle={settings.channelSpeeds?.[p.details.channelId] !== undefined}
                onClick={() => {
                  const id = p.details.channelId
                  const next = { ...(settings.channelSpeeds ?? {}) }
                  if (next[id] !== undefined) delete next[id]
                  else next[id] = media.rate
                  void updateSettings({ channelSpeeds: next })
                }}
              />
              <div className={styles.divider} />
            </div>
          )}
          <div className={styles.list} role="menu">
            {speeds.map((r) => (
              <Option
                key={r}
                selected={Math.abs(media.rate - r) < 1e-6}
                onClick={() => {
                  actions.setRate(r)
                  const id = p.details.channelId
                  if (id && settings.channelSpeeds?.[id] !== undefined) void updateSettings({ channelSpeeds: { ...settings.channelSpeeds, [id]: r } })
                }}
              >
                {speedLabel(r)}
              </Option>
            ))}
          </div>
        </>
      )
      break

    case 'sleep': {
      const tools = useTools.getState()
      const pick = (fn: () => void): void => {
        fn()
        ui.setMenu(null)
      }
      body = (
        <>
          {header(t('x.sleep.title'))}
          <div className={styles.list} role="menu">
            <Option selected={sleep.kind === 'off'} onClick={() => pick(() => tools.setSleep({ kind: 'off' }))}>
              {t('x.sleep.off')}
            </Option>
            {SLEEP_PRESETS.map((m) => (
              <Option
                key={m}
                selected={sleep.kind === 'time' && sleep.minutes === m}
                onClick={() => pick(() => tools.startSleepMinutes(m))}
                extra={sleep.kind === 'time' && sleep.minutes === m && p.sleepRemaining !== null ? <span className={styles.dim}>{formatRemaining(p.sleepRemaining)}</span> : undefined}
              >
                {t('x.sleep.minutes', { n: m })}
              </Option>
            ))}
            <Option selected={sleep.kind === 'video'} onClick={() => pick(() => tools.setSleep({ kind: 'video' }))}>
              {t('x.sleep.endOfVideo')}
            </Option>
          </div>
        </>
      )
      break
    }

    case 'tools': {
      const tools = useTools.getState()
      const now = media.currentTime
      body = (
        <>
          {header(t('x.tools.title'))}
          <div className={styles.list} role="menu">
            <div className={styles.sectionLabel}>{t('x.ab.title')}</div>
            <Row icon={<Flag size={18} />} label={t('x.ab.setA')} value={ab.a !== null ? formatTime(ab.a) : '—'} onClick={() => tools.markA(now)} />
            <Row
              icon={<Flag size={18} />}
              label={t('x.ab.setB')}
              value={ab.b !== null ? formatTime(ab.b) : '—'}
              onClick={() => {
                if (ab.a === null) tools.markA(0)
                tools.markB(now)
              }}
            />
            {currentChapter && (
              <Row
                icon={<Repeat1 size={18} />}
                label={t('x.ab.chapter')}
                value={currentChapter.title}
                toggle={ab.label === currentChapter.title && ab.a === currentChapter.start}
                onClick={() =>
                  ab.label === currentChapter.title && ab.a === currentChapter.start
                    ? tools.clearAb()
                    : tools.setAb({ a: currentChapter.start, b: currentChapter.end, label: currentChapter.title })
                }
              />
            )}
            {(ab.a !== null || ab.b !== null) && <Row icon={<FlagOff size={18} />} label={t('x.ab.clear')} onClick={() => tools.clearAb()} />}
            <div className={styles.hint}>{t('x.ab.hint')}</div>
            {p.details.channelId && settings.sponsorBlockEnabled && (
              <>
                <div className={styles.divider} />
                <Row
                  icon={<ShieldOff size={18} />}
                  label={t('x.sbx.player')}
                  toggle={!!settings.sponsorBlockExceptions?.[p.details.channelId]}
                  onClick={() => {
                    const id = p.details.channelId
                    const next = { ...(settings.sponsorBlockExceptions ?? {}) }
                    if (next[id]) delete next[id]
                    else next[id] = p.details.channelName
                    void updateSettings({ sponsorBlockExceptions: next })
                  }}
                />
              </>
            )}
            {ab.a !== null && ab.b !== null && !p.details.isLive && (
              <>
                <div className={styles.divider} />
                <div className={styles.sectionLabel}>{t('x.clip.title')}</div>
                {(['clip', 'gif'] as const).map((kind) => (
                  <Row
                    key={kind}
                    icon={kind === 'clip' ? <Scissors size={18} /> : <Film size={18} />}
                    label={t(kind === 'clip' ? 'x.clip.mp4' : 'x.clip.gif')}
                    value={kind === 'gif' && ab.b! - ab.a! > 30 ? t('x.clip.gifLimit') : undefined}
                    onClick={() => {
                      ui.setMenu(null)
                      api.downloads
                        .start({ videoId: p.details.id, title: p.details.title, kind, clipStart: ab.a!, clipEnd: ab.b! })
                        .then(() => toast(t('x.clip.started')))
                        .catch((err: unknown) => toast(cleanIpcError(err)))
                    }}
                  />
                ))}
              </>
            )}
          </div>
        </>
      )
      break
    }

    case 'eq': {
      const gains = EQ_BANDS.map((_, i) => settings.audioEqGains?.[i] ?? 0)
      const preset = matchPreset(gains)
      const setGain = (i: number, v: number): void => {
        const next = [...gains]
        next[i] = v
        void updateSettings({ audioEqGains: next, audioEqEnabled: true })
      }
      body = (
        <>
          {header(t('x.eq.title'))}
          <div className={styles.list} role="menu">
            <Row icon={<AudioWaveform size={18} />} label={t('x.eq.enable')} toggle={settings.audioEqEnabled} onClick={() => void updateSettings({ audioEqEnabled: !settings.audioEqEnabled })} />
            <Row icon={<Volume2 size={18} />} label={t('x.eq.normalize')} toggle={settings.audioNormalize} onClick={() => void updateSettings({ audioNormalize: !settings.audioNormalize })} />
          </div>
          <div className={styles.presetChips}>
            {Object.keys(EQ_PRESETS).map((name) => (
              <button
                key={name}
                type="button"
                className={cx(styles.presetChip, settings.audioEqEnabled && preset === name && styles.presetChipOn)}
                onClick={() => void updateSettings({ audioEqGains: [...EQ_PRESETS[name]], audioEqEnabled: true })}
              >
                {t(`x.eq.preset.${name}`)}
              </button>
            ))}
          </div>
          <div className={cx(styles.eqBands, !settings.audioEqEnabled && styles.eqDisabled)}>
            {EQ_BANDS.map((f, i) => (
              <label key={f} className={styles.eqBand}>
                <span className={styles.eqValue}>{gains[i] > 0 ? `+${gains[i]}` : gains[i]}</span>
                <input
                  type="range"
                  className={styles.eqSlider}
                  min={-EQ_LIMIT}
                  max={EQ_LIMIT}
                  step={1}
                  value={gains[i]}
                  onChange={(e) => setGain(i, Number(e.target.value))}
                  aria-label={`${f} Hz`}
                />
                <span className={styles.eqFreq}>{f >= 1000 ? `${f / 1000}k` : f}</span>
              </label>
            ))}
          </div>
        </>
      )
      break
    }

    case 'audio':
      body = (
        <>
          {header(t('player.audioTrack'))}
          <div className={styles.list} role="menu">
            {engine.audioTracks.map((a) => (
              <Option
                key={a.key}
                selected={a.active}
                onClick={() => {
                  engine.selectAudio(a.key)
                  ui.setMenu(null)
                }}
                extra={a.language && a.language !== a.label ? <span className={styles.dim}>{a.language}</span> : undefined}
              >
                {a.label}
              </Option>
            ))}
          </div>
        </>
      )
      break

    case 'captions':
      body = (
        <>
          {header(t('player.captions'))}
          <div className={styles.list} role="menu">
            <Option selected={!captions.active} onClick={() => captions.select(null)}>
              {t('player.captions.offShort')}
            </Option>
            {captions.tracks.map((tr) => (
              <Option
                key={tr.url}
                selected={captions.active?.url === tr.url}
                onClick={() => {
                  captions.select(tr)
                  ui.setMenu(null)
                }}
                extra={tr.isAutoGenerated ? <span className={styles.dim}>{t('player.captions.auto')}</span> : undefined}
              >
                {tr.label}
              </Option>
            ))}
            <div className={styles.divider} />
            {captions.tracks.length > 1 && (
              <Row
                icon={<Languages size={18} />}
                label={t('x.captions.second')}
                value={captions.second ? captions.second.label : t('player.captions.offShort')}
                chevron
                onClick={() => ui.setMenu('captions2')}
              />
            )}
            <Row icon={<Type size={18} />} label={t('player.captions.style')} chevron onClick={() => ui.setMenu('captionStyle')} />
          </div>
        </>
      )
      break

    case 'captions2':
      body = (
        <>
          {header(t('x.captions.second'), 'captions')}
          <div className={styles.hint}>{t('x.captions.secondHint')}</div>
          <div className={styles.list} role="menu">
            <Option selected={!settings.secondaryCaptionLanguage} onClick={() => captions.selectSecond(null)}>
              {t('player.captions.offShort')}
            </Option>
            {captions.tracks
              .filter((tr) => tr.url !== captions.active?.url)
              .map((tr) => (
                <Option
                  key={tr.url}
                  selected={captions.second?.url === tr.url}
                  onClick={() => {
                    captions.selectSecond(tr)
                    ui.setMenu(null)
                  }}
                  extra={tr.isAutoGenerated ? <span className={styles.dim}>{t('player.captions.auto')}</span> : undefined}
                >
                  {tr.label}
                </Option>
              ))}
          </div>
        </>
      )
      break

    case 'captionStyle':
      body = (
        <>
          {header(t('player.captions.style'), 'captions')}
          <div className={styles.custom}>
            <div className={styles.customTop}>
              <span>{t('player.captions.size')}</span>
              <span className={styles.customValue}>%{settings.captionFontSize}</span>
            </div>
            <input
              type="range"
              className={styles.range}
              min={50}
              max={300}
              step={10}
              value={settings.captionFontSize}
              onChange={(e) => void updateSettings({ captionFontSize: Number(e.target.value) })}
              aria-label={t('player.captions.size')}
            />
          </div>
          <div className={styles.custom}>
            <div className={styles.customTop}>
              <span>{t('player.captions.background')}</span>
              <span className={styles.customValue}>%{Math.round(settings.captionBackgroundOpacity * 100)}</span>
            </div>
            <input
              type="range"
              className={styles.range}
              min={0}
              max={1}
              step={0.05}
              value={settings.captionBackgroundOpacity}
              onChange={(e) => void updateSettings({ captionBackgroundOpacity: Number(e.target.value) })}
              aria-label={t('player.captions.background')}
            />
          </div>
          <div className={styles.custom}>
            <div className={styles.customTop}>
              <span>{t('player.captions.color')}</span>
            </div>
            <div className={styles.swatches}>
              {CAPTION_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  className={cx(styles.swatch, settings.captionColor.toLowerCase() === c && styles.swatchActive)}
                  style={{ background: c }}
                  onClick={() => void updateSettings({ captionColor: c })}
                  aria-label={c}
                  aria-pressed={settings.captionColor.toLowerCase() === c}
                />
              ))}
              <label className={styles.swatchCustom} title={t('player.captions.customColor')}>
                <input
                  type="color"
                  value={/^#[0-9a-f]{6}$/i.test(settings.captionColor) ? settings.captionColor : '#ffffff'}
                  onChange={(e) => void updateSettings({ captionColor: e.target.value })}
                  aria-label={t('player.captions.customColor')}
                />
              </label>
            </div>
          </div>
          <div className={styles.captionPreview}>
            <span
              style={{
                color: settings.captionColor,
                background: `rgba(0, 0, 0, ${settings.captionBackgroundOpacity})`,
                fontSize: `${Math.min(200, settings.captionFontSize) * 0.15}px`
              }}
            >
              {t('player.captions.preview')}
            </span>
          </div>
        </>
      )
      break

    case 'chapters':
      body = (
        <>
          {header(t('player.chapters'))}
          <div className={cx(styles.list, styles.chapterList)} role="menu">
            {chapters.map((c) => {
              const active = currentChapter?.index === c.index
              return (
                <button
                  key={`${c.start}-${c.index}`}
                  type="button"
                  role="menuitem"
                  className={cx(styles.chapterItem, active && styles.chapterActive)}
                  onClick={() => {
                    actions.seek(c.start)
                    ui.setMenu(null)
                  }}
                >
                  {c.thumbnail ? <img src={c.thumbnail} alt="" className={styles.chapterThumb} loading="lazy" /> : <span className={styles.chapterNum}>{c.index + 1}</span>}
                  <span className={styles.chapterText}>
                    <span className={styles.chapterName}>{c.title}</span>
                    <span className={styles.chapterTime}>{formatTime(c.start)}</span>
                  </span>
                </button>
              )
            })}
          </div>
        </>
      )
      break
  }

  return (
    <div
      ref={ref}
      className={cx(styles.menu, (page === 'chapters' || page === 'eq') && styles.menuWide)}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      <div key={page} className={cx(styles.page, page !== 'main' && styles.pageSub)}>
        {body}
      </div>
    </div>
  )
}
