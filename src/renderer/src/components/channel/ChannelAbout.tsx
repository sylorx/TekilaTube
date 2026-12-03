import type { MouseEvent, ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  AtSign,
  CalendarDays,
  Copy,
  ExternalLink,
  Eye,
  Fingerprint,
  Film,
  Globe,
  Hash,
  Info,
  Link as LinkIcon,
  MapPin,
  Users
} from 'lucide-react'
import type { ChannelDetails } from '@shared/types'
import { useT } from '../../i18n'
import { useSetting } from '../../store/settings'
import { openContextMenu, toast } from '../../store/ui'
import { api } from '../../lib/api'
import { isYoutubeUrl, resolveYoutubeRoute } from '../../lib/links'
import DescriptionText from '../DescriptionText'
import Chip from '../ui/Chip'
import IconButton from '../ui/IconButton'
import { countLabel } from './ChannelHeader'
import { copyWithToast, hostOf, prettyUrl, unwrapRedirect } from './channelUtils'
import { openElsewhere } from '../../store/tabs'
import styles from './ChannelAbout.module.css'

interface Row {
  icon: ReactNode
  label: string
  value: string
  copy?: { text: string; message: string }
}

/** "Hakkında" tab: description, links, stats and tags. */
export default function ChannelAbout({ details }: { details: ChannelDetails }): ReactNode {
  const t = useT()
  const navigate = useNavigate()
  const hideSubs = useSetting('hideSubscriberCounts')
  const hideViews = useSetting('hideViewCounts')

  const openLink = async (raw: string, newWindow: boolean): Promise<void> => {
    const url = unwrapRedirect(raw)
    if (isYoutubeUrl(url)) {
      const route = await resolveYoutubeRoute(url)
      if (route) {
        if (newWindow) openElsewhere(route)
        else navigate(route)
        return
      }
    }
    void api.app.openExternal(url).catch(() => toast(t('states.errorGeneric'), { type: 'error' }))
  }

  const linkMenu = (e: MouseEvent, url: string): void =>
    openContextMenu(e, [
      { label: t('channel.about.openLink', { title: hostOf(url) }), icon: <ExternalLink size={16} />, onClick: () => void openLink(url, false) },
      { label: t('channel.about.copyLink'), icon: <LinkIcon size={16} />, onClick: () => void copyWithToast(url, t('channel.linkCopied'), t) }
    ])

  const handle = details.handle ? (details.handle.startsWith('@') ? details.handle : `@${details.handle}`) : undefined
  const rows: Row[] = []
  if (details.joinedDate) rows.push({ icon: <CalendarDays size={18} />, label: t('channel.about.joined'), value: details.joinedDate })
  if (!hideSubs && details.subscriberCountText)
    rows.push({ icon: <Users size={18} />, label: t('channel.about.subscribers'), value: countLabel(details.subscriberCountText, 'channel.subscribers', t) ?? '' })
  if (details.videoCountText)
    rows.push({ icon: <Film size={18} />, label: t('channel.about.videos'), value: countLabel(details.videoCountText, 'channel.videoCount', t) ?? '' })
  if (!hideViews && details.viewCountText) rows.push({ icon: <Eye size={18} />, label: t('channel.about.views'), value: details.viewCountText })
  if (details.country) rows.push({ icon: <MapPin size={18} />, label: t('channel.about.country'), value: details.country })
  if (handle)
    rows.push({ icon: <AtSign size={18} />, label: t('channel.about.handle'), value: handle, copy: { text: handle, message: t('channel.handleCopied') } })
  rows.push({
    icon: <Fingerprint size={18} />,
    label: t('channel.about.channelId'),
    value: details.id,
    copy: { text: details.id, message: t('channel.idCopied') }
  })

  const links = details.links
    .map((l) => ({ title: l.title?.trim() || prettyUrl(unwrapRedirect(l.url)), url: unwrapRedirect(l.url) }))
    .filter((l) => !!l.url)

  return (
    <div className={styles.about}>
      <div className={styles.main}>
        <section className={styles.card}>
          <h2 className={styles.cardTitle}>
            <Info size={18} aria-hidden="true" />
            {t('channel.about.description')}
          </h2>
          {details.description?.trim() ? (
            <DescriptionText text={details.description} className={styles.description} />
          ) : (
            <p className={styles.muted}>{t('channel.about.noDescription')}</p>
          )}
        </section>

        {links.length > 0 && (
          <section className={styles.card}>
            <h2 className={styles.cardTitle}>
              <LinkIcon size={18} aria-hidden="true" />
              {t('channel.about.links')}
            </h2>
            <ul className={styles.links}>
              {links.map((l, i) => (
                <li key={`${l.url}-${i}`}>
                  <a
                    href={l.url}
                    className={styles.link}
                    onClick={(e) => {
                      e.preventDefault()
                      void openLink(l.url, e.ctrlKey || e.metaKey)
                    }}
                    onAuxClick={(e) => {
                      if (e.button === 1) {
                        e.preventDefault()
                        void openLink(l.url, true)
                      }
                    }}
                    onContextMenu={(e) => linkMenu(e, l.url)}
                    title={l.url}
                    aria-label={t('channel.about.openLink', { title: l.title })}
                  >
                    <span className={styles.linkIcon} aria-hidden="true">
                      <Globe size={18} />
                    </span>
                    <span className={styles.linkText}>
                      <span className={styles.linkTitle}>{l.title}</span>
                      <span className={styles.linkUrl}>{prettyUrl(l.url)}</span>
                    </span>
                    <ExternalLink size={15} className={styles.linkArrow} aria-hidden="true" />
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      <aside className={styles.side}>
        <section className={styles.card}>
          <h2 className={styles.cardTitle}>
            <Info size={18} aria-hidden="true" />
            {t('channel.about.details')}
          </h2>
          <dl className={styles.rows}>
            {rows.map((r) => (
              <div key={r.label} className={styles.row}>
                <span className={styles.rowIcon} aria-hidden="true">
                  {r.icon}
                </span>
                <div className={styles.rowText}>
                  <dt className={styles.rowLabel}>{r.label}</dt>
                  <dd className={`${styles.rowValue} ${r.copy ? styles.mono : ''}`} title={r.value}>
                    {r.value}
                  </dd>
                </div>
                {r.copy && (
                  <IconButton
                    label={t('channel.about.copy')}
                    icon={<Copy />}
                    size="xs"
                    onClick={() => void copyWithToast(r.copy!.text, r.copy!.message, t)}
                  />
                )}
              </div>
            ))}
          </dl>
        </section>

        {details.tags.length > 0 && (
          <section className={styles.card}>
            <h2 className={styles.cardTitle}>
              <Hash size={18} aria-hidden="true" />
              {t('channel.about.tags')}
            </h2>
            <div className={styles.tags}>
              {details.tags.map((tag) => (
                <Chip key={tag} size="sm" title={t('channel.about.searchTag', { tag })} onClick={() => navigate(`/search?q=${encodeURIComponent(tag)}`)}>
                  {tag}
                </Chip>
              ))}
            </div>
          </section>
        )}
      </aside>
    </div>
  )
}
