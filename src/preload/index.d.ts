import type { TubesAPI } from '../shared/ipc'

declare global {
  interface Window {
    tubes: TubesAPI
  }
}
export {}
