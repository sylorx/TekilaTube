import { useEffect, useRef, type ReactNode } from 'react'
import { useT } from '../i18n'
import Spinner from './ui/Spinner'
import Button from './ui/Button'
import styles from './InfiniteScroll.module.css'

export interface InfiniteScrollProps {
  onLoadMore(): void
  hasMore: boolean
  loading: boolean
  /** px of pre-loading distance (default 800) */
  rootMargin?: number
  /** show a manual "load more" button as fallback (default true) */
  showButton?: boolean
}

/**
 * Sentinel that calls onLoadMore when it comes within `rootMargin` of the
 * #main-scroll viewport. Re-triggers after each load while still visible.
 */
export default function InfiniteScroll({ onLoadMore, hasMore, loading, rootMargin = 800, showButton = true }: InfiniteScrollProps): ReactNode {
  const t = useT()
  const ref = useRef<HTMLDivElement>(null)
  const visible = useRef(false)
  const cb = useRef(onLoadMore)
  cb.current = onLoadMore
  const state = useRef({ hasMore, loading })
  state.current = { hasMore, loading }

  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const root = document.getElementById('main-scroll')
    const io = new IntersectionObserver(
      (entries) => {
        const entry = entries[entries.length - 1]
        visible.current = !!entry?.isIntersecting
        if (visible.current && state.current.hasMore && !state.current.loading) cb.current()
      },
      { root, rootMargin: `${rootMargin}px 0px ${rootMargin}px 0px` }
    )
    io.observe(el)
    return () => io.disconnect()
  }, [rootMargin])

  // after a page finished loading, keep going if the sentinel is still in range
  useEffect(() => {
    if (!loading && hasMore && visible.current) {
      const id = requestAnimationFrame(() => {
        if (visible.current && state.current.hasMore && !state.current.loading) cb.current()
      })
      return () => cancelAnimationFrame(id)
    }
    return undefined
  }, [loading, hasMore])

  return (
    <div ref={ref} className={styles.sentinel} aria-live="polite">
      {loading ? (
        <Spinner size={26} />
      ) : hasMore && showButton ? (
        <Button variant="ghost" size="sm" onClick={onLoadMore} className={styles.more}>
          {t('common.loadMore')}
        </Button>
      ) : null}
    </div>
  )
}
