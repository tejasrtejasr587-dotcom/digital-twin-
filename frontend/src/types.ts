export type Status = 'optimal' | 'caution' | 'overload'
export type NodeKey = 'cns' | 'cardiovascular' | 'respiratory' | 'metabolic' | 'musculoskeletal'
export type LayerKey = 'cardiovascular' | 'cns' | 'metabolic' | 'musculoskeletal' | 'circadian'
export type Mode = 'live' | 'whatif' | 'vault'
export type InspectorTab = 'simulate' | 'insights' | 'copilot'

export interface NodeInfo {
  key: NodeKey
  label: string
  status: Status
  score: number
  primary_metric: string
  explanation: string
}

export interface LayerInfo {
  key: LayerKey
  label: string
  status: Status
  score: number
  node: NodeKey
}

export interface Readiness {
  score: number
  status: Status
  label: string
}

export interface Biomarker {
  key: string
  label: string
  value: number
  unit: string
  baseline_14d: number | null
  delta_vs_14d: number | null
  spark: number[]
  higher_is_better: boolean
  status: Status
  node: NodeKey
  precision: number
}

export interface Correlate {
  metric: string
  label: string
  r: number
  relationship: string
}

export interface AnomalyRecord {
  id: string
  metric: string
  label: string
  date: string
  value: number
  current_value?: number
  formula_str?: string
  correlates?: Correlate[]
  baseline_mean: number
  baseline_std: number
  z_score: number
  abs_z: number
  direction: 'above' | 'below'
  severity: Status
  severity_label: string
  window_days: number
  sample_count: number
  window_start: string
  window_end: string
  thresholds: { caution: number; overload: number }
  formula: string
  calculation: string
  explanation: string
  reasoning: string
  recommended_action: string
}

export interface CheckedMetric {
  metric: string
  label: string
  value: number
  baseline_mean: number | null
  z_score: number | null
  flagged: boolean
  severity: Status | null
  usable: boolean
}

export interface AnomalyResponse {
  date: string
  alerts: AnomalyRecord[]
  checked: CheckedMetric[]
  summary: string
}

export interface Profile {
  name: string
  sex: 'male' | 'female' | 'other'
  age_years: number
  height_cm: number
  weight_kg: number
  wake_hour: number
  updated_at?: string
}

export interface TwinState {
  date: string
  is_latest: boolean
  readiness: Readiness
  nodes: Record<NodeKey, NodeInfo>
  layers: Record<LayerKey, LayerInfo>
  components: Record<string, number>
  biomarkers: Record<string, Biomarker>
  anomalies: AnomalyRecord[]
  profile: Profile
}

export interface TimelineDay {
  date: string
  day_offset: number
  label: string
  readiness: Readiness
  status: Status
  nodes: Record<NodeKey, { status: Status; score: number }>
}

export interface ForecastPoint {
  ts: string
  hour_offset: number
  label: string
  clock_hour: number
  alertness: number
  process_s: number
  process_c?: number
  caffeine_mg_remaining: number
  readiness: Readiness
  status: Status
  nodes: Record<NodeKey, { status: Status; score: number }>
}

export interface Timeline {
  today: string
  range: { start: string; end: string; days: number }
  days: TimelineDay[]
  forecast: ForecastPoint[]
}

export interface WhatIfParams {
  sleep_hours: number
  sleep_onset_shift_hours: number
  workout_intensity: number
  workout_met?: number
  workout_minutes: number
  caloric_delta_kcal: number
  caffeine_mg: number
  caffeine_time_hour: number
  work_stress_load: number
  mental_stress_delta?: number
  horizon_hours: number
}

export type PartialWhatIfParams = Partial<WhatIfParams>

export interface AlertnessSummary {
  mean: number
  peak: number
  trough: number
  peak_hour_offset: number
}

