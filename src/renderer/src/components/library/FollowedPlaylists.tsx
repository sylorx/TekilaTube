import { useEffect, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { BellOff, BellRing, ListVideo } from 'lucide-react'
import { useT } from '../../i18n'
import { api } from '../../lib/api'
import { runPool } from '../../lib/importExport'
import { useLibrary } from '../../store/library'
import IconButton from '../ui/IconButton'
import styles from './FollowedPlaylists.module.css'

const CHECK_EVERY_MS = 60 * 60 * 1000
let checking = false

/** Fetches the first page of each followed playlist and counts unseen videos. */
async function checkFollowed(): Promise<void> {
  if (checking) return
  checking = true
  try {
    const lib = useLibrary.getState()
    const due = (lib.data.followedPlaylists ?? []).filter((p) => !p.checkedAt || Date.now() - p.checkedAt > CHECK_EVERY_MS)
    await runPool(due, 3, async (p) => {
      try {
        const d = await api.yt.playlist(p.id)
        const seen = new Set(p.seenIds)
        const newCount = d.videos.filter((v) => !seen.has(v.id)).length
        useLibrary.getState().updateFollowedPlaylist(p.id, { newCount, videoCount: d.videoCount, title: d.title || p.title, checkedAt: Date.now() })
      } catch {
        useLibrary.getState().updateFollowedPlaylist(p.id, { checkedAt: Date.now() })
      }
    })
  } finally {
    checking = false
  }
}

export default function FollowedPlaylists(): ReactNode {
  const t = useT()
  const list = useLibrary((s) => s.data.followedPlaylists ?? [])

  useEffect(() => {
    void checkFollowed()
  }, [])

  if (list.length === 0) return null
  return (
    <section className={styles.shelf}>
      <h2 className={styles.title}>
        <BellRing size={16} /> {t('x.follow.shelf')}
      </h2>
      <div className={styles.row}>
        {list.map((p) => (
          <div key={p.id} className={styles.card}>
            <Link to={`/playlist/${encodeURIComponent(p.id)}`} className={styles.link}>
              <span className={styles.thumb}>
                {p.thumbnail ? <img src={p.thumbnail} alt="" loading="lazy" /> : <ListVideo size={28} />}
                {!!p.newCount && <span className={styles.badge}>{t('x.follow.new', { count: p.newCount })}</span>}
              </span>
              <span className={styles.name} title={p.title}>
                {p.title}
              </span>
              <span className={styles.meta}>
                {[p.channelName, p.videoCount ? t('channel.pl.videoCount', { count: p.videoCount }) : ''].filter(Boolean).join(' · ')}
              </span>
            </Link>
            <IconButton
              size="xs"
              className={styles.unfollow}
              icon={<BellOff size={13} />}
              label={t('x.follow.unfollow')}
              onClick={() => useLibrary.getState().unfollowPlaylist(p.id)}
            />
          </div>
        ))}
      </div>
    </section>
  )
}
