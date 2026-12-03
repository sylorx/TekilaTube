import { useEffect, useRef } from 'react'
import { cx } from '../utils'
import styles from './Panels.module.css'

const W = 48
const H = 27

/**
 * Ambient mode: a tiny canvas sampled from the video every ~500 ms, scaled up and
 * blurred behind the player so the page picks up the video's colors.
 */
export default function AmbientGlow({ video, active }: { video: HTMLVideoElement | null; active: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !video || !active) return
    const ctx = canvas.getContext('2d', { alpha: false })
    if (!ctx) return
    let disposed = false
    const draw = (): void => {
      if (disposed || video.readyState < 2 || video.videoWidth === 0) return
      try {
        ctx.drawImage(video, 0, 0, W, H)
      } catch {
        /* frame not decodable yet */
      }
    }
    const clear = (): void => {
      ctx.fillStyle = '#000'
      ctx.fillRect(0, 0, W, H)
    }
    const id = window.setInterval(() => {
      if (!video.paused && document.visibilityState === 'visible') draw()
    }, 500)
    video.addEventListener('seeked', draw)
    video.addEventListener('loadeddata', draw)
    video.addEventListener('emptied', clear)
    draw()
    return () => {
      disposed = true
      window.clearInterval(id)
      video.removeEventListener('seeked', draw)
      video.removeEventListener('loadeddata', draw)
      video.removeEventListener('emptied', clear)
    }
  }, [video, active])

  return <canvas ref={canvasRef} width={W} height={H} className={cx(styles.ambient, active && styles.ambientOn)} aria-hidden />
}
