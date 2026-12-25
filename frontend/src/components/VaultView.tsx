import { memo, useCallback, useEffect, useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import { ArrowDown, ArrowUp, Download, Plus, Save, Search, Upload } from 'lucide-react'
import { api, describeError } from '../lib/api'
import { formatClock, formatDateLabel, formatNumber, STATUS_COLOR } from '../lib/format'
import { playClick } from '../lib/ProceduralAudio'
import { useTwinStore } from '../store/useTwinStore'
import type { DayRecord, Profile } from '../types'

function ProfileCard() {
  const profile = useTwinStore((s) => s.profile)
  const saveProfile = useTwinStore((s) => s.saveProfile)
  const [draft, setDraft] = useState<Profile | null>(profile)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    setDraft(profile)
  }, [profile])

  if (!draft) return null

  const update = <K extends keyof Profile>(key: K, value: Profile[K]) => setDraft({ ...draft, [key]: value })

  const submit = async () => {
    if (!draft) return
    setBusy(true)
    playClick()
    await saveProfile({
      name: draft.name,
      sex: draft.sex,
      age_years: Number(draft.age_years),
      height_cm: Number(draft.height_cm),
      weight_kg: Number(draft.weight_kg),
      wake_hour: Number(draft.wake_hour),
    })
    setBusy(false)
  }

  return (
    <div className="card hud-corners p-4">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <div className="label">Subject profile</div>
          <div className="text-[13px] font-semibold text-ink">Drives the Mifflin-St Jeor metabolic &amp; circadian engines</div>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        <label className="flex flex-col gap-1 lg:col-span-2">
          <span className="text-[11px] text-ink-2">Name</span>
          <input className="field" value={draft.name} onChange={(event) => update('name', event.target.value)} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[11px] text-ink-2">Sex</span>
          <select className="field" value={draft.sex} onChange={(event) => update('sex', event.target.value as Profile['sex'])}>
            <option value="male">male</option>
            <option value="female">female</option>
            <option value="other">other</option>
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[11px] text-ink-2">Age (years)</span>
          <input type="number" className="field num" value={draft.age_years} onChange={(event) => update('age_years', Number(event.target.value))} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[11px] text-ink-2">Height (cm)</span>
          <input type="number" className="field num" value={draft.height_cm} onChange={(event) => update('height_cm', Number(event.target.value))} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[11px] text-ink-2">Weight (kg)</span>
          <input type="number" step="0.1" className="field num" value={draft.weight_kg} onChange={(event) => update('weight_kg', Number(event.target.value))} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[11px] text-ink-2">Wake hour ({formatClock(draft.wake_hour)})</span>
          <input
            type="number"
            step="0.25"
            min={0}
            max={12}
            className="field num"
            value={draft.wake_hour}
            onChange={(event) => update('wake_hour', Number(event.target.value))}
          />
        </label>
      </div>
      <div className="mt-3 flex justify-end">
        <button type="button" className="btn-primary" onClick={() => void submit()} disabled={busy}>
          <Save size={13} /> {busy ? 'Saving…' : 'Save profile'}
        </button>
      </div>
    </div>
  )
}

type SortKey = 'date' | 'sleep' | 'efficiency' | 'hr' | 'hrv' | 'load' | 'calories' | 'stress' | 'steps'

const SORT_VALUE: Record<SortKey, (r: DayRecord) => number | string> = {
  date: (r) => r.date,
  sleep: (r) => r.sleep.duration_hours,
  efficiency: (r) => r.sleep.efficiency_pct,
  hr: (r) => r.biometrics.resting_hr_bpm,
  hrv: (r) => r.biometrics.hrv_rmssd_ms,
  load: (r) => r.activity.training_load_au ?? -1,
  calories: (r) => r.nutrition.calories_in,
  stress: (r) => r.cognitive.self_reported_stress_1_10,
  steps: (r) => r.activity.steps,
}

const COLUMNS: { key: SortKey; label: string }[] = [
  { key: 'date', label: 'Date' },
  { key: 'sleep', label: 'Sleep' },
  { key: 'efficiency', label: 'Efficiency' },
  { key: 'hr', label: 'Resting HR' },
  { key: 'hrv', label: 'HRV' },
  { key: 'load', label: 'Load' },
  { key: 'calories', label: 'Calories' },
  { key: 'stress', label: 'Stress' },
  { key: 'steps', label: 'Steps' },
]

function rowTone(record: DayRecord): string {
  if (record.biometrics.resting_hr_bpm >= 62 || record.biometrics.hrv_rmssd_ms <= 48) return STATUS_COLOR.overload
  if (record.biometrics.resting_hr_bpm >= 58 || record.sleep.duration_hours < 6.5) return STATUS_COLOR.caution
  return STATUS_COLOR.optimal
}

