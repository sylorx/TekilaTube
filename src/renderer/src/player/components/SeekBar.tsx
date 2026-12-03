import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { usePlayer } from '../context'
import { useTools } from '../tools'
import { chapterAt, clamp, clipToSegment, cx, formatTime, storyboardFrame } from '../utils'
import styles from './SeekBar.module.css'

interface Segment {
  start: number
  end: number
  title?: string
}

const PREVIEW_WIDTH = 176

export default function SeekBar(): React.JSX.Element | null {
  const { video, details, engine, sponsor, settings, t, chapters, actions, media } = usePlayer()
  const barRef = useRef<HTMLDivElement>(null)
  const fillRefs = useRef<Array<HTMLDivElement | null>>([])
  const thumbRef = useRef<HTMLDivElement>(null)
  const [buffered, setBuffered] = useState<Array<[number, number]>>([])
  const [hover, setHover] = useState<{ time: number; x: number } | null>(null)
  const [drag, setDrag] = useState<number | null>(null)
  const lastSeekRef = useRef(0)

  const live = engine.isLive
  const range = engine.seekRange()
  const rangeStart = range.start
  const rangeEnd = Math.max(range.end, rangeStart + 0.001)
  const total = rangeEnd - rangeStart

  const segments: Segment[] = useMemo(() => {
    if (!live && settings.showChaptersOnBar && chapters.length > 1) {
      return chapters.map((c) => ({ start: c.start, end: c.end, title: c.title }))
    }
    return [{ start: rangeStart, end: rangeEnd }]
  }, [live, settings.showChaptersOnBar, chapters, rangeStart, rangeEnd])

  // Buffered ranges
  useEffect(() => {
    if (!video) return
    const read = (): void => {
      const out: Array<[number, number]> = []
      for (let i = 0; i < video.buffered.length; i++) out.push([video.buffered.start(i), video.buffered.end(i)])
      setBuffered((prev) => (prev.length === out.length && prev.every((r, i) => r[0] === out[i][0] && Math.abs(r[1] - out[i][1]) < 0.5) ? prev : out))
    }
    const id = window.setInterval(read, 1000)
    video.addEventListener('progress', read)
    video.addEventListener('emptied', read)
    read()
    return () => {
      window.clearInterval(id)
      video.removeEventListener('progress', read)
      video.removeEventListener('emptied', read)
    }
  }, [video])

  // Smooth progress (rAF, no React re-render per frame)
  const paint = useCallback(
    (time: number) => {
      segments.forEach((seg, i) => {
        const el = fillRefs.current[i]
        if (!el) return
        const len = seg.end - seg.start
        const p = len > 0 ? clamp((time - seg.start) / len, 0, 1) : 0
        el.style.transform = `scaleX(${p})`
      })
      if (thumbRef.current) thumbRef.current.style.left = `${clamp(((time - rangeStart) / total) * 100, 0, 100)}%`
    },
    [segments, rangeStart, total]
  )

  useEffect(() => {
    if (!video) return
    let raf = 0
    const loop = (): void => {
      paint(drag ?? video.currentTime)
      raf = requestAnimationFrame(loop)
    }
    if (!video.paused || drag !== null) raf = requestAnimationFrame(loop)
    else paint(video.currentTime)
    return () => cancelAnimationFrame(raf)
  }, [video, paint, drag, media.paused, media.currentTime])

  const timeFromClientX = useCallback(
    (clientX: number): { time: number; x: number } => {
      const el = barRef.current
      if (!el) return { time: 0, x: 0 }
      const rect = el.getBoundingClientRect()
      const x = clamp(clientX - rect.left, 0, rect.width)
      return { time: rangeStart + (rect.width > 0 ? x / rect.width : 0) * total, x }
    },
    [rangeStart, total]
  )

  const onPointerDown = (e: PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    const { time } = timeFromClientX(e.clientX)
    setDrag(time)
    actions.setControlsLocked(true)
  }
  const onPointerMove = (e: PointerEvent<HTMLDivElement>): void => {
    const pos = timeFromClientX(e.clientX)
    setHover(pos)
    if (drag !== null) {
      setDrag(pos.time)
      const now = performance.now()
      if (now - lastSeekRef.current > 120 && video) {
        lastSeekRef.current = now
        video.currentTime = pos.time
      }
    }
  }
  const finishDrag = (e: PointerEvent<HTMLDivElement>): void => {
    if (drag === null) return
    const { time } = timeFromClientX(e.clientX)
    actions.seek(time)
    setDrag(null)
    actions.setControlsLocked(false)
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    const step = settings.seekStepSeconds || 5
    let handled = true
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') actions.seekBy(-step, true)
    else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') actions.seekBy(step, true)
    else if (e.key === 'PageDown') actions.seekBy(-step * 2, true)
    else if (e.key === 'PageUp') actions.seekBy(step * 2, true)
    else if (e.key === 'Home') actions.seek(rangeStart)
    else if (e.key === 'End' && !live) actions.seek(Math.max(rangeStart, rangeEnd - 1))
    else handled = false
    if (handled) {
      e.preventDefault()
      e.stopPropagation()
    }
  }

  const shownTime = drag ?? hover?.time ?? null
  const shownX = drag !== null && barRef.current ? ((drag - rangeStart) / total) * barRef.current.clientWidth : (hover?.x ?? 0)
  const chapterTitle = shownTime !== null && segments.length > 1 ? chapterAt(chapters, shownTime)?.title : undefined
  const frame =
    shownTime !== null && settings.enableStoryboardPreview && !live
      ? storyboardFrame(details.storyboard, shownTime, details.duration || rangeEnd)
      : null
  const scale = frame ? PREVIEW_WIDTH / frame.width : 1
  const barWidth = barRef.current?.clientWidth ?? 0
  const tooltipWidth = frame ? PREVIEW_WIDTH : 120
  const tooltipLeft = clamp(shownX, tooltipWidth / 2, Math.max(tooltipWidth / 2, barWidth - tooltipWidth / 2))
  const hoverTimeLabel =
    shownTime === null ? '' : live ? `-${formatTime(Math.max(0, rangeEnd - shownTime))}` : formatTime(shownTime - rangeStart)

  const currentTime = media.currentTime
  const colors = settings.sponsorBlockColors
  const ab = useTools((s) => s.ab)
  const pct = (time: number): number => clamp(((time - rangeStart) / (total || 1)) * 100, 0, 100)
  const markerSegments = sponsor.segments.filter((s) => s.actionType !== 'poi' && s.actionType !== 'full')
  const poi = sponsor.poi

  if (total <= 0.01 && !live) return null

  return (
    <div
      className={cx(styles.root, (hover || drag !== null) && styles.active, drag !== null && styles.dragging)}
      onPointerLeave={() => setHover(null)}
    >
      <div
        ref={barRef}
        className={styles.hitbox}
        role="slider"
        tabIndex={0}
        aria-label={t('player.seek')}
        aria-valuemin={0}
        aria-valuemax={Math.round(total)}
        aria-valuenow={Math.round(currentTime - rangeStart)}
        aria-valuetext={live ? t('player.live') : `${formatTime(currentTime - rangeStart)} / ${formatTime(total)}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        onKeyDown={onKeyDown}
      >
        <div className={styles.track}>
          {segments.map((seg, i) => {
            const isHovered = shownTime !== null && shownTime >= seg.start && shownTime < seg.end
            const hoverClip = shownTime !== null ? clipToSegment(seg.start, shownTime, seg.start, seg.end) : null
            return (
              <div
                key={`${seg.start}-${i}`}
                className={cx(styles.segment, isHovered && segments.length > 1 && styles.segmentHover)}
                style={{ flexGrow: Math.max(0.0001, seg.end - seg.start) }}
              >
                {buffered.map(([a, b], bi) => {
                  const c = clipToSegment(a, b, seg.start, seg.end)
                  return c ? <div key={bi} className={styles.buffered} style={{ left: `${c.left}%`, width: `${c.width}%` }} /> : null
                })}
                {hoverClip && <div className={styles.hoverFill} style={{ left: `${hoverClip.left}%`, width: `${hoverClip.width}%` }} />}
                {markerSegments.map((s) => {
                  const c = clipToSegment(s.start, s.end, seg.start, seg.end)
                  return c ? (
                    <div
                      key={s.uuid}
                      className={styles.sponsor}
                      style={{ left: `${c.left}%`, width: `${c.width}%`, background: colors[s.category] }}
                    />
                  ) : null
                })}
                <div
                  ref={(el) => {
                    fillRefs.current[i] = el
                  }}
                  className={styles.fill}
                />
              </div>
            )
          })}
        </div>
        {ab.a !== null && total > 0 && (
          <>
            {ab.b !== null && <div className={styles.abRange} style={{ left: `${pct(ab.a)}%`, width: `${pct(ab.b) - pct(ab.a)}%` }} />}
            <div className={styles.abMark} style={{ left: `${pct(ab.a)}%` }} />
            {ab.b !== null && <div className={styles.abMark} style={{ left: `${pct(ab.b)}%` }} />}
          </>
        )}
        {poi && total > 0 && (
          <div
            className={styles.poi}
            style={{ left: `${clamp(((poi.start - rangeStart) / total) * 100, 0, 100)}%`, background: colors.poi_highlight }}
            title={t('player.sb.cat.poi_highlight')}
          />
        )}
        <div ref={thumbRef} className={styles.thumb} />
      </div>

      {shownTime !== null && (
        <div className={styles.tooltip} style={{ left: tooltipLeft }} aria-hidden>
          {frame && (
            <div
              className={styles.preview}
              style={{
                width: PREVIEW_WIDTH,
                height: Math.round(frame.height * scale),
                backgroundImage: `url("${frame.url}")`,
                backgroundSize: `${frame.sheetWidth * scale}px ${frame.sheetHeight * scale}px`,
                backgroundPosition: `-${frame.x * scale}px -${frame.y * scale}px`
              }}
            />
          )}
          {chapterTitle && <div className={styles.chapter}>{chapterTitle}</div>}
          <div className={styles.time}>{hoverTimeLabel}</div>
        </div>
      )}
    </div>
  )
}
