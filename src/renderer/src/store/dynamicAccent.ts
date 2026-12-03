import { create } from 'zustand'

/** runtime accent override (e.g. sampled from the playing video); never persisted */
export const useDynamicAccent = create<{ color: string | null }>(() => ({ color: null }))
