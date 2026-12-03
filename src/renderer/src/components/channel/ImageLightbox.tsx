import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ChevronLeft, ChevronRight, ExternalLink, Link as LinkIcon, X } from 'lucide-react'
import { useT } from '../../i18n'
import { api } from '../../lib/api'
import { normalizeImageUrl } from '../../lib/thumbnails'
import Spinner from '../ui/Spinner'
import { copyWithToast } from './channelUtils'
import styles from './ImageLightbox.module.css'

export interface ImageLightboxProps {
  images: string[]
  /** index of the open image, or null when closed */
  index: number | null
  onIndexChange(index: number | null): void
}

/** Upgrades googleusercontent image URLs to a large size (…=s640 → =s2048). */
export function largeImageUrl(url: string): string {
  const u = normalizeImageUrl(url) ?? url
  if (/googleusercontent\.com|ggpht\.com/i.test(u)) {
    return u.replace(/=(?:s|w)\d+[^/?#]*$/i, '=s2048')
  }
  return u
}

/** Full-screen image viewer with keyboard navigation (← → Esc), focus trap and focus restore. */
export default function ImageLightbox({ images, index, onIndexChange }: ImageLightboxProps): ReactNode {
  const t = useT()
  const open = index !== null && index >= 0 && index < images.length
  const dialogRef = useRef<HTMLDivElement>(null)
  const [loaded, setLoaded] = useState(false)
  const [failed, setFailed] = useState(false)
  const count = images.length
  const cbRef = useRef(onIndexChange)
  cbRef.current = onIndexChange

  const go = useCallback(
    (delta: number) => {
      if (index === null || count < 2) return
      cbRef.current((index + delta + count) % count)
    },
    [index, count]
  )

  useEffect(() => {
    setLoaded(false)
    setFailed(false)
  }, [index])

  // preload neighbours
  useEffect(() => {
    if (!open || index === null || count < 2) return
    for (const d of [1, -1]) {
      const img = new Image()
      img.referrerPolicy = 'no-referrer'
      img.src = largeImageUrl(images[(index + d + count) % count])
    }
  }, [open, index, images, count])

  useEffect(() => {
    if (!open) return
    const prev = document.activeElement as HTMLElement | null
    const raf = requestAnimationFrame(() => dialogRef.current?.focus({ preventScroll: true }))
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        cbRef.current(null)
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        e.stopPropagation()
        go(1)
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault()
        e.stopPropagation()
        go(-1)
      } else if (e.key === 'Tab' && dialogRef.current) {
        const items = Array.from(dialogRef.current.querySelectorAll<HTMLElement>('button:not([disabled])'))
        if (items.length === 0) return
        const first = items[0]
        const last = items[items.length - 1]
        const active = document.activeElement
        if (e.shiftKey && (active === first || active === dialogRef.current)) {
          e.preventDefault()
          last.focus()
        } else if (!e.shiftKey && active === last) {
          e.preventDefault()
          first.focus()
        }
      }
    }
    document.addEventListener('keydown', onKey, true)
    return () => {
      cancelAnimationFrame(raf)
      document.removeEventListener('keydown', onKey, true)
      if (prev && document.contains(prev)) prev.focus({ preventScroll: true })
    }
  }, [open, go])

  if (!open || index === null) return null
  const src = largeImageUrl(images[index])

  return createPortal(
    <div
      ref={dialogRef}
      className={styles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-label={t('channel.lightbox.label')}
      tabIndex={-1}
      onContextMenu={(e) => e.stopPropagation()}
      onClick={(e) => {
        if (e.target === e.currentTarget) onIndexChange(null)
      }}
    >
      <div className={styles.topBar}>
        {count > 1 && (
          <span className={styles.counter}>{t('channel.lightbox.counter', { current: index + 1, total: count })}</span>
        )}
        <div className={styles.topActions}>
          <button
            type="button"
            className={styles.action}
            onClick={() => void copyWithToast(src, t('channel.linkCopied'), t)}
            aria-label={t('channel.lightbox.copyLink')}
            title={t('channel.lightbox.copyLink')}
          >
            <LinkIcon size={18} />
          </button>
          <button
            type="button"
            className={styles.action}
            onClick={() => void api.app.openExternal(src)}
            aria-label={t('channel.lightbox.openExternal')}
            title={t('channel.lightbox.openExternal')}
          >
            <ExternalLink size={18} />
          </button>
          <button type="button" className={styles.action} onClick={() => onIndexChange(null)} aria-label={t('common.close')} title={t('common.close')}>
            <X size={20} />
          </button>
        </div>
      </div>

      {count > 1 && (
        <button type="button" className={`${styles.nav} ${styles.navPrev}`} onClick={() => go(-1)} aria-label={t('common.previous')}>
          <ChevronLeft size={28} />
        </button>
      )}

      <figure className={styles.stage} onClick={(e) => e.target === e.currentTarget && onIndexChange(null)}>
        {!loaded && !failed && <Spinner size={32} className={styles.spinner} />}
        {failed ? (
          <span className={styles.failed}>{t('states.errorGeneric')}</span>
        ) : (
          <img
            key={src}
            src={src}
            alt={t('channel.community.image', { n: index + 1 })}
            className={`${styles.image} ${loaded ? styles.imageLoaded : ''}`}
            referrerPolicy="no-referrer"
            draggable={false}
            onLoad={() => setLoaded(true)}
            onError={() => setFailed(true)}
          />
        )}
      </figure>

      {count > 1 && (
        <button type="button" className={`${styles.nav} ${styles.navNext}`} onClick={() => go(1)} aria-label={t('common.next')}>
          <ChevronRight size={28} />
        </button>
      )}

      {count > 1 && (
        <div className={styles.dots} aria-hidden="true">
          {images.map((_, i) => (
            <span key={i} className={i === index ? styles.dotOn : styles.dot} />
          ))}
        </div>
      )}
    </div>,
    document.body
  )
}
