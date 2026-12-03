import { type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowUpRight,
  Ban,
  Copy,
  Cpu,
  Download,
  EyeOff,
  Heart,
  Keyboard,
  Lock,
  Palette,
  Server,
  ShieldCheck,
  SkipForward,
  Sparkles,
  ThumbsDown,
  Users
} from 'lucide-react'
import type { AppInfo } from '@shared/types'
import { useLibraryT } from '../components/library/useLibraryT'
import { useSettings } from '../store/settings'
import { toast } from '../store/ui'
import { api } from '../lib/api'
import { useAsync } from '../lib/useAsync'
import { copyText } from '../lib/clipboard'
import { openExternal } from '../lib/links'
import Logo from '../layout/Logo'
import heroVideo from '../assets/art/hero.mp4'
import heroPoster from '../assets/art/hero.webp'
import { ErrorState } from '../components/states/ErrorState'
import Button from '../components/ui/Button'
import { CREDITS, comboKeys, groupShortcuts } from '../components/library/aboutData'
import styles from './AboutPage.module.css'

interface Feature {
  id: string
  icon: ReactNode
  /** undefined = always on */
  enabled?: boolean
  route?: string
}

function diagnostics(info: AppInfo): string {
  return [
    `TekilaTube ${info.version}`,
    `Electron ${info.electron}`,
    `Chromium ${info.chrome}`,
    `Node.js ${info.node}`,
    `Platform ${info.platform}`
  ].join('\n')
}

