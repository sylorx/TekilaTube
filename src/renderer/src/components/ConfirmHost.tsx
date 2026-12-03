import type { ReactNode } from 'react'
import { CircleHelp, TriangleAlert } from 'lucide-react'
import { useT } from '../i18n'
import { resolveConfirm, useUI } from '../store/ui'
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
      initialFocus="[data-confirm]"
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
    </Modal>
  )
}
