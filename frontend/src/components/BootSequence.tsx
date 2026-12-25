import { useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { playClick } from '../lib/ProceduralAudio'

const HUMAN_PATH =
  'M100 14c9 0 16 7 16 16 0 6-3 11-7 14l-3 3c6 3 10 7 13 12l11 26c2 5 0 10-4 12l-5 2-3 20-3 34-2 22-4 40c-1 6-5 9-10 9s-9-3-9-9l-2-46-1-30-1 30-2 46c0 6-4 9-9 9s-9-3-10-9l-4-40-2-22-3-34-3-20-5-2c-4-2-6-7-4-12l11-26c3-5 7-9 13-12l-3-3c-4-3-7-8-7-14 0-9 7-16 16-16z'

interface Props {
  reduced: boolean
  onDone: () => void
}

/**
 * 1.4s cinematic HUD calibration intro: radial lock-on ring → twin hologram
 * materialises upward → title snaps in → counters roll to 100%. Skippable.
 */
export function BootSequence({ reduced, onDone }: Props) {
  const [pct, setPct] = useState(0)
  const [leaving, setLeaving] = useState(false)

  const finish = () => {
    if (leaving) return
    setLeaving(true)
    window.setTimeout(onDone, reduced ? 0 : 260)
  }

  useEffect(() => {
    if (reduced) {
      onDone()
      return
    }
    const DURATION = 1400
    const start = performance.now()
    let raf = 0
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / DURATION)
      setPct(Math.round(p * 100))
      if (p < 1) raf = requestAnimationFrame(tick)
      else finish()
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') finish()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leaving, reduced])

  if (reduced) return null

  const stages = ['NEURAL LATTICE', 'CARDIAC SYNC', 'METABOLIC CORE', 'KINETIC MODEL']
  const stage = stages[Math.min(stages.length - 1, Math.floor(pct / 25))]

  return (
    <motion.div
      role="dialog"
      aria-label="AURA Twin boot sequence"
      className="fixed inset-0 z-[100] flex flex-col items-center justify-center overflow-hidden bg-[#030712]"
      initial={{ opacity: 1 }}
      animate={{ opacity: leaving ? 0 : 1 }}
      transition={{ duration: 0.26 }}
    >
      <div className="atmo-vignette absolute inset-0" />
      <div className="atmo-grid absolute inset-0" />

      <button
        type="button"
        onClick={() => {
          playClick()
          finish()
        }}
        className="absolute right-6 top-6 z-10 rounded-full border border-line px-4 py-1.5 font-mono text-[11px] uppercase tracking-[0.2em] text-ink-2 transition hover:border-holo/70 hover:text-ink"
      >
        Skip intro
      </button>

      {/* Radial lock-on ring */}
      <div className="relative flex h-[340px] w-[340px] items-center justify-center">
        <motion.svg
          viewBox="0 0 340 340"
          className="absolute inset-0 h-full w-full"
          initial={{ rotate: -120, scale: 1.5, opacity: 0 }}
          animate={{ rotate: 0, scale: 1, opacity: 1 }}
          transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1] }}
        >
          <circle cx="170" cy="170" r="160" fill="none" stroke="rgba(56,189,248,0.2)" strokeWidth="1" />
          <motion.circle
            cx="170"
            cy="170"
            r="150"
            fill="none"
            stroke="#38BDF8"
            strokeWidth="2"
            strokeLinecap="round"
            strokeDasharray="942"
            initial={{ strokeDashoffset: 942 }}
            animate={{ strokeDashoffset: leaving ? 0 : 120 }}
            transition={{ duration: 1.1, ease: 'easeOut' }}
            style={{ filter: 'drop-shadow(0 0 8px rgba(56,189,248,0.8))' }}
          />
          <circle
            cx="170"
            cy="170"
            r="126"
            fill="none"
            stroke="rgba(167,139,250,0.45)"
            strokeWidth="1"
            strokeDasharray="4 10"
          />
          <motion.g
            animate={{ rotate: 360 }}
            transition={{ duration: 9, repeat: Infinity, ease: 'linear' }}
            style={{ transformOrigin: '170px 170px' }}
          >
            <circle
              cx="170"
              cy="170"
              r="112"
              fill="none"
              stroke="rgba(45,212,191,0.55)"
              strokeWidth="1.5"
              strokeDasharray="40 118 14 118"
            />
          </motion.g>
          {Array.from({ length: 36 }).map((_, i) => {
            const a = (i / 36) * Math.PI * 2
            const r1 = 136
            const r2 = i % 3 === 0 ? 146 : 141
            return (
              <line
                key={i}
                x1={170 + Math.cos(a) * r1}
                y1={170 + Math.sin(a) * r1}
                x2={170 + Math.cos(a) * r2}
                y2={170 + Math.sin(a) * r2}
                stroke="rgba(248,250,252,0.35)"
                strokeWidth="1"
              />
            )
          })}
        </motion.svg>

        {/* Twin hologram materialising upward */}
        <svg viewBox="0 0 200 240" className="relative h-[230px] w-[210px] overflow-visible">
          <defs>
            <linearGradient id="boot-mat" x1="0" y1="1" x2="0" y2="0">
              <stop offset="0%" stopColor="#2DD4BF" stopOpacity="0.85" />
              <stop offset="55%" stopColor="#38BDF8" stopOpacity="0.65" />
              <stop offset="100%" stopColor="#A78BFA" stopOpacity="0.5" />
            </linearGradient>
            <clipPath id="boot-clip">
              <motion.rect
                x="0"
                width="200"
                initial={{ y: 240, height: 0 }}
                animate={{ y: 0, height: 240 }}
                transition={{ duration: 1.05, ease: [0.16, 1, 0.3, 1] }}
              />
            </clipPath>
            <pattern id="boot-scan" width="4" height="4" patternUnits="userSpaceOnUse">
              <path d="M0 2h4" stroke="rgba(3,7,18,0.55)" strokeWidth="1" />
            </pattern>
          </defs>
          <g clipPath="url(#boot-clip)">
            <path d={HUMAN_PATH} fill="url(#boot-mat)" opacity="0.55" style={{ filter: 'drop-shadow(0 0 12px rgba(56,189,248,0.8))' }} />
            <path d={HUMAN_PATH} fill="url(#boot-scan)" />
            <path d={HUMAN_PATH} fill="none" stroke="#BAE6FD" strokeWidth="1.2" />
          </g>
        </svg>

        <motion.div
          className="pointer-events-none absolute inset-x-6 h-px bg-gradient-to-r from-transparent via-holo to-transparent"
          style={{ boxShadow: '0 0 18px rgba(56,189,248,0.9)' }}
          initial={{ top: '100%', opacity: 0 }}
          animate={{ top: ['100%', '8%'], opacity: [0, 1, 1, 0] }}
          transition={{ duration: 1.1, ease: 'easeInOut' }}
        />
      </div>

      <motion.div
        className="mt-6 text-center"
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.25, duration: 0.5 }}
      >
        <div className="font-display text-2xl font-semibold tracking-[0.32em] text-ink">
          AURA <span className="text-holo">//</span> TWIN
        </div>
        <div className="mt-2 font-mono text-[11px] uppercase tracking-[0.3em] text-holo/80">Holographic OS · Calibrating</div>
      </motion.div>

      <div className="mt-6 w-[300px]">
        <div className="flex items-center justify-between font-mono text-[11px] text-ink-2">
          <span>{stage}</span>
          <span className="tabular-nums text-ink">{pct}%</span>
        </div>
        <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/10">
          <div
            className="h-full rounded-full bg-gradient-to-r from-optimal via-holo to-sim transition-[width] duration-100"
            style={{ width: `${pct}%`, boxShadow: '0 0 12px rgba(56,189,248,0.8)' }}
          />
        </div>
      </div>
    </motion.div>
  )
}
