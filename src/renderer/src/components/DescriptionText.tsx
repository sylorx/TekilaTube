import { Fragment, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { useT } from '../i18n'
import { linkify, type LinkifyToken } from '../lib/format'
import { isYoutubeUrl, parseYoutubeLink, resolveYoutubeRoute } from '../lib/links'
import { SEEK_EVENT } from '../lib/menus'
import { api } from '../lib/api'
import { copyText } from '../lib/clipboard'
import { openContextMenu, toast } from '../store/ui'
import { openElsewhere } from '../store/tabs'
import styles from './DescriptionText.module.css'

export interface DescriptionTextProps {
  text: string
  /** called for timestamps (and links to the same video with ?t=). Without it a `tubes:seek` window event is dispatched. */
  onTimestamp?(seconds: number): void
  /** id of the video this text belongs to: links to the same video with a time jump to that time instead of navigating */
  videoId?: string
  /** clamp to N lines with a "show more" toggle (0 / undefined = no clamp) */
  collapsedLines?: number
  className?: string
}

/** Shortens long URLs for display: "example.com/very/long/pa…". */
function displayUrl(url: string): string {
  let shown = url.replace(/^https?:\/\//i, '').replace(/^www\./i, '')
  if (shown.endsWith('/')) shown = shown.slice(0, -1)
  return shown.length > 60 ? `${shown.slice(0, 57)}…` : shown
}

function emitSeek(seconds: number): void {
  window.dispatchEvent(new CustomEvent<number>(SEEK_EVENT, { detail: seconds }))
}

/**
 * Linkified multi-line text: URLs (YouTube links open in-app, others externally),
 * timestamps (seek), #hashtags (→ /hashtag/x). Preserves line breaks.
 */
export default function DescriptionText({ text, onTimestamp, videoId, collapsedLines, className }: DescriptionTextProps): ReactNode {
  const t = useT()
  const navigate = useNavigate()
  const tokens = useMemo<LinkifyToken[]>(() => linkify(text ?? ''), [text])
  const bodyRef = useRef<HTMLDivElement>(null)
  const [expanded, setExpanded] = useState(false)
  const [overflowing, setOverflowing] = useState(false)
  const clamp = !!collapsedLines && collapsedLines > 0

  useLayoutEffect(() => {
    setExpanded(false)
  }, [text])

  useLayoutEffect(() => {
    const el = bodyRef.current
    if (!clamp || !el) {
      setOverflowing(false)
      return
    }
    const check = (): void => {
      if (expanded) return
      setOverflowing(el.scrollHeight > el.clientHeight + 2)
    }
    check()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(check)
    ro.observe(el)
    return () => ro.disconnect()
  }, [clamp, expanded, tokens])

  const seek = (seconds: number): void => {
    if (onTimestamp) onTimestamp(seconds)
    else emitSeek(seconds)
  }

  const openLink = (url: string, newWindow: boolean): void => {
    const parsed = parseYoutubeLink(url)
    if (parsed) {
      if (!newWindow && parsed.type === 'video' && videoId && parsed.id === videoId) {
        seek(parsed.time ?? 0)
        return
      }
      if (newWindow) openElsewhere(parsed.route)
      else navigate(parsed.route)
      return
    }
    if (isYoutubeUrl(url)) {
      // handles (/@name), /c/name, /user/name… need a lookup
      void resolveYoutubeRoute(url).then((route) => {
        if (!route) void api.app.openExternal(url)
        else if (newWindow) openElsewhere(route)
        else navigate(route)
      })
      return
    }
    void api.app.openExternal(url)
  }

  const onLinkClick = (e: MouseEvent<HTMLAnchorElement>, url: string): void => {
    e.preventDefault()
    openLink(url, e.ctrlKey || e.metaKey || e.shiftKey)
  }

  const onLinkAux = (e: MouseEvent<HTMLAnchorElement>, url: string): void => {
    if (e.button !== 1) return
    e.preventDefault()
    openLink(url, true)
  }

  const onLinkMenu = (e: MouseEvent<HTMLAnchorElement>, url: string): void => {
    openContextMenu(e, [
      { label: t('description.openLink'), onClick: () => openLink(url, false) },
      ...(isYoutubeUrl(url) ? [{ label: t('description.openInNewWindow'), onClick: () => openLink(url, true) }] : []),
      { label: t('description.openExternally'), onClick: () => void api.app.openExternal(url) },
      {
        label: t('description.copyLink'),
        divider: true,
        onClick: () =>
          void copyText(url).then(
            () => toast(t('menu.linkCopied'), { type: 'success', duration: 2500 }),
            () => toast(t('menu.copyFailed'), { type: 'error' })
          )
      }
    ])
  }

  const renderToken = (tok: LinkifyToken, i: number): ReactNode => {
    switch (tok.type) {
      case 'link': {
        const internal = isYoutubeUrl(tok.value)
        return (
          <a
            key={i}
            href={tok.value}
            className={`${styles.link} ${internal ? styles.internal : ''}`}
            title={tok.value}
            onClick={(e) => onLinkClick(e, tok.value)}
            onAuxClick={(e) => onLinkAux(e, tok.value)}
            onContextMenu={(e) => onLinkMenu(e, tok.value)}
            rel="noreferrer noopener"
          >
            {displayUrl(tok.value)}
          </a>
        )
      }
      case 'timestamp':
        return (
          <button
            key={i}
            type="button"
            className={styles.timestamp}
            onClick={() => seek(tok.seconds ?? 0)}
            aria-label={t('description.jumpTo', { time: tok.value })}
          >
            {tok.value}
          </button>
        )
      case 'hashtag': {
        const tag = tok.value.replace(/^#/, '')
        return (
          <Link key={i} to={`/hashtag/${encodeURIComponent(tag)}`} className={styles.hashtag}>
            {tok.value}
          </Link>
        )
      }
      default:
        return <Fragment key={i}>{tok.value}</Fragment>
    }
  }

  if (!text || !text.trim()) {
    return <div className={`${styles.text} ${styles.empty} ${className ?? ''}`}>{t('description.empty')}</div>
  }

  const clamped = clamp && !expanded
  return (
    <div className={`${styles.wrap} ${className ?? ''}`}>
      <div
        ref={bodyRef}
        className={`${styles.text} ${clamped ? styles.clamped : ''}`}
        style={clamped ? { WebkitLineClamp: collapsedLines } : undefined}
      >
        {tokens.map(renderToken)}
      </div>
      {clamp && (overflowing || expanded) && (
        <button type="button" className={styles.toggle} onClick={() => setExpanded((v) => !v)} aria-expanded={expanded}>
          {expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          {expanded ? t('description.showLess') : t('description.showMore')}
        </button>
      )}
    </div>
  )
}
