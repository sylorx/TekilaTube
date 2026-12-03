import { useId, type ReactNode } from 'react'
import { ArrowDownUp, CalendarDays, Check, Clock3, RotateCcw, Shapes, Sparkles, X } from 'lucide-react'
import type { SearchFeature, SearchSort } from '@shared/types'
import { useT, type TFunction } from '../../i18n'
import Button from '../ui/Button'
import Chip from '../ui/Chip'
import {
  DATE_OPTIONS,
  DURATION_OPTIONS,
  FEATURE_OPTIONS,
  SORT_OPTIONS,
  TYPE_OPTIONS,
  activeFilterCount,
  defaultFilters,
  isGroupDisabled,
  normalizeFilters,
  type FilterGroup,
  type ResolvedFilters
} from './searchParams'
import styles from './SearchFiltersPanel.module.css'

type SingleGroup = Exclude<FilterGroup, 'features'>

const GROUP_ICONS: Record<FilterGroup, ReactNode> = {
  sort: <ArrowDownUp size={14} />,
  date: <CalendarDays size={14} />,
  type: <Shapes size={14} />,
  duration: <Clock3 size={14} />,
  features: <Sparkles size={14} />
}

const GROUP_OPTIONS: Record<SingleGroup, readonly string[]> = {
  sort: SORT_OPTIONS,
  date: DATE_OPTIONS,
  type: TYPE_OPTIONS,
  duration: DURATION_OPTIONS
}

export function filterLabel(t: TFunction, group: FilterGroup, value: string): string {
  return t(`discovery.${group}.${value}`)
}

export interface SearchFiltersPanelProps {
  id?: string
  open: boolean
  filters: ResolvedFilters
  defaultSort: SearchSort
  onChange(next: ResolvedFilters): void
}

/** Collapsible YouTube-style filter panel (sort, upload date, type, duration, features). */
export default function SearchFiltersPanel({ id, open, filters, defaultSort, onChange }: SearchFiltersPanelProps): ReactNode {
  const t = useT()
  const uid = useId()
  const count = activeFilterCount(filters, defaultSort)

  const set = (patch: Partial<ResolvedFilters>): void => onChange(normalizeFilters({ ...filters, ...patch }))

  const toggleFeature = (f: SearchFeature): void => {
    const has = filters.features.includes(f)
    set({ features: has ? filters.features.filter((x) => x !== f) : [...filters.features, f] })
  }

  const renderSingle = (group: SingleGroup): ReactNode => {
    const disabled = isGroupDisabled(group, filters.type)
    const headingId = `${uid}-${group}`
    const value = filters[group]
    return (
      <div key={group} className={`${styles.group} ${disabled ? styles.groupDisabled : ''}`} role="group" aria-labelledby={headingId}>
        <h3 id={headingId} className={styles.groupTitle}>
          <span className={styles.groupIcon}>{GROUP_ICONS[group]}</span>
          {t(`discovery.filters.${group}`)}
        </h3>
        <div className={styles.options}>
          {GROUP_OPTIONS[group].map((opt) => {
            const selected = value === opt
            return (
              <button
                key={opt}
                type="button"
                className={`${styles.option} ${selected ? styles.selected : ''}`}
                aria-pressed={selected}
                disabled={disabled}
                onClick={() => {
                  if (!selected) set({ [group]: opt } as Partial<ResolvedFilters>)
                }}
              >
                <span className={`${styles.mark} ${styles.radio}`} aria-hidden="true" />
                <span className={styles.optionLabel}>{filterLabel(t, group, opt)}</span>
              </button>
            )
          })}
        </div>
        {disabled && <p className={styles.disabledNote}>{t('discovery.filters.notForType', { type: filterLabel(t, 'type', filters.type) })}</p>}
      </div>
    )
  }

  const featuresDisabled = isGroupDisabled('features', filters.type)
  const featuresHeading = `${uid}-features`

  return (
    <div className={`${styles.collapse} ${open ? styles.open : ''}`} inert={!open} aria-hidden={!open}>
      <div className={styles.collapseInner}>
        <section id={id} className={styles.panel} aria-label={t('discovery.filters.title')}>
          <div className={styles.groups}>
            {renderSingle('sort')}
            {renderSingle('date')}
            {renderSingle('type')}
            {renderSingle('duration')}
            <div
              className={`${styles.group} ${styles.groupWide} ${featuresDisabled ? styles.groupDisabled : ''}`}
              role="group"
              aria-labelledby={featuresHeading}
            >
              <h3 id={featuresHeading} className={styles.groupTitle}>
                <span className={styles.groupIcon}>{GROUP_ICONS.features}</span>
                {t('discovery.filters.features')}
                {filters.features.length > 0 && <span className={styles.groupCount}>{filters.features.length}</span>}
              </h3>
              <div className={`${styles.options} ${styles.optionsGrid}`}>
                {FEATURE_OPTIONS.map((f) => {
                  const selected = filters.features.includes(f)
                  return (
                    <button
                      key={f}
                      type="button"
                      className={`${styles.option} ${selected ? styles.selected : ''}`}
                      aria-pressed={selected}
                      disabled={featuresDisabled}
                      onClick={() => toggleFeature(f)}
                    >
                      <span className={`${styles.mark} ${styles.check}`} aria-hidden="true">
                        <Check size={11} strokeWidth={3} />
                      </span>
                      <span className={styles.optionLabel}>{filterLabel(t, 'features', f)}</span>
                    </button>
                  )
                })}
              </div>
              {featuresDisabled && (
                <p className={styles.disabledNote}>{t('discovery.filters.notForType', { type: filterLabel(t, 'type', filters.type) })}</p>
              )}
            </div>
          </div>
          <footer className={styles.footer}>
            <span className={styles.footerHint}>{t('discovery.filters.hint')}</span>
            <Button size="sm" variant="ghost" icon={<RotateCcw size={14} />} disabled={count === 0} onClick={() => onChange(defaultFilters(defaultSort))}>
              {t('discovery.filters.reset')}
            </Button>
          </footer>
        </section>
      </div>
    </div>
  )
}

