import { useState } from 'react'
import { describeError, toIsoDate } from '../lib/api'
import { useTwinStore } from '../store/useTwinStore'
import type { Activity, Biometrics, Cognitive, DayRecord, Nutrition, Sleep } from '../types'

interface FieldDef {
  key: string
  label: string
  step: string
  optional?: boolean
}

interface SectionDef {
  section: 'biometrics' | 'sleep' | 'activity' | 'nutrition' | 'cognitive'
  title: string
  fields: FieldDef[]
}

const SECTIONS: SectionDef[] = [
  {
    section: 'biometrics',
    title: 'Biometrics',
    fields: [
      { key: 'resting_hr_bpm', label: 'Resting HR (bpm)', step: '1' },
      { key: 'hrv_rmssd_ms', label: 'HRV rMSSD (ms)', step: '0.1' },
      { key: 'spo2_pct', label: 'SpO₂ (%)', step: '0.1' },
      { key: 'respiratory_rate_rpm', label: 'Resp rate (/min)', step: '0.1' },
    ],
  },
  {
    section: 'sleep',
    title: 'Sleep',
    fields: [
      { key: 'duration_hours', label: 'Duration (h)', step: '0.1' },
      { key: 'efficiency_pct', label: 'Efficiency (%)', step: '0.5' },
      { key: 'bedtime_hour', label: 'Bedtime (hr, 24+ past midnight)', step: '0.25' },
    ],
  },
  {
    section: 'activity',
    title: 'Activity',
    fields: [
      { key: 'steps', label: 'Steps', step: '100' },
      { key: 'workout_minutes', label: 'Workout (min)', step: '5' },
      { key: 'workout_met', label: 'Workout MET', step: '0.1' },
      { key: 'training_load_au', label: 'Load AU (auto if blank)', step: '1', optional: true },
    ],
  },
  {
    section: 'nutrition',
    title: 'Nutrition',
    fields: [
      { key: 'calories_in', label: 'Calories in (kcal)', step: '10' },
      { key: 'protein_g', label: 'Protein (g)', step: '1' },
      { key: 'hydration_l', label: 'Hydration (L)', step: '0.1' },
      { key: 'caffeine_mg', label: 'Caffeine (mg)', step: '10' },
      { key: 'last_caffeine_hour', label: 'Last caffeine (hr)', step: '0.5' },
    ],
  },
  {
    section: 'cognitive',
    title: 'Cognitive',
    fields: [
      { key: 'deep_work_hours', label: 'Deep work (h)', step: '0.25' },
      { key: 'screen_time_hours', label: 'Screen time (h)', step: '0.25' },
      { key: 'self_reported_stress_1_10', label: 'Stress (1–10)', step: '1' },
    ],
  },
]

const BLANK: Omit<DayRecord, 'date'> = {
  biometrics: { resting_hr_bpm: 54, hrv_rmssd_ms: 64, spo2_pct: 97.5, respiratory_rate_rpm: 14 },
  sleep: { duration_hours: 7.5, efficiency_pct: 88, bedtime_hour: 23 },
  activity: { steps: 8000, workout_minutes: 45, workout_met: 6.5, training_load_au: null },
  nutrition: { calories_in: 2400, protein_g: 120, hydration_l: 2.5, caffeine_mg: 180, last_caffeine_hour: 10 },
  cognitive: { deep_work_hours: 3.5, screen_time_hours: 5, self_reported_stress_1_10: 4 },
}

function baseRecord(prefill: DayRecord | null, history: DayRecord[]): DayRecord {
  if (prefill) return prefill
  const today = toIsoDate(new Date())
  const existing = history.find((record) => record.date === today)
  if (existing) return existing
  return { date: today, ...structuredClone(BLANK) }
}

function initialValues(base: DayRecord): Record<string, string> {
  const values: Record<string, string> = { date: base.date }
  for (const section of SECTIONS) {
    const data = base[section.section] as unknown as Record<string, unknown>
    for (const field of section.fields) {
      const value = data[field.key]
      values[`${section.section}.${field.key}`] = value === undefined || value === null ? '' : String(value)
    }
  }
  return values
}

