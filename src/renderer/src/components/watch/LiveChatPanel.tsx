import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowDown, BadgeCheck, ChevronDown, MessagesSquare, Radio, Wrench } from 'lucide-react'
import type { LiveChatMessage } from '@shared/types'
import { useT } from '../../i18n'
import { api, cleanIpcError } from '../../lib/api'
import { getPlayerTime } from '../../player/store'
import { cx, readFlag, writeFlag } from './watchUtils'
import panel from './ChaptersPanel.module.css'
import styles from './LiveChatPanel.module.css'

const OPEN_KEY = 'tubes.watch.liveChatOpen'
const MAX = 250

type State = 'connecting' | 'live' | 'replay' | 'ended' | 'error'

function Message({ m }: { m: LiveChatMessage }): ReactNode {
  const body = m.parts.map((p, i) =>
    'emoji' in p ? <img key={i} className={styles.emoji} src={p.emoji} alt={p.alt} title={p.alt} referrerPolicy="no-referrer" /> : <Fragment key={i}>{p.text}</Fragment>
  )
  const name = (
    <span className={cx(styles.name, m.author.owner && styles.owner, m.author.moderator && styles.mod, !!m.author.memberBadge && styles.member)}>
      {m.author.name}
      {m.author.verified && <BadgeCheck size={12} />}
      {m.author.moderator && <Wrench size={11} />}
      {m.author.memberBadge && <img src={m.author.memberBadge} alt="" className={styles.badge} referrerPolicy="no-referrer" />}
    </span>
  )
  if (m.kind === 'system') return <li className={styles.system}>{body}</li>
  if (m.kind === 'paid' || m.kind === 'sticker' || m.kind === 'member') {
    return (
      <li className={cx(styles.card, m.kind === 'member' && styles.memberCard)} style={m.color ? { background: m.color } : undefined}>
        <div className={styles.cardHead} style={m.headerColor ? { background: m.headerColor } : undefined}>
          {m.author.avatar && <img className={styles.avatar} src={m.author.avatar} alt="" referrerPolicy="no-referrer" />}
          {name}
          {m.amount && <strong className={styles.amount}>{m.amount}</strong>}
        </div>
        {(body.length > 0 || m.sticker) && (
          <div className={styles.cardBody}>{m.sticker ? <img src={m.sticker} alt="" className={styles.sticker} referrerPolicy="no-referrer" /> : body}</div>
        )}
      </li>
    )
  }
  return (
    <li className={styles.msg}>
      {m.author.avatar && <img className={styles.avatar} src={m.author.avatar} alt="" loading="lazy" referrerPolicy="no-referrer" />}
      <span className={styles.text}>
        {name} {body}
      </span>
    </li>
  )
}

export default function LiveChatPanel({ videoId, live }: { videoId: string; live: boolean }): ReactNode {
  const t = useT()
  const [open, setOpenState] = useState(() => readFlag(OPEN_KEY, true))
  const [state, setState] = useState<State>('connecting')
  const [error, setError] = useState<string | null>(null)
  const [viewers, setViewers] = useState<string | null>(null)
  const [messages, setMessages] = useState<LiveChatMessage[]>([])
  const [stuck, setStuck] = useState(true)
  const listRef = useRef<HTMLOListElement>(null)
  const pending = useRef<LiveChatMessage[]>([])

  const setOpen = (v: boolean): void => {
    setOpenState(v)
    writeFlag(OPEN_KEY, v)
  }

  useEffect(() => {
    if (!open) return
    let session: string | null = null
    let alive = true
    setState('connecting')
    setError(null)
    setMessages([])
    pending.current = []
    const add = (items: LiveChatMessage[]): void => {
      if (items.length) setMessages((prev) => [...prev, ...items].slice(-MAX))
    }
    const offMsg = api.on('chat:messages', (p) => {
      if (p.session !== session) return
      const now = []
      for (const m of p.items) {
        if (m.offsetMs !== undefined) pending.current.push(m)
        else now.push(m)
      }
      add(now)
      if (p.deleted.length) {
        const del = new Set(p.deleted)
        setMessages((prev) => prev.filter((m) => !del.has(m.id)))
      }
    })
    const offStatus = api.on('chat:status', (s) => {
      if (s.session !== session) return
      setState(s.state)
      if (s.viewers) setViewers(s.viewers)
      if (s.error) setError(s.error)
    })
    // chat replay: release messages as the video reaches them
    const tick = setInterval(() => {
      if (pending.current.length === 0) return
      const ms = getPlayerTime() * 1000
      const due = pending.current.filter((m) => (m.offsetMs ?? 0) <= ms)
      if (due.length) {
        pending.current = pending.current.filter((m) => (m.offsetMs ?? 0) > ms)
        add(due)
      }
    }, 400)
    api.chat
      .start(videoId)
      .then((id) => {
        if (!alive) return void api.chat.stop(id)
        session = id
      })
      .catch((err) => {
        if (!alive) return
        setState('error')
        setError(cleanIpcError(err))
      })
    return () => {
      alive = false
      offMsg()
      offStatus()
      clearInterval(tick)
      if (session) void api.chat.stop(session)
    }
  }, [videoId, open])

  // stick to the bottom unless the user scrolled up
  useEffect(() => {
    const el = listRef.current
    if (el && stuck) el.scrollTop = el.scrollHeight
  }, [messages, stuck])

  const onScroll = (): void => {
    const el = listRef.current
    if (!el) return
    setStuck(el.scrollHeight - el.scrollTop - el.clientHeight < 40)
  }

  const label = state === 'replay' ? t('x.chat.replay') : state === 'ended' ? t('x.chat.ended') : live ? t('x.chat.live') : t('x.chat.title')

  return (
    <section className={panel.panel} aria-label={t('x.chat.title')}>
      <button type="button" className={panel.header} onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className={panel.headerIcon}>{live ? <Radio size={16} /> : <MessagesSquare size={16} />}</span>
        <span className={panel.headerText}>
          <span className={panel.headerTitle}>{t('x.chat.title')}</span>
          <span className={panel.current}>
            {label}
            {viewers ? ` · ${viewers}` : ''}
          </span>
        </span>
        <ChevronDown size={18} className={cx(panel.chevron, open && panel.chevronOpen)} />
      </button>
      {open && (
        <div className={styles.body}>
          <ol ref={listRef} className={styles.list} onScroll={onScroll} aria-live="off">
            {messages.map((m) => (
              <Message key={m.id} m={m} />
            ))}
          </ol>
          {messages.length === 0 && (
            <p className={styles.empty}>{state === 'error' ? (error && !/not available/i.test(error) ? error : t('x.chat.unavailable')) : state === 'connecting' ? t('x.chat.connecting') : t('x.chat.waiting')}</p>
          )}
          {!stuck && messages.length > 0 && (
            <button
              type="button"
              className={styles.jump}
              onClick={() => {
                setStuck(true)
              }}
            >
              <ArrowDown size={14} /> {t('x.chat.jump')}
            </button>
          )}
          <p className={styles.footer}>{t('x.chat.readOnly')}</p>
        </div>
      )}
    </section>
  )
}
