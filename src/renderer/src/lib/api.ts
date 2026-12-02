import type { TubesAPI } from '@shared/ipc'
export { cleanIpcError } from '@shared/ipc'

/** Typed bridge to the main process. Always use this instead of window.tubes directly. */
export const api: TubesAPI = window.tubes