export function LogEntryModal() {
  const modal = useTwinStore((s) => s.modal)
  const logPrefill = useTwinStore((s) => s.logPrefill)
  const history = useTwinStore((s) => s.history)
  const setModal = useTwinStore((s) => s.setModal)
  const saveEntry = useTwinStore((s) => s.saveEntry)
  const saving = useTwinStore((s) => s.savingEntry)

  if (modal !== 'log') return null
  return <LogEntryForm prefill={logPrefill} history={history} onClose={() => setModal(null)} onSave={saveEntry} saving={saving} />
}

function LogEntryForm({
  prefill,
  history,
  onClose,
  onSave,
  saving,
}: {
  prefill: DayRecord | null
  history: DayRecord[]
  onClose: () => void
  onSave: (record: DayRecord) => Promise<boolean>
  saving: boolean
}) {
  const base = baseRecord(prefill, history)
  const [values, setValues] = useState<Record<string, string>>(() => initialValues(base))
  const [error, setError] = useState<string | null>(null)

  const setField = (name: string, value: string) => {
    setValues((prev) => ({ ...prev, [name]: value }))
    setError(null)
  }

  const submit = async () => {
    try {
      if (!values.date) throw new Error('Date is required (YYYY-MM-DD).')
      const parsed: Record<string, Record<string, number>> = {}
      for (const section of SECTIONS) {
        parsed[section.section] = {}
        for (const field of section.fields) {
          const raw = (values[`${section.section}.${field.key}`] ?? '').trim()
          if (raw === '') {
            if (field.optional) continue
            throw new Error(`${field.label} is required.`)
          }
          const num = Number(raw)
          if (!Number.isFinite(num)) throw new Error(`${field.label} must be a number.`)
          parsed[section.section][field.key] = num
        }
      }
      const activity = parsed.activity as unknown as Activity
      if (!('training_load_au' in activity)) delete (activity as unknown as Record<string, unknown>).training_load_au
      const record: DayRecord = {
        date: values.date,
        biometrics: parsed.biometrics as unknown as Biometrics,
        sleep: parsed.sleep as unknown as Sleep,
        activity,
        nutrition: parsed.nutrition as unknown as Nutrition,
        cognitive: parsed.cognitive as unknown as Cognitive,
      }
      await onSave(record)
    } catch (err) {
      setError(describeError(err))
    }
  }

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-[rgba(3,7,18,0.72)] p-3 backdrop-blur-md" role="dialog" aria-modal="true" aria-label="Log telemetry entry">
      <div className="card flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          <div>
            <div className="label">Data Vault</div>
            <h2 className="text-[16px] font-semibold text-ink">Log telemetry day</h2>
          </div>
          <button className="btn h-8 w-8 !p-0" onClick={onClose} aria-label="Close log entry">
            ×
          </button>
        </div>
        <div className="thin-scroll flex-1 overflow-y-auto px-5 py-4">
          <label className="mb-4 flex max-w-[220px] flex-col gap-1">
            <span className="text-[12px] font-medium text-ink-2">Date</span>
            <input
              type="date"
              value={values.date}
              onChange={(event) => setField('date', event.target.value)}
              className="rounded-control border border-line bg-surface px-3 py-1.5 text-[13px] text-ink outline-none focus:border-ink/50"
            />
          </label>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {SECTIONS.map((section) => (
              <fieldset key={section.section} className="rounded-control border border-line p-3">
                <legend className="px-1 text-[12px] font-semibold text-ink">{section.title}</legend>
                <div className="grid grid-cols-2 gap-2.5">
                  {section.fields.map((field) => {
                    const name = `${section.section}.${field.key}`
                    return (
                      <label key={name} className="flex flex-col gap-1">
                        <span className="text-[11px] text-ink-2">{field.label}</span>
                        <input
                          type="number"
                          step={field.step}
                          inputMode="decimal"
                          value={values[name] ?? ''}
                          onChange={(event) => setField(name, event.target.value)}
                          className="num rounded-lg border border-line bg-surface px-2 py-1.5 text-[12.5px] text-ink outline-none focus:border-ink/50"
                        />
                      </label>
                    )
                  })}
                </div>
              </fieldset>
            ))}
          </div>
          {error && (
            <div className="mt-3 rounded-control border border-overload/45 bg-overload/10 px-3 py-2 text-[12px] leading-relaxed text-[#FDA4AF]" role="alert">
              {error}
            </div>
          )}
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-line px-5 py-3">
          <button className="btn" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button className="btn-primary" onClick={() => void submit()} disabled={saving}>
            {saving ? 'Saving…' : 'Save record'}
          </button>
        </div>
      </div>
    </div>
  )
}
