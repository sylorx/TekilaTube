import { contextBridge, ipcRenderer } from 'electron'
import { API_CHANNELS, EVENT_CHANNELS } from '../shared/ipc'

// Build window.tubes generically from the channel list: "ns:method" -> api.ns.method(...args)
const api: Record<string, unknown> = {}
for (const channel of API_CHANNELS) {
  const [ns, method] = channel.split(':')
  const bucket = (api[ns] ??= {}) as Record<string, unknown>
  bucket[method] = (...args: unknown[]) => ipcRenderer.invoke(channel, ...args)
}
api.on = (event: string, cb: (payload: unknown) => void) => {
  if (!(EVENT_CHANNELS as string[]).includes(event)) throw new Error(`Unknown event ${event}`)
  const listener = (_e: Electron.IpcRendererEvent, payload: unknown) => cb(payload)
  ipcRenderer.on(event, listener)
  return () => ipcRenderer.removeListener(event, listener)
}

contextBridge.exposeInMainWorld('tubes', api)
