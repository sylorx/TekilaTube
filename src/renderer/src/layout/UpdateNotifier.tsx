import { useEffect } from 'react'
import { api } from '../lib/api'
import { useT } from '../i18n'
import { toast } from '../store/ui'

/** Shows a toast when main reports a newer GitHub release. */
export default function UpdateNotifier(): null {
  const t = useT()
  useEffect(() => {
    return api.on('app:updateAvailable', (info) => {
      toast(t('x.update.available', { version: info.latest ?? '' }), {
        type: 'info',
        duration: 15000,
        action: info.url ? { label: t('x.update.download'), onClick: () => void api.app.openExternal(info.url!) } : undefined
      })
    })
  }, [t])
  return null
}
