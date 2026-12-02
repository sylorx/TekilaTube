import type { TubesAPI } from '../../shared/ipc'

/**
 * A YouTube data backend. Implemented by:
 *   - local.ts      (youtubei.js / Innertube, default)
 *   - invidious.ts  (Invidious REST API, fallback / optional)
 * youtube/index.ts routes every call to the backend chosen in settings and,
 * when settings.backendFallback is true, retries on the other backend on error.
 */
export type YoutubeBackend = Omit<TubesAPI['yt'], 'resetSession'>
