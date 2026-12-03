import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { ArrowRight, Check, Copy, FolderInput } from 'lucide-react'
import type { Profile } from '@shared/types'
import { useLibraryT } from './useLibraryT'
import { useLibrary } from '../../store/library'
import Modal from '../ui/Modal'
import Button from '../ui/Button'
import ProfileAvatar from './ProfileAvatar'
import styles from './forms.module.css'

export type SubTransferMode = 'copy' | 'move'

export interface SubscriptionTransferModalProps {
  /** source profile id; null = closed */
  sourceId: string | null
  initialMode?: SubTransferMode
  onClose(): void
  onConfirm(sourceId: string, targetId: string, mode: SubTransferMode): void
}

/** Copies / moves every subscription of one profile into another. */
export default function SubscriptionTransferModal({ sourceId, initialMode = 'copy', onClose, onConfirm }: SubscriptionTransferModalProps): ReactNode {
  const t = useLibraryT()
  const profiles = useLibrary((s) => s.data.profiles)
  const source = profiles.find((p) => p.id === sourceId)
  const [mode, setMode] = useState<SubTransferMode>(initialMode)
  const [target, setTarget] = useState<string | null>(null)

  const others = useMemo(() => profiles.filter((p) => p.id !== sourceId), [profiles, sourceId])

  useEffect(() => {
    if (!sourceId) return
    setMode(initialMode)
    setTarget(others.length === 1 ? others[0].id : null)
    // reset only when the dialog opens for a profile
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceId, initialMode])

  const targetProfile = others.find((p) => p.id === target)
  const newCount = (p: Profile): number => {
    if (!source) return 0
    const have = new Set(p.subscriptions.map((s) => s.id))
    return source.subscriptions.filter((s) => !have.has(s.id)).length
  }

  const count = source?.subscriptions.length ?? 0

  return (
    <Modal
      open={!!source}
      onClose={onClose}
      icon={mode === 'move' ? <FolderInput size={20} /> : <Copy size={20} />}
      title={mode === 'move' ? t('library.profiles.transfer.moveTitle') : t('library.profiles.transfer.copyTitle')}
      subtitle={source ? t('library.profiles.transfer.subtitle', { name: source.name, count }) : undefined}
      width={520}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            variant={mode === 'move' ? 'danger' : 'primary'}
            disabled={!target || !source || count === 0}
            onClick={() => source && target && onConfirm(source.id, target, mode)}
          >
            {mode === 'move' ? t('library.profiles.transfer.move') : t('library.profiles.transfer.copy')}
          </Button>
        </>
      }
    >
      {source && (
        <div className={styles.form}>
          <div className={styles.segmented} role="radiogroup" aria-label={t('library.picker.mode')}>
            {(['copy', 'move'] as const).map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={mode === m}
                className={`${styles.segment} ${mode === m ? styles.segmentOn : ''}`}
                onClick={() => setMode(m)}
              >
                {m === 'move' ? <FolderInput size={15} /> : <Copy size={15} />}
                {m === 'move' ? t('library.profiles.transfer.move') : t('library.profiles.transfer.copy')}
              </button>
            ))}
          </div>

          {others.length === 0 ? (
            <p className={styles.hint}>{t('library.profiles.transfer.noTargets')}</p>
          ) : (
            <div className={styles.options} role="listbox" aria-label={t('library.profiles.transfer.target')}>
              {others.map((p) => {
                const active = target === p.id
                const fresh = newCount(p)
                return (
                  <button
                    key={p.id}
                    type="button"
                    role="option"
                    aria-selected={active}
                    className={`${styles.option} ${active ? styles.optionActive : ''}`}
                    onClick={() => setTarget(p.id)}
                    onDoubleClick={() => count > 0 && onConfirm(source.id, p.id, mode)}
                  >
                    <ProfileAvatar name={p.name} color={p.color} size={36} />
                    <span className={styles.optionText}>
                      <span className={styles.optionTitle}>{p.name}</span>
                      <span className={styles.optionMeta}>
                        {t('library.profiles.subCount', { count: p.subscriptions.length })} ·{' '}
                        {t('library.profiles.transfer.newCount', { count: fresh })}
                      </span>
                    </span>
                    {active && <Check size={18} className={styles.optionCheck} />}
                  </button>
                )
              })}
            </div>
          )}

          {targetProfile && (
            <div className={styles.summary}>
              <ProfileAvatar name={source.name} color={source.color} size={28} />
              <ArrowRight size={16} className={styles.arrow} />
              <ProfileAvatar name={targetProfile.name} color={targetProfile.color} size={28} />
              <span>
                {mode === 'move'
                  ? t('library.profiles.transfer.moveSummary', { count, from: source.name, to: targetProfile.name })
                  : t('library.profiles.transfer.copySummary', { count: newCount(targetProfile), to: targetProfile.name })}
              </span>
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}
