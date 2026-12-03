import { useId, type JSX } from 'react'

interface LogoProps {
  size?: number
  className?: string
  /** decorative logos are hidden from assistive tech */
  title?: string
}

/** Tubes mark: a soft squircle in an accent→secondary gradient with a rounded play glyph. */
export default function Logo({ size = 28, className, title }: LogoProps): JSX.Element {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const grad = `tubes-logo-grad-${uid}`
  const shine = `tubes-logo-shine-${uid}`
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 48 48"
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
    >
      <defs>
        <linearGradient id={grad} x1="4" y1="4" x2="44" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0" style={{ stopColor: 'var(--accent)' }} />
          <stop offset="1" style={{ stopColor: 'var(--secondary)' }} />
        </linearGradient>
        <linearGradient id={shine} x1="24" y1="2" x2="24" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.32" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path
        d="M24 3c11.6 0 16.6 1.2 18.7 3.3C44.8 8.4 46 13.4 46 24s-1.2 15.6-3.3 17.7C40.6 43.8 35.6 45 24 45S7.4 43.8 5.3 41.7C3.2 39.6 2 34.6 2 24S3.2 8.4 5.3 6.3C7.4 4.2 12.4 3 24 3Z"
        fill={`url(#${grad})`}
      />
      <path
        d="M24 3c11.6 0 16.6 1.2 18.7 3.3C44.8 8.4 46 13.4 46 24H2C2 13.4 3.2 8.4 5.3 6.3 7.4 4.2 12.4 3 24 3Z"
        fill={`url(#${shine})`}
      />
      <path
        d="M19.2 15.6c0-1.9 2.1-3.1 3.7-2.1l11.3 7.1c1.6 1 1.6 3.4 0 4.4L22.9 32.1c-1.6 1-3.7-.2-3.7-2.1V15.6Z"
        fill="#ffffff"
      />
      <rect x="12" y="15" width="3.2" height="16.5" rx="1.6" fill="#ffffff" opacity="0.72" />
    </svg>
  )
}
