import { createContext, useContext } from 'react'
import { normalizeForMatch } from '../../lib/filters'

// ============================================================================
// Settings search. The page provides the normalized query tokens; every
// SettingRow checks its own label/description/keywords plus the titles of the
// section and group it lives in ("scope"), and hides itself when it doesn't
// match. Empty groups and sections are hidden with CSS :has().
// ============================================================================

export interface SettingsSearchState {
  /** normalized, whitespace separated query tokens; empty = no search */
  tokens: string[]
  /** normalized titles of the enclosing section/group */
  scope: string
}

export const SettingsSearchContext = createContext<SettingsSearchState>({ tokens: [], scope: '' })

/** Global class put on the settings content while searching (used by :has() rules). */
export const SEARCHING_CLASS = 'tubes-settings-searching'

export function tokenize(query: string): string[] {
  return normalizeForMatch(query)
    .split(/\s+/)
    .map((s) => s.trim())
    .filter(Boolean)
}

export function matchesTokens(tokens: string[], haystack: string): boolean {
  if (tokens.length === 0) return true
  const h = normalizeForMatch(haystack)
  return tokens.every((tk) => h.includes(tk))
}

export function useSettingsSearch(): SettingsSearchState {
  return useContext(SettingsSearchContext)
}

/** true when the row with the given texts should be visible for the current query */
export function useRowVisible(...texts: Array<string | undefined>): boolean {
  const { tokens, scope } = useContext(SettingsSearchContext)
  if (tokens.length === 0) return true
  return matchesTokens(tokens, `${scope} ${texts.filter(Boolean).join(' ')}`)
}
