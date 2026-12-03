import { resolve } from 'path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'

/**
 * Dev-only CSP relaxation. @vitejs/plugin-react injects an inline module script
 * (the React Refresh preamble) into index.html during `electron-vite dev`, and
 * the HMR client needs a websocket. The production CSP (`script-src 'self'`)
 * would block both, so only while serving we allow inline scripts and ws:.
 * Built output keeps the strict policy from src/renderer/index.html.
 */
function devCsp(): Plugin {
  return {
    name: 'tubes:dev-csp',
    apply: 'serve',
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        return html
          .replace("script-src 'self'", "script-src 'self' 'unsafe-inline'")
          .replace(/connect-src ([^;"]*)/, 'connect-src $1 ws: http://localhost:* http://127.0.0.1:*')
      }
    }
  }
}

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    resolve: { alias: { '@shared': resolve('src/shared') } }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    resolve: { alias: { '@shared': resolve('src/shared') } }
  },
  renderer: {
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer/src'),
        '@shared': resolve('src/shared')
      }
    },
    plugins: [react(), devCsp()]
  }
})
