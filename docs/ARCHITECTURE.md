# TekilaTube — Architecture & Contracts

TekilaTube is a privacy-first desktop YouTube client (FreeTube-like) built with
**Electron 41 + electron-vite 6 + Vite 8 + React 19 + TypeScript 5.9 + zustand 5**.
UI language default is **Turkish** (English also supported through i18n).

Several agents build this project in parallel. **Only edit files you own.**
If you need something from a file you don't own, code against the contract
below; if the contract is missing something small, implement a local helper in
your own files instead of editing someone else's.

Already written (read them, do NOT rewrite): `src/shared/types.ts`,
`src/shared/settings.ts`, `src/shared/ipc.ts`, `src/preload/*`,
`src/renderer/src/lib/api.ts`, `src/renderer/src/store/settings.ts`,
`src/renderer/src/store/library.ts`, `src/renderer/src/i18n/index.ts`,
`src/renderer/src/routes.tsx`, `src/main/youtube/backend.ts`, configs.

Dependencies already installed (do NOT run npm install): youtubei.js 18.3,
@ghostery/adblocker-electron 2.20, cross-fetch, shaka-player 5.3, zustand,
lucide-react (icons), react-router-dom 7, bgutils-js, jsdom, ffmpeg-static, mux.js (for shaka HLS TS transmuxing: `import muxjs from "mux.js"; (window as any).muxjs = muxjs` before loading shaka).

Type-check commands: `npx tsc --noEmit -p tsconfig.node.json` (main/preload/shared)
and `npx tsc --noEmit -p tsconfig.web.json` (renderer). Other agents are writing
files at the same time, so errors in files you don't own are expected — only fix
your own. Never run `npm run dev`/electron (other agents share the machine).

---------------------------------------------------------------------------
## Main process (`src/main`, Node + Electron APIs)

### Verified facts about YouTube access on this machine (Dec 2026)
- Node's built-in fetch fails on youtube.com with `UND_ERR_HEADERS_OVERFLOW`.
  **Use Electron's `net.fetch` / `session.fetch`** (Chromium network stack) for
  every HTTP request in main. It also respects the configured proxy.
- youtubei.js 18 needs a JS evaluator for deciphering:
  `Platform.shim.eval = (data, env) => new Function(data.output)()`
  (import `Platform` from 'youtubei.js'). Without it: "you must provide your own JavaScript evaluator".
- Innertube.create({ retrieve_player: true, generate_session_locally: true, lang, location, cache, fetch })
- Client results for `getInfo(id, { client })` (Rick Astley test):
  - `IOS`: OK, 24 adaptive formats all with direct URLs, `toDash()` works, `hls_manifest_url` present. **Best primary client.**
  - `WEB`/`MWEB`/`ANDROID`: adaptive formats mostly have no URL (SABR only) → only a single muxed itag 18 (360p) has a URL.
  - `TV`: UNPLAYABLE. `WEB_EMBEDDED`: "video unavailable".
  - Recommended order: IOS (dash) → ANDROID/MWEB muxed itag 18 → Invidious.
- Stream host fallback (IMPORTANT): the user's ISP cache node
  (e.g. `rr1---sn-u0g3oxu-5nge.googlevideo.com`) TIMES OUT, but the alternate node
  listed in the URL's `mn` query param works: `mn=sn-u0g3oxu-5nge,sn-2oh0j5-54` →
  `rr{fvip}---sn-2oh0j5-54.googlevideo.com` returned 206. So when
  `settings.streamHostFallback` is on, probe the host (`/generate_204`, ~3s timeout,
  cache result per host for 10 min) and rewrite all stream URLs to the first
  working host among [original, ...mn alternates]. Apply to DASH manifest URLs
  via `info.toDash({ url_transformer })` (check the actual signature in
  node_modules/youtubei.js/dist/src) and to plain format URLs.
- Parser warnings are noisy: `Log.setLevel(Log.Level.NONE)` (or ERROR).

