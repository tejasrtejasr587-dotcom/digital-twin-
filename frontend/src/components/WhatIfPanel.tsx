import type { CSSProperties } from 'react'
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceArea,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { motion } from 'framer-motion'
import { Play, RotateCcw, Sparkles, Zap } from 'lucide-react'
import { useView } from '../lib/derive'
import { HOLO_COLOR, SIM_COLOR, STATUS_BG, STATUS_COLOR, formatClock, signed } from '../lib/format'
import { playClick } from '../lib/ProceduralAudio'
import { useTwinStore } from '../store/useTwinStore'
import type { AlertnessSummary, NodeKey, PartialWhatIfParams, WhatIfParams, WhatIfResult, WhatIfSeriesPoint } from '../types'
import { AnimatedNumber } from './AnimatedNumber'

/** UI-facing preset labels matched to backend preset ids. */
const PRESET_LABEL: Record<string, string> = {
  balanced_recovery: 'Optimal Recovery',
  all_nighter_crunch: 'All-Nighter Crunch',
  high_intensity_race_prep: 'Peak Race Prep',
  late_caffeine_deficit: 'Late Caffeine + Deficit',
}

const PRESET_ACCENT: Record<string, string> = {
  balanced_recovery: '#2DD4BF',
  all_nighter_crunch: '#F43F5E',
  high_intensity_race_prep: '#F59E0B',
  late_caffeine_deficit: '#A78BFA',
}

interface SliderDef {
  key: keyof WhatIfParams
  label: string
  min: number
  max: number
  step: number
  display: (value: number) => string
  fallback: number
  accent: string
}

const SLIDERS: SliderDef[] = [
  { key: 'sleep_hours', label: 'Planned sleep', min: 3, max: 10, step: 0.25, display: (v) => `${v.toFixed(2)} h`, fallback: 7.5, accent: '#38BDF8' },
  {
    key: 'sleep_onset_shift_hours',
    label: 'Bedtime shift',
    min: -2,
    max: 4,
    step: 0.25,
    display: (v) => `${signed(v, 2)} h`,
    fallback: 0,
    accent: '#A78BFA',
  },
  { key: 'workout_minutes', label: 'Workout duration', min: 0, max: 120, step: 5, display: (v) => `${Math.round(v)} min`, fallback: 45, accent: '#2DD4BF' },
  { key: 'workout_met', label: 'Workout intensity', min: 2, max: 11, step: 0.5, display: (v) => `${v.toFixed(1)} MET`, fallback: 5, accent: '#F59E0B' },
  {
    key: 'caloric_delta_kcal',
    label: 'Caloric delta',
    min: -1000,
    max: 1000,
    step: 25,
    display: (v) => `${signed(v, 0)} kcal`,
    fallback: 0,
    accent: '#38BDF8',
  },
  { key: 'caffeine_mg', label: 'Caffeine dose', min: 0, max: 400, step: 10, display: (v) => `${Math.round(v)} mg`, fallback: 180, accent: '#F59E0B' },
  { key: 'caffeine_time_hour', label: 'Last caffeine time', min: 7, max: 22, step: 0.5, display: (v) => formatClock(v), fallback: 10, accent: '#A78BFA' },
  {
    key: 'mental_stress_delta',
    label: 'Mental stress delta',
    min: -3,
    max: 4,
    step: 0.5,
    display: (v) => signed(v, 1),
    fallback: 0,
    accent: '#F43F5E',
  },
]

function valueFor(def: SliderDef, params: PartialWhatIfParams, result: WhatIfResult | null): number {
  const explicit = params[def.key]
  if (explicit !== undefined) return explicit
  if (def.key === 'sleep_onset_shift_hours' || def.key === 'caloric_delta_kcal' || def.key === 'mental_stress_delta') return def.fallback
  if (result) {
    const resolved = result.params[def.key]
    if (typeof resolved === 'number' && def.key !== 'horizon_hours') return resolved
    const base = (result.baseline as unknown as Record<string, unknown>)[def.key]
    if (typeof base === 'number') return base
  }
  return def.fallback
}