export interface WhatIfSide {
  sleep_hours: number
  sleep_efficiency_pct: number
  raw_sleep_efficiency_pct?: number
  bedtime_hour: number
  caffeine_mg: number
  caffeine_time_hour: number
  workout_intensity: number
  workout_minutes: number
  workout_met: number
  training_load_au: number
  caloric_delta_kcal: number
  calories_in: number
  work_stress_load: number
  caffeine_at_bedtime_mg: number
  caffeine_sleep_penalty_pp: number
  tdee_kcal: number
  energy_balance_kcal: number
  ctl: number
  atl: number
  acwr: number
  readiness: Readiness
  nodes: Record<NodeKey, NodeInfo>
  layers?: Record<LayerKey, LayerInfo>
  cognitive_load_index?: number
  cognitive_load_status?: Status
  recovery_delay_hours: number
  alertness: AlertnessSummary
}

export interface WhatIfSeriesPoint {
  hour_offset: number
  clock_hour: number
  label: string
  asleep?: boolean
  baseline_asleep?: boolean
  simulated_asleep?: boolean
  baseline_alertness: number
  simulated_alertness: number
  baseline_process_s: number
  simulated_process_s: number
  baseline_process_c?: number
  simulated_process_c?: number
  baseline_caffeine_mg?: number
  simulated_caffeine_mg?: number
}

export interface WhatIfDeltas {
  sleep_hours: number
  sleep_efficiency_pct: number
  bedtime_hour: number
  caffeine_mg: number
  caffeine_time_hour: number
  workout_intensity: number
  workout_minutes: number
  workout_met: number
  training_load_au: number
  caloric_delta_kcal: number
  calories_in: number
  work_stress_load: number
  caffeine_at_bedtime_mg: number
  caffeine_sleep_penalty_pp: number
  tdee_kcal: number
  energy_balance_kcal: number
  ctl: number
  atl: number
  acwr: number
  cognitive_load_index?: number
  recovery_delay_hours: number
  readiness: { score: number }
  alertness: AlertnessSummary
  nodes: Record<NodeKey, { score: number }>
}

export interface WhatIfResult {
  date: string
  params: WhatIfParams
  baseline: WhatIfSide
  simulated: WhatIfSide
  deltas: WhatIfDeltas
  series: WhatIfSeriesPoint[]
}

export interface Preset {
  id: string
  name: string
  description: string
  params: PartialWhatIfParams
}

export interface ToolCall {
  tool: string
  arguments: Record<string, unknown>
  summary: string
}

export interface SupportingMetric {
  key: string
  label: string
  value?: number
  unit?: string
  status?: Status | null
  baseline?: number
  simulated?: number
  delta?: number
}

export interface SimulationPreview {
  date: string
  params: PartialWhatIfParams
  baseline_readiness: number
  simulated_readiness: number
  readiness_delta: number
  projected_acwr: number
  acwr_delta: number
  recovery_delay_hours: number
  sleep_efficiency_penalty_pct: number
  node_impacts: Partial<Record<NodeKey, number>>
}

export interface ChatReply {
  answer: string
  intent: string
  supporting_metrics: SupportingMetric[]
  simulation_preview: SimulationPreview | null
  reply: string
  tool_calls: ToolCall[]
  suggestions: string[]
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  intent?: string
  supporting_metrics?: SupportingMetric[]
  simulation_preview?: SimulationPreview | null
  tool_calls?: ToolCall[]
  suggestions?: string[]
  pending?: boolean
}

export interface Biometrics {
  resting_hr_bpm: number
  hrv_rmssd_ms: number
  spo2_pct: number
  respiratory_rate_rpm: number
}

export interface Sleep {
  duration_hours: number
  efficiency_pct: number
  bedtime_hour: number
}

export interface Activity {
  steps: number
  workout_minutes: number
  workout_met: number
  training_load_au?: number | null
}

export interface Nutrition {
  calories_in: number
  protein_g: number
  hydration_l: number
  caffeine_mg: number
  last_caffeine_hour: number
}

export interface Cognitive {
  deep_work_hours: number
  screen_time_hours: number
  self_reported_stress_1_10: number
}

export interface DayRecord {
  date: string
  biometrics: Biometrics
  sleep: Sleep
  activity: Activity
  nutrition: Nutrition
  cognitive: Cognitive
}

export interface Health {
  status: string
  db_ok?: boolean
  record_count?: number
  version: string
  database: string
  records: number
  today: string | null
}

export interface ExportPayload {
  exported_at: string
  profile: Profile
  records: DayRecord[]
}
