import { memo } from 'react'
import { Area, AreaChart, ResponsiveContainer } from 'recharts'
import { motion } from 'framer-motion'
import { useView } from '../lib/derive'
import { STATUS_BG, STATUS_COLOR, STATUS_GLOW, signed } from '../lib/format'
import { playClick } from '../lib/ProceduralAudio'
import { useTwinStore } from '../store/useTwinStore'
import type { Biomarker, NodeKey } from '../types'
import { AnimatedNumber } from './AnimatedNumber'
import { EcgOscilloscope } from './EcgOscilloscope'

const SYSTEMS: { key: NodeKey | 'all'; label: string; short: string }[] = [
  { key: 'all', label: 'All Systems', short: 'All' },
  { key: 'cns', label: 'CNS / Cognitive', short: 'CNS' },
  { key: 'cardiovascular', label: 'Cardiovascular', short: 'Cardio' },
  { key: 'respiratory', label: 'Respiratory', short: 'Resp' },
  { key: 'metabolic', label: 'Metabolic', short: 'Metab' },
  { key: 'musculoskeletal', label: 'Musculoskeletal', short: 'Musculo' },
]

function Sparkline({ values, color, id }: { values: number[]; color: string; id: string }) {
  if (values.length < 2) return <div className="h-7 w-[80px]" />
  const data = values.map((v, i) => ({ i, v }))
  const gid = `spark-${id}`
  return (
    <div className="h-7 w-[80px] shrink-0" style={{ filter: `drop-shadow(0 0 4px ${color}aa)` }}>
      <ResponsiveContainer width="100%" height="100%" debounce={120}>
        <AreaChart data={data} margin={{ top: 3, right: 1, bottom: 1, left: 1 }}>
          <defs>
            <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.5} />
              <stop offset="100%" stopColor={color} stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <Area
            type="monotone"
            dataKey="v"
            stroke={color}
            strokeWidth={1.7}
            fill={`url(#${gid})`}
            isAnimationActive={false}
            dot={false}
            activeDot={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}

const BiomarkerCard = memo(function BiomarkerCard({ bio, index }: { bio: Biomarker; index: number }) {
  const selectNode = useTwinStore((s) => s.selectNode)
  const reduced = useTwinStore((s) => s.motion === 'reduced')
  const delta = bio.delta_vs_14d
  const good = delta !== null ? (bio.higher_is_better ? delta > 0 : delta < 0) : null
  const arrow = delta === null || delta === 0 ? '' : delta > 0 ? '↑' : '↓'
  const color = STATUS_COLOR[bio.status]
  return (
    <motion.button
      type="button"
      onClick={() => {
        playClick()
        selectNode(bio.node)
      }}
      initial={reduced ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.04 * index, duration: 0.35 }}
      whileHover={reduced ? undefined : { y: -2 }}
      className="card group w-full p-2.5 text-left transition hover:border-holo/55 hover:shadow-holo-soft focus:outline-none focus-visible:ring-2 focus-visible:ring-holo/60"
      style={{ boxShadow: `inset 0 1px 0 rgba(255,255,255,0.08), 0 0 0 0 transparent` }}
      title={`Baseline 14d: ${bio.baseline_14d === null ? 'n/a' : bio.baseline_14d.toFixed(2)}`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-[11.5px] font-medium text-ink-2 group-hover:text-ink">{bio.label}</span>
        <span
          className="h-2 w-2 shrink-0 rounded-full"
          style={{ background: color, boxShadow: `0 0 8px ${STATUS_GLOW[bio.status]}` }}
          aria-label={bio.status}
        />
      </div>
      <div className="mt-1 flex items-end justify-between gap-2">
        <div className="flex items-baseline gap-1">
          <span className="num text-[20px] font-semibold leading-none text-ink">
            <AnimatedNumber value={bio.value} digits={bio.precision > 0 ? bio.precision : 0} />
          </span>
          <span className="font-mono text-[10px] text-muted">{bio.unit}</span>
        </div>
        <Sparkline values={bio.spark} color={color} id={bio.key} />
      </div>
      <div className="mt-1.5 flex items-center gap-1 text-[10.5px]">
        {delta === null ? (
          <span className="text-muted">Building 14-day baseline</span>
        ) : (
          <>
            <span className={`num rounded-full px-1.5 py-px font-medium ${good === null ? 'text-muted' : good ? 'bg-optimal/15 text-optimal' : 'bg-overload/15 text-overload'}`}>
              {arrow} {signed(delta, bio.precision > 0 ? bio.precision : 1)}
            </span>
            <span className="text-muted">vs 14d</span>
          </>
        )}
      </div>
    </motion.button>
  )
})

function EcgWidget() {
  const view = useView()
  if (!view) return null
  const hr = view.biomarkers.resting_hr?.value ?? 62
  const hrv = view.biomarkers.hrv_rmssd?.value ?? 45
  const color = view.isWhatIf ? '#A78BFA' : STATUS_COLOR[view.status]
  return (
    <motion.section
      layout
      className="card hud-corners p-2.5"
      style={{ borderColor: `${color}55`, boxShadow: `inset 0 1px 0 rgba(255,255,255,0.08), 0 0 22px ${color}22` }}
    >
      <div className="mb-1.5 flex items-center justify-between">
        <span className="label flex items-center gap-1.5">
          <span className="sonar inline-block h-1.5 w-1.5 rounded-full" style={{ background: color, color }} />
          Live ECG Oscilloscope
        </span>
        <span className="num text-[12px] font-semibold" style={{ color }}>
          <AnimatedNumber value={hr} digits={0} /> <span className="font-mono text-[9.5px] font-normal text-ink-2">BPM</span>
        </span>
      </div>
      <EcgOscilloscope bpm={hr} hrvMs={hrv} status={view.status} simulated={view.isWhatIf} />
      <div className="mt-1 flex justify-between font-mono text-[9.5px] uppercase tracking-[0.12em] text-muted">
        <span>Lead II · Sinus</span>
        <span>HRV rMSSD {hrv.toFixed(0)} ms</span>
      </div>
    </motion.section>
  )
}

export function LeftRail() {
  const view = useView()
  const activeSystem = useTwinStore((s) => s.activeSystem)
  const setActiveSystem = useTwinStore((s) => s.setActiveSystem)
  const twinState = useTwinStore((s) => s.twinState)

  if (!view || !twinState) return null

  return (
    <aside className="thin-scroll flex flex-col gap-3 lg:h-full lg:min-h-0 lg:overflow-y-auto lg:pr-1">
      <section>
        <div className="label mb-2">System Layers</div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter physiological systems">
          {SYSTEMS.map(({ key, label, short }) => {
            const node = key === 'all' ? null : view.nodes[key]
            const active = activeSystem === key
            const color = node ? (view.isWhatIf ? '#A78BFA' : STATUS_COLOR[node.status]) : '#38BDF8'
            return (
              <button
                key={key}
                type="button"
                aria-pressed={active}
                aria-label={label}
                onClick={() => {
                  playClick()
                  setActiveSystem(key)
                }}
                className={`tap inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] font-medium transition ${
                  active ? 'text-ink' : 'border-line bg-[rgba(10,18,34,0.55)] text-ink-2 hover:border-holo/45 hover:text-ink'
                }`}
                style={
                  active
                    ? { borderColor: color, background: `${color}22`, boxShadow: `0 0 16px ${color}55` }
                    : undefined
                }
              >
                {node && <span className="h-1.5 w-1.5 rounded-full" style={{ background: color, boxShadow: `0 0 6px ${color}` }} />}
                <span className="hidden sm:inline lg:inline">{label}</span>
                <span className="sm:hidden lg:hidden">{short}</span>
                {node && <span className={`num rounded-full px-1.5 text-[10.5px] ${active ? 'bg-white/10 text-ink' : STATUS_BG[node.status]}`}>{node.score.toFixed(0)}</span>}
              </button>
            )
          })}
        </div>
      </section>

      <EcgWidget />

      <section>
        <div className="label mb-2 flex items-center justify-between">
          <span>Live Biomarkers</span>
          <span className="normal-case tracking-normal text-muted">{view.isWhatIf ? 'simulated values' : '14-day drift'}</span>
        </div>
        <div className="grid grid-cols-2 gap-1.5 lg:grid-cols-1">
          {Object.values(view.biomarkers).map((bio, i) => (
            <BiomarkerCard key={bio.key} bio={bio} index={i} />
          ))}
        </div>
      </section>
    </aside>
  )
}
