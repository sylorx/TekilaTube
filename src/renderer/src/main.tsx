import './styles/global.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { api, cleanIpcError } from './lib/api'
import { useSettingsStore } from './store/settings'
import { useLibrary } from './store/library'
import { applyCachedTheme } from './styles/themes'
import Splash from './layout/Splash'
import App from './App'

// Paint the splash in the last used theme (no dark flash for light themes).
applyCachedTheme()

const container = document.getElementById('root')
if (!container) throw new Error('#root element missing')
const root = createRoot(container)

// Keep settings in sync when another window (or main) changes them.
try {
  api.on('settings:changed', (settings) => {
    if (settings && typeof settings === 'object') useSettingsStore.setState({ settings, loaded: true })
  })
  // Library edits made in another window (subscriptions, playlists, history…)
  api.on('library:changed', (data) => {
    if (data && typeof data === 'object' && Array.isArray(data.profiles)) useLibrary.setState({ data })
  })
} catch (err) {
  console.error('[TekilaTube] cannot subscribe to settings changes', err)
}

async function boot(): Promise<void> {
  root.render(<Splash />)
  try {
    await Promise.all([useSettingsStore.getState().load(), useLibrary.getState().load()])
    root.render(
      <StrictMode>
        <App />
      </StrictMode>
    )
  } catch (err) {
    console.error('[TekilaTube] boot failed', err)
    root.render(<Splash error={cleanIpcError(err)} onRetry={() => void boot()} />)
  }
}

void boot()