### Module ownership & exports
| File | Owner | Exports (contract) |
|---|---|---|
| `main/index.ts` | infra | app lifecycle, BrowserWindow (frameless, `titleBarStyle:'hidden'` when settings.titleBarStyle==='custom'), single-instance lock, deep links, registers all IPC by calling `registerYoutubeIpc()`, `registerStoreIpc()`, etc. Loads `process.env.ELECTRON_RENDERER_URL` in dev, else `out/renderer/index.html`. contextIsolation on, sandbox off (preload uses require), preload `out/preload/index.js` (electron-vite outputs `.js` for CJS preload — check `out/preload` after build; use `join(__dirname, '../preload/index.js')` and fall back to `.mjs`). |
| `main/store.ts` | infra | `getSettings(): Settings`, `setSettings(patch: Partial<Settings>): Settings`, `onSettingsChanged(cb: (s: Settings, prev: Settings) => void): void`, `getLibrary()`, `setLibrary()`, `cacheGet/cacheSet`, `registerStoreIpc(): void`. JSON files in `app.getPath('userData')`, atomic writes (write tmp + rename). Broadcasts `settings:changed`. |
| `main/network.ts` | infra | `installNetworkHooks(ses: Session): void` — the ONLY place that registers `ses.webRequest.*` listeners (Electron allows one listener per event!). Composes: adblock match (from adblock.ts), googlevideo/ytimg request header fixes (Origin/Referer → https://www.youtube.com), CORS response headers for googlevideo (`Access-Control-Allow-Origin` echo origin / `*`, expose Content-Length/Range), tracking-param stripping. `applyProxy(enabled, url)` sets proxy on default + api sessions. |
| `main/adblock.ts` | infra | uBlock Origin filter lists via `@ghostery/adblocker-electron` `ElectronBlocker` (`fromLists` with uBO list URLs; cache serialized engine in userData). Do NOT call `enableBlockingInSession` — expose `matchRequest(details)` used by network.ts. Plus cosmetic filtering for in-app web contents if feasible. Lists: ubo-filters, ubo-privacy, ubo-badware, ubo-unbreak, ubo-quick-fixes, easylist, easyprivacy, peter-lowe (+ optional: ubo-annoyances, easylist-cookie, adguard-base, turkish list). |
| `main/sponsorblock.ts`, `main/dearrow.ts`, `main/ryd.ts` | infra | SponsorBlock (`/api/skipSegments/<sha256 prefix 4>?categories=[...]&actionTypes=[...]` when privacy hash on), DeArrow (`https://sponsor.ajay.app/api/branding?videoID=`, thumbnails `https://dearrow-thumb.ajay.app/api/v1/getThumbnail?videoID=&time=`), Return YouTube Dislike (`https://returnyoutubedislikeapi.com/votes?videoId=`). Cache results in memory. |
| `main/downloads.ts` | infra | queue, progress events (`downloads:update`), uses `getBackend().streams(id)` from youtube/index.ts; muxes best video+audio with `ffmpeg-static` (spawn) for video downloads; audio-only saves m4a/webm (or converts to mp3 via ffmpeg). Note: in a packaged app the ffmpeg path contains `app.asar` → replace with `app.asar.unpacked`. |
| `main/youtube/client.ts, local.ts, mappers.ts, streams.ts, index.ts` | yt-local | `index.ts`: `registerYoutubeIpc(): void`, `getBackend(): YoutubeBackend` (router with fallback), `resetInnertube(): Promise<void>`. `streams.ts` contains the host fallback + DASH generation. Innertube uses `session.fromPartition('persist:yt-api').fetch` (bypasses adblock hooks, still proxied). |
| `main/youtube/streamProxy.ts` | yt-local | `STREAM_SCHEME_PRIVILEGE: Electron.CustomScheme` (scheme `tubes-stream`, privileges: standard, secure, supportFetchAPI, corsEnabled, stream, bypassCSP) and `registerStreamProtocol(): void`. URL form `tubes-stream://proxy/?u=<encodeURIComponent(url)>`: main fetches the target via net (with host fallback + Range passthrough), and for HLS playlists (`.m3u8`, `application/vnd.apple.mpegurl`) rewrites every URI line / `URI="..."` attribute to tubes-stream URLs (so live/HLS works even when the ISP cache node is down). infra's `main/index.ts` MUST call `protocol.registerSchemesAsPrivileged([STREAM_SCHEME_PRIVILEGE])` before `app.ready` and `registerStreamProtocol()` after it. CSP in `src/renderer/index.html` already allows `tubes-stream:`. |
| `main/youtube/invidious.ts` | invidious | `createInvidiousBackend(getInstance: () => string): YoutubeBackend` |

Main ↔ renderer IPC contract: `src/shared/ipc.ts` (`TubesAPI`, `API_CHANNELS`).
Every channel in `API_CHANNELS` MUST get an `ipcMain.handle` — the yt-local agent
registers all `yt:*`, the infra agent registers everything else.

---------------------------------------------------------------------------
## Renderer (`src/renderer/src`, React 19, HashRouter)

Rules:
- Styling: **CSS Modules** next to the component (`Foo.tsx` + `Foo.module.css`).
  Global styles only in `styles/` (foundation-shell owns it). Use ONLY the CSS
  variables below for colors/radii/spacing so every theme & customization works.
- Icons: `lucide-react`.
- Text: **every user-visible string goes through `useT()`** from `../i18n`.
  Each area owns its own dictionary file `i18n/locales/<area>.ts` (tr + en).
- Data access only through `api` from `lib/api.ts`. Show errors with
  `cleanIpcError(err)`.
- Links: `<Link to="/watch/ID">` etc. (paths in `routes.tsx`).
- Respect distraction-free settings (`hideViewCounts`, `hideComments`, …) where relevant.
- No `any` unless unavoidable. Strict TS.

### CSS variables (set on `:root` by ThemeEngine — foundation-shell)
Colors: `--bg` (app background), `--surface` (cards/panels), `--surface-2`
(inputs, hovered rows), `--surface-hover`, `--overlay` (modal backdrop),
`--text`, `--text-muted`, `--text-faint`, `--border`, `--accent`,
`--accent-hover`, `--accent-contrast` (text on accent), `--accent-soft`
(accent ~15% alpha background), `--secondary`, `--secondary-soft`, `--danger`,
`--success`, `--warning`, `--player-accent`.
Shape/spacing: `--radius`, `--radius-sm`, `--radius-lg`, `--radius-pill`,
`--radius-thumb` (0 when roundedThumbnails off), `--gap` (grid gap from density),
`--pad` (panel padding from density), `--space-1`…`--space-6` (4,8,12,16,24,32px scaled).
Typography: `--font`, `--font-mono`, `--fs-xs`, `--fs-sm`, `--fs-md`, `--fs-lg`,
`--fs-xl`, `--fs-xxl` (derived from baseFontSize).
Layout: `--card-min` (px), `--grid-cols` (number or `auto-fill`),
`--sidebar-width`, `--sidebar-collapsed-width`, `--topbar-height`,
`--titlebar-height` (0 when native), `--content-max` (max page width).
Effects: `--shadow-sm`, `--shadow`, `--shadow-lg`, `--blur` (e.g. `12px`, `0px` when off),
`--glass` (semi-transparent surface for glass cards), `--transition` (e.g. `160ms ease`,
`0ms` when animations off), `--card-bg`, `--card-border`, `--card-shadow` (from cardStyle).
Body classes: `density-compact|comfortable|spacious`, `no-animations`, `layout-grid|layout-list`,
`theme-<mode>`.

### Shared renderer modules — owner: foundation-components (`components/`, `lib/`, `store/ui.ts`)
```ts
// lib/format.ts
formatDuration(seconds: number): string            // 3:05, 1:02:03
formatCount(n?: number, lang?: Language): string    // 1,2 B / 3,4 Mn (compact, locale aware)
formatDate(ms: number, lang?: Language): string
timeAgo(ms: number, lang?: Language): string
parseTimestamp(text: string): number | null         // "1:23" -> 83
linkify(text: string): Array<{type:'text'|'link'|'timestamp'|'hashtag', value: string, seconds?: number}>
sentenceCase(title: string): string                  // de-clickbait ALL CAPS

// lib/thumbnails.ts
bestThumbnail(thumbs: Thumbnail[] | undefined, minWidth?: number): string | undefined
videoThumbnail(id: string, q?: 'default'|'mq'|'hq'|'sd'|'maxres'): string  // i.ytimg.com
thumbnailForPreference(id: string, pref: ThumbnailPreference, fallback?: string): string | undefined // start/middle/end = /1.jpg /2.jpg /3.jpg

// lib/useAsync.ts
useAsync<T>(fn: () => Promise<T>, deps: unknown[]): { data?: T; error?: string; loading: boolean; reload(): void }
usePaged<T>(first: () => Promise<{items:T[];continuation?:string}>, next: (token: string) => Promise<{items:T[];continuation?:string}>, deps: unknown[])
  : { items: T[]; loading: boolean; loadingMore: boolean; error?: string; hasMore: boolean; loadMore(): void; reload(): void }

// lib/filters.ts
useContentFilter(): (item: FeedItem) => boolean   // hideShorts/hideLive/hideUpcoming/hideWatched/blocked channels/blockedKeywords
filterFeed(items: FeedItem[], keep: (i: FeedItem) => boolean): FeedItem[] // recurses into shelves

// lib/branding.ts — DeArrow + clickbait handling
useVideoTitle(video: {id: string; title: string}): string
useVideoThumbnail(video: {id: string; thumbnails: Thumbnail[]}): string | undefined

// lib/clipboard.ts
copyText(text: string): Promise<void>

// store/ui.ts (zustand)
toast(message: string, opts?: { type?: 'info'|'success'|'error'|'warning'; duration?: number; action?: { label: string; onClick(): void } }): void
openAddToPlaylist(video: VideoSummary | Omit<VideoSummary,'kind'>): void
openContextMenu(e: {clientX:number; clientY:number}, items: MenuItem[]): void
interface MenuItem { label: string; icon?: ReactNode; onClick?(): void; danger?: boolean; divider?: boolean; disabled?: boolean }
confirmDialog(opts: { title: string; message?: string; confirmLabel?: string; danger?: boolean }): Promise<boolean>
```
Components (default exports, `components/`):
- `VideoCard({ video: VideoSummary; layout?: 'grid'|'list'|'compact'; hideChannel?: boolean; playlist?: { id: string; index: number; local?: boolean }; onRemove?(): void; menuExtra?: MenuItem[] })`
  — thumbnail (DeArrow/thumbnailPreference aware) with duration badge, LIVE/UPCOMING/SHORTS badges, watch-progress bar (`useWatchProgress`), hover preview optional, title, channel link + avatar, views · time; ⋮ menu & right-click context menu (watch later, add to playlist, favorites, open in new window, copy link, open on YouTube, block channel, remove from history…).
- `ChannelCard({ channel: ChannelSummary; layout?: 'grid'|'list' })` with subscribe button.
- `PlaylistCard({ playlist: PlaylistSummary; layout?: 'grid'|'list' })`.
- `FeedGrid({ items: FeedItem[]; layout?: 'grid'|'list'; loading?: boolean; loadingMore?: boolean; hasMore?: boolean; onLoadMore?(): void; error?: string; onRetry?(): void; emptyText?: string; filter?: boolean /*default true*/; playlist?: {...} })` — renders shelves as titled horizontal rows, applies content filter, skeletons, infinite scroll, error/empty states.
- `SubscribeButton({ channelId: string; channelName: string; channelAvatar?: string; compact?: boolean })` (local subscriptions with profile picker on right-click).
- `Avatar({ src?: string; name: string; size?: number })` (initials fallback).
- `InfiniteScroll({ onLoadMore(): void; hasMore: boolean; loading: boolean })`.
- `PageHeader({ title: ReactNode; subtitle?: ReactNode; icon?: ReactNode; actions?: ReactNode })`.
- `states/Skeletons` (`GridSkeleton({count?})`, `ListSkeleton`), `states/ErrorState({ message, onRetry? })`, `states/EmptyState({ icon?, title, description?, action? })`.
- `ui/`: `Button({variant?: 'primary'|'secondary'|'ghost'|'danger'; size?: 'sm'|'md'|'lg'; icon?: ReactNode; ...button props})`, `IconButton({ label: string /*tooltip+aria*/; icon: ReactNode; active?: boolean; ...})`, `Toggle({ checked; onChange(v:boolean); label?; description? })`, `Select<T extends string>({ value: T; options: Array<{value:T;label:string}>; onChange(v:T) })`, `Slider({ value; min; max; step?; onChange(v:number); format?(v):string })`, `Tabs<T extends string>({ value: T; tabs: Array<{value:T;label:string;icon?:ReactNode}>; onChange(v:T) })`, `Modal({ open; onClose(); title?; children; footer?; width? })`, `Spinner({ size? })`, `TextInput` (input props + `icon?`), `Chip({ active?; onClick?; children })`, `Tooltip({ label; children })`, `ColorInput({ value; onChange(v:string); presets?: string[] })`.
- `Toaster`, `ContextMenuHost`, `ConfirmHost`, `AddToPlaylistModal` — mounted once by the shell.
- `DescriptionText({ text: string; onTimestamp?(seconds: number): void })` — linkified text (urls open externally or in-app if YouTube links, timestamps, #hashtags → /hashtag/x).

### Player — owner: player (`player/`)
```ts
// player/store.ts (zustand)
interface QueueItem { id: string; title: string; channelName?: string; channelId?: string; thumbnail?: string; duration?: number }
interface PlayerState {
  current: { details: VideoDetails; startTime?: number } | null
  queue: { id: string /*playlist id or 'queue'*/; title: string; items: QueueItem[]; index: number; local?: boolean } | null
  mode: 'page' | 'mini' | 'hidden'
  theater: boolean
  loop: boolean; shuffle: boolean
  autoplayNext: boolean
  load(details: VideoDetails, opts?: { startTime?: number }): void
  setQueue(q: PlayerState['queue']): void
  addToQueue(item: QueueItem): void
  next(): string | null      // returns next video id (uses queue, else first related) — caller navigates
  prev(): string | null
  setMode(m: PlayerState['mode']): void
  setTheater(v: boolean): void
  close(): void
}
usePlayerStore
getPlayerTime(): number         // current playback time (non-reactive)
seekTo(seconds: number): void   // seek the active player (used by chapters/timestamps/comments)
```
- `player/PlayerHost.tsx` (default export) — mounted ONCE by the shell inside Layout. Owns the single
  `<video>` + shaka instance. When `mode==='page'` it renders into the element registered by `PlayerSlot`;
  when `'mini'` it shows a floating, draggable mini player (expand → navigate back to /watch/id, close).
- `player/PlayerSlot.tsx` (default export) — placeholder used by WatchPage (16:9 or theater full-width box).
- Controls: play/pause, seek bar with chapters, SponsorBlock segments, storyboard hover preview, buffered,
  volume (scroll), speed (custom), quality, audio track, captions (VTT via `api.yt.captionVtt`, styled by settings),
  loop, autoplay toggle, PiP, theater, mini, fullscreen, screenshot, stats for nerds, keyboard shortcuts
  (`settings.shortcuts`), ambient mode glow, SponsorBlock auto/manual skip with toast + "unskip", POI highlight
  jump, "skip intro N s", remember volume/speed, resume position (`useLibrary().getHistory`) & periodic
  `updatePosition`, recordWatch on start, playback error → `api.yt.streams(id, attempt+1)` retry chain, end →
  next (queue/related when autoplayNext).

### Pages — owners per file (see routes.tsx). Each page: default export, own CSS module, own i18n file.
- subscriptions agent: `SubscriptionsPage`, `SubscribedChannelsPage`, `lib/importExport.ts`, `components/settings/DataSection.tsx` (import/export subs/history/playlists: FreeTube `.db`, NewPipe json/zip-less json, YouTube Takeout csv, OPML; full TekilaTube backup json).
- discovery agent: `SearchPage` (filters panel), `TrendingPage`, `PopularPage`, `HashtagPage`.
- watch agent: `WatchPage` (+ `components/watch/*`).
- channel agent: `ChannelPage`, `PlaylistPage` (+ `components/channel/*`).
- library agent: `HistoryPage`, `UserPlaylistsPage`, `UserPlaylistPage`, `DownloadsPage`, `ProfilesPage`, `AboutPage`.
- settings agent: `SettingsPage` (+ `components/settings/*` except DataSection.tsx).
