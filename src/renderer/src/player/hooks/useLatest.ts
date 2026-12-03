import { useRef, type MutableRefObject } from 'react'

/** Ref that always holds the latest value (for stable callbacks / event listeners). */
export function useLatest<T>(value: T): MutableRefObject<T> {
  const ref = useRef(value)
  ref.current = value
  return ref
}
