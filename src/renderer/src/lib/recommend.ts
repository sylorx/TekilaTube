import type { HistoryEntry, Subscription, VideoSummary } from '@shared/types'
import { api } from './api'
import { runPool } from './importExport'

// ============================================================================
// Local "For you" recommendations. Everything is computed on this machine from
// the local watch history: no account, no YouTube personalisation.
//   seeds    = recently / fully watched videos (weighted by recency + completion)
//   pool     = YouTube "related" lists of the seeds (fetched anonymously)
//   score    = Σ seed weight / (rank + 1)  +  channel affinity  +  multi-seed bonus
//   filters  = drop watched, blocked; at most 3 per channel for variety
// ============================================================================

export interface Recommendation {
  video: VideoSummary
  score: number
  /** title of the seed video that contributed most */
  because?: string
}

export interface RecommendResult {
  at: number
  items: Recommendation[]
  seedCount: number
}

const DAY = 24 * 3600 * 1000
const MAX_SEEDS = 8
const PER_CHANNEL = 3

function completion(h: HistoryEntry): number {
  return h.duration ? Math.min(1, h.position / h.duration) : 0.5
}

export function pickSeeds(history: HistoryEntry[], now = Date.now()): Array<{ h: HistoryEntry; weight: number }> {
  const recent = history.filter((h) => now - h.watchedAt < 90 * DAY && (h.duration ?? 0) > 60)
  const scored = recent
    .map((h) => {
      const ageDays = (now - h.watchedAt) / DAY
      const recency = Math.exp(-ageDays / 14)
      const weight = recency * (0.35 + completion(h))
      return { h, weight }
    })
    .sort((a, b) => b.weight - a.weight)
  // keep variety in seeds: max 2 per channel
  const perChannel = new Map<string, number>()
  const out: Array<{ h: HistoryEntry; weight: number }> = []
  for (const s of scored) {
    const c = s.h.channelId ?? s.h.channelName ?? ''
    const n = perChannel.get(c) ?? 0
    if (n >= 2) continue
    perChannel.set(c, n + 1)
    out.push(s)
    if (out.length >= MAX_SEEDS) break
  }
  return out
}

export function channelAffinity(history: HistoryEntry[], subs: Subscription[]): Map<string, number> {
  const map = new Map<string, number>()
  for (const h of history) {
    if (!h.channelId) continue
    map.set(h.channelId, (map.get(h.channelId) ?? 0) + completion(h))
  }
  for (const s of subs) map.set(s.id, (map.get(s.id) ?? 0) + 1.5)
  return map
}

export async function computeRecommendations(
  history: HistoryEntry[],
  subs: Subscription[],
  blocked: Set<string>,
  shouldStop?: () => boolean
): Promise<RecommendResult> {
  const seeds = pickSeeds(history)
  const watched = new Set(history.map((h) => h.videoId))
  const affinity = channelAffinity(history, subs)
  const cand = new Map<string, { video: VideoSummary; score: number; hits: number; best: number; because?: string }>()

  await runPool(
    seeds,
    3,
    async ({ h, weight }) => {
      try {
        const d = await api.yt.video(h.videoId)
        d.related.forEach((r, rank) => {
          if (r.kind !== 'video' || !r.id || watched.has(r.id)) return
          if (r.channelId && blocked.has(r.channelId)) return
          if (r.isLive || r.isUpcoming) return
          const contrib = weight / (rank + 1)
          const c = cand.get(r.id)
          if (c) {
            c.score += contrib
            c.hits++
            if (contrib > c.best) {
              c.best = contrib
              c.because = h.title
            }
          } else cand.set(r.id, { video: r, score: contrib, hits: 1, best: contrib, because: h.title })
        })
      } catch {
        /* seed unavailable */
      }
    },
    shouldStop
  )

  const ranked = [...cand.values()]
    .map((c) => {
      const aff = c.video.channelId ? Math.log1p(affinity.get(c.video.channelId) ?? 0) * 0.15 : 0
      const multi = c.hits > 1 ? 0.12 * (c.hits - 1) : 0
      return { video: c.video, score: c.score + aff + multi, because: c.because }
    })
    .sort((a, b) => b.score - a.score)

  const perChannel = new Map<string, number>()
  const items: Recommendation[] = []
  for (const r of ranked) {
    const ch = r.video.channelId ?? r.video.channelName ?? ''
    const n = perChannel.get(ch) ?? 0
    if (n >= PER_CHANNEL) continue
    perChannel.set(ch, n + 1)
    items.push(r)
    if (items.length >= 120) break
  }
  return { at: Date.now(), items, seedCount: seeds.length }
}

/** Frequently watched channels the user is not subscribed to. */
export function suggestedChannels(history: HistoryEntry[], subs: Subscription[], blocked: Set<string>): Array<{ id: string; name: string; score: number }> {
  const subIds = new Set(subs.map((s) => s.id))
  const map = new Map<string, { id: string; name: string; score: number }>()
  for (const h of history) {
    if (!h.channelId || subIds.has(h.channelId) || blocked.has(h.channelId)) continue
    const e = map.get(h.channelId) ?? { id: h.channelId, name: h.channelName ?? h.channelId, score: 0 }
    e.score += completion(h)
    map.set(h.channelId, e)
  }
  return [...map.values()].filter((c) => c.score >= 1.5).sort((a, b) => b.score - a.score).slice(0, 8)
}
