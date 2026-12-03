import { useState, type FormEvent, type ReactNode } from 'react'
import { Download, Link2 } from 'lucide-react'
import type { DownloadItem, DownloadKind } from '@shared/types'
import { useLibraryT } from './useLibraryT'
import { api, cleanIpcError } from '../../lib/api'
import { isYoutubeUrl, parseYoutubeLink } from '../../lib/links'
import { toast } from '../../store/ui'
import Button from '../ui/Button'
import Select from '../ui/Select'
import TextInput from '../ui/TextInput'
import { kindIcon } from './DownloadRow'
import { KIND_ORDER, isVideoId } from './downloadUtils'
import styles from './NewDownloadForm.module.css'

const QUALITIES = ['auto', '2160', '1440', '1080', '720', '480', '360'] as const
type Quality = (typeof QUALITIES)[number]

export interface NewDownloadFormProps {
  onStarted(item: DownloadItem): void
}

/** Resolves a pasted link / id to a YouTube video id (null when it is not a video). */
async function resolveVideoId(input: string): Promise<string | null> {
  const text = input.trim()
  if (!text) return null
  if (isVideoId(text)) return text
  const url = /^https?:\/\//i.test(text) ? text : `https://${text}`
  const direct = parseYoutubeLink(url)
  if (direct) return direct.type === 'video' && direct.id && isVideoId(direct.id) ? direct.id : null
  if (!isYoutubeUrl(url)) return null
  const r = await api.yt.resolveUrl(url)
  return r.type === 'video' && r.id ? r.id : null
}

/** "Download from a link" panel of the downloads page. */
export default function NewDownloadForm({ onStarted }: NewDownloadFormProps): ReactNode {
  const t = useLibraryT()
  const [link, setLink] = useState('')
  const [kind, setKind] = useState<DownloadKind>('video')
  const [quality, setQuality] = useState<Quality>('auto')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (e?: FormEvent): Promise<void> => {
    e?.preventDefault()
    if (busy || !link.trim()) return
    setBusy(true)
    setError(null)
    try {
      const id = await resolveVideoId(link)
      if (!id) {
        setError(t('library.downloads.new.invalid'))
        return
      }
      // the title is only cosmetic: fall back to the id when metadata cannot be fetched
      let title = id
      try {
        title = (await api.yt.video(id)).title || id
      } catch {
        // main resolves the streams itself; a missing title must not block the download
      }
      const item = await api.downloads.start({
        videoId: id,
        title,
        kind,
        maxHeight: kind === 'video' && quality !== 'auto' ? Number(quality) : undefined
      })
      onStarted(item)
      setLink('')
      toast(t('library.downloads.started', { title }), { type: 'success', duration: 3000 })
    } catch (err) {
      setError(cleanIpcError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className={styles.form} onSubmit={(e) => void submit(e)}>
      <TextInput
        icon={<Link2 size={16} />}
        value={link}
        placeholder={t('library.downloads.new.placeholder')}
        aria-label={t('library.downloads.new.placeholder')}
        onChange={(e) => {
          setLink(e.target.value)
          if (error) setError(null)
        }}
        onClear={() => setLink('')}
        invalid={!!error}
        disabled={busy}
        wrapperClassName={styles.input}
      />
      <Select<DownloadKind>
        value={kind}
        onChange={setKind}
        ariaLabel={t('library.downloads.new.kind')}
        disabled={busy}
        options={KIND_ORDER.map((k) => ({ value: k, label: t(`library.downloads.kind.${k}`), icon: kindIcon(k, 15) }))}
      />
      {kind === 'video' && (
        <Select<Quality>
          value={quality}
          onChange={setQuality}
          ariaLabel={t('library.downloads.new.quality')}
          disabled={busy}
          options={QUALITIES.map((q) => ({
            value: q,
            label: q === 'auto' ? t('library.downloads.new.qualityDefault') : `${q}p`
          }))}
        />
      )}
      <Button type="submit" variant="primary" icon={<Download size={16} />} loading={busy} disabled={!link.trim()}>
        {t('common.download')}
      </Button>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
    </form>
  )
}