export default function AboutPage(): ReactNode {
  const t = useLibraryT()
  const settings = useSettings()
  const info = useAsync(() => api.app.info(), [])

  const features: Feature[] = [
    { id: 'adblock', icon: <ShieldCheck size={20} />, enabled: settings.adblockEnabled, route: '/settings/adblock' },
    { id: 'sponsorblock', icon: <SkipForward size={20} />, enabled: settings.sponsorBlockEnabled, route: '/settings/sponsorblock' },
    { id: 'dearrow', icon: <Sparkles size={20} />, enabled: settings.deArrowEnabled, route: '/settings/dearrow' },
    { id: 'ryd', icon: <ThumbsDown size={20} />, enabled: settings.returnDislikeEnabled, route: '/settings/dearrow' },
    { id: 'tracking', icon: <EyeOff size={20} />, route: '/settings/privacy' },
    { id: 'local', icon: <Lock size={20} />, route: '/settings/data' },
    { id: 'backends', icon: <Server size={20} />, route: '/settings/advanced' },
    { id: 'downloads', icon: <Download size={20} />, route: '/downloads' },
    { id: 'profiles', icon: <Users size={20} />, route: '/profiles' },
    { id: 'themes', icon: <Palette size={20} />, route: '/settings/appearance' }
  ]

  const shortcutGroups = groupShortcuts(settings.shortcuts)
  const space = t('library.about.keySpace')
  const shortcutLabel = (action: string): string => {
    const key = `library.about.shortcut.${action}`
    const label = t(key)
    return label === key ? action : label
  }

  const copyDiagnostics = (): void => {
    if (!info.data) return
    void copyText(diagnostics(info.data)).then(
      () => toast(t('library.about.copied'), { type: 'success', duration: 2000 }),
      () => toast(t('library.downloads.copyFailed'), { type: 'error' })
    )
  }

  const infoRows: Array<{ label: string; value?: string; mono?: boolean }> = [
    { label: t('library.about.version'), value: info.data?.version },
    { label: 'Electron', value: info.data?.electron },
    { label: 'Chromium', value: info.data?.chrome },
    { label: 'Node.js', value: info.data?.node },
    { label: t('library.about.platform'), value: info.data?.platform },
    { label: t('library.about.dataFolder'), value: info.data?.userDataPath, mono: true }
  ]

  return (
    <div className={styles.page}>
      {/* ---------- hero ---------- */}
      <section className={styles.hero}>
        <video
          className={styles.heroVideo}
          src={heroVideo}
          poster={heroPoster}
          autoPlay={!document.body.classList.contains('no-animations')}
          muted
          loop
          playsInline
          aria-hidden="true"
        />
        <div className={styles.heroShade} aria-hidden="true" />
        <Logo size={96} className={styles.logo} title="TekilaTube" />
        <div className={styles.heroText}>
          <h1 className={styles.appName}>TekilaTube</h1>
          <p className={styles.tagline}>{t('library.about.tagline')}</p>
          <div className={styles.heroChips}>
            {info.loading ? (
              <span className={`skeleton ${styles.chipSkeleton}`} />
            ) : info.data ? (
              <span className={styles.versionChip}>{t('library.about.versionChip', { version: info.data.version })}</span>
            ) : null}
            <span className={styles.chip}>
              <Heart size={13} />
              {t('library.about.freeChip')}
            </span>
            <span className={styles.chip}>
              <Ban size={13} />
              {t('library.about.noAdsChip')}
            </span>
          </div>
        </div>
      </section>

      {/* ---------- features ---------- */}
      <section className={styles.section} aria-labelledby="about-features">
        <h2 id="about-features" className={styles.sectionTitle}>
          {t('library.about.featuresTitle')}
        </h2>
        <div className={styles.features}>
          {features.map((f) => {
            const content = (
              <>
                <span className={styles.featureIcon}>{f.icon}</span>
                <span className={styles.featureText}>
                  <span className={styles.featureTitle}>
                    {t(`library.about.feature.${f.id}.title`)}
                    {f.enabled !== undefined && (
                      <span className={`${styles.status} ${f.enabled ? styles.statusOn : styles.statusOff}`}>
                        {f.enabled ? t('common.on') : t('common.off')}
                      </span>
                    )}
                  </span>
                  <span className={styles.featureDesc}>{t(`library.about.feature.${f.id}.desc`)}</span>
                </span>
              </>
            )
            return f.route ? (
              <Link key={f.id} to={f.route} className={styles.feature}>
                {content}
              </Link>
            ) : (
              <div key={f.id} className={styles.feature}>
                {content}
              </div>
            )
          })}
        </div>
      </section>

      <div className={styles.columns}>
        {/* ---------- privacy ---------- */}
        <section className={`${styles.section} ${styles.card}`} aria-labelledby="about-privacy">
          <h2 id="about-privacy" className={styles.cardTitle}>
            <Lock size={18} />
            {t('library.about.privacyTitle')}
          </h2>
          <p className={styles.prose}>{t('library.about.privacy1')}</p>
          <p className={styles.prose}>{t('library.about.privacy2')}</p>
          <p className={styles.prose}>{t('library.about.privacy3')}</p>
          <Link to="/settings/privacy" className={styles.inlineLink}>
            {t('library.about.privacySettings')}
            <ArrowUpRight size={14} />
          </Link>
        </section>

        {/* ---------- system info ---------- */}
        <section className={`${styles.section} ${styles.card}`} aria-labelledby="about-system">
          <div className={styles.cardHead}>
            <h2 id="about-system" className={styles.cardTitle}>
              <Cpu size={18} />
              {t('library.about.systemTitle')}
            </h2>
            <Button size="sm" variant="ghost" icon={<Copy size={14} />} disabled={!info.data} onClick={copyDiagnostics}>
              {t('library.about.copyDiagnostics')}
            </Button>
          </div>
          {info.error ? (
            <ErrorState compact message={info.error} onRetry={info.reload} />
          ) : (
            <dl className={styles.infoList}>
              {infoRows.map((r) => (
                <div key={r.label} className={styles.infoRow}>
                  <dt>{r.label}</dt>
                  <dd className={r.mono ? styles.mono : undefined} title={r.value}>
                    {info.loading ? <span className={`skeleton ${styles.valueSkeleton}`} /> : r.value || t('common.unknown')}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </section>
      </div>

      {/* ---------- shortcuts ---------- */}
      <section className={styles.section} aria-labelledby="about-shortcuts">
        <div className={styles.sectionHead}>
          <h2 id="about-shortcuts" className={styles.sectionTitle}>
            <Keyboard size={20} />
            {t('library.about.shortcutsTitle')}
          </h2>
          <Link to="/settings/shortcuts" className={styles.inlineLink}>
            {t('library.about.customizeShortcuts')}
            <ArrowUpRight size={14} />
          </Link>
        </div>
        {shortcutGroups.length === 0 ? (
          <p className={styles.muted}>{t('library.about.noShortcuts')}</p>
        ) : (
          <div className={styles.shortcutGroups}>
            {shortcutGroups.map((g) => (
              <div key={g.id} className={styles.card}>
                <h3 className={styles.groupTitle}>{t(`library.about.group.${g.id}`)}</h3>
                <ul className={styles.shortcuts}>
                  {g.items.map((s) => (
                    <li key={s.action} className={styles.shortcut}>
                      <span className={styles.shortcutLabel}>
                        {shortcutLabel(s.action)}
                      </span>
                      <span className={styles.keys}>
                        {comboKeys(s.combo, space).map((k, i) => (
                          <kbd key={i} className={styles.kbd}>
                            {k}
                          </kbd>
                        ))}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* ---------- credits ---------- */}
      <section className={styles.section} aria-labelledby="about-credits">
        <h2 id="about-credits" className={styles.sectionTitle}>
          <Heart size={20} />
          {t('library.about.creditsTitle')}
        </h2>
        <p className={styles.muted}>{t('library.about.creditsIntro')}</p>
        <ul className={styles.credits}>
          {CREDITS.map((c) => (
            <li key={c.name}>
              <button type="button" className={styles.credit} onClick={() => openExternal(c.url)} title={c.url}>
                <span className={styles.creditText}>
                  <span className={styles.creditName}>{c.name}</span>
                  <span className={styles.creditRole}>{t(c.roleKey)}</span>
                </span>
                <span className={styles.license}>{c.license}</span>
                <ArrowUpRight size={15} className={styles.creditArrow} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
        <p className={styles.disclaimer}>{t('library.about.disclaimer')}</p>
      </section>
    </div>
  )
}
