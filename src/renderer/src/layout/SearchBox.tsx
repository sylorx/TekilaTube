import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { AtSign, CornerDownLeft, Film, Link as LinkIcon, LoaderCircle, RotateCcwClock, Search, X } from 'lucide-react'
import { useLibrary } from '../store/library'
import { useSetting } from '../store/settings'
import { confirmDialog, toast } from '../store/ui'
import { api, cleanIpcError } from '../lib/api'
import { useT } from '../i18n'
import { SEARCH_INPUT_ID } from './ShortcutManager'
import { isHandle, isPossibleVideoId, isStrongVideoId, isYoutubeUrl, resolveToRoute } from './youtubeLinks'
import styles from './SearchBox.module.css'

type ItemKind = 'link' | 'videoId' | 'handle' | 'history' | 'suggestion'

interface Item {
  kind: ItemKind
  text: string
}

const MAX_HISTORY_EMPTY = 12
const MAX_HISTORY_MATCH = 4
const MAX_ITEMS = 12
const DEBOUNCE_MS = 170

function highlight(text: string, query: string): ReactNode {
  const q = query.trim()
  if (q && text.toLocaleLowerCase().startsWith(q.toLocaleLowerCase()) && text.length > q.length) {
    return (
      <>
        <span>{text.slice(0, q.length)}</span>
        <strong>{text.slice(q.length)}</strong>
      </>
    )
  }
  return text
}