function DeltaChip({ delta, digits = 1 }: { delta: number; digits?: number }) {
  const tone =
    Math.abs(delta) < 0.05
      ? 'border border-line bg-white/5 text-ink-2'
      : delta > 0
        ? 'border border-optimal/35 bg-optimal/15 text-optimal'
        : 'border border-overload/35 bg-overload/15 text-overload'
  return <span className={`num chip ${tone}`}>{signed(delta, digits)}</span>
}

function ReadinessCompare({ result }: { result: WhatIfResult }) {
  const { baseline, simulated, deltas } = result
  const simColor = STATUS_COLOR[simulated.readiness.status]
  return (
    <div
      className="rounded-control border border-line bg-[rgba(8,16,32,0.7)] p-3"
      style={{ boxShadow: `inset 0 1px 0 rgba(255,255,255,0.06), 0 0 26px ${simColor}1f` }}
    >
      <div className="label mb-2">Readiness projection</div>
      <div className="flex items-end justify-between gap-3">
        <div>
          <div className="text-[11px] text-muted">Baseline</div>
          <div className="num text-[24px] font-semibold leading-none text-ink-2">
            <AnimatedNumber value={baseline.readiness.score} digits={1} />
          </div>
        </div>
        <div className="pb-1 text-holo/70" aria-hidden="true">
          →
        </div>
        <div className="text-right">
          <div className="text-[11px] text-muted">Simulated</div>
          <div className="flex items-center justify-end gap-2">
            <span className="num text-[30px] font-semibold leading-none" style={{ color: simColor, textShadow: `0 0 18px ${simColor}88` }}>
              <AnimatedNumber value={simulated.readiness.score} digits={1} />
            </span>
            <span className={`chip ${STATUS_BG[simulated.readiness.status]}`}>{simulated.readiness.label}</span>
          </div>
        </div>
      </div>
      <div className="mt-2 flex items-center justify-between text-[12px] text-ink-2">
        <span>Change vs today&apos;s inputs</span>
        <DeltaChip delta={deltas.readiness.score} />
      </div>
    </div>
  )
}

function KpiCards({ result }: { result: WhatIfResult }) {
  const { baseline, simulated, deltas } = result
  const sleepPenalty = baseline.sleep_efficiency_pct - simulated.sleep_efficiency_pct
  const reduced = useTwinStore((s) => s.motion === 'reduced')
  const readinessDelta = deltas.readiness.score
  const cards = [
    {
      label: 'Readiness Δ',
      value: readinessDelta,
      digits: 1,
      signed: true,
      suffix: '',
      sub: `${baseline.readiness.score.toFixed(1)} → ${simulated.readiness.score.toFixed(1)}`,
      color: readinessDelta > 0.05 ? STATUS_COLOR.optimal : readinessDelta < -0.05 ? STATUS_COLOR.overload : '#94A3B8',
      glow: readinessDelta > 0.05 ? 'rgba(45,212,191,0.35)' : readinessDelta < -0.05 ? 'rgba(244,63,94,0.4)' : 'transparent',
    },
    {
      label: 'Projected ACWR',
      value: simulated.acwr,
      digits: 2,
      signed: false,
      suffix: '',
      sub: `Δ ${signed(deltas.acwr, 2)} vs base`,
      color: simulated.acwr > 1.5 ? STATUS_COLOR.overload : simulated.acwr > 1.3 ? STATUS_COLOR.caution : STATUS_COLOR.optimal,
      glow: 'rgba(56,189,248,0.22)',
    },
    {
      label: 'Recovery delay',
      value: simulated.recovery_delay_hours,
      digits: 1,
      signed: false,
      suffix: ' h',
      sub: `Δ ${signed(deltas.recovery_delay_hours, 1)} h vs base`,
      color: simulated.recovery_delay_hours > 2 ? STATUS_COLOR.caution : '#F8FAFC',
      glow: 'rgba(56,189,248,0.22)',
    },
    {
      label: 'Sleep penalty',
      value: sleepPenalty,
      digits: 1,
      signed: false,
      suffix: ' pp',
      sub: `${simulated.sleep_efficiency_pct.toFixed(1)}% vs ${baseline.sleep_efficiency_pct.toFixed(1)}%`,
      color: sleepPenalty > 2 ? STATUS_COLOR.overload : sleepPenalty > 0.5 ? STATUS_COLOR.caution : STATUS_COLOR.optimal,
      glow: sleepPenalty > 2 ? 'rgba(244,63,94,0.32)' : 'rgba(45,212,191,0.22)',
    },
  ]
  return (
    <div className="grid grid-cols-2 gap-1.5">
      {cards.map((card, i) => (
        <motion.div
          key={card.label}
          initial={reduced ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: i * 0.04, duration: 0.3 }}
          whileHover={reduced ? undefined : { y: -2 }}
          className="rounded-control border border-line bg-[rgba(8,16,32,0.72)] px-2.5 py-2"
          style={{ boxShadow: `inset 0 1px 0 rgba(255,255,255,0.06), 0 0 20px ${card.glow}` }}
        >
          <div className="truncate text-[10.5px] text-muted">{card.label}</div>
          <div className="num text-[18px] font-semibold leading-tight" style={{ color: card.color, textShadow: `0 0 14px ${card.glow}` }}>
            <AnimatedNumber value={card.value} digits={card.digits} signed={card.signed} suffix={card.suffix ?? ''} />
          </div>
          <div className="num text-[10px] text-ink-2">{card.sub}</div>
        </motion.div>
      ))}
    </div>
  )
}

