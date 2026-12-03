import { useEffect, type ReactNode } from 'react'
import { useSetting } from '../store/settings'
import { useDynamicAccent } from '../store/dynamicAccent'
import { playerBridge, usePlayerStore } from '../player/store'

// Samples the playing video frame and tints the accent color with its most
// vibrant hue. Needs the CORS-clean video element (crossOrigin="anonymous").

function hsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255
  g /= 255
  b /= 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  h *= 60
  return [h, s, l]
}

function hslToHex(h: number, s: number, l: number): string {
  const k = (n: number): number => (n + h / 30) % 12
  const a = s * Math.min(l, 1 - l)
  const f = (n: number): number => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))
  return '#' + [f(0), f(8), f(4)].map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('')
}

export function vibrantColor(video: HTMLVideoElement): string | null {
  if (!video.videoWidth || video.readyState < 2) return null
  const canvas = document.createElement('canvas')
  canvas.width = 48
  canvas.height = 27
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  try {
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
    // 24 hue buckets weighted by saturation and mid lightness
    const buckets = Array.from({ length: 24 }, () => ({ w: 0, s: 0, l: 0 }))
    for (let i = 0; i < data.length; i += 4) {
      const [h, s, l] = hsl(data[i], data[i + 1], data[i + 2])
      if (s < 0.25 || l < 0.15 || l > 0.85) continue
      const w = s * (1 - Math.abs(l - 0.5) * 1.6)
      const b = buckets[Math.floor(h / 15) % 24]
      b.w += w
      b.s += s * w
      b.l += l * w
    }
    let best = -1
    for (let i = 0; i < 24; i++) if (buckets[i].w > (best < 0 ? 0 : buckets[best].w)) best = i
    if (best < 0 || buckets[best].w < 6) return null
    const b = buckets[best]
    const s = Math.min(0.9, Math.max(0.55, b.s / b.w))
    const l = Math.min(0.62, Math.max(0.48, b.l / b.w))
    return hslToHex(best * 15 + 7.5, s, l)
  } catch {
    return null // tainted canvas
  }
}

export default function CoverAccent(): ReactNode {
  const enabled = useSetting('accentFromVideo')
  const videoId = usePlayerStore((s) => s.current?.details.id)

  useEffect(() => {
    if (!enabled || !videoId) {
      useDynamicAccent.setState({ color: null })
      return
    }
    let tries = 0
    const sample = (): void => {
      const v = playerBridge.video
      const c = v ? vibrantColor(v) : null
      if (c) useDynamicAccent.setState({ color: c })
      else if (tries++ < 6) timer = setTimeout(sample, 2500)
    }
    let timer = setTimeout(sample, 2000)
    // re-sample once a bit later for videos with dark intros
    const later = setTimeout(sample, 20_000)
    return () => {
      clearTimeout(timer)
      clearTimeout(later)
    }
  }, [enabled, videoId])

  useEffect(() => () => useDynamicAccent.setState({ color: null }), [])
  return null
}
