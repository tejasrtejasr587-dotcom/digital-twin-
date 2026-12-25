import { useTwinStore } from '../store/useTwinStore'
import type {
  Biomarker,
  ForecastPoint,
  NodeInfo,
  NodeKey,
  Readiness,
  Status,
  TimelineDay,
} from '../types'
import { formatClock, formatDateLabel } from './format'

export function clip(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(high, value))
}

export function statusFromScore(score: number): Status {
  if (score >= 75) return 'optimal'
  if (score >= 55) return 'caution'
  return 'overload'
}

function sleepEfficiencyScore(eff: number): number {
  return 100 * clip((eff - 60) / 35, 0, 1)
}

function energyBalanceScore(balance: number): number {
  return clip(100 - Math.max(0, Math.abs(balance) - 250) / 10, 0, 100)
}

function loadScore(acwr: number): number {
  if (acwr >= 0.8 && acwr <= 1.3) return 100
  if (acwr < 0.8) return clip(100 - ((0.8 - acwr) / 0.8) * 70, 0, 100)
  return clip(100 - ((acwr - 1.3) / 0.3) * 60, 0, 100)
}

const FALLBACK_NODE: Record<NodeKey, Pick<NodeInfo, 'label' | 'primary_metric' | 'explanation'>> = {
  cns: { label: 'Brain & CNS', primary_metric: '', explanation: '' },
  cardiovascular: { label: 'Heart & Autonomic', primary_metric: '', explanation: '' },
  respiratory: { label: 'Respiratory', primary_metric: '', explanation: '' },
  metabolic: { label: 'Core & Metabolic', primary_metric: '', explanation: '' },
  musculoskeletal: { label: 'Musculoskeletal', primary_metric: '', explanation: '' },
}

export interface ViewInfo {
  day: TimelineDay | null
  forecast: ForecastPoint | null
  isForecast: boolean
  isWhatIf: boolean
  readiness: Readiness
  nodes: Record<NodeKey, NodeInfo>
  status: Status
  dateLabel: string
  subLabel: string
  alertness: number | null
  biomarkers: Record<string, Biomarker>
  baseDate: string | null
}

export function useView(): ViewInfo | null {
  const timeline = useTwinStore((s) => s.timeline)
  const twinState = useTwinStore((s) => s.twinState)
  const scrubIndex = useTwinStore((s) => s.scrubIndex)
  const mode = useTwinStore((s) => s.mode)
  const whatIf = useTwinStore((s) => s.whatIf)

  if (!timeline || !twinState) return null

  const dayCount = timeline.days.length
  const baseBiomarkers = twinState.biomarkers

  const enrichNodes = (partial: Record<NodeKey, { status: Status; score: number }>): Record<NodeKey, NodeInfo> => {
    const keys = Object.keys(partial) as NodeKey[]
    const out = {} as Record<NodeKey, NodeInfo>
    for (const key of keys) {
      const full = twinState.nodes[key]
      const fallback = FALLBACK_NODE[key]
      out[key] = {
        key,
        label: full?.label ?? fallback.label,
        status: partial[key].status,
        score: partial[key].score,
        primary_metric: full?.primary_metric ?? fallback.primary_metric,
        explanation: full?.explanation ?? fallback.explanation,
      }
    }
    return out
  }

  if (mode === 'whatif' && whatIf) {
    const baseDay = timeline.days.find((d) => d.date === whatIf.date) ?? null
    const sim = whatIf.simulated
    const biomarkers: Record<string, Biomarker> = {}
    for (const [key, bio] of Object.entries(baseBiomarkers)) {
      biomarkers[key] = { ...bio }
    }
    const override = (key: string, value: number, status: Status) => {
      const bio = biomarkers[key]
      if (!bio) return
      const baseline = bio.baseline_14d
      biomarkers[key] = {
        ...bio,
        value,
        status,
        delta_vs_14d: baseline === null ? null : Number((value - baseline).toFixed(2)),
      }
    }
    override('sleep_efficiency', sim.sleep_efficiency_pct, statusFromScore(sleepEfficiencyScore(sim.sleep_efficiency_pct)))
    override('energy_balance', sim.energy_balance_kcal, statusFromScore(energyBalanceScore(sim.energy_balance_kcal)))
    override('acwr', sim.acwr, statusFromScore(loadScore(sim.acwr)))
    if (sim.cognitive_load_index !== undefined) {
      const cli = sim.cognitive_load_index
      const status: Status = cli <= 40 ? 'optimal' : cli <= 65 ? 'caution' : 'overload'
      override('cognitive_load', Number(cli.toFixed(0)), status)
    }
    const dateLabel = baseDay ? baseDay.label : formatDateLabel(whatIf.date)
    return {
      day: baseDay,
      forecast: null,
      isForecast: false,
      isWhatIf: true,
      readiness: sim.readiness,
      nodes: sim.nodes,
      status: sim.readiness.status,
      dateLabel: `${dateLabel} · Simulated`,
      subLabel: `${formatDateLabel(whatIf.date)} — what-if preview`,
      alertness: sim.alertness.peak,
      biomarkers,
      baseDate: whatIf.date,
    }
  }

  if (scrubIndex < dayCount) {
    const day = timeline.days[scrubIndex]
    const detailed = twinState.date === day.date ? twinState : null
    const nodes = detailed
      ? detailed.nodes
      : enrichNodes(day.nodes)
    return {
      day,
      forecast: null,
      isForecast: false,
      isWhatIf: false,
      readiness: detailed ? detailed.readiness : day.readiness,
      nodes,
      status: day.status,
      dateLabel: day.label,
      subLabel: formatDateLabel(day.date),
      alertness: null,
      biomarkers: detailed ? detailed.biomarkers : baseBiomarkers,
      baseDate: day.date,
    }
  }

  const forecastIndex = scrubIndex - dayCount
  const forecast = timeline.forecast[Math.min(forecastIndex, timeline.forecast.length - 1)]
  const nodes = enrichNodes(forecast.nodes)
  return {
    day: null,
    forecast,
    isForecast: true,
    isWhatIf: false,
    readiness: forecast.readiness,
    nodes,
    status: forecast.status,
    dateLabel: `Forecast ${forecast.label}`,
    subLabel: `${formatDateLabel(forecast.ts.slice(0, 10))} · ${formatClock(forecast.clock_hour)}`,
    alertness: forecast.alertness,
    biomarkers: baseBiomarkers,
    baseDate: timeline.today,
  }
}

export function activeNodeFor(
  activeSystem: NodeKey | 'all',
  selectedNode: NodeKey | null,
): NodeKey | null {
  if (selectedNode) return selectedNode
  return activeSystem === 'all' ? null : activeSystem
}
