import type { ReactNode } from 'react'
import { CircleHelp, TriangleAlert } from 'lucide-react'
import { useT } from '../i18n'
import { resolveConfirm, setPromptValue, useUI } from '../store/ui'
import TextInput from './ui/TextInput'
import Modal from './ui/Modal'
import Button from './ui/Button'
import styles from './ConfirmHost.module.css'

/** Renders confirmDialog() requests. Mounted once by the shell. */
export default function ConfirmHost(): ReactNode {
  const t = useT()
  const confirm = useUI((s) => s.confirm)
  const opts = confirm?.opts

  return (
    <Modal
      open={!!confirm}
      onClose={() => resolveConfirm(false)}
      title={opts?.title}
      icon={opts?.danger ? <TriangleAlert /> : <CircleHelp />}
      width={440}
      danger={opts?.danger}
      initialFocus={opts?.input ? '[data-prompt]' : '[data-confirm]'}
      footer={
        <>
          <Button variant="ghost" onClick={() => resolveConfirm(false)}>
            {opts?.cancelLabel ?? t('common.cancel')}
          </Button>
          <Button variant={opts?.danger ? 'danger' : 'primary'} data-confirm="" onClick={() => resolveConfirm(true)}>
            {opts?.confirmLabel ?? t('common.confirm')}
          </Button>
        </>
      }
    >
      {opts?.message && <p className={styles.message}>{opts.message}</p>}
      {opts?.input && (
        <>
          <TextInput
            data-prompt=""
            type={opts.input.type ?? 'text'}
            value={confirm?.value ?? ''}
            placeholder={opts.input.placeholder}
            onChange={(e) => setPromptValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                resolveConfirm(true)
              }
            }}
          />
          {!!opts.input.suggestions?.length && (
            <div className={styles.suggestions}>
              {opts.input.suggestions.map((s) => (
                <button key={s} type="button" className={styles.suggestion} onClick={() => setPromptValue(s)}>
                  {s}
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </Modal>
  )
}
