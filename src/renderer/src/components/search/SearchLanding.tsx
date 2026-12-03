import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight, AtSign, Flame, Hash, History, Keyboard, Link2, Search, SlidersHorizontal, Sparkles, Trash2, X } from 'lucide-react'
import { useT } from '../../i18n'
import { useSetting } from '../../store/settings'
import { useLibrary } from '../../store/library'
import { confirmDialog, toast } from '../../store/ui'
import { cleanIpcError } from '../../lib/api'
import { isHandle, isStrongVideoId, isYoutubeUrl, resolveToRoute } from '../../layout/youtubeLinks'
import Button from '../ui/Button'
import Spinner from '../ui/Spinner'
import { searchRoute } from './searchParams'
import styles from './SearchLanding.module.css'

const MAX_HISTORY = 24

/** Shown on /search without a query: big search field, search history and tips. */
export default function SearchLanding(): ReactNode {
  const t = useT()
  const navigate = useNavigate()
  const history = useLibrary((s) => s.data.searchHistory)
  const addSearch = useLibrary((s) => s.addSearch)
  const removeSearch = useLibrary((s) => s.removeSearch)
  const clearSearchHistory = useLibrary((s) => s.clearSearchHistory)
  const saveHistory = useSetting('saveSearchHistory')
  const shortcuts = useSetting('shortcuts')
  const hideTrending = useSetting('hideTrending')
  const hidePopular = useSetting('hidePopular')
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    const id = requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }))
    return () => {
      mounted.current = false
      cancelAnimationFrame(id)
    }
  }, [])

  const runSearch = (q: string): void => {
    const query = q.trim()
    if (!query) return
    addSearch(query)
    navigate(searchRoute(query))
  }

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    const text = value.trim()
    if (!text || busy) return
    if (isYoutubeUrl(text) || isHandle(text) || isStrongVideoId(text)) {
      setBusy(true)
      try {
        const route = await resolveToRoute(text)
        if (!mounted.current) return
        if (route) navigate(route)
        else runSearch(text)
      } catch (err) {
        if (!mounted.current) return
        toast(t('discovery.landing.resolveFailed', { error: cleanIpcError(err) }), { type: 'error' })
        runSearch(text)
      } finally {
        if (mounted.current) setBusy(false)
      }
      return
    }
    runSearch(text)
  }

  const clearAll = async (): Promise<void> => {
    const ok = await confirmDialog({
      title: t('discovery.landing.clearConfirmTitle'),
      message: t('discovery.landing.clearConfirmMessage'),
      confirmLabel: t('common.clear'),
      danger: true
    })
    if (ok) {
      clearSearchHistory()
      toast(t('discovery.landing.cleared'), { type: 'success' })
    }
  }

  const shortcutKey = shortcuts?.focusSearch || '/'
  const tips: Array<{ icon: ReactNode; title: string; text: string }> = [
    { icon: <Link2 size={18} />, title: t('discovery.tips.linkTitle'), text: t('discovery.tips.linkText') },
    { icon: <AtSign size={18} />, title: t('discovery.tips.handleTitle'), text: t('discovery.tips.handleText') },
    { icon: <SlidersHorizontal size={18} />, title: t('discovery.tips.filtersTitle'), text: t('discovery.tips.filtersText') },
    { icon: <Hash size={18} />, title: t('discovery.tips.hashtagTitle'), text: t('discovery.tips.hashtagText') },
    { icon: <Keyboard size={18} />, title: t('discovery.tips.shortcutTitle'), text: t('discovery.tips.shortcutText', { key: shortcutKey === ' ' ? 'Space' : shortcutKey }) }
  ]

  const items = history.slice(0, MAX_HISTORY)

  return (
    <div className={styles.landing}>
      <section className={styles.hero}>
        <div className={styles.heroGlow} aria-hidden="true" />
        <div className={styles.heroIcon}>
          <Search size={26} />
        </div>
        <h1 className={styles.heroTitle}>{t('discovery.landing.title')}</h1>
        <p className={styles.heroText}>{t('discovery.landing.subtitle')}</p>
        <form className={styles.form} role="search" onSubmit={(e) => void submit(e)}>
          <Search size={18} className={styles.formIcon} aria-hidden="true" />
          <input
            ref={inputRef}
            className={styles.input}
            type="search"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={t('discovery.landing.placeholder')}
            aria-label={t('discovery.landing.placeholder')}
            spellCheck={false}
            autoComplete="off"
            enterKeyHint="search"
          />
          {value && !busy && (
            <button type="button" className={styles.clearInput} onClick={() => setValue('')} aria-label={t('common.clear')}>
              <X size={16} />
            </button>
          )}
          <Button type="submit" variant="primary" disabled={!value.trim() || busy} iconRight={busy ? <Spinner size={14} /> : <ArrowRight size={16} />}>
            {t('common.search')}
          </Button>
        </form>
        {(!hideTrending || !hidePopular) && (
          <div className={styles.quickLinks}>
            {!hideTrending && (
              <Link to="/trending" className={styles.quickLink}>
                <Flame size={14} />
                {t('discovery.landing.browseTrending')}
              </Link>
            )}
            {!hidePopular && (
              <Link to="/popular" className={styles.quickLink}>
                <Sparkles size={14} />
                {t('discovery.landing.browsePopular')}
              </Link>
            )}
          </div>
        )}
      </section>

      <section className={styles.section} aria-labelledby="search-history-title">
        <div className={styles.sectionHead}>
          <h2 id="search-history-title" className={styles.sectionTitle}>
            <History size={16} />
            {t('discovery.landing.history')}
          </h2>
          {saveHistory && items.length > 0 && (
            <Button size="sm" variant="ghost" icon={<Trash2 size={14} />} onClick={() => void clearAll()}>
              {t('common.clearAll')}
            </Button>
          )}
        </div>
        {!saveHistory ? (
          <div className={styles.notice}>
            <span>{t('discovery.landing.historyOff')}</span>
            <Link to="/settings/privacy" className={styles.noticeLink}>
              {t('discovery.landing.historySettings')}
            </Link>
          </div>
        ) : items.length === 0 ? (
          <div className={styles.notice}>{t('discovery.landing.historyEmpty')}</div>
        ) : (
          <ul className={styles.history}>
            {items.map((q) => (
              <li key={q} className={styles.historyItem}>
                <button type="button" className={styles.historyBtn} onClick={() => runSearch(q)} title={q}>
                  <History size={14} className={styles.historyIcon} aria-hidden="true" />
                  <span className={styles.historyText}>{q}</span>
                </button>
                <button
                  type="button"
                  className={styles.historyRemove}
                  onClick={() => removeSearch(q)}
                  aria-label={t('discovery.landing.removeHistory', { query: q })}
                  title={t('common.remove')}
                >
                  <X size={13} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={styles.section} aria-labelledby="search-tips-title">
        <div className={styles.sectionHead}>
          <h2 id="search-tips-title" className={styles.sectionTitle}>
            <Sparkles size={16} />
            {t('discovery.tips.title')}
          </h2>
        </div>
        <div className={styles.tips}>
          {tips.map((tip) => (
            <div key={tip.title} className={styles.tip}>
              <div className={styles.tipIcon}>{tip.icon}</div>
              <div className={styles.tipBody}>
                <h3 className={styles.tipTitle}>{tip.title}</h3>
                <p className={styles.tipText}>{tip.text}</p>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
