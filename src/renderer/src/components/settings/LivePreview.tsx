import type { CSSProperties, ReactNode } from 'react'
import { EyeOff, LayoutGrid, List, Play } from 'lucide-react'
import { useT } from '../../i18n'
import { formatCount, timeAgo } from '../../lib/format'
import { useSettings } from '../../store/settings'
import styles from './LivePreview.module.css'

const SAMPLES = [
  { views: 1_240_000, ageDays: 3, duration: '12:48', hue: 0 },
  { views: 86_300, ageDays: 1, duration: '4:05', hue: 1 },
  { views: 3_400_000, ageDays: 21, duration: '1:02:17', hue: 2 },
  { views: 512_000, ageDays: 7, duration: '18:31', hue: 3 },
  { views: 9_800, ageDays: 0.2, duration: '7:52', hue: 4 },
  { views: 2_150_000, ageDays: 60, duration: '25:10', hue: 5 }
]

const DAY = 24 * 3600 * 1000

/**
 * Miniature app preview painted with the live CSS variables, so every
 * appearance change (theme, accent, radius, card style, density, fonts,
 * layout, columns, avatars, thumbnails) is visible instantly.
 */
export default function LivePreview(): ReactNode {
  const t = useT()
  const s = useSettings()
  const list = s.layoutMode === 'list'
  const cols = s.gridColumns > 0 ? Math.min(s.gridColumns, 6) : 0
  const items = list ? SAMPLES.slice(0, 3) : SAMPLES
  // the frozen "now" keeps the sample ages stable between renders
  const now = Date.now()

  const gridStyle: CSSProperties = list
    ? {}
    : {
        gridTemplateColumns: cols
          ? `repeat(${cols}, minmax(0, 1fr))`
          : `repeat(auto-fill, minmax(min(100%, calc(var(--card-min) * 0.62)), 1fr))`
      }

  return (
    <div className={styles.frame} aria-label={t('settings.preview.aria')} role="img">
      <div className={styles.chrome}>
        <span className={styles.dots} aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <span className={styles.chromeTitle}>{t('settings.preview.title')}</span>
        <span className={styles.chromeMode}>
          {list ? <List size={13} /> : <LayoutGrid size={13} />}
          {list ? t('settings.layout.list') : t('settings.layout.grid')}
        </span>
      </div>
      <div className={styles.body}>
        {s.sidebarMode !== 'hidden' && (
          <div className={`${styles.sidebar} ${s.sidebarMode === 'collapsed' ? styles.sidebarCollapsed : ''}`} aria-hidden="true">
            {[0, 1, 2, 3, 4].map((i) => (
              <span key={i} className={`${styles.navItem} ${i === 0 ? styles.navActive : ''}`}>
                <span className={styles.navIcon} />
                {s.sidebarMode !== 'collapsed' && <span className={styles.navText} style={{ width: `${55 + ((i * 17) % 35)}%` }} />}
              </span>
            ))}
          </div>
        )}
        <div className={styles.content}>
          <div className={styles.toolbar}>
            <span className={styles.heading}>{t('settings.preview.heading')}</span>
            <span className={styles.chips}>
              <span className={`${styles.chip} ${styles.chipOn}`}>{t('settings.preview.chipAll')}</span>
              <span className={styles.chip}>{t('settings.preview.chipMusic')}</span>
              <span className={styles.chip}>{t('settings.preview.chipGaming')}</span>
            </span>
            <span className={styles.button}>{t('settings.preview.button')}</span>
          </div>
          <div className={`${styles.grid} ${list ? styles.list : ''}`} style={gridStyle}>
            {items.map((it, i) => {
              const thumbHidden = s.thumbnailPreference === 'hidden'
              const thumbBlur = s.thumbnailPreference === 'blur'
              return (
                <div key={i} className={styles.card}>
                  <div
                    className={`${styles.thumb} ${thumbBlur ? styles.thumbBlur : ''}`}
                    style={{ '--h': it.hue } as CSSProperties}
                  >
                    {thumbHidden ? (
                      <EyeOff size={18} className={styles.thumbIcon} />
                    ) : (
                      <span className={styles.thumbArt} aria-hidden="true">
                        <Play size={16} fill="currentColor" />
                      </span>
                    )}
                    <span className={styles.duration}>{it.duration}</span>
                    {i === 1 && <span className={styles.progress} />}
                  </div>
                  <div className={styles.meta}>
                    {s.showChannelAvatarsInCards && <span className={styles.avatar} style={{ '--h': it.hue } as CSSProperties} />}
                    <div className={styles.metaText}>
                      <span className={styles.title}>{t(`settings.preview.sample${i + 1}`)}</span>
                      <span className={styles.channel}>{t('settings.preview.channel')}</span>
                      <span className={styles.stats}>
                        {!s.hideViewCounts && (
                          <>
                            {t('settings.preview.views', { count: formatCount(it.views, s.language) })}
                            {' · '}
                          </>
                        )}
                        {timeAgo(now - it.ageDays * DAY, s.language)}
                      </span>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
}
