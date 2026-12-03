import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, ListVideo } from 'lucide-react'
import type { Chapter } from '@shared/types'
import { useT } from '../../i18n'
import { formatDuration } from '../../lib/format'
import { normalizeImageUrl } from '../../lib/thumbnails'
import { seekTo } from '../../player/store'
import { cx, readFlag, useActiveChapter, writeFlag } from './watchUtils'
import styles from './ChaptersPanel.module.css'

export interface ChaptersPanelProps {
  videoId: string
  chapters: Chapter[]
  duration: number
}

const OPEN_KEY = 'tubes.watch.chaptersOpen'

export default function ChaptersPanel({ videoId, chapters, duration }: ChaptersPanelProps): ReactNode {
  const t = useT()
  const [open, setOpenState] = useState(() => readFlag(OPEN_KEY, true))
  const sorted = [...chapters].sort((a, b) => a.start - b.start)
  const active = useActiveChapter(videoId, sorted)
  const listRef = useRef<HTMLOListElement>(null)

  const setOpen = (v: boolean): void => {
    setOpenState(v)
    writeFlag(OPEN_KEY, v)
  }

  // Keep the active chapter visible inside the panel (without scrolling the page).
  useEffect(() => {
    if (!open || active < 0) return
    const list = listRef.current
    const el = list?.querySelector<HTMLElement>(`[data-index="${active}"]`)
    if (!list || !el) return
    const top = el.offsetTop - list.offsetTop
    if (top < list.scrollTop || top + el.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTo({ top: Math.max(0, top - list.clientHeight / 2 + el.offsetHeight / 2), behavior: 'smooth' })
    }
  }, [active, open])

  if (sorted.length === 0) return null
  const current = active >= 0 ? sorted[active] : undefined

  return (
    <section className={styles.panel} aria-label={t('watch.chapters.title')}>
      <button type="button" className={styles.header} onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className={styles.headerIcon}>
          <ListVideo size={16} aria-hidden />
        </span>
        <span className={styles.headerText}>
          <span className={styles.headerTitle}>
            {t('watch.chapters.title')} <span className={styles.count}>{sorted.length}</span>
          </span>
          {current && <span className={styles.current}>{current.title}</span>}
        </span>
        <ChevronDown size={18} className={cx(styles.chevron, open && styles.chevronOpen)} aria-hidden />
      </button>

      {open && (
        <ol ref={listRef} className={styles.list}>
          {sorted.map((c, i) => {
            const end = sorted[i + 1]?.start ?? duration
            const length = end > c.start ? end - c.start : 0
            const thumb = normalizeImageUrl(c.thumbnail)
            return (
              <li key={`${c.start}-${i}`} data-index={i}>
                <button
                  type="button"
                  className={cx(styles.item, i === active && styles.active)}
                  onClick={() => seekTo(c.start)}
                  aria-current={i === active ? 'true' : undefined}
                >
                  {thumb ? (
                    <img className={styles.thumb} src={thumb} alt="" loading="lazy" draggable={false} />
                  ) : (
                    <span className={cx(styles.thumb, styles.thumbPlaceholder)} aria-hidden>
                      {i + 1}
                    </span>
                  )}
                  <span className={styles.itemText}>
                    <span className={styles.itemTitle}>{c.title}</span>
                    <span className={styles.itemTime}>
                      <span className={styles.timeBadge}>{formatDuration(c.start)}</span>
                      {length > 0 && <span className={styles.length}>{formatDuration(length)}</span>}
                    </span>
                  </span>
                </button>
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}