export default function SearchBox() {
  const t = useT()
  const navigate = useNavigate()
  const location = useLocation()
  const listId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const rootRef = useRef<HTMLFormElement>(null)
  const searchHistory = useLibrary((s) => s.data.searchHistory)
  const addSearch = useLibrary((s) => s.addSearch)
  const removeSearch = useLibrary((s) => s.removeSearch)
  const clearSearchHistory = useLibrary((s) => s.clearSearchHistory)
  const saveSearchHistory = useSetting('saveSearchHistory')
  const focusShortcut = useSetting('shortcuts').focusSearch

  const [value, setValue] = useState('')
  const [open, setOpen] = useState(false)
  const [focused, setFocused] = useState(false)
  const [active, setActive] = useState(-1)
  const [suggestions, setSuggestions] = useState<{ query: string; items: string[] }>({ query: '', items: [] })
  const [sugLoading, setSugLoading] = useState(false)
  const [sugError, setSugError] = useState(false)
  const [resolving, setResolving] = useState(false)
  const reqId = useRef(0)

  // ---- keep the input in sync with /search?q=
  useEffect(() => {
    if (location.pathname === '/search') {
      const q = new URLSearchParams(location.search).get('q') ?? ''
      setValue(q)
    }
  }, [location.pathname, location.search])

  // ---- close dropdown on navigation
  useEffect(() => {
    setOpen(false)
    setActive(-1)
  }, [location.key])

  const trimmed = value.trim()
  const urlLike = isYoutubeUrl(trimmed)

  // ---- debounced suggestions
  useEffect(() => {
    if (!open || !trimmed || urlLike) {
      setSugLoading(false)
      return
    }
    if (suggestions.query === trimmed) return
    const id = ++reqId.current
    setSugLoading(true)
    const timer = setTimeout(() => {
      api.yt
        .suggestions(trimmed)
        .then((items) => {
          if (id !== reqId.current) return
          setSuggestions({ query: trimmed, items: Array.isArray(items) ? items : [] })
          setSugError(false)
        })
        .catch(() => {
          if (id !== reqId.current) return
          setSuggestions({ query: trimmed, items: [] })
          setSugError(true)
        })
        .finally(() => {
          if (id === reqId.current) setSugLoading(false)
        })
    }, DEBOUNCE_MS)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trimmed, open, urlLike])

  const items = useMemo<Item[]>(() => {
    if (!trimmed) return searchHistory.slice(0, MAX_HISTORY_EMPTY).map((text) => ({ kind: 'history' as const, text }))
    if (urlLike) return [{ kind: 'link', text: trimmed }]
    const out: Item[] = []
    if (isHandle(trimmed)) out.push({ kind: 'handle', text: trimmed })
    else if (isPossibleVideoId(trimmed)) out.push({ kind: 'videoId', text: trimmed })
    const lower = trimmed.toLocaleLowerCase()
    const hist = searchHistory.filter((h) => h.toLocaleLowerCase().includes(lower)).slice(0, MAX_HISTORY_MATCH)
    const seen = new Set(hist.map((h) => h.toLocaleLowerCase()))
    out.push(...hist.map((text) => ({ kind: 'history' as const, text })))
    // show the latest suggestions even while the next request is in flight (no flicker)
    for (const s of suggestions.items) {
      if (out.length >= MAX_ITEMS) break
      const key = s.toLocaleLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      out.push({ kind: 'suggestion', text: s })
    }
    return out
  }, [trimmed, urlLike, searchHistory, suggestions])

  useEffect(() => {
    setActive((a) => (a >= items.length ? -1 : a))
  }, [items.length])

  const close = useCallback(() => {
    setOpen(false)
    setActive(-1)
  }, [])

  const submitSearch = useCallback(
    (q: string) => {
      const query = q.trim()
      if (!query) return
      addSearch(query)
      const params = location.pathname === '/search' ? new URLSearchParams(location.search) : new URLSearchParams()
      params.set('q', query)
      setValue(query)
      close()
      inputRef.current?.blur()
      navigate(`/search?${params.toString()}`)
    },
    [addSearch, close, location.pathname, location.search, navigate]
  )

  const resolveAndGo = useCallback(
    async (text: string, fallbackToSearch: boolean) => {
      setResolving(true)
      try {
        const route = await resolveToRoute(text)
        if (route) {
          close()
          inputRef.current?.blur()
          navigate(route)
        } else if (fallbackToSearch) {
          submitSearch(text)
        } else {
          toast(t('topbar.unsupportedLink'), { type: 'warning' })
        }
      } catch (err) {
        if (fallbackToSearch) submitSearch(text)
        else toast(t('topbar.resolveFailed', { error: cleanIpcError(err) }), { type: 'error' })
      } finally {
        setResolving(false)
      }
    },
    [close, navigate, submitSearch, t]
  )

  const choose = (item: Item): void => {
    switch (item.kind) {
      case 'link':
        void resolveAndGo(item.text, false)
        break
      case 'videoId':
        void resolveAndGo(item.text, true)
        break
      case 'handle':
        void resolveAndGo(item.text, true)
        break
      default:
        submitSearch(item.text)
    }
  }

  const submit = (): void => {
    if (!trimmed || resolving) return
    if (urlLike) void resolveAndGo(trimmed, false)
    else if (isStrongVideoId(trimmed) || isHandle(trimmed)) void resolveAndGo(trimmed, true)
    else submitSearch(trimmed)
  }

  const onKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>): void => {
    const n = items.length
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault()
        if (!open) {
          setOpen(true)
          return
        }
        if (n) setActive((a) => (a + 1 >= n ? -1 : a + 1))
        break
      case 'ArrowUp':
        e.preventDefault()
        if (n) setActive((a) => (a - 1 < -1 ? n - 1 : a - 1))
        break
      case 'Enter':
        e.preventDefault()
        if (open && active >= 0 && items[active]) choose(items[active])
        else submit()
        break
      case 'Escape':
        e.preventDefault()
        e.stopPropagation()
        if (open && n) close()
        else inputRef.current?.blur()
        break
      case 'Delete':
        if (e.shiftKey && open && active >= 0 && items[active]?.kind === 'history') {
          e.preventDefault()
          removeSearch(items[active].text)
        }
        break
      case 'Tab':
        close()
        break
    }
  }

  const clearAllHistory = async (): Promise<void> => {
    const ok = await confirmDialog({
      title: t('topbar.clearSearchHistoryConfirm'),
      message: t('topbar.clearSearchHistoryMessage'),
      confirmLabel: t('topbar.clearConfirm'),
      danger: true
    })
    if (ok) clearSearchHistory()
    inputRef.current?.focus()
  }

  const showDropdown = open && (items.length > 0 || resolving || (sugError && !!trimmed && !urlLike))
  const showingHistoryOnly = !trimmed && items.length > 0
  const optionId = (i: number): string => `${listId}-opt-${i}`

  const itemIcon = (kind: ItemKind): ReactNode => {
    switch (kind) {
      case 'link':
        return <LinkIcon size={16} />
      case 'videoId':
        return <Film size={16} />
      case 'handle':
        return <AtSign size={16} />
      case 'history':
        return <RotateCcwClock size={16} />
      default:
        return <Search size={16} />
    }
  }

  const itemLabel = (item: Item): ReactNode => {
    switch (item.kind) {
      case 'link':
        return (
          <span className={styles.linkText}>
            <strong>{t('topbar.openLink')}</strong>
            <span className="truncate">{item.text}</span>
          </span>
        )
      case 'videoId':
        return <strong>{t('topbar.openVideoId', { id: item.text })}</strong>
      case 'handle':
        return <strong>{t('topbar.openHandle', { handle: item.text })}</strong>
      default:
        return highlight(item.text, trimmed)
    }
  }

  return (
    <form
      ref={rootRef}
      role="search"
      className={`${styles.root} ${focused ? styles.focused : ''} ${showDropdown ? styles.withDropdown : ''}`}
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
      onBlur={(e) => {
        if (!rootRef.current?.contains(e.relatedTarget as Node | null)) {
          setFocused(false)
          close()
        }
      }}
    >
      <div className={styles.field}>
        <span className={styles.leadingIcon} aria-hidden>
          {resolving ? <LoaderCircle size={18} className={styles.spin} /> : <Search size={18} />}
        </span>
        <input
          ref={inputRef}
          id={SEARCH_INPUT_ID}
          className={styles.input}
          type="text"
          inputMode="search"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          placeholder={t('topbar.searchPlaceholder')}
          aria-label={t('topbar.searchLabel')}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={showDropdown}
          aria-controls={listId}
          aria-activedescendant={showDropdown && active >= 0 ? optionId(active) : undefined}
          value={value}
          onChange={(e) => {
            setValue(e.target.value)
            setOpen(true)
            setActive(-1)
          }}
          onFocus={() => {
            setFocused(true)
            setOpen(true)
          }}
          onMouseDown={() => setOpen(true)}
          onKeyDown={onKeyDown}
          onPaste={(e) => {
            const pasted = e.clipboardData.getData('text').trim()
            // pasting a link into an empty box opens it right away
            if (!value.trim() && isYoutubeUrl(pasted)) {
              e.preventDefault()
              setValue(pasted)
              void resolveAndGo(pasted, false)
            }
          }}
        />
        {resolving && <span className="sr-only" role="status">{t('topbar.resolving')}</span>}
        {value ? (
          <button
            type="button"
            className={styles.clear}
            aria-label={t('topbar.clear')}
            title={t('topbar.clear')}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              setValue('')
              setActive(-1)
              setOpen(true)
              inputRef.current?.focus()
            }}
          >
            <X size={16} aria-hidden />
          </button>
        ) : (
          !focused &&
          focusShortcut &&
          focusShortcut.length <= 3 && (
            <kbd className={styles.kbd} aria-hidden>
              {focusShortcut}
            </kbd>
          )
        )}
        <button type="submit" className={styles.submit} aria-label={t('topbar.search')} title={t('topbar.search')} disabled={!trimmed || resolving}>
          <Search size={18} aria-hidden />
        </button>
      </div>

      {showDropdown && (
        <div className={styles.dropdown} onMouseDown={(e) => e.preventDefault()}>
          {showingHistoryOnly && (
            <div className={styles.dropHeader}>
              <span>{t('topbar.recentSearches')}</span>
              {saveSearchHistory && searchHistory.length > 0 && (
                <button type="button" className={styles.headerAction} onMouseDown={(e) => e.preventDefault()} onClick={() => void clearAllHistory()}>
                  {t('topbar.clearSearchHistory')}
                </button>
              )}
            </div>
          )}
          <ul id={listId} role="listbox" aria-label={showingHistoryOnly ? t('topbar.recentSearches') : t('topbar.suggestions')} className={styles.list}>
            {items.map((item, i) => (
              <li
                key={`${item.kind}:${item.text}`}
                id={optionId(i)}
                role="option"
                aria-selected={i === active}
                className={`${styles.option} ${i === active ? styles.optionActive : ''} ${item.kind === 'history' ? styles.optionHistory : ''} ${
                  item.kind === 'link' || item.kind === 'videoId' || item.kind === 'handle' ? styles.optionAction : ''
                }`}
                onMouseDown={(e) => e.preventDefault()}
                onMouseMove={() => active !== i && setActive(i)}
                onClick={() => choose(item)}
              >
                <span className={styles.optionIcon} aria-hidden>
                  {itemIcon(item.kind)}
                </span>
                <span className={`${styles.optionText} truncate`}>{itemLabel(item)}</span>
                {item.kind === 'history' ? (
                  <button
                    type="button"
                    tabIndex={-1}
                    className={styles.remove}
                    aria-label={t('topbar.removeFromHistory')}
                    title={t('topbar.removeFromHistory')}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={(e) => {
                      e.stopPropagation()
                      removeSearch(item.text)
                    }}
                  >
                    <X size={14} aria-hidden />
                  </button>
                ) : (
                  i === active && <CornerDownLeft size={14} className={styles.enterHint} aria-hidden />
                )}
              </li>
            ))}
          </ul>
          {sugError && trimmed && !urlLike && !sugLoading && suggestions.items.length === 0 && (
            <div className={styles.dropNote}>{t('topbar.suggestionsError')}</div>
          )}
          {items.length > 0 && <div className={styles.dropFooter}>{t('topbar.keyboardHint')}</div>}
        </div>
      )}
    </form>
  )
}
