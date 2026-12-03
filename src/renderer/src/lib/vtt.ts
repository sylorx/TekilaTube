// Minimal WebVTT → cue list parser (used by the transcript panel and clip tools).
export interface Cue {
  start: number
  end: number
  text: string
}

function parseTime(s: string): number {
  const m = s.trim().match(/^(?:(\d+):)?(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?/)
  if (!m) return NaN
  return Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number((m[4] ?? '0').padEnd(3, '0')) / 1000
}

function decode(text: string): string {
  return text
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .trim()
}

/** Parses VTT and collapses YouTube's rolling auto-caption duplicates. */
export function parseVtt(vtt: string): Cue[] {
  const out: Cue[] = []
  let lastLine = ''
  for (const block of vtt.replace(/\r/g, '').split(/\n{2,}/)) {
    const lines = block.split('\n')
    const ti = lines.findIndex((l) => l.includes('-->'))
    if (ti < 0) continue
    const [a, b] = lines[ti].split('-->')
    const start = parseTime(a)
    const end = parseTime(b)
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue
    const textLines = lines
      .slice(ti + 1)
      .map(decode)
      .filter(Boolean)
    const fresh = textLines.filter((l) => l !== lastLine)
    if (fresh.length === 0) continue
    lastLine = textLines[textLines.length - 1]
    const text = fresh.join(' ')
    const prev = out[out.length - 1]
    if (prev && prev.text === text) {
      prev.end = Math.max(prev.end, end)
      continue
    }
    out.push({ start, end, text })
  }
  return out
}
