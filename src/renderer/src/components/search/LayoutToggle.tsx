import type { ReactNode } from 'react'
import { LayoutGrid, List } from 'lucide-react'
import type { LayoutMode } from '@shared/settings'
import { useT } from '../../i18n'
import { updateSettings, useSetting } from '../../store/settings'
import Tooltip from '../ui/Tooltip'
import styles from './LayoutToggle.module.css'

/** Segmented grid / list switch bound to settings.layoutMode. */
export default function LayoutToggle({ className }: { className?: string }): ReactNode {
  const t = useT()
  const mode = useSetting('layoutMode')
  const options: Array<{ value: LayoutMode; label: string; icon: ReactNode }> = [
    { value: 'grid', label: t('common.layoutGrid'), icon: <LayoutGrid size={16} /> },
    { value: 'list', label: t('common.layoutList'), icon: <List size={16} /> }
  ]
  return (
    <div className={`${styles.toggle} ${className ?? ''}`} role="group" aria-label={t('discovery.layout')}>
      <span className={styles.thumb} data-mode={mode} aria-hidden="true" />
      {options.map((o) => (
        <Tooltip key={o.value} label={o.label}>
          <button
            type="button"
            className={`${styles.option} ${mode === o.value ? styles.selected : ''}`}
            aria-pressed={mode === o.value}
            aria-label={o.label}
            onClick={() => {
              if (mode !== o.value) void updateSettings({ layoutMode: o.value })
            }}
          >
            {o.icon}
          </button>
        </Tooltip>
      ))}
    </div>
  )
}
