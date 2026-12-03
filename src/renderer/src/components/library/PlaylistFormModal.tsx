import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react'
import { ListPlus, Pencil } from 'lucide-react'
import { useLibraryT } from './useLibraryT'
import Modal from '../ui/Modal'
import Button from '../ui/Button'
import TextInput from '../ui/TextInput'
import styles from './forms.module.css'

export interface PlaylistFormModalProps {
  open: boolean
  mode: 'create' | 'edit'
  initialTitle?: string
  initialDescription?: string
  /** built-in playlists keep their (translated) name */
  titleLocked?: boolean
  onClose(): void
  onSubmit(title: string, description: string): void
}

export const TITLE_MAX = 150
export const DESCRIPTION_MAX = 5000

export default function PlaylistFormModal({
  open,
  mode,
  initialTitle = '',
  initialDescription = '',
  titleLocked,
  onClose,
  onSubmit
}: PlaylistFormModalProps): ReactNode {
  const t = useLibraryT()
  const [title, setTitle] = useState(initialTitle)
  const [description, setDescription] = useState(initialDescription)
  const [touched, setTouched] = useState(false)
  const titleId = useId()
  const descId = useId()

  useEffect(() => {
    if (open) {
      setTitle(initialTitle)
      setDescription(initialDescription)
      setTouched(false)
    }
  }, [open, initialTitle, initialDescription])

  const trimmed = title.trim()
  const invalid = !titleLocked && !trimmed

  const submit = (e?: FormEvent): void => {
    e?.preventDefault()
    setTouched(true)
    if (invalid) return
    onSubmit(titleLocked ? initialTitle : trimmed, description.trim())
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      icon={mode === 'create' ? <ListPlus size={20} /> : <Pencil size={20} />}
      title={mode === 'create' ? t('library.form.createTitle') : t('library.form.editTitle')}
      subtitle={mode === 'create' ? t('library.form.createSubtitle') : undefined}
      width={500}
      initialFocus={titleLocked ? 'textarea' : 'input'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" onClick={() => submit()} disabled={touched && invalid}>
            {mode === 'create' ? t('common.create') : t('common.save')}
          </Button>
        </>
      }
    >
      <form className={styles.form} onSubmit={submit}>
        <div className={styles.field}>
          <label htmlFor={titleId} className={styles.label}>
            {t('library.form.name')}
          </label>
          <TextInput
            id={titleId}
            value={title}
            maxLength={TITLE_MAX}
            placeholder={t('library.form.namePlaceholder')}
            onChange={(e) => setTitle(e.target.value)}
            invalid={touched && invalid}
            disabled={titleLocked}
            suffix={!titleLocked ? <span className={styles.counter}>{TITLE_MAX - title.length}</span> : undefined}
          />
          {titleLocked && <p className={styles.hint}>{t('library.form.builtinHint')}</p>}
          {touched && invalid && (
            <p className={styles.error} role="alert">
              {t('library.form.nameRequired')}
            </p>
          )}
        </div>
        <div className={styles.field}>
          <label htmlFor={descId} className={styles.label}>
            {t('library.form.description')} <span className={styles.optional}>· {t('common.optional')}</span>
          </label>
          <textarea
            id={descId}
            className={styles.textarea}
            value={description}
            maxLength={DESCRIPTION_MAX}
            rows={4}
            placeholder={t('library.form.descriptionPlaceholder')}
            onChange={(e) => setDescription(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submit()
            }}
          />
        </div>
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </Modal>
  )
}
