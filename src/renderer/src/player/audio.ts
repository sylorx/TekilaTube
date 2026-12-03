// ============================================================================
// Web Audio graph for the player's <video>: 5-band EQ + loudness leveler.
// Every source reaches the element either through MSE (blob:) or through the
// CORS-enabled tubes-stream:// proxy with crossOrigin="anonymous", so routing
// it through an AudioContext never mutes it. The graph is built lazily the
// first time EQ or normalization is turned on and then stays (a media element
// can only be connected once); "off" just makes every node neutral.
// ============================================================================

export const EQ_BANDS = [60, 230, 910, 3600, 14000] as const
export const EQ_LIMIT = 12

export const EQ_PRESETS: Record<string, number[]> = {
  flat: [0, 0, 0, 0, 0],
  bass: [7, 4, 0, 0, 0],
  vocal: [-2, -1, 3, 4, 1],
  treble: [0, 0, 0, 3, 6],
  loudness: [5, 2, -1, 2, 5],
  podcast: [-4, 0, 3, 3, -2],
  night: [-3, 0, 1, 1, -4]
}

interface Graph {
  ctx: AudioContext
  filters: BiquadFilterNode[]
  compressor: DynamicsCompressorNode
  makeup: GainNode
}

const graphs = new WeakMap<HTMLMediaElement, Graph>()

function build(el: HTMLMediaElement): Graph | null {
  try {
    const ctx = new AudioContext({ latencyHint: 'playback' })
    const source = ctx.createMediaElementSource(el)
    const filters = EQ_BANDS.map((freq, i) => {
      const f = ctx.createBiquadFilter()
      f.type = i === 0 ? 'lowshelf' : i === EQ_BANDS.length - 1 ? 'highshelf' : 'peaking'
      f.frequency.value = freq
      f.Q.value = 1
      f.gain.value = 0
      return f
    })
    const compressor = ctx.createDynamicsCompressor()
    const makeup = ctx.createGain()
    let node: AudioNode = source
    for (const f of filters) {
      node.connect(f)
      node = f
    }
    node.connect(compressor)
    compressor.connect(makeup)
    makeup.connect(ctx.destination)
    const resume = (): void => void ctx.resume().catch(() => undefined)
    el.addEventListener('play', resume)
    resume()
    const g = { ctx, filters, compressor, makeup }
    graphs.set(el, g)
    return g
  } catch (err) {
    console.warn('[audio] graph unavailable', err)
    return null
  }
}

export interface AudioFx {
  eqEnabled: boolean
  gains: number[]
  normalize: boolean
}

/** Apply EQ / normalization to the element (builds the graph on first real use). */
export function applyAudioFx(el: HTMLMediaElement | null, fx: AudioFx): void {
  if (!el) return
  const active = (fx.eqEnabled && fx.gains.some((g) => g !== 0)) || fx.normalize
  let g = graphs.get(el)
  if (!g) {
    if (!active) return
    g = build(el) ?? undefined
    if (!g) return
  }
  const now = g.ctx.currentTime
  g.filters.forEach((f, i) => {
    const gain = fx.eqEnabled ? Math.max(-EQ_LIMIT, Math.min(EQ_LIMIT, fx.gains[i] ?? 0)) : 0
    f.gain.setTargetAtTime(gain, now, 0.03)
  })
  const c = g.compressor
  if (fx.normalize) {
    c.threshold.setTargetAtTime(-28, now, 0.05)
    c.knee.setTargetAtTime(24, now, 0.05)
    c.ratio.setTargetAtTime(4, now, 0.05)
    c.attack.setTargetAtTime(0.01, now, 0.05)
    c.release.setTargetAtTime(0.3, now, 0.05)
    g.makeup.gain.setTargetAtTime(1.6, now, 0.05)
  } else {
    c.threshold.setTargetAtTime(0, now, 0.05)
    c.knee.setTargetAtTime(0, now, 0.05)
    c.ratio.setTargetAtTime(1, now, 0.05)
    g.makeup.gain.setTargetAtTime(1, now, 0.05)
  }
}

export function matchPreset(gains: number[]): string | null {
  for (const [name, p] of Object.entries(EQ_PRESETS)) if (p.every((v, i) => v === (gains[i] ?? 0))) return name
  return null
}
