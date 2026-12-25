import { useEffect } from 'react'
import { STATUS_COLOR, signed } from '../lib/format'
import { useTwinStore } from '../store/useTwinStore'

const GAUGE_MIN = -3.5
const GAUGE_MAX = 3.5

function positionFor(z: number): number {
  const clamped = Math.max(GAUGE_MIN, Math.min(GAUGE_MAX, z))
  return ((clamped - GAUGE_MIN) / (GAUGE_MAX - GAUGE_MIN)) * 100
}

export function MathDrawer() {
  const alert = useTwinStore((s) => s.mathAlert)
  const setMathAlert = useTwinStore((s) => s.setMathAlert)

  useEffect(() => {
    if (!alert) return
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMathAlert(null)
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [alert, setMathAlert])

  if (!alert) return null
  const color = STATUS_COLOR[alert.severity]
  const precision = alert.metric === 'resting_hr_bpm' ? 0 : 1

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label={`Math provenance for ${alert.label}`}>
      <button
        className="absolute inset-0 bg-[rgba(3,7,18,0.72)] backdrop-blur-md"
        aria-label="Close math drawer"
        onClick={() => setMathAlert(null)}
      />
      <aside className="thin-scroll relative flex h-full w-full max-w-[460px] flex-col overflow-y-auto border-l border-line bg-[rgba(6,12,24,0.94)] shadow-float backdrop-blur-xl">
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <div className="label">Inspect Math</div>
            <h2 className="mt-0.5 text-[17px] font-semibold text-ink">{alert.label}</h2>
            <div className="num text-[12px] text-ink-2">
              {alert.date} · z {signed(alert.z_score, 2)} · {alert.severity_label}
            </div>
          </div>
          <button className="btn h-8 w-8 !p-0" onClick={() => setMathAlert(null)} aria-label="Close">
            ×
          </button>
        </div>

        <div className="flex flex-col gap-4 p-5">
          <section>
            <div className="label mb-2">Z-score against 14-day baseline</div>
            <div className="rounded-control border border-line bg-canvas/60 p-3">
              <div className="relative h-3 w-full rounded-full bg-white/10">
                <div className="absolute inset-y-0 left-[50%] w-[11.43%] -translate-x-1/2 bg-caution/30" />
                <div className="absolute inset-y-0 left-0 w-[7.14%] rounded-l-full bg-overload/35" />
                <div className="absolute inset-y-0 right-0 w-[7.14%] rounded-r-full bg-overload/35" />
                {[-2.2, -1.5, 1.5, 2.2].map((threshold) => (
                  <div
                    key={threshold}
                    className="absolute top-[-3px] h-[18px] w-px bg-white/40"
                    style={{ left: `${positionFor(threshold)}%` }}
                  />
                ))}
                <div
                  className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow"
                  style={{ left: `${positionFor(alert.z_score)}%`, background: color }}
                />
              </div>
              <div className="num mt-1.5 flex justify-between text-[10px] text-muted">
                <span>−3.5</span>
                <span>−1.5</span>
                <span>0</span>
                <span>+1.5</span>
                <span>+2.2</span>
                <span>+3.5</span>
              </div>
              <div className="mt-2 flex justify-between text-[11px] text-ink-2">
                <span>Caution at |z| ≥ {alert.thresholds.caution}</span>
                <span>Overload at |z| ≥ {alert.thresholds.overload}</span>
              </div>
            </div>
          </section>

          <section>
            <div className="label mb-1.5">Formula</div>
            <div className="num rounded-control border border-line bg-canvas px-3 py-2.5 text-[12px] leading-relaxed text-ink">
              {alert.formula}
            </div>
          </section>

          <section>
            <div className="label mb-1.5">Calculation</div>
            <div className="num rounded-control border border-line bg-canvas px-3 py-2.5 text-[12px] leading-relaxed text-ink">
              {alert.calculation}
            </div>
          </section>

          <section>
            <div className="label mb-1.5">Inputs</div>
            <div className="grid grid-cols-2 gap-1.5">
              {[
                { label: 'Observed value', value: alert.value.toFixed(precision) },
                { label: 'Baseline mean μ', value: alert.baseline_mean.toFixed(2) },
                { label: 'Baseline std σ', value: alert.baseline_std.toFixed(2) },
                { label: 'Direction', value: alert.direction },
                { label: 'Window', value: `${alert.window_days} days` },
                { label: 'Samples', value: `${alert.sample_count}` },
              ].map((item) => (
                <div key={item.label} className="rounded-control border border-line bg-surface px-2.5 py-2">
                  <div className="text-[10.5px] text-muted">{item.label}</div>
                  <div className="num text-[13px] font-medium text-ink">{item.value}</div>
                </div>
              ))}
            </div>
            <div className="num mt-1.5 text-[10.5px] text-muted">
              Baseline window: {alert.window_start} → {alert.window_end}
            </div>
          </section>

          <section>
            <div className="label mb-1.5">Why this fired</div>
            <p className="text-[12.5px] leading-relaxed text-ink-2">{alert.reasoning}</p>
          </section>

          <section>
            <div className="label mb-1.5">Recommended action</div>
            <div className="rounded-control border border-line bg-surface px-3 py-2.5 text-[12.5px] leading-relaxed text-ink">
              {alert.recommended_action}
            </div>
          </section>
        </div>
      </aside>
    </div>
  )
}
