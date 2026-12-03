import { useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChevronDown, ChevronUp, Music, Tag, Info } from 'lucide-react'
import type { VideoDetails } from '@shared/types'
import { useT } from '../../i18n'
import { seekTo } from '../../player/store'
import DescriptionText from '../DescriptionText'
import Chip from '../ui/Chip'
import { cx } from './watchUtils'
import styles from './DescriptionCard.module.css'

export interface DescriptionCardProps {
  details: VideoDetails
}

const MAX_KEYWORDS = 40
const MUSIC_RE = /(song|şarkı|artist|sanatçı|album|albüm|music|müzik|licens|lisans|writer|söz|composer|beste)/i

export default function DescriptionCard({ details }: DescriptionCardProps): ReactNode {
  const t = useT()
  const navigate = useNavigate()
  const [expanded, setExpanded] = useState(false)
  const [overflowing, setOverflowing] = useState(false)
  const bodyRef = useRef<HTMLDivElement>(null)

  const extra = details.extraInfo ?? []
  const music = extra.filter((e) => MUSIC_RE.test(e.title))
  const other = extra.filter((e) => !MUSIC_RE.test(e.title))
  const keywords = [...new Set(details.keywords.map((k) => k.trim()).filter(Boolean))].slice(0, MAX_KEYWORDS)
  const hasExtras = extra.length > 0 || keywords.length > 0 || !!details.category || !!details.publishDate

  useLayoutEffect(() => {
    setExpanded(false)
  }, [details.id])

  useLayoutEffect(() => {
    const el = bodyRef.current
    if (!el) return
    const check = (): void => {
      if (expanded) return
      setOverflowing(el.scrollHeight > el.clientHeight + 2)
    }
    check()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(check)
    ro.observe(el)
    return () => ro.disconnect()
  }, [expanded, details.description])

  const canToggle = overflowing || hasExtras || expanded

  // Clicking the collapsed card (not a link / button) expands it, like YouTube.
  const onCardClick = (e: MouseEvent<HTMLDivElement>): void => {
    if (expanded || !canToggle) return
    const target = e.target as HTMLElement
    if (target.closest('a, button, input, [role="button"]')) return
    if (window.getSelection()?.toString()) return
    setExpanded(true)
  }

  return (
    <section
      className={cx(styles.card, !expanded && canToggle && styles.collapsedCard)}
      aria-label={t('watch.description.label')}
    >
      <div
        className={styles.clickArea}
        onClick={onCardClick}
      >
        <div ref={bodyRef} className={cx(styles.body, !expanded && styles.clamped, !expanded && overflowing && styles.faded)}>
          <DescriptionText text={details.description} videoId={details.id} onTimestamp={seekTo} />
        </div>

        {expanded && hasExtras && (
          <div className={styles.extras}>
            {music.length > 0 && (
              <div className={styles.group}>
                <h3 className={styles.groupTitle}>
                  <Music size={15} aria-hidden />
                  {t('watch.description.music')}
                </h3>
                <dl className={styles.list}>
                  {music.map((e, i) => (
                    <div key={`${e.title}-${i}`} className={styles.listRow}>
                      <dt>{e.title}</dt>
                      <dd>{e.value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}

            {(other.length > 0 || details.category || details.publishDate) && (
              <div className={styles.group}>
                <h3 className={styles.groupTitle}>
                  <Info size={15} aria-hidden />
                  {t('watch.description.details')}
                </h3>
                <dl className={styles.list}>
                  {details.publishDate && (
                    <div className={styles.listRow}>
                      <dt>{t('watch.description.published')}</dt>
                      <dd>{details.publishDate}</dd>
                    </div>
                  )}
                  {details.category && (
                    <div className={styles.listRow}>
                      <dt>{t('watch.description.category')}</dt>
                      <dd>{details.category}</dd>
                    </div>
                  )}
                  {details.isFamilySafe !== undefined && (
                    <div className={styles.listRow}>
                      <dt>{t('watch.description.familySafe')}</dt>
                      <dd>{details.isFamilySafe ? t('common.yes') : t('common.no')}</dd>
                    </div>
                  )}
                  {other.map((e, i) => (
                    <div key={`${e.title}-${i}`} className={styles.listRow}>
                      <dt>{e.title}</dt>
                      <dd>{e.value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}

            {keywords.length > 0 && (
              <div className={styles.group}>
                <h3 className={styles.groupTitle}>
                  <Tag size={15} aria-hidden />
                  {t('watch.description.keywords')}
                </h3>
                <div className={styles.chips}>
                  {keywords.map((k) => (
                    <Chip key={k} size="sm" onClick={() => navigate(`/search?q=${encodeURIComponent(k)}`)} title={t('watch.description.searchKeyword', { keyword: k })}>
                      {k}
                    </Chip>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {canToggle && (
        <button type="button" className={styles.toggle} onClick={() => setExpanded((v) => !v)} aria-expanded={expanded}>
          {expanded ? <ChevronUp size={16} aria-hidden /> : <ChevronDown size={16} aria-hidden />}
          {expanded ? t('watch.description.less') : t('watch.description.more')}
        </button>
      )}
    </section>
  )
}
