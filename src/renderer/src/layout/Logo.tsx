import type { JSX } from 'react'
import logoUrl from '../assets/logo.png'

interface LogoProps {
  size?: number
  className?: string
  /** decorative logos are hidden from assistive tech */
  title?: string
}

/** TekilaTube mark (sunset squircle, play glyph, lime wedge + agave) — generated with Higgsfield. */
export default function Logo({ size = 28, className, title }: LogoProps): JSX.Element {
  return (
    <img
      src={logoUrl}
      width={size}
      height={size}
      className={className}
      alt={title ?? ''}
      aria-hidden={title ? undefined : true}
      draggable={false}
      style={{ objectFit: 'contain', flexShrink: 0 }}
    />
  )
}
