import type { CSSProperties, ReactNode, Ref } from 'react'
import { Check } from 'lucide-react'
import type { Palette } from '../../styles/themes'
import styles from './ThemeTile.module.css'

export interface ThemeTileProps {
  label: string
  /** one palette, or two for a split (system light/dark) preview */
  palette: Palette | [Palette, Palette]
  accent: string
  selected: boolean
  onSelect(): void
  icon?: ReactNode
  description?: string
  tabIndex?: number
  ref?: Ref<HTMLButtonElement>
}

function Mock({ p, accent, className }: { p: Palette; accent: string; className?: string }): ReactNode {
  const vars = {
    '--m-bg': p.bg,
    '--m-surface': p.surface,
    '--m-surface2': p.surface2,
    '--m-text': p.text,
    '--m-muted': p.textMuted,
    '--m-faint': p.textFaint,
    '--m-border': p.border,
    '--m-accent': accent
  } as CSSProperties
  return (
    <span className={`${styles.mock} ${className ?? ''}`} style={vars} aria-hidden="true">
      <span className={styles.side}>
        <span className={`${styles.pill} ${styles.pillAccent}`} />
        <span className={styles.pill} />
        <span className={styles.pill} />
        <span className={styles.pill} />
      </span>
      <span className={styles.main}>
        <span className={styles.top}>
          <span className={styles.search} />
          <span className={styles.btn} />
        </span>
        <span className={styles.cards}>
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className={styles.card}>
              <span className={styles.thumb} />
              <span className={styles.line} />
              <span className={`${styles.line} ${styles.lineShort}`} />
            </span>
          ))}
        </span>
      </span>
    </span>
  )
}

/** Theme preset tile with a miniature app mockup painted in the theme's palette. */
export default function ThemeTile({ label, palette, accent, selected, onSelect, icon, description, tabIndex, ref }: ThemeTileProps): ReactNode {
  return (
    <button
      ref={ref}
      type="button"
      role="radio"
      aria-checked={selected}
      tabIndex={tabIndex}
      className={`${styles.tile} ${selected ? styles.selected : ''}`}
      onClick={onSelect}
      title={description}
    >
      <span className={styles.preview}>
        {Array.isArray(palette) ? (
          <>
            <Mock p={palette[0]} accent={accent} />
            <Mock p={palette[1]} accent={accent} className={styles.split} />
          </>
        ) : (
          <Mock p={palette} accent={accent} />
        )}
        <span className={styles.check} aria-hidden="true">
          <Check size={12} strokeWidth={3} />
        </span>
      </span>
      <span className={styles.caption}>
        {icon && <span className={styles.icon}>{icon}</span>}
        <span className={styles.label}>{label}</span>
      </span>
    </button>
  )
}
