import { motion } from 'framer-motion'
import { Accessibility, HeartPulse, Plus, Sparkles, Upload, Volume2, VolumeX } from 'lucide-react'
import { useView } from '../lib/derive'
import { STATUS_COLOR, STATUS_GLOW } from '../lib/format'
import { useTwinStore } from '../store/useTwinStore'
import type { Mode } from '../types'
import { AnimatedNumber } from './AnimatedNumber'

const MODES: { id: Mode; label: string }[] = [
  { id: 'live', label: 'Live Twin' },
  { id: 'whatif', label: 'What-If Lab' },
  { id: 'vault', label: 'Telemetry Vault' },
]

const GAUGE_R = 11
const GAUGE_C = 2 * Math.PI * GAUGE_R

function Monogram() {
  return (
    <div className="relative flex h-9 w-9 shrink-0 items-center justify-center" aria-hidden>
      <motion.span
        className="absolute inset-0 rounded-xl border border-holo/60"
        style={{ boxShadow: '0 0 16px rgba(56,189,248,0.45), inset 0 0 12px rgba(56,189,248,0.18)' }}
        animate={{ rotate: [0, 90, 90, 180, 180, 270, 270, 360] }}
        transition={{ duration: 14, repeat: Infinity, ease: 'easeInOut' }}
      />
      <span className="absolute inset-[3px] rounded-[9px] bg-gradient-to-br from-[#0B1A33] to-[#030712]" />
      <span className="relative font-display text-[13px] font-bold tracking-tight text-holo">
        A<span className="text-sim">//</span>T
      </span>
    </div>
  )
}

function ReadinessPill() {
  const view = useView()
  if (!view) return null
  const status = view.readiness.status
  const color = view.isWhatIf ? '#A78BFA' : STATUS_COLOR[status]
  const glow = view.isWhatIf ? 'rgba(167, 139, 250, 0.42)' : STATUS_GLOW[status]
  const score = Math.max(0, Math.min(100, view.readiness.score))
  return (
    <div
      className="frost inline-flex items-center gap-2 rounded-full py-1 pl-1.5 pr-3"
      style={{ borderColor: `${color}66`, boxShadow: `0 0 22px ${glow}, inset 0 1px 0 rgba(255,255,255,0.08)` }}
      title="Composite readiness from metabolic, circadian, training and autonomic engines"
    >
      <span className="relative flex h-7 w-7 items-center justify-center">
        <svg viewBox="0 0 28 28" className="h-7 w-7 -rotate-90">
          <circle cx="14" cy="14" r={GAUGE_R} fill="none" stroke="rgba(148,163,184,0.22)" strokeWidth="2.4" />
          <motion.circle
            cx="14"
            cy="14"
            r={GAUGE_R}
            fill="none"
            stroke={color}
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeDasharray={GAUGE_C}
            initial={{ strokeDashoffset: GAUGE_C }}
            animate={{ strokeDashoffset: GAUGE_C * (1 - score / 100) }}
            transition={{ type: 'spring', stiffness: 120, damping: 22 }}
            style={{ filter: `drop-shadow(0 0 4px ${color})` }}
          />
        </svg>
        <span className="absolute h-1.5 w-1.5 rounded-full" style={{ background: color, boxShadow: `0 0 8px ${color}` }} />
      </span>
      <span
        className="num whitespace-nowrap text-[12px] font-semibold tracking-tight text-ink"
        aria-label={`Readiness ${score.toFixed(1)} of 100, ${view.readiness.label}`}
      >
        <span style={{ color }} className="sm:text-ink">
          <AnimatedNumber value={score} digits={1} />
        </span>
        <span className="hidden sm:inline">
          {' '}
          / 100 · <span style={{ color }}>{view.readiness.label.toUpperCase()}</span>
        </span>
      </span>
      <span className="hidden font-mono text-[10px] uppercase tracking-[0.14em] text-ink-2 xl:inline">Readiness</span>
      {view.isWhatIf && (
        <span className="chip border border-sim/40 bg-sim/15 font-mono text-[9.5px] uppercase tracking-[0.14em] text-sim">
          Simulated
        </span>
      )}
    </div>
  )
}

