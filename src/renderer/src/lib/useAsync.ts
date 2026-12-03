import { useCallback, useEffect, useRef, useState } from 'react'
import { cleanIpcError } from './api'

// ============================================================================
// Race-safe async hooks. Results of superseded requests (deps changed,
// reload() called, component unmounted) are ignored.
// ============================================================================

export interface AsyncState<T> {
  data?: T
  error?: string
  loading: boolean
  reload(): void
}

export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]): AsyncState<T> {
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true })
  const [nonce, setNonce] = useState(0)
  const fnRef = useRef(fn)
  fnRef.current = fn
  const reqRef = useRef(0)
  const keepDataRef = useRef(false)

  useEffect(() => {
    const id = ++reqRef.current
    const keep = keepDataRef.current
    keepDataRef.current = false
    setState((s) => ({ data: keep ? s.data : undefined, error: undefined, loading: true }))
    let promise: Promise<T>
    try {
      promise = fnRef.current()
    } catch (err) {
      promise = Promise.reject(err)
    }
    promise.then(
      (data) => {
        if (id === reqRef.current) setState({ data, loading: false })
      },
      (err: unknown) => {
        if (id === reqRef.current) setState((s) => ({ data: keep ? s.data : undefined, error: cleanIpcError(err), loading: false }))
      }
    )
    return () => {
      if (reqRef.current === id) reqRef.current++
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, nonce])

  const reload = useCallback(() => {
    keepDataRef.current = true
    setNonce((n) => n + 1)
  }, [])

  return { data: state.data, error: state.error, loading: state.loading, reload }
}

export interface PagedPage<T> {
  items: T[]
  continuation?: string
}

export interface PagedState<T> {
  items: T[]
  loading: boolean
  loadingMore: boolean
  error?: string
  hasMore: boolean
  loadMore(): void
  reload(): void
}

export function usePaged<T>(
  first: () => Promise<PagedPage<T>>,
  next: (token: string) => Promise<PagedPage<T>>,
  deps: unknown[]
): PagedState<T> {
  const [items, setItems] = useState<T[]>([])
  const [continuation, setContinuation] = useState<string | undefined>()
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | undefined>()
  const [nonce, setNonce] = useState(0)

  const firstRef = useRef(first)
  firstRef.current = first
  const nextRef = useRef(next)
  nextRef.current = next
  const genRef = useRef(0)
  const contRef = useRef<string | undefined>(undefined)
  const busyRef = useRef(false)

  useEffect(() => {
    const gen = ++genRef.current
    busyRef.current = false
    contRef.current = undefined
    setItems([])
    setContinuation(undefined)
    setError(undefined)
    setLoading(true)
    setLoadingMore(false)
    let promise: Promise<PagedPage<T>>
    try {
      promise = firstRef.current()
    } catch (err) {
      promise = Promise.reject(err)
    }
    promise.then(
      (page) => {
        if (gen !== genRef.current) return
        contRef.current = page.continuation
        setItems(page.items ?? [])
        setContinuation(page.continuation)
        setLoading(false)
      },
      (err: unknown) => {
        if (gen !== genRef.current) return
        setError(cleanIpcError(err))
        setLoading(false)
      }
    )
    return () => {
      if (genRef.current === gen) genRef.current++
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, nonce])

  const loadMore = useCallback(() => {
    const token = contRef.current
    if (!token || busyRef.current) return
    busyRef.current = true
    const gen = genRef.current
    setLoadingMore(true)
    setError(undefined)
    let promise: Promise<PagedPage<T>>
    try {
      promise = nextRef.current(token)
    } catch (err) {
      promise = Promise.reject(err)
    }
    promise.then(
      (page) => {
        if (gen !== genRef.current) return
        busyRef.current = false
        // guard against endless loops when the backend returns the same token again
        const nextToken = page.continuation && page.continuation !== token ? page.continuation : undefined
        contRef.current = nextToken
        setItems((prev) => [...prev, ...(page.items ?? [])])
        setContinuation(nextToken)
        setLoadingMore(false)
      },
      (err: unknown) => {
        if (gen !== genRef.current) return
        busyRef.current = false
        setError(cleanIpcError(err))
        setLoadingMore(false)
      }
    )
  }, [])

  const reload = useCallback(() => setNonce((n) => n + 1), [])

  return { items, loading, loadingMore, error, hasMore: !!continuation, loadMore, reload }
}
