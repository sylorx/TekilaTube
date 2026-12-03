import { useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ChartNoAxesColumn, Clock, Film, RotateCcw, SkipForward, Users } from 'lucide-react'
import { useT } from '../i18n'
import { dayKey, readStats, resetStats } from '../lib/stats'
import { useLibrary } from '../store/library'
import { confirmDialog } from '../store/ui'
import PageHeader from '../components/PageHeader'
import Button from '../components/ui/Button'
import styles from './StatsPage.module.css'

function fmtDur(sec: number, t: ReturnType<typeof useT>): string {
  const m = Math.round(sec / 60)
  if (m < 60) return t('x.stats.min', { n: m })
  const h = Math.floor(m / 60)
  return t('x.stats.hm', { h, m: m % 60 })
}

function sumDays(days: Record<string, number>, n: number): number {
  let total = 0
  const d = new Date()
  for (let i = 0; i < n; i++) {
    total += days[dayKey(d)] ?? 0
    d.setDate(d.getDate() - 1)
  }
  return total
}

export default function StatsPage(): ReactNode {
  const t = useT()
  const [version, setVersion] = useState(0)
  const stats = useMemo(() => readStats(), [version])
  const history = useLibrary((s) => s.data.history)

  const total = Object.values(stats.days).reduce((a, b) => a + b, 0)
  const last14 = useMemo(() => {
    const out: Array<{ key: string; label: string; sec: number }> = []
    const d = new Date()
    d.setDate(d.getDate() - 13)
    for (let i = 0; i < 14; i++) {
      out.push({ key: dayKey(d), label: d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' }), sec: stats.days[dayKey(d)] ?? 0 })
      d.setDate(d.getDate() + 1)
    }
    return out
  }, [stats])
  const maxDay = Math.max(60, ...last14.map((d) => d.sec))
  const maxHour = Math.max(1, ...stats.hours)
  const topChannels = useMemo(
    () =>
      Object.entries(stats.channels)
        .sort((a, b) => b[1].seconds - a[1].seconds)
        .slice(0, 10),
    [stats]
  )
  const maxChannel = topChannels[0]?.[1].seconds ?? 1
  const monthAgo = Date.now() - 30 * 24 * 3600 * 1000
  const videos30 = history.filter((h) => h.watchedAt >= monthAgo).length

  const reset = async (): Promise<void> => {
    if (await confirmDialog({ title: t('x.stats.resetTitle'), message: t('x.stats.resetMsg'), confirmLabel: t('common.reset'), danger: true })) {
      resetStats()
      setVersion((v) => v + 1)
    }
  }

  const cards = [
    { icon: <Clock size={18} />, label: t('x.stats.today'), value: fmtDur(sumDays(stats.days, 1), t) },
    { icon: <Clock size={18} />, label: t('x.stats.week'), value: fmtDur(sumDays(stats.days, 7), t) },
    { icon: <Clock size={18} />, label: t('x.stats.month'), value: fmtDur(sumDays(stats.days, 30), t) },
    { icon: <Film size={18} />, label: t('x.stats.videos30'), value: String(videos30) },
    { icon: <SkipForward size={18} />, label: t('x.stats.sbSaved'), value: fmtDur(stats.sbSaved, t), hint: t('x.stats.sbSkips', { n: stats.sbSkips }) }
  ]

  return (
    <div className={styles.page}>
      <PageHeader
        icon={<ChartNoAxesColumn />}
        title={t('x.stats.title')}
        subtitle={t('x.stats.subtitle', { total: fmtDur(total, t), date: new Date(stats.since).toLocaleDateString() })}
        actions={
          <Button size="sm" variant="ghost" icon={<RotateCcw size={14} />} onClick={() => void reset()}>
            {t('common.reset')}
          </Button>
        }
      />

      <div className={styles.cards}>
        {cards.map((c) => (
          <div key={c.label} className={styles.card}>
            <span className={styles.cardIcon}>{c.icon}</span>
            <span className={styles.cardValue}>{c.value}</span>
            <span className={styles.cardLabel}>{c.label}</span>
            {c.hint && <span className={styles.cardHint}>{c.hint}</span>}
          </div>
        ))}
      </div>

      <div className={styles.panels}>
        <section className={styles.panel}>
          <h2>{t('x.stats.daily')}</h2>
          <div className={styles.bars}>
            {last14.map((d) => (
              <div key={d.key} className={styles.barCol} title={`${d.label}: ${fmtDur(d.sec, t)}`}>
                <div className={styles.barTrack}>
                  <div className={styles.bar} style={{ height: `${(d.sec / maxDay) * 100}%` }} />
                </div>
                <span className={styles.barLabel}>{d.label}</span>
              </div>
            ))}
          </div>
        </section>

        <section className={styles.panel}>
          <h2>{t('x.stats.hours')}</h2>
          <div className={styles.hours}>
            {stats.hours.map((v, h) => (
              <div key={h} className={styles.hourCol} title={`${String(h).padStart(2, '0')}:00 · ${fmtDur(v, t)}`}>
                <div className={styles.hourBar} style={{ height: `${Math.max(2, (v / maxHour) * 100)}%`, opacity: v ? 1 : 0.25 }} />
                {h % 6 === 0 && <span className={styles.hourLabel}>{String(h).padStart(2, '0')}</span>}
              </div>
            ))}
          </div>
        </section>

        <section className={`${styles.panel} ${styles.wide}`}>
          <h2>
            <Users size={16} /> {t('x.stats.channels')}
          </h2>
          {topChannels.length === 0 ? (
            <p className={styles.empty}>{t('x.stats.empty')}</p>
          ) : (
            <ol className={styles.channels}>
              {topChannels.map(([id, c]) => (
                <li key={id}>
                  <Link to={`/channel/${encodeURIComponent(id)}`} className={styles.chName}>
                    {c.name}
                  </Link>
                  <span className={styles.chTrack}>
                    <span className={styles.chBar} style={{ width: `${(c.seconds / maxChannel) * 100}%` }} />
                  </span>
                  <span className={styles.chTime}>{fmtDur(c.seconds, t)}</span>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
      <p className={styles.privacy}>{t('x.stats.privacy')}</p>
    </div>
  )
}
