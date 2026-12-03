import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Check, Copy, FolderInput, Plus, Search } from 'lucide-react'
import { useLibraryT } from './useLibraryT'
import { useLibrary } from '../../store/library'
import { normalizeForMatch } from '../../lib/filters'
import Modal from '../ui/Modal'
import Button from '../ui/Button'
import TextInput from '../ui/TextInput'
import { playlistIcon } from './PlaylistCover'
import { playlistName } from './libraryOps'
import styles from './forms.module.css'

export type TransferMode = 'copy' | 'move'

export interface PlaylistPickerModalProps {
  open: boolean
  sourceId: string
  count: number
  initialMode?: TransferMode
  onClose(): void
  onPick(targetId: string, mode: TransferMode): void
}

/** Pick a target playlist for copying / moving the selected videos (can create one inline). */
export default function PlaylistPickerModal({ open, sourceId, count, initialMode = 'move', onClose, onPick }: PlaylistPickerModalProps): ReactNode {
  const t = useLibraryT()
  const playlists = useLibrary((s) => s.data.playlists)
  const [mode, setMode] = useState<TransferMode>(initialMode)
  const [query, setQuery] = useState('')
  const [target, setTarget] = useState<string | null>(null)
  const [newTitle, setNewTitle] = useState('')

  useEffect(() => {
    if (open) {
      setMode(initialMode)
      setQuery('')
      setTarget(null)
      setNewTitle('')
    }
  }, [open, initialMode])

  const options = useMemo(() => {
    const q = normalizeForMatch(query.trim())
    return playlists.filter((p) => p.id !== sourceId).filter((p) => !q || normalizeForMatch(playlistName(p, t)).includes(q))
  }, [playlists, sourceId, query, t])

  const confirm = (): void => {
    if (target) {
      onPick(target, mode)
      return
    }
    const title = newTitle.trim()
    if (!title) return
    const id = useLibrary.getState().createPlaylist(title)
    onPick(id, mode)
  }

  const canConfirm = !!target || !!newTitle.trim()

  return (
    <Modal
      open={open}
      onClose={onClose}
      icon={mode === 'move' ? <FolderInput size={20} /> : <Copy size={20} />}
      title={t(mode === 'move' ? 'library.picker.moveTitle' : 'library.picker.copyTitle', { count })}
      subtitle={t('library.picker.subtitle')}
      width={520}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" onClick={confirm} disabled={!canConfirm}>
            {mode === 'move' ? t('library.picker.move') : t('library.picker.copy')}
          </Button>
        </>
      }
    >
      <div className={styles.form}>
        <div className={styles.segmented} role="radiogroup" aria-label={t('library.picker.mode')}>
          {(['move', 'copy'] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={mode === m}
              className={`${styles.segment} ${mode === m ? styles.segmentOn : ''}`}
              onClick={() => setMode(m)}
            >
              {m === 'move' ? <FolderInput size={15} /> : <Copy size={15} />}
              {m === 'move' ? t('library.picker.move') : t('library.picker.copy')}
            </button>
          ))}
        </div>

        {playlists.length > 4 && (
          <TextInput
            icon={<Search size={16} />}
            value={query}
            placeholder={t('library.picker.search')}
            onChange={(e) => setQuery(e.target.value)}
            onClear={() => setQuery('')}
            size="sm"
          />
        )}

        <div className={styles.options} role="listbox" aria-label={t('library.picker.target')}>
          {options.map((p) => {
            const active = target === p.id
            return (
              <button
                key={p.id}
                type="button"
                role="option"
                aria-selected={active}
                className={`${styles.option} ${active ? styles.optionActive : ''}`}
                onClick={() => {
                  setTarget(active ? null : p.id)
                  setNewTitle('')
                }}
                onDoubleClick={() => onPick(p.id, mode)}
              >
                <span className={styles.optionIcon}>{playlistIcon(p.id, 18)}</span>
                <span className={styles.optionText}>
                  <span className={styles.optionTitle}>{playlistName(p, t)}</span>
                  <span className={styles.optionMeta}>{t('library.videoCount', { count: p.videos.length })}</span>
                </span>
                {active && <Check size={18} className={styles.optionCheck} />}
              </button>
            )
          })}
          {options.length === 0 && <p className={styles.hint}>{t('library.picker.noMatch')}</p>}
        </div>

        <div className={styles.field}>
          <span className={styles.label}>{t('library.picker.orNew')}</span>
          <TextInput
            icon={<Plus size={16} />}
            value={newTitle}
            maxLength={150}
            placeholder={t('library.form.namePlaceholder')}
            onChange={(e) => {
              setNewTitle(e.target.value)
              if (e.target.value.trim()) setTarget(null)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && newTitle.trim()) confirm()
            }}
            size="sm"
          />
        </div>
      </div>
    </Modal>
  )
}