function toCsv(records: DayRecord[]): string {
  const header = [
    'date',
    'sleep_hours',
    'sleep_efficiency_pct',
    'bedtime_hour',
    'resting_hr_bpm',
    'hrv_rmssd_ms',
    'spo2_pct',
    'respiratory_rate_rpm',
    'steps',
    'workout_minutes',
    'workout_met',
    'training_load_au',
    'calories_in',
    'protein_g',
    'hydration_l',
    'caffeine_mg',
    'last_caffeine_hour',
    'deep_work_hours',
    'screen_time_hours',
    'stress_1_10',
  ]
  const rows = records.map((r) =>
    [
      r.date,
      r.sleep.duration_hours,
      r.sleep.efficiency_pct,
      r.sleep.bedtime_hour,
      r.biometrics.resting_hr_bpm,
      r.biometrics.hrv_rmssd_ms,
      r.biometrics.spo2_pct,
      r.biometrics.respiratory_rate_rpm,
      r.activity.steps,
      r.activity.workout_minutes,
      r.activity.workout_met,
      r.activity.training_load_au ?? '',
      r.nutrition.calories_in,
      r.nutrition.protein_g,
      r.nutrition.hydration_l,
      r.nutrition.caffeine_mg,
      r.nutrition.last_caffeine_hour,
      r.cognitive.deep_work_hours,
      r.cognitive.screen_time_hours,
      r.cognitive.self_reported_stress_1_10,
    ]
      .map((cell) => {
        const text = String(cell)
        return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
      })
      .join(','),
  )
  return [header.join(','), ...rows].join('\n')
}

function downloadBlob(content: string, type: string, filename: string) {
  const blob = new Blob([content], { type })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
}

const VaultRow = memo(function VaultRow({
  record,
  index,
  reduced,
  onOpen,
  onEdit,
}: {
  record: DayRecord
  index: number
  reduced: boolean
  onOpen: (record: DayRecord) => void
  onEdit: (record: DayRecord) => void
}) {
  const tone = rowTone(record)
  return (
    <motion.tr
      initial={reduced ? false : { opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: Math.min(0.25, index * 0.015), duration: 0.25 }}
      className="border-b border-line/50 text-[12.5px] text-ink transition last:border-b-0 hover:bg-holo/[0.06]"
    >
      <td className="px-4 py-2.5">
        <button
          type="button"
          className="flex min-h-[36px] items-center gap-2 text-left font-medium hover:text-holo"
          onClick={() => onOpen(record)}
          title="Open this day on the hologram"
        >
          <span className="h-2 w-2 rounded-full" style={{ background: tone, boxShadow: `0 0 8px ${tone}` }} />
          <span>{formatDateLabel(record.date)}</span>
        </button>
      </td>
      <td className="num px-3 py-2.5">{record.sleep.duration_hours.toFixed(2)} h</td>
      <td className="num px-3 py-2.5">{record.sleep.efficiency_pct.toFixed(1)}%</td>
      <td className="num px-3 py-2.5">{record.biometrics.resting_hr_bpm} bpm</td>
      <td className="num px-3 py-2.5">{record.biometrics.hrv_rmssd_ms.toFixed(1)} ms</td>
      <td className="num px-3 py-2.5">
        {record.activity.training_load_au == null ? '—' : `${record.activity.training_load_au.toFixed(0)} AU`}
      </td>
      <td className="num px-3 py-2.5">{formatNumber(record.nutrition.calories_in, 0)} kcal</td>
      <td className="num px-3 py-2.5">{record.cognitive.self_reported_stress_1_10}/10</td>
      <td className="num px-3 py-2.5">{formatNumber(record.activity.steps, 0)}</td>
      <td className="px-3 py-2.5 text-right">
        <button type="button" className="btn !px-2.5 !py-1 text-[12px]" onClick={() => onEdit(record)}>
          Edit
        </button>
      </td>
    </motion.tr>
  )
})

