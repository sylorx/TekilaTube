import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { normalizeImageUrl } from '../lib/thumbnails'
import styles from './Avatar.module.css'

export interface AvatarProps {
  src?: string
  name: string
  size?: number
  className?: string
  /** square with rounded corners instead of a circle */
  square?: boolean
}

function initials(name: string): string {
  const clean = name.replace(/^@/, '').trim()
  if (!clean) return '?'
  const words = clean.split(/\s+/).filter(Boolean)
  const first = Array.from(words[0] ?? '')[0] ?? ''
  const second = words.length > 1 ? (Array.from(words[words.length - 1])[0] ?? '') : ''
  return (first + second).toLocaleUpperCase('tr-TR')
}

function hash(s: string): number {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  return Math.abs(h)
}

/** Round avatar with a lazy-loaded image and an initials fallback tinted from the theme accents. */
export default function Avatar({ src, name, size = 36, className, square }: AvatarProps): ReactNode {
  const url = normalizeImageUrl(src)
  const [failed, setFailed] = useState(false)
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    setFailed(false)
    setLoaded(false)
  }, [url])

  const mix = 25 + (hash(name) % 6) * 12 // 25..85 → blend between accent and secondary
  const style: CSSProperties = {
    width: size,
    height: size,
    fontSize: Math.max(10, Math.round(size * 0.4)),
    '--mix': `${mix}%`
  } as CSSProperties

  return (
    <span className={`${styles.avatar} ${square ? styles.square : ''} ${className ?? ''}`} style={style} title={name} aria-hidden={!name || undefined}>
      {(!url || failed || !loaded) && (
        <span className={styles.initials} aria-hidden="true">
          {initials(name)}
        </span>
      )}
      {url && !failed && (
        <img
          src={url}
          alt=""
          className={`${styles.img} ${loaded ? styles.loaded : ''}`}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          draggable={false}
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
        />
      )}
    </span>
  )
}
