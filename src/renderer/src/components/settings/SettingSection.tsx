import { useContext, useMemo, type ReactNode } from 'react'
import { RotateCcw } from 'lucide-react'
import type { Settings } from '@shared/settings'
import { useT } from '../../i18n'
import { useSettings } from '../../store/settings'
import { confirmDialog, toast } from '../../store/ui'
import Button from '../ui/Button'
import { SettingsSearchContext } from './context'
import { isModified, resetKeys } from './live'
import styles from './SettingSection.module.css'

// ---------------------------------------------------------------------------
// SettingSection: a titled card grouping related rows.
// ---------------------------------------------------------------------------

export interface SettingSectionProps {
  title?: string
  description?: ReactNode
  icon?: ReactNode
  actions?: ReactNode
  /** extra search words that make every row in the group match */
  keywords?: string
  className?: string
  children: ReactNode
}

export default function SettingSection({ title, description, icon, actions, keywords, className, children }: SettingSectionProps): ReactNode {
  const parent = useContext(SettingsSearchContext)
  const value = useMemo(
    () => ({ tokens: parent.tokens, scope: `${parent.scope} ${title ?? ''} ${keywords ?? ''}` }),
    [parent.tokens, parent.scope, title, keywords]
  )
  return (
    <SettingsSearchContext.Provider value={value}>
      <div className={`${styles.group} ${className ?? ''}`}>
        {(title || actions) && (
          <div className={styles.groupHeader}>
            {icon && <span className={styles.groupIcon}>{icon}</span>}
            <div className={styles.groupTitles}>
              {title && <h3 className={styles.groupTitle}>{title}</h3>}
              {description && <p className={styles.groupDesc}>{description}</p>}
            </div>
            {actions && <div className={styles.groupActions}>{actions}</div>}
          </div>
        )}
        <div className={styles.groupBody}>{children}</div>
      </div>
    </SettingsSearchContext.Provider>
  )
}

// ---------------------------------------------------------------------------
// SectionShell: one settings section (page-level header + per-section reset).
// ---------------------------------------------------------------------------

export interface SectionShellProps {
  id: string
  title: string
  description?: string
  icon?: ReactNode
  /** keys reset by "restore defaults"; omit to hide the button */
  keys?: Array<keyof Settings>
  keywords?: string
  actions?: ReactNode
  children: ReactNode
}

export function SectionShell({ id, title, description, icon, keys, keywords, actions, children }: SectionShellProps): ReactNode {
  const t = useT()
  const settings = useSettings()
  const parent = useContext(SettingsSearchContext)
  const value = useMemo(() => ({ tokens: parent.tokens, scope: `${title} ${keywords ?? ''}` }), [parent.tokens, title, keywords])
  const modifiedCount = keys ? keys.filter((k) => isModified(settings, k)).length : 0

  const onReset = async (): Promise<void> => {
    if (!keys) return
    const ok = await confirmDialog({
      title: t('settings.resetSectionTitle', { section: title }),
      message: t('settings.resetSectionMessage'),
      confirmLabel: t('settings.resetSectionConfirm'),
      danger: true
    })
    if (!ok) return
    await resetKeys(keys)
    toast(t('settings.resetSectionDone', { section: title }), { type: 'success' })
  }

  return (
    <SettingsSearchContext.Provider value={value}>
      <section className={styles.section} data-section={id} id={`settings-section-${id}`} aria-labelledby={`settings-title-${id}`}>
        <header className={styles.sectionHeader}>
          {icon && <span className={styles.sectionIcon}>{icon}</span>}
          <div className={styles.sectionTitles}>
            <h2 id={`settings-title-${id}`} className={styles.sectionTitle}>
              {title}
            </h2>
            {description && <p className={styles.sectionDesc}>{description}</p>}
          </div>
          <div className={styles.sectionActions}>
            {actions}
            {keys && keys.length > 0 && (
              <Button
                size="sm"
                variant="ghost"
                icon={<RotateCcw size={15} />}
                onClick={() => void onReset()}
                disabled={modifiedCount === 0}
                title={modifiedCount === 0 ? t('settings.allDefault') : undefined}
              >
                {t('settings.resetSection')}
                {modifiedCount > 0 && <span className={styles.count}>{modifiedCount}</span>}
              </Button>
            )}
          </div>
        </header>
        <div className={styles.sectionBody}>{children}</div>
      </section>
    </SettingsSearchContext.Provider>
  )
}
