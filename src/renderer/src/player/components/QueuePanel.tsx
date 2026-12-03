import { useEffect, useRef, useState } from 'react'
import { GripVertical, ListPlus, ListX, Shuffle, Trash2, Volume2, X } from 'lucide-react'
import { useLibrary } from '../../store/library'
import { toast } from '../../store/ui'
import { usePlayerStore, ADHOC_QUEUE_ID } from '../store'
import { usePlayer } from '../context'
import { cx, formatTime } from '../utils'
import styles from './Panels.module.css'

/** Slide-in queue / playlist panel inside the player. */
export default function QueuePanel() {
  const { queue, ui, t, actions } = usePlayer()
  const shuffle = usePlayerStore((s) => s.shuffle)
  const listRef = useRef<HTMLOListElement>(null)
  const index = queue?.index ?? -1
  const [dragFrom, setDragFrom] = useState<number | null>(null)
  const [dropAt, setDropAt] = useState<number | null>(null)

  const saveAsPlaylist = (): void => {
    if (!queue) return
    const lib = useLibrary.getState()
    const title = queue.id === ADHOC_QUEUE_ID ? `${t('player.queue.adhoc')} · ${new Date().toLocaleDateString()}` : queue.title
    const id = lib.createPlaylist(title)
    for (const it of queue.items) {
      lib.addToPlaylist(id, {
        id: it.id,
        title: it.title,
        channelName: it.channelName,
        channelId: it.channelId,
        duration: it.duration,
        thumbnails: it.thumbnail ? [{ url: it.thumbnail }] : []
      })
    }
    toast(t('x.queue.saved', { title, n: queue.items.length }), { type: 'success' })
  }

  // Keep the current entry in view.
  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>('[data-current="true"]')
    el?.scrollIntoView({ block: 'nearest' })
  }, [index, ui.queueOpen])

  useEffect(() => {
    if (!ui.queueOpen) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      ui.setQueueOpen(false)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [ui])

  if (!ui.queueOpen || !queue) return null
  const title = queue.id === ADHOC_QUEUE_ID ? t('player.queue.adhoc') : queue.title
  const store = usePlayerStore.getState()

  return (
    <aside
      className={styles.queue}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      aria-label={t('player.queue.title')}
    >
      <header className={styles.queueHead}>
        <div className={styles.queueTitleWrap}>
          <div className={styles.queueTitle} title={title}>
            {title}
          </div>
          <div className={styles.queueSub}>
            {index >= 0
              ? t('player.queue.position', { i: index + 1, n: queue.items.length })
              : t('player.queue.count', { n: queue.items.length })}
          </div>
        </div>
        <button
          type="button"
          className={cx(styles.iconBtn, shuffle && styles.iconBtnOn)}
          onClick={() => store.setShuffle(!shuffle)}
          aria-pressed={shuffle}
          aria-label={t('player.queue.shuffle')}
          title={t('player.queue.shuffle')}
        >
          <Shuffle size={16} />
        </button>
        <button type="button" className={styles.iconBtn} onClick={saveAsPlaylist} aria-label={t('x.queue.save')} title={t('x.queue.save')}>
          <ListPlus size={16} />
        </button>
        {queue.id === ADHOC_QUEUE_ID && (
          <button
            type="button"
            className={styles.iconBtn}
            onClick={() => {
              store.clearQueue()
              ui.setQueueOpen(false)
            }}
            aria-label={t('player.queue.clear')}
            title={t('player.queue.clear')}
          >
            <ListX size={16} />
          </button>
        )}
        <button type="button" className={styles.iconBtn} onClick={() => ui.setQueueOpen(false)} aria-label={t('player.queue.close')} title={t('player.queue.close')}>
          <X size={16} />
        </button>
      </header>
      <ol ref={listRef} className={styles.queueList}>
        {queue.items.map((item, i) => {
          const current = i === index
          return (
            <li
              key={`${item.id}-${i}`}
              className={cx(
                styles.queueItem,
                current && styles.queueItemCurrent,
                dragFrom === i && styles.queueItemDragging,
                dropAt === i && dragFrom !== null && dragFrom !== i && (dragFrom < i ? styles.queueDropAfter : styles.queueDropBefore)
              )}
              data-current={current}
              draggable
              onDragStart={(e) => {
                setDragFrom(i)
                e.dataTransfer.effectAllowed = 'move'
                e.dataTransfer.setData('text/plain', String(i))
              }}
              onDragOver={(e) => {
                if (dragFrom === null) return
                e.preventDefault()
                e.dataTransfer.dropEffect = 'move'
                if (dropAt !== i) setDropAt(i)
              }}
              onDrop={(e) => {
                e.preventDefault()
                if (dragFrom !== null && dragFrom !== i) store.moveInQueue(dragFrom, i)
                setDragFrom(null)
                setDropAt(null)
              }}
              onDragEnd={() => {
                setDragFrom(null)
                setDropAt(null)
              }}
            >
              <span className={styles.queueGrip} aria-hidden>
                <GripVertical size={14} />
              </span>
              <button
                type="button"
                className={styles.queueMain}
                onClick={() => actions.playQueueIndex(i)}
                aria-current={current ? 'true' : undefined}
                title={item.title}
              >
                <span className={styles.queueIndex}>{current ? <Volume2 size={14} aria-label={t('player.queue.nowPlaying')} /> : i + 1}</span>
                <span className={styles.queueThumb}>
                  {item.thumbnail && <img src={item.thumbnail} alt="" loading="lazy" />}
                  {item.duration ? <span className={styles.queueDuration}>{formatTime(item.duration)}</span> : null}
                </span>
                <span className={styles.queueText}>
                  <span className={styles.queueItemTitle}>{item.title}</span>
                  {item.channelName && <span className={styles.queueChannel}>{item.channelName}</span>}
                </span>
              </button>
              {!current && (
                <button
                  type="button"
                  className={cx(styles.iconBtn, styles.queueRemove)}
                  onClick={() => store.removeFromQueue(i)}
                  aria-label={t('player.queue.remove')}
                  title={t('player.queue.remove')}
                >
                  <Trash2 size={14} />
                </button>
              )}
            </li>
          )
        })}
      </ol>
    </aside>
  )
}
