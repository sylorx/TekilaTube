// ============================================================================
// Live chat (and chat replay) via youtubei.js. One session per renderer
// request; messages are batched and pushed with 'chat:messages'.
// ============================================================================

import { ipcMain, webContents } from 'electron'
import type { LiveChatAuthor, LiveChatMessage, LiveChatPart, LiveChatStatus } from '../../shared/types'
import { getInnertube } from './client'

interface Session {
  id: string
  senderId: number
  stop(): void
  buffer: LiveChatMessage[]
  deleted: string[]
  timer?: ReturnType<typeof setTimeout>
}

const sessions = new Map<string, Session>()
let seq = 0

/* eslint-disable @typescript-eslint/no-explicit-any */
function parts(text: any): LiveChatPart[] {
  const runs: any[] = text?.runs ?? []
  if (runs.length === 0) {
    const s = text?.toString?.() ?? ''
    return s ? [{ text: s }] : []
  }
  return runs.map((r) => {
    if (r?.emoji) {
      const img = r.emoji.image?.[0]?.url ?? r.emoji.image?.thumbnails?.[0]?.url
      return img ? { emoji: img, alt: r.emoji.shortcuts?.[0] ?? r.text ?? '' } : { text: r.text ?? '' }
    }
    return { text: r?.text ?? '' }
  })
}

function color(n: unknown): string | undefined {
  if (typeof n !== 'number') return undefined
  const v = n >>> 0
  const a = ((v >>> 24) & 255) / 255
  return `rgba(${(v >>> 16) & 255}, ${(v >>> 8) & 255}, ${v & 255}, ${a.toFixed(2)})`
}

function author(a: any): LiveChatAuthor {
  const badges: any[] = a?.badges ?? []
  const member = badges.find((b) => b?.custom_thumbnail?.length)
  return {
    id: a?.id ?? '',
    name: a?.name?.toString?.() ?? '',
    avatar: a?.thumbnails?.[0]?.url,
    moderator: !!a?.is_moderator,
    owner: !!a?.is_creator || badges.some((b) => b?.icon_type === 'OWNER' || b?.style === 'BADGE_STYLE_TYPE_OWNER'),
    verified: !!a?.is_verified || !!a?.is_verified_artist,
    memberBadge: member?.custom_thumbnail?.[0]?.url
  }
}

function toMessage(item: any, offsetMs?: number): LiveChatMessage | null {
  if (!item?.id) return null
  const base = { id: String(item.id), author: author(item.author), ts: Number(item.timestamp) || Date.now(), offsetMs }
  switch (item.type) {
    case 'LiveChatTextMessage':
      return { ...base, kind: 'text', parts: parts(item.message) }
    case 'LiveChatPaidMessage':
      return { ...base, kind: 'paid', parts: parts(item.message), amount: item.purchase_amount, color: color(item.body_background_color), headerColor: color(item.header_background_color) }
    case 'LiveChatPaidSticker':
      return { ...base, kind: 'sticker', parts: [], amount: item.purchase_amount, sticker: item.sticker?.[0]?.url, color: color(item.background_color) }
    case 'LiveChatMembershipItem':
      return { ...base, kind: 'member', parts: [...parts(item.header_subtext), ...parts(item.message)] }
    case 'LiveChatViewerEngagementMessage':
      return { ...base, kind: 'system', parts: parts(item.message) }
    default:
      return null
  }
}
/* eslint-enable @typescript-eslint/no-explicit-any */

function send(s: Session, channel: string, payload: unknown): boolean {
  const wc = webContents.fromId(s.senderId)
  if (!wc || wc.isDestroyed()) return false
  wc.send(channel, payload)
  return true
}

function flush(s: Session): void {
  s.timer = undefined
  if (s.buffer.length === 0 && s.deleted.length === 0) return
  const items = s.buffer.splice(0, s.buffer.length).slice(-300)
  const deleted = s.deleted.splice(0, s.deleted.length)
  if (!send(s, 'chat:messages', { session: s.id, items, deleted })) stopSession(s.id)
}

function queue(s: Session, m: LiveChatMessage | null): void {
  if (!m) return
  s.buffer.push(m)
  if (!s.timer) s.timer = setTimeout(() => flush(s), 250)
}

function status(s: Session, st: Omit<LiveChatStatus, 'session'>): void {
  if (!send(s, 'chat:status', { session: s.id, ...st })) stopSession(s.id)
}

export function stopSession(id: string): void {
  const s = sessions.get(id)
  if (!s) return
  sessions.delete(id)
  if (s.timer) clearTimeout(s.timer)
  try {
    s.stop()
  } catch {
    /* already stopped */
  }
}

/* eslint-disable @typescript-eslint/no-explicit-any */
async function startSession(senderId: number, videoId: string): Promise<string> {
  const id = `chat-${++seq}`
  const yt = await getInnertube()
  const info = await yt.getInfo(videoId)
  let chat: any
  try {
    chat = info.getLiveChat()
  } catch {
    throw new Error('Live chat is not available for this video')
  }
  const s: Session = { id, senderId, stop: () => chat.stop(), buffer: [], deleted: [] }
  sessions.set(id, s)

  const handle = (action: any, offsetMs?: number): void => {
    switch (action?.type) {
      case 'AddChatItemAction':
        queue(s, toMessage(action.item, offsetMs))
        break
      case 'ReplayChatItemAction':
        for (const a of action.actions ?? []) handle(a, Number(action.video_offset_time_msec) || 0)
        break
      case 'MarkChatItemAsDeletedAction':
        if (action.target_item_id) s.deleted.push(String(action.target_item_id))
        break
      case 'ReplaceChatItemAction':
        if (action.target_item_id) s.deleted.push(String(action.target_item_id))
        queue(s, toMessage(action.replacement_item, offsetMs))
        break
    }
  }

  chat.on('start', (initial: any) => {
    status(s, { state: chat.is_replay ? 'replay' : 'live' })
    for (const a of initial?.actions ?? []) handle(a)
  })
  chat.on('chat-update', (action: any) => handle(action))
  chat.on('metadata-update', (meta: any) => {
    const viewers = meta?.views?.view_count?.toString?.()
    if (viewers) status(s, { state: chat.is_replay ? 'replay' : 'live', viewers })
  })
  chat.on('error', (err: unknown) => status(s, { state: 'error', error: err instanceof Error ? err.message : String(err) }))
  chat.on('end', () => {
    status(s, { state: 'ended' })
    stopSession(id)
  })
  chat.start()
  return id
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export function registerLiveChatIpc(): void {
  ipcMain.handle('chat:start', (e, videoId: string) => startSession(e.sender.id, String(videoId)))
  ipcMain.handle('chat:stop', (_e, id: string) => stopSession(String(id)))
}
