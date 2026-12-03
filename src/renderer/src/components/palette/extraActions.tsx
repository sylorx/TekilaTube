import type { NavigateFunction } from 'react-router-dom'
import type { useT } from '../../i18n'
import type { PaletteItem } from './CommandPalette'

type Extra = (t: ReturnType<typeof useT>, group: string, navigate: NavigateFunction) => PaletteItem[]
const providers: Extra[] = []

/** other features (tabs, TV mode…) register palette actions here */
export function registerPaletteActions(fn: Extra): void {
  providers.push(fn)
}

export function paletteExtraActions(t: ReturnType<typeof useT>, group: string, navigate: NavigateFunction): PaletteItem[] {
  return providers.flatMap((p) => p(t, group, navigate))
}
