import { useEffect, useRef } from 'react'
import { useTwinStore } from '../store/useTwinStore'
import { deviceProfile, useMediaQuery } from '../lib/device'
import type { Status } from '../types'

const PEAK = 1
const WINDOW_SECONDS = 2.6

/** Synthetic P-QRS-T complex as a function of beat phase in [0, 1). */
function ecgSample(phase: number): number {
  const g = (center: number, width: number) => Math.exp(-((phase - center) ** 2) / (2 * width * width))
  const p = 0.14 * g(0.16, 0.028)
  const q = -0.16 * g(0.285, 0.008)
  const r = PEAK * g(0.32, 0.011)
  const s = -0.3 * g(0.355, 0.012)
  const t = 0.3 * g(0.52, 0.05)
  return p + q + r + s + t
}

interface Props {
  bpm: number
  hrvMs: number
  status: Status
  simulated?: boolean
}

/**
 * Real-time bio-oscilloscope: a 60fps canvas tracing a P-QRS-T cardiac waveform
 * paced to the current resting HR. Amplitude and colour react to strain.
 */
export function EcgOscilloscope({ bpm, hrvMs, status, simulated = false }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const reduced = useTwinStore((s) => s.motion === 'reduced')
  const prefersReduced = useMediaQuery('(prefers-reduced-motion: reduce)')
  const live = useRef({ bpm, hrvMs, status, simulated, reduced: reduced || prefersReduced })
  live.current = { bpm, hrvMs, status, simulated, reduced: reduced || prefersReduced }

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const profile = deviceProfile()
    let raf = 0
    let running = true
    let onScreen = true
    let phase = 0
    let lastTs = 0
    let lastDraw = 0
    let resizeTimer = 0
    const samples: { t: number; v: number }[] = []

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, profile.mobile ? 1.5 : 2)
      const rect = canvas.getBoundingClientRect()
      const w = Math.max(1, Math.round(rect.width * dpr))
      const h = Math.max(1, Math.round(rect.height * dpr))
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    const scheduleResize = () => {
      window.clearTimeout(resizeTimer)
      resizeTimer = window.setTimeout(resize, 120)
    }
    const observer = new ResizeObserver(scheduleResize)
    observer.observe(canvas)
    resize()

    const intersection =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver((entries) => {
            onScreen = entries[0]?.isIntersecting ?? true
          })
    intersection?.observe(canvas)

    const colorFor = () => {
      const { status: st, simulated: sim } = live.current
      if (sim) return '#A78BFA'
      if (st === 'overload') return '#F43F5E'
      if (st === 'caution') return '#F59E0B'
      return '#2DD4BF'
    }

    const draw = (ts: number) => {
      if (!running) return
      if (document.hidden || !onScreen) {
        running = false
        return
      }
      if (profile.mobile && !live.current.reduced && ts - lastDraw < 32) {
        raf = requestAnimationFrame(draw)
        return
      }
      lastDraw = ts
      const rect = canvas.getBoundingClientRect()
      const w = rect.width
      const h = rect.height
      const { bpm: heartRate, hrvMs: hrv, reduced: isReduced } = live.current
      const dt = lastTs ? Math.min(0.05, (ts - lastTs) / 1000) : 0
      lastTs = ts
      const beatHz = Math.max(0.4, Math.min(3, heartRate / 60))
      // Higher HRV ⇒ mild respiratory sinus modulation of beat timing.
      const hrvPhase = ts / 1000 * 0.25
      const modulation = 1 + Math.min(0.06, (hrv / 100) * 0.12) * Math.sin(hrvPhase * Math.PI * 2)
      if (!isReduced) phase = (phase + dt * beatHz * modulation) % 1

      const amp = h * (0.34 + Math.min(0.16, Math.max(0, (heartRate - 50) / 260)))
      const mid = h * 0.58
      const color = colorFor()

      ctx.clearRect(0, 0, w, h)
      // faint oscilloscope grid
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)'
      ctx.lineWidth = 1
      for (let x = 0; x <= w; x += w / 12) {
        ctx.beginPath()
        ctx.moveTo(x, 0)
        ctx.lineTo(x, h)
        ctx.stroke()
      }
      for (let y = 0; y <= h; y += h / 4) {
        ctx.beginPath()
        ctx.moveTo(0, y)
        ctx.lineTo(w, y)
        ctx.stroke()
      }

      if (isReduced) {
        // Static single-beat trace for reduced-motion users.
        ctx.strokeStyle = color
        ctx.lineWidth = 1.8
        ctx.shadowColor = color
        ctx.shadowBlur = 8
        ctx.beginPath()
        for (let i = 0; i <= 200; i += 1) {
          const p = i / 200
          // two beats in the window
          const v = ecgSample((p * 2) % 1)
          const x = (i / 200) * w
          const y = mid - v * amp
          if (i === 0) ctx.moveTo(x, y)
          else ctx.lineTo(x, y)
        }
        ctx.stroke()
        ctx.shadowBlur = 0
        return
      }

      samples.push({ t: ts / 1000, v: ecgSample(phase) })
      const cutoff = ts / 1000 - WINDOW_SECONDS
      while (samples.length && samples[0].t < cutoff) samples.shift()

      // draw sweep
      ctx.strokeStyle = color
      ctx.lineWidth = 1.9
      ctx.lineJoin = 'round'
      ctx.lineCap = 'round'
      ctx.shadowColor = color
      ctx.shadowBlur = 10
      ctx.beginPath()
      const now = ts / 1000
      samples.forEach((sample, idx) => {
        const x = w - ((now - sample.t) / WINDOW_SECONDS) * w
        const y = mid - sample.v * amp
        if (idx === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      })
      ctx.stroke()
      ctx.shadowBlur = 0

      // leading glowing dot at the right edge
      const latest = samples[samples.length - 1]
      if (latest) {
        const x = w - ((now - latest.t) / WINDOW_SECONDS) * w
        const y = mid - latest.v * amp
        ctx.fillStyle = '#F8FAFC'
        ctx.shadowColor = color
        ctx.shadowBlur = 14
        ctx.beginPath()
        ctx.arc(x, y, 2.4, 0, Math.PI * 2)
        ctx.fill()
        ctx.shadowBlur = 0
      }
      raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)

    const shouldRun = () => !document.hidden && onScreen
    const visibility = () => {
      if (shouldRun()) {
        running = true
        lastTs = 0
        raf = requestAnimationFrame(draw)
      } else {
        running = false
        cancelAnimationFrame(raf)
      }
    }
    document.addEventListener('visibilitychange', visibility)
    const screenTimer = window.setInterval(visibility, 500)

    return () => {
      running = false
      cancelAnimationFrame(raf)
      window.clearTimeout(resizeTimer)
      window.clearInterval(screenTimer)
      observer.disconnect()
      intersection?.disconnect()
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [])

  return (
    <canvas
      ref={canvasRef}
      aria-label={`Live ECG trace paced to ${Math.round(bpm)} beats per minute`}
      role="img"
      className="h-[64px] w-full rounded-lg border border-line/70 bg-[rgba(4,10,22,0.75)]"
    />
  )
}
