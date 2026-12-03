import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { usePlayer } from '../context'
import { SHAKA_VERSION } from '../engine'
import { codecName, formatBitrate } from '../utils'
import styles from './Panels.module.css'

interface Snapshot {
  viewport: string
  resolution: string
  codecs: string
  bitrate: string
  bandwidth: string
  buffer: number
  dropped: string
  latency?: string
}

function bufferedAhead(video: HTMLVideoElement): number {
  const t = video.currentTime
  for (let i = 0; i < video.buffered.length; i++) {
    if (video.buffered.start(i) <= t + 0.1 && video.buffered.end(i) >= t) return Math.max(0, video.buffered.end(i) - t)
  }
  return 0
}

function describeCodecs(raw: string): string {
  if (!raw) return '—'
  return raw
    .split(/[,\s]+/)
    .filter(Boolean)
    .map((c) => `${codecName(c)} (${c})`)
    .join(' · ')
}

/** "Stats for nerds" overlay, refreshed every second. */
export default function StatsOverlay() {
  const { video, engine, details, t, actions, media } = usePlayer()
  const [snap, setSnap] = useState<Snapshot | null>(null)

  useEffect(() => {
    if (!video) return
    const read = (): void => {
      const p = engine.playerRef.current
      const stats = p && engine.source && engine.source.kind !== 'legacy' ? p.getStats() : null
      const quality = typeof video.getVideoPlaybackQuality === 'function' ? video.getVideoPlaybackQuality() : null
      const dpr = window.devicePixelRatio || 1
      const fps = engine.activeQuality?.fps
      let codecs = stats?.currentCodecs ?? ''
      if (!codecs && engine.source?.format?.codecs) codecs = engine.source.format.codecs
      if (!codecs && engine.source?.format?.mimeType) {
        const m = /codecs="([^"]+)"/.exec(engine.source.format.mimeType)
        if (m) codecs = m[1]
      }
      const bitrate = stats?.streamBandwidth || engine.source?.format?.bitrate
      setSnap({
        viewport: `${video.clientWidth}×${video.clientHeight} · ${dpr.toFixed(2)}x`,
        resolution: video.videoWidth ? `${video.videoWidth}×${video.videoHeight}${fps ? ` @ ${Math.round(fps)}` : ''}` : '—',
        codecs: describeCodecs(codecs),
        bitrate: formatBitrate(bitrate),
        bandwidth: formatBitrate(stats?.estimatedBandwidth),
        buffer: bufferedAhead(video),
        dropped: quality
          ? t('player.stats.of', { a: quality.droppedVideoFrames, b: quality.totalVideoFrames })
          : stats
            ? t('player.stats.of', { a: stats.droppedFrames, b: stats.decodedFrames })
            : '—',
        latency: engine.isLive && stats && Number.isFinite(stats.liveLatency) ? `${stats.liveLatency.toFixed(1)} s` : undefined
      })
    }
    read()
    const id = window.setInterval(read, 1000)
    return () => window.clearInterval(id)
  }, [video, engine.playerRef, engine.source, engine.isLive, engine.activeQuality, t])

  const kind = engine.source?.kind.toUpperCase() ?? '—'
  const rows: Array<[string, string]> = snap
    ? [
        [t('player.stats.videoId'), details.id],
        [
          t('player.stats.source'),
          `${kind}${engine.backend ? ` · ${engine.backend}` : ''}${engine.attempt > 0 ? ` · ${t('player.stats.attempt', { n: engine.attempt + 1 })}` : ''}`
        ],
        [t('player.stats.viewport'), snap.viewport],
        [t('player.stats.resolution'), snap.resolution],
        [
          t('player.stats.quality'),
          engine.quality === 'auto'
            ? `${t('player.quality.auto')}${engine.activeQuality ? ` · ${engine.activeQuality.label}` : ''}`
            : (engine.activeQuality?.label ?? engine.quality)
        ],
        [t('player.stats.codecs'), snap.codecs],
        [t('player.stats.bitrate'), snap.bitrate],
        [t('player.stats.bandwidth'), snap.bandwidth],
        [t('player.stats.buffer'), `${snap.buffer.toFixed(1)} s`],
        [t('player.stats.dropped'), snap.dropped],
        [t('player.stats.volume'), `${Math.round((media.muted ? 0 : media.volume) * 100)}% · ${media.rate.toFixed(2)}×`],
        ...(snap.latency ? ([[t('player.stats.latency'), snap.latency]] as Array<[string, string]>) : []),
        [t('player.stats.engine'), `shaka-player ${SHAKA_VERSION}`]
      ]
    : []

  const bufferPct = snap ? Math.min(100, (snap.buffer / 60) * 100) : 0

  return (
    <div className={styles.stats} onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()} role="dialog" aria-label={t('player.stats.title')}>
      <div className={styles.statsHead}>
        <span>{t('player.stats.title')}</span>
        <button type="button" className={styles.iconBtn} onClick={actions.toggleStats} aria-label={t('player.stats.close')}>
          <X size={14} />
        </button>
      </div>
      <dl className={styles.statsGrid}>
        {rows.map(([k, v]) => (
          <div key={k} className={styles.statsRow}>
            <dt>{k}</dt>
            <dd title={v}>{v}</dd>
          </div>
        ))}
      </dl>
      {snap && (
        <div className={styles.statsBar} aria-hidden>
          <span style={{ width: `${bufferPct}%` }} />
        </div>
      )}
    </div>
  )
}
