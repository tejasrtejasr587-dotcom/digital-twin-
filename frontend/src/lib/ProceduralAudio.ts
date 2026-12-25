/**
 * ProceduralAudio — zero-asset sci-fi UI sound design with the Web Audio API.
 *
 * Muted by default (SFX: OFF in the top bar). Every sound is synthesized from
 * oscillators and gain envelopes, so no network requests or mp3 files exist.
 */

type Ctx = AudioContext

let ctx: Ctx | null = null
let master: GainNode | null = null
let enabled = false
let hum: { osc: OscillatorNode; lfo: OscillatorNode; gain: GainNode } | null = null

function audio(): Ctx | null {
  if (typeof window === 'undefined') return null
  if (!ctx) {
    const Ctor: typeof AudioContext | undefined =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctor) return null
    try {
      ctx = new Ctor()
      master = ctx.createGain()
      master.gain.value = 0.35
      master.connect(ctx.destination)
    } catch {
      ctx = null
    }
  }
  if (ctx && ctx.state === 'suspended') void ctx.resume().catch(() => undefined)
  return ctx
}

function tone(
  freq: number,
  duration: number,
  type: OscillatorType,
  gainPeak: number,
  opts: { slideTo?: number; delay?: number } = {},
): void {
  if (!enabled) return
  const ac = audio()
  if (!ac || !master) return
  const t0 = ac.currentTime + (opts.delay ?? 0)
  const osc = ac.createOscillator()
  const gain = ac.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(freq, t0)
  if (opts.slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.slideTo), t0 + duration)
  gain.gain.setValueAtTime(0.0001, t0)
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, gainPeak), t0 + Math.min(0.015, duration * 0.25))
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration)
  osc.connect(gain)
  gain.connect(master)
  osc.start(t0)
  osc.stop(t0 + duration + 0.03)
}

export function setSfxEnabled(next: boolean): void {
  enabled = next
  if (!next) stopScanHum()
}

export function isSfxEnabled(): boolean {
  return enabled
}

/** Crisp tactical UI click. */
export function playClick(): void {
  tone(1480, 0.055, 'triangle', 0.12, { slideTo: 920 })
}

/** Very subtle hover tick. */
export function playHover(): void {
  tone(2100, 0.025, 'sine', 0.035)
}

/** Confirmation blip (preset applied, entry saved). */
export function playSuccess(): void {
  tone(880, 0.09, 'sine', 0.09)
  tone(1320, 0.14, 'sine', 0.08, { delay: 0.07 })
}

/** Alert chime: two descending pulses. */
export function playAlert(): void {
  tone(740, 0.16, 'triangle', 0.11, { slideTo: 560 })
  tone(740, 0.16, 'triangle', 0.09, { slideTo: 520, delay: 0.2 })
}

/** Low ambient scan hum while the hologram is in simulation preview. */
export function startScanHum(): void {
  if (!enabled) return
  const ac = audio()
  if (!ac || !master || hum) return
  const osc = ac.createOscillator()
  const lfo = ac.createOscillator()
  const lfoGain = ac.createGain()
  const gain = ac.createGain()
  osc.type = 'sine'
  osc.frequency.value = 110
  lfo.type = 'sine'
  lfo.frequency.value = 0.6
  lfoGain.gain.value = 18
  lfo.connect(lfoGain)
  lfoGain.connect(osc.frequency)
  gain.gain.value = 0.0001
  gain.gain.exponentialRampToValueAtTime(0.035, ac.currentTime + 0.6)
  osc.connect(gain)
  gain.connect(master)
  osc.start()
  lfo.start()
  hum = { osc, lfo, gain }
}

export function stopScanHum(): void {
  if (!hum) return
  const { osc, lfo, gain } = hum
  hum = null
  try {
    const now = ctx?.currentTime ?? 0
    gain.gain.cancelScheduledValues(now)
    gain.gain.setTargetAtTime(0.0001, now, 0.12)
    osc.stop(now + 0.6)
    lfo.stop(now + 0.6)
  } catch {
    /* already stopped */
  }
}
