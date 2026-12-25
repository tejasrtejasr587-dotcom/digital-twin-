import { useEffect, useRef } from 'react'
import { useTwinStore } from '../store/useTwinStore'

interface Particle {
  x: number
  y: number
  z: number
  speed: number
  size: number
  hue: 'cyan' | 'violet' | 'teal'
}

/**
 * Deep-space atmospheric backplate: breathing radial vignette, slow drifting
 * micro-grid, and floating depth particles whose drift speeds up with strain.
 */
export function Atmosphere() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const reduced = useTwinStore((s) => s.motion === 'reduced')
  const mode = useTwinStore((s) => s.mode)
  const twinState = useTwinStore((s) => s.twinState)
  const whatIf = useTwinStore((s) => s.whatIf)
  const activePreset = useTwinStore((s) => s.activePreset)

  const intensityRef = useRef(0.35)
  useEffect(() => {
    const status = mode === 'whatif' && whatIf ? whatIf.simulated.readiness.status : twinState?.readiness.status
    const base = status === 'overload' ? 1 : status === 'caution' ? 0.65 : 0.35
    const simBoost = mode === 'whatif' ? 0.25 : 0
    intensityRef.current = base + simBoost
  }, [mode, twinState, whatIf, activePreset])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5)
    let w = 0
    let h = 0
    let raf = 0
    let running = true
    let t = 0
    const particles: Particle[] = []

    const seed = (i: number) => {
      // deterministic quasi-random placement from golden-ratio sequences
      const a = (i * 0.61803398875) % 1
      const b = (i * 0.75487766625) % 1
      const c = (i * 0.56984029099) % 1
      return { a, b, c }
    }
    for (let i = 0; i < 54; i += 1) {
      const { a, b, c } = seed(i + 1)
      particles.push({
        x: a,
        y: b,
        z: 0.3 + c * 0.7,
        speed: 6 + c * 14,
        size: 0.6 + c * 1.8,
        hue: i % 3 === 0 ? 'violet' : i % 2 === 0 ? 'teal' : 'cyan',
      })
    }

    const resize = () => {
      w = window.innerWidth
      h = window.innerHeight
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    resize()
    window.addEventListener('resize', resize)

    const draw = () => {
      if (!running) return
      t += 1
      const intensity = reduced ? 0.15 : intensityRef.current
      ctx.clearRect(0, 0, w, h)
      for (const p of particles) {
        const drift = (p.speed * intensity * 0.12) / p.z
        let y = p.y * h - (t * drift) % h
        if (y < 0) y += h
        const turbulence = reduced ? 0 : Math.sin(t * 0.01 * intensity + p.x * 18) * 12 * intensity * p.z
        const x = p.x * w + turbulence
        const alpha = (0.12 + 0.32 * p.z) * (0.6 + 0.4 * Math.sin(t * 0.02 + p.x * 30))
        ctx.fillStyle =
          p.hue === 'violet'
            ? `rgba(167, 139, 250, ${alpha})`
            : p.hue === 'teal'
              ? `rgba(45, 212, 191, ${alpha})`
              : `rgba(56, 189, 248, ${alpha})`
        ctx.beginPath()
        ctx.arc(x, y, p.size * p.z, 0, Math.PI * 2)
        ctx.fill()
      }
      raf = reduced ? 0 : requestAnimationFrame(draw)
    }
    draw()

    const visibility = () => {
      if (document.hidden) {
        running = false
        cancelAnimationFrame(raf)
      } else if (!running) {
        running = true
        if (!reduced) raf = requestAnimationFrame(draw)
        else draw()
      }
    }
    document.addEventListener('visibilitychange', visibility)

    return () => {
      running = false
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', resize)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [reduced])

  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-canvas">
      <div className="atmo-vignette absolute inset-0" />
      <div className="atmo-grid absolute inset-0" />
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
      <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-holo/40 to-transparent" />
    </div>
  )
}
