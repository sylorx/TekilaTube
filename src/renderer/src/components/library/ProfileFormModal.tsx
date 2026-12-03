import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react'
import { Check, UserPen, UserPlus } from 'lucide-react'
import { ACCENT_PRESETS } from '@shared/settings'
import { useLibraryT } from './useLibraryT'
import Modal from '../ui/Modal'
import Button from '../ui/Button'
import TextInput from '../ui/TextInput'
import ColorInput, { normalizeHex } from '../ui/ColorInput'
import ProfileAvatar from './ProfileAvatar'
import styles from './forms.module.css'
import local from './ProfileFormModal.module.css'

export const PROFILE_NAME_MAX = 40

export interface ProfileFormModalProps {
  open: boolean
  mode: 'create' | 'edit'
  initialName?: string
  initialColor?: string
  /** names already in use (case-insensitive check, excluding the edited profile) */
  takenNames: string[]
  /** colors of existing profiles: a new profile starts with the first unused preset */
  usedColors?: string[]
  onClose(): void
  onSubmit(name: string, color: string): void
}

export default function ProfileFormModal({
  open,
  mode,
  initialName = '',
  initialColor,
  takenNames,
  usedColors,
  onClose,
  onSubmit
}: ProfileFormModalProps): ReactNode {
  const t = useLibraryT()
  const fallbackColor = initialColor ?? ACCENT_PRESETS[0]
  const [name, setName] = useState(initialName)
  const [color, setColor] = useState(fallbackColor)
  const [touched, setTouched] = useState(false)
  const nameId = useId()

  useEffect(() => {
    if (!open) return
    setName(initialName)
    setTouched(false)
    if (initialColor) setColor(initialColor)
    else {
      // new profiles start with the first preset nobody uses yet (random when all are taken)
      const used = new Set((usedColors ?? []).map((c) => c.toLowerCase()))
      const free = ACCENT_PRESETS.find((c) => !used.has(c.toLowerCase()))
      setColor(free ?? ACCENT_PRESETS[Math.floor(Math.random() * ACCENT_PRESETS.length)])
    }
    // usedColors is only read when the dialog opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialName, initialColor])

  const trimmed = name.trim()
  const duplicate = !!trimmed && takenNames.some((n) => n.trim().toLocaleLowerCase() === trimmed.toLocaleLowerCase())
  const invalid = !trimmed || duplicate
  const validColor = normalizeHex(color) ?? fallbackColor

  const submit = (e?: FormEvent): void => {
    e?.preventDefault()
    setTouched(true)
    if (invalid) return
    onSubmit(trimmed, validColor)
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      icon={mode === 'create' ? <UserPlus size={20} /> : <UserPen size={20} />}
      title={mode === 'create' ? t('library.profiles.form.createTitle') : t('library.profiles.form.editTitle')}
      subtitle={mode === 'create' ? t('library.profiles.form.createSubtitle') : undefined}
      width={480}
      initialFocus="input"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" icon={<Check size={16} />} onClick={() => submit()} disabled={touched && invalid}>
            {mode === 'create' ? t('common.create') : t('common.save')}
          </Button>
        </>
      }
    >
      <form className={styles.form} onSubmit={submit}>
        <div className={local.preview}>
          <ProfileAvatar name={trimmed || '?'} color={validColor} size={72} />
          <div className={local.previewText}>
            <span className={local.previewName}>{trimmed || t('library.profiles.form.namePlaceholder')}</span>
            <span className={local.previewHint}>{t('library.profiles.form.previewHint')}</span>
          </div>
        </div>

        <div className={styles.field}>
          <label htmlFor={nameId} className={styles.label}>
            {t('library.profiles.form.name')}
          </label>
          <TextInput
            id={nameId}
            value={name}
            maxLength={PROFILE_NAME_MAX}
            placeholder={t('library.profiles.form.namePlaceholder')}
            onChange={(e) => setName(e.target.value)}
            invalid={touched && invalid}
            suffix={<span className={styles.counter}>{PROFILE_NAME_MAX - name.length}</span>}
          />
          {touched && !trimmed && (
            <p className={styles.error} role="alert">
              {t('library.profiles.form.nameRequired')}
            </p>
          )}
          {duplicate && (
            <p className={styles.error} role="alert">
              {t('library.profiles.form.nameTaken')}
            </p>
          )}
        </div>

        <div className={styles.field}>
          <span className={styles.label}>{t('library.profiles.form.color')}</span>
          <ColorInput value={color} onChange={setColor} presets={ACCENT_PRESETS} ariaLabel={t('library.profiles.form.color')} />
        </div>
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </Modal>
  )
}
