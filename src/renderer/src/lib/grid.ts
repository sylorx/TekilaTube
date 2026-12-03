import type { CSSProperties } from 'react'
import { useSetting } from '../store/settings'

/**
 * Inline grid template honoring `gridColumns` (fixed column count) or the
 * auto-fill grid driven by `--card-min`. Spread onto any CSS grid container.
 */
export function useGridStyle(minOverride?: string): CSSProperties {
  const cols = useSetting('gridColumns')
  if (cols && cols > 0 && !minOverride) {
    return { gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }
  }
  const min = minOverride ?? 'var(--card-min, 280px)'
  return { gridTemplateColumns: `repeat(auto-fill, minmax(min(${min}, 100%), 1fr))` }
}
