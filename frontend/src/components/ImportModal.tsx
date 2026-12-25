import { useState } from 'react'
import { describeError, toIsoDate } from '../lib/api'
import { useTwinStore } from '../store/useTwinStore'

function sampleRecord() {
  return {
    date: toIsoDate(new Date()),
    biometrics: { resting_hr_bpm: 55, hrv_rmssd_ms: 62.0, spo2_pct: 97.6, respiratory_rate_rpm: 14.0 },
    sleep: { duration_hours: 7.6, efficiency_pct: 88.0, bedtime_hour: 23.0 },
    activity: { steps: 8400, workout_minutes: 45, workout_met: 7.0 },
    nutrition: { calories_in: 2420, protein_g: 122, hydration_l: 2.6, caffeine_mg: 180, last_caffeine_hour: 10.5 },
    cognitive: { deep_work_hours: 3.5, screen_time_hours: 5.0, self_reported_stress_1_10: 4 },
  }
}

export function ImportModal() {
  const modal = useTwinStore((s) => s.modal)
  const setModal = useTwinStore((s) => s.setModal)
  const importJson = useTwinStore((s) => s.importJson)
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  if (modal !== 'import') return null

  const submit = async () => {
    setBusy(true)
    setError(null)
    try {
      await importJson(text)
    } catch (err) {
      setError(describeError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-[rgba(3,7,18,0.72)] p-3 backdrop-blur-md" role="dialog" aria-modal="true" aria-label="Import telemetry JSON">
      <div className="card flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          <div>
            <div className="label">Data Vault</div>
            <h2 className="text-[16px] font-semibold text-ink">Import telemetry JSON</h2>
          </div>
          <button className="btn h-8 w-8 !p-0" onClick={() => setModal(null)} aria-label="Close import">
            ×
          </button>
        </div>
        <div className="thin-scroll flex-1 overflow-y-auto px-5 py-4">
          <p className="mb-2 text-[12px] leading-relaxed text-ink-2">
            Paste a JSON array of DayRecord objects, or an export file shaped like <code>{'{records: [...]}'}</code>. The
            import is atomic: if any record is invalid, nothing is written.
          </p>
          <textarea
            value={text}
            onChange={(event) => {
              setText(event.target.value)
              setError(null)
            }}
            rows={12}
            spellCheck={false}
            placeholder='[{"date":"2026-12-21","biometrics":{...},"sleep":{...},"activity":{...},"nutrition":{...},"cognitive":{...}}]'
            className="num w-full rounded-control border border-line bg-canvas px-3 py-2 text-[11.5px] leading-relaxed text-ink outline-none focus:border-ink/50"
          />
          {error && (
            <div className="mt-3 rounded-control border border-overload/45 bg-overload/10 px-3 py-2 text-[12px] leading-relaxed text-[#FDA4AF]" role="alert">
              {error}
            </div>
          )}
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-line px-5 py-3">
          <button className="btn" onClick={() => setText(JSON.stringify([sampleRecord()], null, 2))}>
            Insert example
          </button>
          <div className="flex items-center gap-2">
            <button className="btn" onClick={() => setModal(null)} disabled={busy}>
              Cancel
            </button>
            <button className="btn-primary" onClick={() => void submit()} disabled={busy || !text.trim()}>
              {busy ? 'Importing…' : 'Import records'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
