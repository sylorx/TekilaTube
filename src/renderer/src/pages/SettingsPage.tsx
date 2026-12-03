import { useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { SettingsGate } from '../components/parental/ParentalLock'
import { useNavigate, useParams } from 'react-router-dom'
import { Download, RotateCcw, Search, SearchX, Settings as SettingsIcon, Upload } from 'lucide-react'
import type { Settings } from '@shared/settings'
import { useT } from '../i18n'
import { api, cleanIpcError } from '../lib/api'
import { useSettings, useSettingsStore } from '../store/settings'
import { confirmDialog, toast } from '../store/ui'
import PageHeader from '../components/PageHeader'
import EmptyState from '../components/states/EmptyState'
import Button from '../components/ui/Button'
import TextInput from '../components/ui/TextInput'
import { SEARCHING_CLASS, SettingsSearchContext, tokenize } from '../components/settings/context'
import { flushLive, isModified, sanitizeImportedSettings, setSetting } from '../components/settings/live'
import { SECTIONS, SETTING_SECTION, isSectionId, type SectionId } from '../components/settings/registry'
import { SECTION_COMPONENTS } from '../components/settings/sections'
import { LAUNCH_TITLEBAR } from '../components/settings/sections/options'
import styles from './SettingsPage.module.css'

const SEARCH_ID = 'tubes-settings-search'
const EXPORT_FORMAT = 'tubes-settings'

function today(): string {
  const d = new Date()
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

export default function SettingsPage(): ReactNode {
  return (
    <SettingsGate>
      <SettingsPageInner />
    </SettingsGate>
  )
}

function SettingsPageInner(): ReactNode {
  const t = useT()
  const navigate = useNavigate()
  const { section: sectionParam } = useParams()
  const active: SectionId = isSectionId(sectionParam) ? sectionParam : 'general'
  const settings = useSettings()

  const [query, setQuery] = useState('')
  const deferredQuery = useDeferredValue(query)
  const tokens = useMemo(() => tokenize(deferredQuery), [deferredQuery])
  const searching = tokens.length > 0
  const searchValue = useMemo(() => ({ tokens, scope: '' }), [tokens])

  const contentRef = useRef<HTMLDivElement>(null)
  const [matchCounts, setMatchCounts] = useState<Partial<Record<SectionId, number>>>({})
  const [busy, setBusy] = useState<'import' | 'export' | 'reset' | null>(null)

  // unknown section → canonical url
  useEffect(() => {
    if (sectionParam !== undefined && !isSectionId(sectionParam)) navigate('/settings/general', { replace: true })
  }, [sectionParam, navigate])

  // persist pending live edits when leaving the page
  useEffect(() => () => flushLive(), [])

  // Ctrl+F focuses the settings search
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.key === 'f' || e.key === 'F')) {
        e.preventDefault()
        const el = document.getElementById(SEARCH_ID) as HTMLInputElement | null
        el?.focus()
        el?.select()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // count visible rows per section while searching (rows render null when they don't match)
  const recount = useCallback(() => {
    const root = contentRef.current
    if (!root) return
    const next: Partial<Record<SectionId, number>> = {}
    root.querySelectorAll<HTMLElement>('[data-section]').forEach((el) => {
      const id = el.dataset.section
      if (isSectionId(id)) next[id] = el.querySelectorAll('[data-setting-row]').length
    })
    setMatchCounts((prev) => {
      const same = SECTIONS.every((s) => prev[s.id] === next[s.id])
      return same ? prev : next
    })
  }, [])

  useLayoutEffect(() => {
    if (!searching) return
    recount()
    const root = contentRef.current
    if (!root) return
    let frame = 0
    const obs = new MutationObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(recount)
    })
    obs.observe(root, { childList: true, subtree: true })
    return () => {
      obs.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [searching, tokens, recount])

  const totalMatches = searching ? SECTIONS.reduce((n, s) => n + (matchCounts[s.id] ?? 0), 0) : 0

  const modifiedBySection = useMemo(() => {
    const out: Partial<Record<SectionId, number>> = {}
    for (const key of Object.keys(SETTING_SECTION) as Array<keyof Settings>) {
      if (!isModified(settings, key)) continue
      const sec = SETTING_SECTION[key]
      out[sec] = (out[sec] ?? 0) + 1
    }
    return out
  }, [settings])
  const totalModified = Object.values(modifiedBySection).reduce((a, b) => a + (b ?? 0), 0)

  const goTo = (id: SectionId): void => {
    if (searching) {
      document.getElementById(`settings-section-${id}`)?.scrollIntoView({ behavior: settings.animations ? 'smooth' : 'auto', block: 'start' })
      return
    }
    if (id !== active) navigate(`/settings/${id}`)
  }

  // ---- import / export / reset ------------------------------------------------

  const exportSettings = async (): Promise<void> => {
    setBusy('export')
    try {
      flushLive()
      const payload = { format: EXPORT_FORMAT, version: 1, exportedAt: new Date().toISOString(), settings: useSettingsStore.getState().settings }
      const ok = await api.store.exportFile(`tubes-ayarlar-${today()}.json`, JSON.stringify(payload, null, 2))
      if (ok) toast(t('settings.io.exported'), { type: 'success' })
    } catch (err) {
      toast(`${t('settings.io.exportFailed')}: ${cleanIpcError(err)}`, { type: 'error' })
    } finally {
      setBusy(null)
    }
  }

  const importSettings = async (): Promise<void> => {
    setBusy('import')
    try {
      const file = await api.store.importFile([{ name: 'JSON', extensions: ['json'] }])
      if (!file) return
      let parsed: unknown
      try {
        parsed = JSON.parse(file.content)
      } catch {
        toast(t('settings.io.invalidJson'), { type: 'error' })
        return
      }
      const wrapper = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null
      const raw = wrapper && wrapper.settings && typeof wrapper.settings === 'object' ? wrapper.settings : parsed
      const { patch, ignored } = sanitizeImportedSettings(raw)
      const count = Object.keys(patch).length
      if (count === 0) {
        toast(t('settings.io.nothing'), { type: 'error' })
        return
      }
      const ok = await confirmDialog({
        title: t('settings.io.confirmTitle'),
        message: t('settings.io.confirmMessage', { count, file: file.name }),
        confirmLabel: t('common.import')
      })
      if (!ok) return
      await setSetting(patch)
      toast(ignored > 0 ? t('settings.io.importedIgnored', { count, ignored }) : t('settings.io.imported', { count }), { type: 'success' })
      if (patch.titleBarStyle && patch.titleBarStyle !== LAUNCH_TITLEBAR) {
        toast(t('settings.titleBar.restart'), {
          type: 'info',
          action: { label: t('settings.relaunchNow'), onClick: () => void api.app.relaunch() }
        })
      }
    } catch (err) {
      toast(`${t('settings.io.importFailed')}: ${cleanIpcError(err)}`, { type: 'error' })
    } finally {
      setBusy(null)
    }
  }

  const resetAll = async (): Promise<void> => {
    const ok = await confirmDialog({
      title: t('settings.resetAllTitle'),
      message: t('settings.resetAllMessage'),
      confirmLabel: t('settings.resetAllConfirm'),
      danger: true
    })
    if (!ok) return
    setBusy('reset')
    try {
      flushLive()
      await useSettingsStore.getState().reset()
      toast(t('settings.resetAllDone'), { type: 'success' })
    } catch (err) {
      toast(cleanIpcError(err), { type: 'error' })
    } finally {
      setBusy(null)
    }
  }

  const ActiveSection = SECTION_COMPONENTS[active]
  const activeDef = SECTIONS.find((s) => s.id === active) ?? SECTIONS[0]

  return (
    <div className={styles.page}>
      <PageHeader
        icon={<SettingsIcon size={22} />}
        title={t('settings.title')}
        subtitle={totalModified > 0 ? t('settings.subtitleModified', { count: totalModified }) : t('settings.subtitle')}
        actions={
          <div className={styles.headerActions}>
            <Button variant="secondary" size="sm" icon={<Download size={15} />} loading={busy === 'export'} disabled={busy !== null} onClick={() => void exportSettings()}>
              {t('settings.io.export')}
            </Button>
            <Button variant="secondary" size="sm" icon={<Upload size={15} />} loading={busy === 'import'} disabled={busy !== null} onClick={() => void importSettings()}>
              {t('settings.io.import')}
            </Button>
            <Button variant="ghost" size="sm" icon={<RotateCcw size={15} />} disabled={busy !== null || totalModified === 0} loading={busy === 'reset'} onClick={() => void resetAll()}>
              {t('settings.resetAll')}
            </Button>
          </div>
        }
      />

      <div className={styles.layout}>
        <aside className={styles.nav} aria-label={t('settings.navLabel')}>
          <div className={styles.navInner}>
            <TextInput
              id={SEARCH_ID}
              icon={<Search size={15} />}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onClear={() => setQuery('')}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && query) {
                  e.stopPropagation()
                  setQuery('')
                }
              }}
              placeholder={t('settings.searchPlaceholder')}
              aria-label={t('settings.searchPlaceholder')}
              suffix={!query ? <kbd className={styles.kbd}>Ctrl F</kbd> : undefined}
              wrapperClassName={styles.search}
              size="sm"
            />
            <nav className={styles.navList}>
              {SECTIONS.map((sec) => {
                const Icon = sec.icon
                const count = searching ? (matchCounts[sec.id] ?? 0) : 0
                const isActive = !searching && sec.id === active
                const dim = searching && count === 0
                const modified = modifiedBySection[sec.id] ?? 0
                return (
                  <button
                    key={sec.id}
                    type="button"
                    className={[styles.navItem, isActive ? styles.navActive : '', dim ? styles.navDim : ''].filter(Boolean).join(' ')}
                    aria-current={isActive ? 'page' : undefined}
                    disabled={dim}
                    onClick={() => goTo(sec.id)}
                  >
                    <Icon size={17} className={styles.navIcon} />
                    <span className={styles.navLabel}>{t(`settings.section.${sec.id}`)}</span>
                    {searching ? (
                      count > 0 && <span className={styles.navCount}>{count}</span>
                    ) : modified > 0 ? (
                      <span className={styles.navModified} title={t('settings.navModified', { count: modified })} aria-label={t('settings.navModified', { count: modified })} />
                    ) : null}
                  </button>
                )
              })}
            </nav>
          </div>
        </aside>

        <div ref={contentRef} className={`${styles.content} ${searching ? SEARCHING_CLASS : ''}`}>
          <SettingsSearchContext.Provider value={searchValue}>
            {searching ? (
              <>
                <div className={styles.searchSummary} role="status" aria-live="polite">
                  {totalMatches > 0 ? t('settings.searchResults', { count: totalMatches, query: deferredQuery.trim() }) : null}
                </div>
                {totalMatches === 0 && (
                  <EmptyState
                    icon={<SearchX size={28} />}
                    title={t('settings.noMatchTitle')}
                    description={t('settings.noMatchDescription', { query: deferredQuery.trim() })}
                    action={
                      <Button variant="secondary" size="sm" onClick={() => setQuery('')}>
                        {t('settings.clearSearch')}
                      </Button>
                    }
                  />
                )}
                {SECTIONS.map((sec) => {
                  const Comp = SECTION_COMPONENTS[sec.id]
                  return <Comp key={sec.id} />
                })}
              </>
            ) : (
              <div key={active} className={styles.sectionEnter} data-active-section={activeDef.id}>
                <ActiveSection />
              </div>
            )}
          </SettingsSearchContext.Provider>
        </div>
      </div>
    </div>
  )
}

