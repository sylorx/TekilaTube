import { useMemo } from 'react'
import { useT, type TFunction } from '../../i18n'

/**
 * Wraps a translate function with simple singular support: when `vars.count`
 * is 1 and a `<key>_one` entry exists, that entry is used (English needs
 * "1 video" vs "2 videos"; Turkish defines identical forms).
 */
export function withPlural(t: TFunction): TFunction {
  return (key, vars) => {
    if (vars && vars.count !== undefined && String(vars.count) === '1') {
      const oneKey = `${key}_one`
      const one = t(oneKey, vars)
      if (one !== oneKey) return one
    }
    return t(key, vars)
  }
}

/** useT() with singular forms — used by every library-area component. */
export function useLibraryT(): TFunction {
  const t = useT()
  return useMemo(() => withPlural(t), [t])
}