const NODE_ORDER: NodeKey[] = ['cns', 'cardiovascular', 'respiratory', 'metabolic', 'musculoskeletal']

function NodeDeltas({ result }: { result: WhatIfResult }) {
  return (
    <div className="rounded-control border border-line bg-[rgba(8,16,32,0.72)] p-3">
      <div className="label mb-2">System impact</div>
      <div className="flex flex-col gap-2.5">
        {NODE_ORDER.map((key) => {
          const baseNode = result.baseline.nodes[key]
          const simNode = result.simulated.nodes[key]
          const delta = result.deltas.nodes[key].score
          const width = Math.min(50, (Math.abs(delta) / 30) * 50)
          const barColor = delta >= 0 ? STATUS_COLOR.optimal : STATUS_COLOR.overload
          return (
            <div key={key}>
              <div className="mb-1 flex items-center justify-between gap-2 text-[12px]">
                <span className="truncate font-medium text-ink">{simNode.label}</span>
                <span className="flex shrink-0 items-center gap-1.5">
                  <span className="num text-muted">{baseNode.score.toFixed(0)}</span>
                  <span className="text-muted">→</span>
                  <span className="num font-semibold text-ink">{simNode.score.toFixed(0)}</span>
                  <span className={`num w-11 text-right font-medium ${delta > 0.05 ? 'text-optimal' : delta < -0.05 ? 'text-overload' : 'text-muted'}`}>
                    {signed(delta, 1)}
                  </span>
                </span>
              </div>
              <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div className="absolute left-1/2 top-0 h-full w-px bg-white/25" />
                <motion.div
                  className="absolute top-0 h-full rounded-full"
                  animate={{ left: delta >= 0 ? '50%' : `${50 - width}%`, width: `${width}%` }}
                  transition={{ type: 'spring', stiffness: 200, damping: 26 }}
                  style={{ background: barColor, boxShadow: `0 0 10px ${barColor}` }}
                />
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

interface ChartTooltipProps {
  active?: boolean
  payload?: { payload: WhatIfSeriesPoint }[]
}

function ChartTooltip({ active, payload }: ChartTooltipProps) {
  if (!active || !payload || payload.length === 0) return null
  const point = payload[0].payload
  return (
    <div className="frost px-2.5 py-1.5 text-[11px]">
      <div className="mb-0.5 font-medium text-ink">
        {point.label} · +{point.hour_offset}h{point.simulated_asleep ? ' · asleep' : ''}
      </div>
      <div className="num" style={{ color: HOLO_COLOR }}>
        Baseline alertness {point.baseline_alertness.toFixed(0)}
      </div>
      <div className="num" style={{ color: SIM_COLOR }}>
        Simulated alertness {point.simulated_alertness.toFixed(0)}
      </div>
    </div>
  )
}

function AlertnessChart({ result }: { result: WhatIfResult }) {
  const { series, params } = result
  const asleepRuns: { x1: number; x2: number }[] = []
  let runStart: number | null = null
  series.forEach((point, index) => {
    if (point.simulated_asleep && runStart === null) runStart = index
    const next = series[index + 1]
    if (runStart !== null && (!next || !next.simulated_asleep)) {
      asleepRuns.push({ x1: series[runStart].hour_offset, x2: point.hour_offset })
      runStart = null
    }
  })
  const ticks = [0, 12, 24, 36, 48, 60, 72].filter((tick) => tick <= params.horizon_hours)
  return (
    <div className="rounded-control border border-line bg-[rgba(8,16,32,0.72)] p-3">
      <div className="mb-1 flex items-center justify-between gap-2">
        <div className="label">Baseline vs. Simulated · 48h forecast</div>
        <div className="flex items-center gap-3 text-[10.5px] text-ink-2">
          <span className="flex items-center gap-1">
            <span className="inline-block h-0.5 w-4 border-t-2 border-dashed" style={{ borderColor: HOLO_COLOR }} />
            Baseline
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block h-0.5 w-4" style={{ background: SIM_COLOR, boxShadow: `0 0 6px ${SIM_COLOR}` }} />
            Simulated
          </span>
        </div>
      </div>
      <div className="h-40 w-full">
        <ResponsiveContainer width="100%" height="100%" debounce={120}>
          <LineChart data={series} margin={{ top: 6, right: 6, left: -18, bottom: 0 }}>
            <CartesianGrid stroke="rgba(56,189,248,0.10)" vertical={false} />
            <XAxis
              dataKey="hour_offset"
              ticks={ticks}
              tickFormatter={(value: number) => `+${value}h`}
              tick={{ fontSize: 10, fill: '#74849B', fontFamily: 'JetBrains Mono, monospace' }}
              axisLine={{ stroke: 'rgba(56,189,248,0.22)' }}
              tickLine={false}
            />
            <YAxis
              domain={[0, 100]}
              ticks={[0, 50, 100]}
              tick={{ fontSize: 10, fill: '#74849B', fontFamily: 'JetBrains Mono, monospace' }}
              axisLine={false}
              tickLine={false}
            />
            {asleepRuns.map((run, index) => (
              <ReferenceArea key={index} x1={run.x1} x2={run.x2} fill="rgba(167,139,250,0.12)" strokeOpacity={0} />
            ))}
            <Tooltip content={<ChartTooltip />} cursor={{ stroke: 'rgba(56,189,248,0.35)', strokeDasharray: '3 3' }} />
            <Line
              type="monotone"
              dataKey="baseline_alertness"
              stroke={HOLO_COLOR}
              strokeWidth={1.6}
              strokeDasharray="4 3"
              dot={false}
              isAnimationActive={false}
            />
            <Line
              type="monotone"
              dataKey="simulated_alertness"
              stroke={SIM_COLOR}
              strokeWidth={2.4}
              dot={false}
              isAnimationActive={false}
              style={{ filter: 'drop-shadow(0 0 4px rgba(167,139,250,0.85))' }}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}

function AlertnessStats({
  summary,
  deltas,
  horizon,
}: {
  summary: AlertnessSummary
  deltas: AlertnessSummary
  horizon: number
}) {
  void horizon
  const cells = [
    { label: '48h mean', value: summary.mean, delta: deltas.mean, digits: 0 },
    { label: `Peak +${summary.peak_hour_offset.toFixed(0)}h`, value: summary.peak, delta: deltas.peak, digits: 0 },
    { label: 'Trough', value: summary.trough, delta: deltas.trough, digits: 0 },
  ]
  return (
    <div className="grid grid-cols-3 gap-1.5">
      {cells.map((cell) => (
        <div key={cell.label} className="rounded-control border border-line bg-[rgba(8,16,32,0.72)] px-2.5 py-2">
          <div className="truncate text-[10.5px] text-muted">{cell.label}</div>
          <div className="num text-[17px] font-semibold text-ink">
            <AnimatedNumber value={cell.value} digits={cell.digits} />
          </div>
          <div className="num text-[10.5px] text-ink-2">
            <span className={cell.delta > 0.05 ? 'text-optimal' : cell.delta < -0.05 ? 'text-overload' : ''}>{signed(cell.delta, 1)}</span> vs base
          </div>
        </div>
      ))}
    </div>
  )
}

function SideStats({ result }: { result: WhatIfResult }) {
  const { baseline, simulated, deltas } = result
  const rows = [
    { label: 'Sleep efficiency', base: `${baseline.sleep_efficiency_pct.toFixed(1)}%`, sim: `${simulated.sleep_efficiency_pct.toFixed(1)}%`, delta: deltas.sleep_efficiency_pct, digits: 1 },
    { label: 'Energy balance', base: `${signed(baseline.energy_balance_kcal, 0)} kcal`, sim: `${signed(simulated.energy_balance_kcal, 0)} kcal`, delta: deltas.energy_balance_kcal, digits: 0 },
    { label: 'ACWR', base: baseline.acwr.toFixed(2), sim: simulated.acwr.toFixed(2), delta: deltas.acwr, digits: 2 },
    { label: 'Caffeine at bedtime', base: `${Math.round(baseline.caffeine_at_bedtime_mg)} mg`, sim: `${Math.round(simulated.caffeine_at_bedtime_mg)} mg`, delta: deltas.caffeine_at_bedtime_mg, digits: 0 },
  ]
  return (
    <div className="rounded-control border border-line bg-[rgba(8,16,32,0.72)] p-3">
      <div className="label mb-2">Metabolic &amp; load</div>
      <div className="flex flex-col gap-2">
        {rows.map((row) => (
          <div key={row.label} className="flex items-center justify-between gap-2 text-[12px]">
            <span className="text-ink-2">{row.label}</span>
            <span className="flex items-center gap-1.5">
              <span className="num text-muted">{row.base}</span>
              <span className="text-muted">→</span>
              <span className="num font-medium text-ink">{row.sim}</span>
              <DeltaChip delta={row.delta} digits={row.digits} />
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

export function WhatIfPanel() {
  const mode = useTwinStore((s) => s.mode)
  const setMode = useTwinStore((s) => s.setMode)
  const params = useTwinStore((s) => s.params)
  const setParam = useTwinStore((s) => s.setParam)
  const presets = useTwinStore((s) => s.presets)
  const activePreset = useTwinStore((s) => s.activePreset)
  const applyPreset = useTwinStore((s) => s.applyPreset)
  const resetParams = useTwinStore((s) => s.resetParams)
  const whatIf = useTwinStore((s) => s.whatIf)
  const loading = useTwinStore((s) => s.whatIfLoading)
  const twinState = useTwinStore((s) => s.twinState)
  const selectNode = useTwinStore((s) => s.selectNode)
  void twinState
  const view = useView()

  return (
    <div className="flex flex-col gap-3">
      {mode !== 'whatif' && (
        <div
          className="flex items-center justify-between gap-2 rounded-control border border-sim/40 bg-sim/10 px-3 py-2 text-[12px] text-ink"
          style={{ boxShadow: '0 0 20px rgba(167,139,250,0.18)' }}
        >
          <span>Draft a scenario, then project it onto today&apos;s twin.</span>
          <button type="button" className="btn-sim !py-1" onClick={() => setMode('whatif')}>
            <Play size={12} /> Run simulation
          </button>
        </div>
      )}

      <div>
        <div className="label mb-1.5 flex items-center gap-1.5">
          <Sparkles size={11} className="text-sim" /> Scenario presets
        </div>
        <div className="flex flex-wrap gap-1.5">
          {presets.map((preset) => {
            const label = PRESET_LABEL[preset.id] ?? preset.name
            const accent = PRESET_ACCENT[preset.id] ?? '#A78BFA'
            const active = activePreset === preset.id
            return (
              <motion.button
                key={preset.id}
                type="button"
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.97 }}
                onClick={() => void applyPreset(preset.id)}
                title={preset.description}
                className={`preset-chip rounded-full border px-2.5 py-1 text-[12px] font-medium transition ${
                  active ? 'text-ink' : 'border-line bg-[rgba(10,18,34,0.6)] text-ink-2 hover:border-holo/50 hover:text-ink'
                }`}
                style={
                  active
                    ? { borderColor: accent, background: `${accent}26`, boxShadow: `0 0 18px ${accent}66` }
                    : undefined
                }
              >
                {label}
              </motion.button>
            )
          })}
        </div>
      </div>

      <div className="flex flex-col gap-3 rounded-control border border-line bg-[rgba(8,16,32,0.72)] p-3">
        {SLIDERS.map((def) => {
          const value = valueFor(def, params, whatIf)
          const isDirty = params[def.key] !== undefined
          const fill = ((value - def.min) / (def.max - def.min)) * 100
          return (
            <label key={def.key} className="block">
              <div className="mb-1 flex items-center justify-between text-[12px]">
                <span className="font-medium text-ink-2">
                  {def.label}
                  {isDirty && (
                    <span className="ml-1.5 rounded-full border border-sim/40 bg-sim/15 px-1.5 py-px font-mono text-[9.5px] uppercase tracking-wide text-sim">
                      changed
                    </span>
                  )}
                </span>
                <span className="num text-ink" style={{ color: isDirty ? def.accent : undefined }}>
                  {def.display(value)}
                </span>
              </div>
              <input
                type="range"
                min={def.min}
                max={def.max}
                step={def.step}
                value={value}
                aria-label={def.label}
                onChange={(event) => setParam(def.key as keyof PartialWhatIfParams, Number(event.target.value))}
                className="holo-slider"
                style={
                  {
                    '--fill': `${Math.max(0, Math.min(100, fill))}%`,
                    '--slider-accent': def.accent,
                    '--slider-glow': `${def.accent}aa`,
                  } as CSSProperties
                }
              />
            </label>
          )
        })}
        <div className="flex items-center justify-between border-t border-line/60 pt-2.5">
          <span className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-muted">Forecast horizon</span>
          <span className="chip border border-holo/35 bg-holo/10 font-mono text-holo">48 h · hourly</span>
        </div>
      </div>

      <div className="flex items-center justify-between">
        <button
          type="button"
          className="btn"
          onClick={() => {
            playClick()
            void resetParams()
          }}
          disabled={Object.keys(params).length === 0}
        >
          <RotateCcw size={13} /> Reset Baseline
        </button>
        {loading && (
          <span className="flex items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-[0.14em] text-sim">
            <Zap size={12} className="animate-pulse" /> Simulating…
          </span>
        )}
      </div>

      {whatIf ? (
        <div className="flex flex-col gap-3">
          <ReadinessCompare result={whatIf} />
          <KpiCards result={whatIf} />
          <NodeDeltas result={whatIf} />
          <AlertnessChart result={whatIf} />
          <AlertnessStats summary={whatIf.simulated.alertness} deltas={whatIf.deltas.alertness} horizon={whatIf.params.horizon_hours} />
          <SideStats result={whatIf} />
          {mode === 'whatif' && view && (
            <div className="text-[11px] leading-relaxed text-muted">
              Click any hologram node or biomarker to inspect the simulated organ state. Every slider moves the 3D twin into
              live simulation preview and recomputes these values in the Python physiology engines.
            </div>
          )}
          <button type="button" className="btn self-start" onClick={() => selectNode('cns')}>
            Inspect CNS node
          </button>
        </div>
      ) : (
        <div className="rounded-control border border-dashed border-line bg-[rgba(8,16,32,0.5)] p-4 text-center text-[12px] text-ink-2">
          {loading ? 'Running the simulation…' : 'Run a simulation to see readiness, node and alertness projections.'}
        </div>
      )}
    </div>
  )
}
