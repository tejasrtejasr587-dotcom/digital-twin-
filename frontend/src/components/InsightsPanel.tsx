import { memo, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { ChevronDown, Radar, Sigma } from 'lucide-react'
import { formatDateLabel, signed, STATUS_BG, STATUS_COLOR, STATUS_GLOW } from '../lib/format'
import { playClick } from '../lib/ProceduralAudio'
import { useTwinStore } from '../store/useTwinStore'
import type { AnomalyRecord } from '../types'

const AlertCard = memo(function AlertCard({ alert, index = 0 }: { alert: AnomalyRecord; index?: number }) {
  const [open, setOpen] = useState(false)
  const reduced = useTwinStore((s) => s.motion === 'reduced')
  const color = STATUS_COLOR[alert.severity]
  const glow = STATUS_GLOW[alert.severity]
  const digits = alert.metric === 'resting_hr_bpm' ? 0 : 1
  const current = alert.current_value ?? alert.value
  const mu = alert.baseline_mean
  const sigma = alert.baseline_std
  const formula = alert.formula_str ?? alert.formula

  return (
    <motion.article
      layout
      initial={reduced ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: Math.min(0.3, index * 0.06), duration: 0.32, ease: [0.2, 0.8, 0.2, 1] }}
      className="rounded-control border bg-[rgba(8,16,32,0.74)] p-3"
      style={{ borderColor: `${color}55`, boxShadow: `inset 0 1px 0 rgba(255,255,255,0.06), 0 0 24px ${color}22` }}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            className="sonar inline-block h-2 w-2 rounded-full"
            style={{ background: color, color, boxShadow: `0 0 10px ${glow}` }}
            aria-hidden
          />
          <h3 className="text-[13px] font-semibold text-ink">{alert.label}</h3>
        </div>
        <span
          className={`chip ${STATUS_BG[alert.severity]}`}
          style={{ boxShadow: `0 0 14px ${glow}` }}
        >
          {alert.severity_label}
        </span>
      </div>
      <div className="mt-2 flex items-end justify-between gap-2">
        <div>
          <div className="text-[11px] text-muted">
            {alert.direction === 'above' ? 'Above' : 'Below'} 14-day baseline
          </div>
          <div className="num text-[13px] text-ink-2">
            {current.toFixed(digits)} vs {mu.toFixed(digits)} μ
          </div>
        </div>
        <div
          className="num text-[24px] font-semibold leading-none"
          style={{ color, textShadow: `0 0 16px ${glow}` }}
        >
          z {signed(alert.z_score, 2)}
        </div>
      </div>
      <p className="mt-2 text-[12px] leading-relaxed text-ink-2">{alert.explanation}</p>
      <div className="mt-2.5 flex items-center justify-between gap-2">
        <span className="num text-[10.5px] text-muted">
          {alert.window_days}d window · n={alert.sample_count} · {alert.window_start} → {alert.window_end}
        </span>
        <button
          type="button"
          className="btn !py-1 text-[12px]"
          aria-expanded={open}
          aria-controls={`math-${alert.id}`}
          onClick={() => {
            playClick()
            setOpen((v) => !v)
          }}
        >
          <Sigma size={12} /> Inspect Math
          <ChevronDown size={12} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      </div>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            id={`math-${alert.id}`}
            key="math"
            initial={reduced ? false : { height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={reduced ? undefined : { height: 0, opacity: 0 }}
            transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden"
          >
            <div className="mt-2.5 flex flex-col gap-2 rounded-lg border border-line/70 bg-[rgba(3,7,18,0.65)] p-2.5">
              <div className="grid grid-cols-3 gap-1.5 text-center">
                <div className="rounded-md border border-line/60 bg-white/[0.03] px-1.5 py-1.5">
                  <div className="text-[9.5px] uppercase tracking-[0.14em] text-muted">Mean μ</div>
                  <div className="num text-[13px] font-semibold text-ink">{mu.toFixed(2)}</div>
                </div>
                <div className="rounded-md border border-line/60 bg-white/[0.03] px-1.5 py-1.5">
                  <div className="text-[9.5px] uppercase tracking-[0.14em] text-muted">Std σ</div>
                  <div className="num text-[13px] font-semibold text-ink">{sigma.toFixed(2)}</div>
                </div>
                <div className="rounded-md border border-line/60 bg-white/[0.03] px-1.5 py-1.5">
                  <div className="text-[9.5px] uppercase tracking-[0.14em] text-muted">Current x</div>
                  <div className="num text-[13px] font-semibold text-ink">{current.toFixed(2)}</div>
                </div>
              </div>
              <div className="rounded-md border border-holo/25 bg-holo/[0.06] px-2.5 py-2 font-mono text-[11.5px] leading-relaxed text-ink">
                <span className="text-holo">z</span> = (x − μ) / σ = ({current.toFixed(2)} − {mu.toFixed(2)}) / {sigma.toFixed(2)} ={' '}
                <span style={{ color }} className="font-semibold">
                  {signed(alert.z_score, 2)}
                </span>
              </div>
              {formula && formula !== 'z = (x - mu) / sigma' && (
                <div className="font-mono text-[10.5px] leading-relaxed text-muted">{formula}</div>
              )}
              <div className="text-[10.5px] leading-relaxed text-muted">
                Thresholds: caution |z| ≥ {alert.thresholds.caution} · overload |z| ≥ {alert.thresholds.overload}. Baseline is
                the trailing {alert.window_days}-day window excluding the evaluated day.
              </div>
              {alert.correlates && alert.correlates.length > 0 && (
                <div>
                  <div className="label mb-1">Correlated factors</div>
                  <div className="flex flex-wrap gap-1.5">
                    {alert.correlates.map((c) => (
                      <span
                        key={c.metric}
                        className="chip border border-sim/35 bg-sim/10 text-sim"
                        title={`Pearson r = ${c.r.toFixed(2)} (${c.relationship})`}
                      >
                        {c.label}
                        <span className="num opacity-80">r {signed(c.r, 2)}</span>
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="mt-2 rounded-lg border border-line/50 bg-[rgba(3,7,18,0.5)] px-2.5 py-2 text-[11.5px] leading-relaxed text-ink-2">
        <span className="font-medium text-ink">Next step: </span>
        {alert.recommended_action}
      </div>
    </motion.article>
  )
})

export function InsightsPanel() {
  const anomalies = useTwinStore((s) => s.anomalies)
  const twinState = useTwinStore((s) => s.twinState)
  const anomaliesDate = anomalies?.date

  const alerts = anomalies?.alerts ?? twinState?.anomalies ?? []
  const checked = anomalies?.checked ?? []
  const dateLabel = anomaliesDate ? formatDateLabel(anomaliesDate) : twinState ? formatDateLabel(twinState.date) : ''
  const summary =
    anomalies?.summary ||
    (alerts.length ? `${alerts.length} baseline-drift alert(s) detected.` : 'All monitored biomarkers sit within normal baseline drift.')

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="label flex items-center gap-1.5">
            <Radar size={11} className="text-overload" /> Anomaly &amp; Drift Radar
          </div>
          <div className="text-[13px] font-semibold text-ink">{dateLabel}</div>
        </div>
        <span className="chip border border-overload/30 bg-overload/10 text-overload">
          {alerts.length} alert{alerts.length === 1 ? '' : 's'}
        </span>
      </div>
      <p className="text-[12px] leading-relaxed text-ink-2">{summary}</p>

      {alerts.length === 0 ? (
        <div className="rounded-control border border-optimal/35 bg-optimal/10 p-3 text-[12px] leading-relaxed text-optimal">
          No metric crossed the |z| ≥ 1.5 caution threshold against its trailing 14-day baseline. Keep logging daily to
          keep the baseline sharp.
        </div>
      ) : (
        alerts.map((alert, index) => <AlertCard key={alert.id} alert={alert} index={index} />)
      )}

      {checked.length > 0 && (
        <div className="rounded-control border border-line bg-[rgba(8,16,32,0.72)] p-3">
          <div className="label mb-2">Evaluated metrics</div>
          <div className="flex flex-col gap-1.5">
            {checked.map((metric) => {
              const color = metric.flagged && metric.severity ? STATUS_COLOR[metric.severity] : '#475569'
              return (
                <div key={metric.metric} className="flex items-center justify-between gap-2 text-[12px]">
                  <span className="flex items-center gap-1.5 text-ink-2">
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${metric.flagged ? 'sonar' : ''}`}
                      style={{ background: color, color }}
                    />
                    {metric.label}
                  </span>
                  {metric.usable && metric.z_score !== null ? (
                    <span
                      className="num font-medium"
                      style={{ color: metric.flagged && metric.severity ? STATUS_COLOR[metric.severity] : '#F8FAFC' }}
                    >
                      {signed(metric.z_score, 2)}
                    </span>
                  ) : (
                    <span className="text-[11px] text-muted">baseline building</span>
                  )}
                </div>
              )
            })}
          </div>
          <div className="mt-2 text-[10.5px] text-muted">
            Thresholds: caution |z| ≥ 1.5 · overload |z| ≥ 2.2 · trailing 14-day baseline, excluding the evaluated day.
          </div>
        </div>
      )}
    </div>
  )
}