export function VaultView() {
  const history = useTwinStore((s) => s.history)
  const timeline = useTwinStore((s) => s.timeline)
  const setModal = useTwinStore((s) => s.setModal)
  const setMode = useTwinStore((s) => s.setMode)
  const setScrubIndex = useTwinStore((s) => s.setScrubIndex)
  const showToast = useTwinStore((s) => s.showToast)
  const reduced = useTwinStore((s) => s.motion === 'reduced')
  const [query, setQuery] = useState('')
  const [sortKey, setSortKey] = useState<SortKey>('date')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc')

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = history.filter((record) => {
      if (!q) return true
      if (record.date.toLowerCase().includes(q)) return true
      const label = formatDateLabel(record.date).toLowerCase()
      return label.includes(q)
    })
    const getVal = SORT_VALUE[sortKey]
    return [...list].sort((a, b) => {
      const va = getVal(a)
      const vb = getVal(b)
      const cmp = typeof va === 'string' || typeof vb === 'string' ? String(va).localeCompare(String(vb)) : va - vb
      return sortDir === 'asc' ? cmp : -cmp
    })
  }, [history, query, sortKey, sortDir])

  const toggleSort = (key: SortKey) => {
    playClick()
    if (key === sortKey) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    else {
      setSortKey(key)
      setSortDir(key === 'date' ? 'desc' : 'asc')
    }
  }

  const downloadJson = async () => {
    try {
      const payload = await api.exportAll()
      downloadBlob(
        JSON.stringify(payload, null, 2),
        'application/json',
        `aura-twin-export-${new Date().toISOString().slice(0, 10)}.json`,
      )
      showToast(`Exported ${payload.records.length} records as JSON.`, 'ok')
    } catch (error) {
      showToast(describeError(error), 'error')
    }
  }

  const downloadCsv = () => {
    try {
      downloadBlob(toCsv([...filtered].sort((a, b) => a.date.localeCompare(b.date))), 'text/csv;charset=utf-8', `aura-twin-telemetry-${new Date().toISOString().slice(0, 10)}.csv`)
      showToast(`Exported ${filtered.length} records as CSV.`, 'ok')
    } catch (error) {
      showToast(describeError(error), 'error')
    }
  }

  const openDay = useCallback(
    (record: DayRecord) => {
      const index = timeline?.days.findIndex((day) => day.date === record.date) ?? -1
      setMode('live')
      if (index >= 0) void setScrubIndex(index)
    },
    [timeline, setMode, setScrubIndex],
  )
  const editRecord = useCallback(
    (day: DayRecord) => {
      playClick()
      setModal('log', day)
    },
    [setModal],
  )

  return (
    <main className="mx-auto flex max-w-[1440px] flex-col gap-4 p-3 pb-24 sm:p-5 lg:pb-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="label">Quantum Vault</div>
          <h1 className="font-display text-[22px] font-semibold tracking-tight text-ink">Telemetry Vault</h1>
          <p className="mt-0.5 max-w-2xl text-[12.5px] text-ink-2">
            {history.length} telemetry day{history.length === 1 ? '' : 's'} persisted in local SQLite. Every edit here is
            written through <code className="num text-holo">/api/v1/telemetry</code> and flows straight into the twin engines.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn" onClick={() => setModal('import')}>
            <Upload size={13} /> Import JSON
          </button>
          <button type="button" className="btn" onClick={() => void downloadJson()}>
            <Download size={13} /> Export JSON
          </button>
          <button type="button" className="btn" onClick={downloadCsv}>
            <Download size={13} /> Export CSV
          </button>
          <button type="button" className="btn-primary" onClick={() => setModal('log')}>
            <Plus size={14} /> Log Entry
          </button>
        </div>
      </div>

      <ProfileCard />

      <div className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2.5">
          <div className="relative">
            <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search date (e.g. Dec 21 or 2026-12-21)…"
              aria-label="Search telemetry records"
              className="field w-[240px] !pl-8"
            />
          </div>
          <div className="num text-[11px] text-ink-2">
            {filtered.length} / {history.length} rows · sorted by <span className="text-holo">{sortKey}</span> {sortDir === 'asc' ? '↑' : '↓'}
          </div>
        </div>
        <div className="thin-scroll overflow-x-auto">
          <table className="w-full min-w-[900px] border-collapse text-left">
            <thead>
              <tr className="border-b border-line bg-[rgba(3,7,18,0.6)] text-[10.5px] uppercase tracking-[0.12em] text-muted">
                {COLUMNS.map((col) => (
                  <th key={col.key} className="px-3 py-2.5 font-medium first:pl-4">
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 transition hover:text-ink"
                      onClick={() => toggleSort(col.key)}
                      aria-label={`Sort by ${col.label}`}
                    >
                      {col.label}
                      {sortKey === col.key &&
                        (sortDir === 'asc' ? <ArrowUp size={11} className="text-holo" /> : <ArrowDown size={11} className="text-holo" />)}
                    </button>
                  </th>
                ))}
                <th className="px-3 py-2.5" />
              </tr>
            </thead>
            <tbody>
              {filtered.map((record, index) => (
                <VaultRow
                  key={record.date}
                  record={record}
                  index={index}
                  reduced={reduced}
                  onOpen={openDay}
                  onEdit={editRecord}
                />
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={10} className="px-4 py-10 text-center text-[13px] text-ink-2">
                    {history.length === 0
                      ? 'No telemetry yet. Log your first day or import a JSON file to wake the twin.'
                      : `No records match “${query}”.`}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </main>
  )
}