export function TopBar() {
  const mode = useTwinStore((s) => s.mode)
  const setMode = useTwinStore((s) => s.setMode)
  const setModal = useTwinStore((s) => s.setModal)
  const refreshing = useTwinStore((s) => s.refreshing)
  const sfx = useTwinStore((s) => s.sfx)
  const toggleSfx = useTwinStore((s) => s.toggleSfx)
  const motionMode = useTwinStore((s) => s.motion)
  const toggleMotion = useTwinStore((s) => s.toggleMotion)

  return (
    <header
      className="relative z-30 flex h-14 shrink-0 items-center justify-between gap-2 border-b border-line bg-[rgba(3,7,18,0.9)] px-2 backdrop-blur-xl sm:h-[60px] sm:gap-3 sm:px-4 lg:bg-[rgba(3,7,18,0.74)]"
      style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
    >
      <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
        <span className="scale-90 sm:scale-100">
          <Monogram />
        </span>
        <div className="min-w-0 leading-tight">
          <div className="flex items-center gap-2 font-display text-[13px] font-bold tracking-[0.14em] text-ink sm:text-[15px] sm:tracking-[0.18em]">
            <span className="whitespace-nowrap">
              AURA <span className="text-holo">//</span> TWIN
            </span>
            <span className="hidden items-center gap-1 font-mono text-[10px] font-medium uppercase tracking-[0.16em] text-optimal sm:inline-flex">
              <HeartPulse size={12} className="animate-pulse" />
            </span>
          </div>
          <div className="hidden font-mono text-[10px] uppercase tracking-[0.18em] text-muted md:block">
            Holographic Human OS
          </div>
        </div>
        <div className="ml-0.5 block min-w-0 sm:ml-1">
          <ReadinessPill />
        </div>
      </div>

      <div className="flex items-center gap-1.5 sm:gap-2">
        {refreshing && <span className="hidden font-mono text-[10.5px] text-holo/80 lg:inline">SYNCING…</span>}
        <div
          role="tablist"
          aria-label="Workspace mode"
          className="relative hidden rounded-control border border-line bg-[rgba(4,10,22,0.8)] p-0.5 lg:flex"
        >
          {MODES.map((item) => {
            const active = mode === item.id
            return (
              <button
                key={item.id}
                role="tab"
                aria-selected={active}
                onClick={() => setMode(item.id)}
                className={`relative rounded-[9px] px-2 py-1.5 text-[11.5px] font-medium transition sm:px-3 sm:text-[12.5px] ${
                  active ? 'text-ink' : 'text-ink-2 hover:text-ink'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="mode-plasma-pill"
                    className="absolute inset-0 rounded-[9px] border border-holo/60"
                    style={{
                      background: 'linear-gradient(120deg, rgba(56,189,248,0.26), rgba(167,139,250,0.22))',
                      boxShadow: '0 0 18px rgba(56,189,248,0.35), inset 0 1px 0 rgba(255,255,255,0.18)',
                    }}
                    transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                  />
                )}
                <span className="relative z-10 whitespace-nowrap">{item.label}</span>
              </button>
            )
          })}
        </div>

        <button type="button" className="btn-primary hidden md:inline-flex" onClick={() => setModal('log')}>
          <Plus size={14} /> Log Telemetry
        </button>
        <button
          type="button"
          className="btn-primary tap inline-flex px-2 md:hidden"
          onClick={() => setModal('log')}
          aria-label="Log Telemetry"
        >
          <Plus size={15} />
        </button>
        <button
          type="button"
          className="btn hidden px-2.5 xl:inline-flex"
          onClick={() => {
            setMode('vault')
            setModal('import')
          }}
          title="Import / Export JSON"
        >
          <Upload size={13} /> Import / Export
        </button>
        <button
          type="button"
          className={`btn hidden px-2.5 sm:inline-flex ${sfx ? 'border-optimal/60 text-optimal shadow-optimal' : ''}`}
          aria-pressed={sfx}
          onClick={toggleSfx}
          title="Procedural sci-fi UI audio (muted by default)"
        >
          {sfx ? <Volume2 size={14} /> : <VolumeX size={14} />}
          <span className="hidden font-mono text-[10.5px] uppercase tracking-[0.12em] sm:inline">SFX: {sfx ? 'ON' : 'OFF'}</span>
        </button>
        <button
          type="button"
          className={`btn tap px-2 sm:px-2.5 ${motionMode === 'reduced' ? 'border-caution/60 text-caution shadow-caution' : 'border-sim/40 text-sim'}`}
          aria-pressed={motionMode === 'reduced'}
          onClick={toggleMotion}
          title="Toggle full motion choreography or reduced motion"
        >
          {motionMode === 'reduced' ? <Accessibility size={14} /> : <Sparkles size={14} />}
          <span className="hidden font-mono text-[10.5px] uppercase tracking-[0.12em] sm:inline">
            Motion: {motionMode === 'reduced' ? 'REDUCED' : 'FULL'}
          </span>
        </button>
      </div>
    </header>
  )
}
