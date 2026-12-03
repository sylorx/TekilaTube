import type { ReactNode } from 'react'
import { RotateCcw } from 'lucide-react'
import type { Settings } from '@shared/settings'
import { useT } from '../../i18n'
import { useSettings } from '../../store/settings'
import IconButton from '../ui/IconButton'
import { useRowVisible } from './context'
import { isModified, resetKeys } from './live'
import styles from './SettingRow.module.css'

export interface SettingRowProps {
  label: string
  description?: ReactNode
  /** plain text used for search when `description` is not a string */
  searchText?: string
  /** extra (hidden) search words */
  keywords?: string
  /** settings keys controlled by this row: shows a "modified" dot + a reset button */
  keys?: Array<keyof Settings>
  /** inline: label left / control right. stacked: control below the text. block: full-width content under a heading. bare: content only */
  layout?: 'inline' | 'stacked' | 'block' | 'bare'
  icon?: ReactNode
  badge?: ReactNode
  disabled?: boolean
  /** content rendered under the row (warnings, previews…) */
  footer?: ReactNode
  /** clicking empty parts of the row calls this (used by toggle rows) */
  onRowClick?(): void
  id?: string
  className?: string
  children?: ReactNode
}

export default function SettingRow({
  label,
  description,
  searchText,
  keywords,
  keys,
  layout = 'inline',
  icon,
  badge,
  disabled,
  footer,
  onRowClick,
  id,
  className,
  children
}: SettingRowProps): ReactNode {
  const t = useT()
  const settings = useSettings()
  const visible = useRowVisible(label, typeof description === 'string' ? description : undefined, searchText, keywords)
  if (!visible) return null

  const modified = !!keys && keys.some((k) => isModified(settings, k))

  const resetButton =
    modified && keys ? (
      <IconButton
        size="xs"
        className={styles.reset}
        icon={<RotateCcw size={14} />}
        label={t('settings.resetSetting')}
        onClick={() => void resetKeys(keys)}
        disabled={disabled}
      />
    ) : null

  if (layout === 'bare') {
    return (
      <div data-setting-row="" id={id} className={`${styles.bare} ${className ?? ''}`}>
        {children}
      </div>
    )
  }

  const text = (
    <div className={styles.text}>
      <div className={styles.labelLine}>
        {icon && <span className={styles.icon}>{icon}</span>}
        <span className={styles.label}>{label}</span>
        {modified && <span className={styles.dot} title={t('settings.modified')} aria-label={t('settings.modified')} role="img" />}
        {badge && <span className={styles.badge}>{badge}</span>}
      </div>
      {description && <div className={styles.description}>{description}</div>}
    </div>
  )

  return (
    <div
      data-setting-row=""
      id={id}
      className={[styles.row, styles[layout], disabled ? styles.disabled : '', onRowClick && !disabled ? styles.clickable : '', className ?? '']
        .filter(Boolean)
        .join(' ')}
      onClick={(e) => {
        if (!onRowClick || disabled) return
        if ((e.target as HTMLElement).closest('button, a, input, select, textarea, label, [role="listbox"], [data-no-row-click]')) return
        onRowClick()
      }}
    >
      {layout === 'inline' ? (
        <div className={styles.main}>
          {text}
          <div className={styles.control}>
            {resetButton}
            {children}
          </div>
        </div>
      ) : (
        <>
          <div className={styles.main}>
            {text}
            {resetButton && <div className={styles.control}>{resetButton}</div>}
          </div>
          <div className={styles.content}>{children}</div>
        </>
      )}
      {footer && <div className={styles.footer}>{footer}</div>}
    </div>
  )
}
