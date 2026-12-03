import type { CSSProperties, ReactNode } from 'react'
import { contrastText } from '../../styles/themes'
import { profileInitial } from '../../layout/ProfileSwitcher'
import styles from './ProfileAvatar.module.css'

export interface ProfileAvatarProps {
  name: string
  color: string
  size?: number
  className?: string
  ring?: boolean
}

/** Colored circle with the profile's first letter (text color picked for contrast). */
export default function ProfileAvatar({ name, color, size = 48, className, ring }: ProfileAvatarProps): ReactNode {
  let fg = '#ffffff'
  try {
    fg = contrastText(color)
  } catch {
    // invalid color strings keep white text
  }
  const style: CSSProperties = {
    width: size,
    height: size,
    fontSize: Math.round(size * 0.42),
    background: color,
    color: fg
  }
  return (
    <span className={`${styles.avatar} ${ring ? styles.ring : ''} ${className ?? ''}`} style={style} aria-hidden="true">
      {profileInitial(name)}
    </span>
  )
}