export interface ActiveFilterChipsProps {
  filters: ResolvedFilters
  defaultSort: SearchSort
  onChange(next: ResolvedFilters): void
}

/** Removable chips for every non-default filter, plus "clear all". */
export function ActiveFilterChips({ filters, defaultSort, onChange }: ActiveFilterChipsProps): ReactNode {
  const t = useT()
  const chips: Array<{ key: string; label: string; remove(): ResolvedFilters }> = []
  if (filters.type !== 'all')
    chips.push({
      key: 'type',
      label: t('discovery.chip.type', { value: filterLabel(t, 'type', filters.type) }),
      remove: () => ({ ...filters, type: 'all' })
    })
  if (filters.sort !== defaultSort)
    chips.push({
      key: 'sort',
      label: t('discovery.chip.sort', { value: filterLabel(t, 'sort', filters.sort) }),
      remove: () => ({ ...filters, sort: defaultSort })
    })
  if (filters.date !== 'any')
    chips.push({ key: 'date', label: filterLabel(t, 'date', filters.date), remove: () => ({ ...filters, date: 'any' }) })
  if (filters.duration !== 'any')
    chips.push({
      key: 'duration',
      label: filterLabel(t, 'duration', filters.duration),
      remove: () => ({ ...filters, duration: 'any' })
    })
  for (const f of filters.features)
    chips.push({ key: `f-${f}`, label: filterLabel(t, 'features', f), remove: () => ({ ...filters, features: filters.features.filter((x) => x !== f) }) })

  if (chips.length === 0) return null
  return (
    <div className={styles.activeRow} aria-label={t('discovery.filters.active')}>
      {chips.map((c) => (
        <Chip key={c.key} size="sm" active onRemove={() => onChange(normalizeFilters(c.remove()))}>
          {c.label}
        </Chip>
      ))}
      {chips.length > 1 && (
        <button type="button" className={styles.clearAll} onClick={() => onChange(defaultFilters(defaultSort))}>
          <X size={13} />
          {t('discovery.filters.clearAll')}
        </button>
      )}
    </div>
  )
}
