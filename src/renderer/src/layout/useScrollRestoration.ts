import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import { useLocation, useNavigationType } from 'react-router-dom'

const MAX_ENTRIES = 200
const RESTORE_TIMEOUT_MS = 2500

/**
 * Per-history-entry scroll restoration for the main scroll container:
 * - remembers scrollTop for each location.key,
 * - on back/forward (POP) restores it, waiting for lazily loaded content to
 *   grow tall enough (up to RESTORE_TIMEOUT_MS),
 * - on new navigation (PUSH/REPLACE) scrolls to top, unless only the query
 *   string's filters changed on the same page with `state.keepScroll`.
 */
export function useScrollRestoration(ref: RefObject<HTMLElement | null>): void {
  const location = useLocation()
  const navType = useNavigationType()
  const positions = useRef(new Map<string, number>())
  const currentKey = useRef(location.key)

  // record scroll position of the current entry
  useEffect(() => {
    const el = ref.current
    if (!el) return
    let frame = 0
    const onScroll = (): void => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        const map = positions.current
        map.delete(currentKey.current)
        map.set(currentKey.current, el.scrollTop)
        if (map.size > MAX_ENTRIES) {
          const oldest = map.keys().next().value
          if (oldest !== undefined) map.delete(oldest)
        }
      })
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      el.removeEventListener('scroll', onScroll)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [ref])

  useLayoutEffect(() => {
    const el = ref.current
    currentKey.current = location.key
    if (!el) return

    const state = location.state as { keepScroll?: boolean } | null
    if (navType !== 'POP') {
      if (!state?.keepScroll) el.scrollTop = 0
      return
    }

    const target = positions.current.get(location.key) ?? 0
    if (target <= 0) {
      el.scrollTop = 0
      return
    }

    // content may still be loading: keep trying until it is tall enough
    let cancelled = false
    let raf = 0
    const started = performance.now()
    const userScrolled = { value: false }
    const onUser = (): void => {
      userScrolled.value = true
    }
    el.addEventListener('wheel', onUser, { passive: true })
    el.addEventListener('touchstart', onUser, { passive: true })
    el.addEventListener('keydown', onUser)

    const attempt = (): void => {
      if (cancelled || userScrolled.value) return
      const max = el.scrollHeight - el.clientHeight
      el.scrollTop = Math.min(target, Math.max(0, max))
      if (max >= target || performance.now() - started > RESTORE_TIMEOUT_MS) return
      raf = requestAnimationFrame(attempt)
    }
    attempt()

    return () => {
      cancelled = true
      if (raf) cancelAnimationFrame(raf)
      el.removeEventListener('wheel', onUser)
      el.removeEventListener('touchstart', onUser)
      el.removeEventListener('keydown', onUser)
    }
  }, [location.key, navType, ref, location.state])
}
