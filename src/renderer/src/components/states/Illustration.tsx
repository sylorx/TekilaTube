import type { ReactNode } from 'react'
import subscriptions from '../../assets/art/empty-subscriptions.webp'
import history from '../../assets/art/empty-history.webp'
import search from '../../assets/art/empty-search.webp'
import library from '../../assets/art/empty-library.webp'
import error from '../../assets/art/error-offline.webp'
import styles from './States.module.css'

/** TekilaTube brand illustrations (generated with Higgsfield). */
export const ART = { subscriptions, history, search, library, error } as const
export type ArtName = keyof typeof ART

export default function Illustration({ name, compact }: { name: ArtName; compact?: boolean }): ReactNode {
  return (
    <img
      src={ART[name]}
      alt=""
      aria-hidden="true"
      draggable={false}
      className={`${styles.art} ${compact ? styles.artCompact : ''}`}
    />
  )
}
