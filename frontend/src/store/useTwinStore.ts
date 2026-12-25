import { create } from 'zustand'
import { api, toIsoDate } from '../lib/api'
import { errorMessage } from '../lib/format'
import { playAlert, playClick, playSuccess, setSfxEnabled } from '../lib/ProceduralAudio'
import type {
  AnomalyRecord,
  AnomalyResponse,
  ChatMessage,
  DayRecord,
  Health,
  InspectorTab,
  Mode,
  NodeKey,
  PartialWhatIfParams,
  Preset,
  Profile,
  Timeline,
  TwinState,
  WhatIfResult,
} from '../types'

let messageSeq = 0
const nextId = () => `m${Date.now()}-${messageSeq++}`

const storedLowPower =
  typeof window !== 'undefined' && window.localStorage.getItem('aura-low-power') === '1'
let whatIfAbort: AbortController | null = null
let whatIfTimer: number | null = null

export type CameraPreset = 'full' | 'neurocardiac'
export type MotionMode = 'full' | 'reduced'

const prefersReduced =
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false

interface Toast {
  id: number
  text: string
  tone: 'ok' | 'error'
}

interface TwinStore {
  mode: Mode
  inspectorTab: InspectorTab
  scrubIndex: number
  activeSystem: NodeKey | 'all'
  selectedNode: NodeKey | null
  params: PartialWhatIfParams
  activePreset: string | null
  twinState: TwinState | null
  timeline: Timeline | null
  presets: Preset[]
  whatIf: WhatIfResult | null
  anomalies: AnomalyResponse | null
  history: DayRecord[]
  messages: ChatMessage[]
  profile: Profile | null
  health: Health | null
  loading: boolean
  refreshing: boolean
  whatIfLoading: boolean
  chatLoading: boolean
  savingEntry: boolean
  error: string | null
  toast: Toast | null
  mathAlert: AnomalyRecord | null
  modal: 'log' | 'import' | null
  logPrefill: DayRecord | null
  sfx: boolean
  motion: MotionMode
  wireframe: boolean
  autoRotate: boolean
  cameraPreset: CameraPreset
  resetSignal: number
  lowPower: boolean
  sheetOpen: boolean

  bootstrap: () => Promise<void>
  refresh: () => Promise<void>
  retry: () => Promise<void>
  setMode: (mode: Mode) => void
  setInspectorTab: (tab: InspectorTab) => void
  setScrubIndex: (index: number) => Promise<void>
  stepScrub: (delta: number) => Promise<void>
  setActiveSystem: (system: NodeKey | 'all') => void
  selectNode: (node: NodeKey | null) => void
  setParam: (key: keyof PartialWhatIfParams, value: number) => void
  applyPreset: (id: string) => Promise<void>
  resetParams: () => Promise<void>
  runWhatIf: () => Promise<void>
  sendChat: (text: string) => Promise<void>
  clearChat: () => Promise<void>
  saveEntry: (record: DayRecord) => Promise<boolean>
  saveProfile: (patch: Partial<Profile>) => Promise<boolean>
  importJson: (text: string) => Promise<{ imported: number; dates: string[] }>
  setMathAlert: (alert: AnomalyRecord | null) => void
  setModal: (modal: 'log' | 'import' | null, prefill?: DayRecord | null) => void
  showToast: (text: string, tone?: 'ok' | 'error') => void
  applySimulationPreview: (params: PartialWhatIfParams) => Promise<void>
  toggleSfx: () => void
  setMotion: (motion: MotionMode) => void
  toggleMotion: () => void
  setWireframe: (on: boolean) => void
  setAutoRotate: (on: boolean) => void
  setCameraPreset: (preset: CameraPreset) => void
  toggleLowPower: () => void
  setSheetOpen: (open: boolean) => void
  resetCamera: () => void
}

function baseDateFor(timeline: Timeline | null, scrubIndex: number): string | undefined {
  if (!timeline) return undefined
  if (scrubIndex >= 0 && scrubIndex < timeline.days.length) return timeline.days[scrubIndex].date
  return undefined
}

export const useTwinStore = create<TwinStore>((set, get) => ({
  mode: 'live',
  inspectorTab: 'simulate',
  scrubIndex: 0,
  activeSystem: 'all',
  selectedNode: null,
  params: {},
  activePreset: null,
  twinState: null,
  timeline: null,
  presets: [],
  whatIf: null,
  anomalies: null,
  history: [],
  messages: [],
  profile: null,
  health: null,
  loading: true,
  refreshing: false,
  whatIfLoading: false,
  chatLoading: false,
  savingEntry: false,
  error: null,
  toast: null,
  mathAlert: null,
  modal: null,
  logPrefill: null,
  sfx: false,
  motion: prefersReduced ? 'reduced' : 'full',
  wireframe: false,
  autoRotate: false,
  cameraPreset: 'full',
  resetSignal: 0,
  lowPower: storedLowPower,
  sheetOpen: false,

  bootstrap: async () => {
    set({ loading: true, error: null })
    try {
      const [state, timeline, presetsRes, history, health, profile, chat] = await Promise.all([
        api.twinState(),
        api.timeline(),
        api.presets(),
        api.history(),
        api.health(),
        api.profile(),
        api.chatHistory(),
      ])
      const messages: ChatMessage[] = chat.messages.map((m) => ({
        id: nextId(),
        role: m.role,
        content: m.content,
        tool_calls: m.tool_calls,
      }))
      set({
        twinState: state,
        timeline,
        presets: presetsRes.presets,
        history,
        health,
        profile,
        messages,
        anomalies: { date: timeline.today, alerts: state.anomalies, checked: [], summary: '' },
        scrubIndex: timeline.days.length - 1,
        loading: false,
      })
      // Enrich the anomaly panel with the checked metrics list.
      api
        .anomalies(timeline.today)
        .then((anomalies) => {
          if (get().timeline?.today === timeline.today) set({ anomalies })
        })
        .catch(() => undefined)
    } catch (error) {
      set({ loading: false, error: errorMessage(error) })
    }
  },

  retry: async () => {
    await get().bootstrap()
  },

  refresh: async () => {
    const { timeline, scrubIndex } = get()
    if (!timeline) {
      await get().bootstrap()
      return
    }
    set({ refreshing: true })
    const date = baseDateFor(timeline, scrubIndex)
    try {
      const [nextTimeline, state, anomalies, history, health] = await Promise.all([
        api.timeline(),
        api.twinState(date),
        api.anomalies(date),
        api.history(),
        api.health(),
      ])
      const clamped = Math.min(scrubIndex, nextTimeline.days.length + nextTimeline.forecast.length - 1)
      const clampedDate = baseDateFor(nextTimeline, clamped)
      if (clampedDate !== date) {
        const [state2, anomalies2] = await Promise.all([api.twinState(clampedDate), api.anomalies(clampedDate)])
        set({
          timeline: nextTimeline,
          twinState: state2,
          anomalies: anomalies2,
          history,
          health,
          scrubIndex: clamped,
          refreshing: false,
        })
      } else {
        set({ timeline: nextTimeline, twinState: state, anomalies, history, health, scrubIndex: clamped, refreshing: false })
      }
      const mode = get().mode
      if (mode === 'whatif' && Object.keys(get().params).length > 0) {
        await get().runWhatIf()
      } else if (mode === 'whatif') {
        await get().runWhatIf()
      }
    } catch (error) {
      set({ refreshing: false })
      get().showToast(errorMessage(error), 'error')
    }
  },

  setMode: (mode) => {
    playClick()
    set({ mode })
    if (mode === 'whatif') {
      set({ inspectorTab: 'simulate' })
      void get().runWhatIf()
    }
  },

  setInspectorTab: (tab) => {
    playClick()
    set({ inspectorTab: tab })
  },

  setScrubIndex: async (index) => {
    const { timeline, mode, whatIf } = get()
    if (!timeline) return
    const total = timeline.days.length + timeline.forecast.length
    const next = Math.max(0, Math.min(total - 1, Math.round(index)))
    set({ scrubIndex: next })
    if (next < timeline.days.length) {
      const date = timeline.days[next].date
      const current = get().twinState
      if (current?.date !== date) {
        try {
          const [state, anomalies] = await Promise.all([api.twinState(date), api.anomalies(date)])
          if (get().scrubIndex === next) set({ twinState: state, anomalies })
          if (mode === 'whatif' && whatIf) await get().runWhatIf()
        } catch (error) {
          get().showToast(errorMessage(error), 'error')
        }
      }
    } else {
      // Forecast step: detailed state stays anchored to today (latest).
      const today = timeline.today
      const current = get().twinState
      if (current?.date !== today) {
        try {
          const [state, anomalies] = await Promise.all([api.twinState(today), api.anomalies(today)])
          set({ twinState: state, anomalies })
        } catch {
          /* forecast still renders from the timeline itself */
        }
      }
    }
  },

  stepScrub: async (delta) => {
    await get().setScrubIndex(get().scrubIndex + delta)
  },

  setActiveSystem: (system) => set({ activeSystem: system }),
  selectNode: (node) => set({ selectedNode: node }),

  setParam: (key, value) => {
    const state = get()
    set({ params: { ...state.params, [key]: value }, activePreset: null })
    if (state.mode !== 'whatif') return
    if (whatIfTimer !== null) window.clearTimeout(whatIfTimer)
    whatIfTimer = window.setTimeout(() => {
      whatIfTimer = null
      void get().runWhatIf()
    }, 150)
  },

  applyPreset: async (id) => {
    const preset = get().presets.find((p) => p.id === id)
    if (!preset) return
    playSuccess()
    set({ params: { ...preset.params }, activePreset: id, mode: 'whatif', inspectorTab: 'simulate' })
    await get().runWhatIf()
  },

  resetParams: async () => {
    playClick()
    set({ params: {}, activePreset: null })
    if (get().mode === 'whatif') await get().runWhatIf()
  },

  applySimulationPreview: async (params) => {
    playSuccess()
    set({ params: { ...params }, activePreset: null, mode: 'whatif', inspectorTab: 'simulate' })
    await get().runWhatIf()
  },

  toggleSfx: () => {
    const next = !get().sfx
    setSfxEnabled(next)
    set({ sfx: next })
    if (next) playSuccess()
  },

  setMotion: (motion) => set({ motion }),
  toggleMotion: () => {
    const next: MotionMode = get().motion === 'full' ? 'reduced' : 'full'
    set({ motion: next })
    if (next === 'reduced') set({ autoRotate: false })
    playClick()
  },

  setWireframe: (on) => {
    playClick()
    set({ wireframe: on })
  },
  setAutoRotate: (on) => {
    playClick()
    set({ autoRotate: on })
  },
  setCameraPreset: (preset) => {
    playClick()
    set({ cameraPreset: preset })
  },
  resetCamera: () => {
    playClick()
    set((s) => ({ cameraPreset: 'full', resetSignal: s.resetSignal + 1 }))
  },
  toggleLowPower: () => {
    playClick()
    const next = !get().lowPower
    try {
      window.localStorage.setItem('aura-low-power', next ? '1' : '0')
    } catch {
      /* storage can be unavailable in private mode */
    }
    set({ lowPower: next, autoRotate: next ? false : get().autoRotate })
  },
  setSheetOpen: (open) => set({ sheetOpen: open }),

  runWhatIf: async () => {
    if (whatIfTimer !== null) {
      window.clearTimeout(whatIfTimer)
      whatIfTimer = null
    }
    whatIfAbort?.abort()
    const controller = new AbortController()
    whatIfAbort = controller
    const state = get()
    set({ whatIfLoading: true })
    try {
      const date = baseDateFor(state.timeline, state.scrubIndex)
      const result = await api.whatIf(state.params, date, controller.signal)
      if (controller.signal.aborted) return
      set({ whatIf: result, whatIfLoading: false })
    } catch (error) {
      if (controller.signal.aborted || (error instanceof DOMException && error.name === 'AbortError')) return
      set({ whatIfLoading: false })
      get().showToast(errorMessage(error), 'error')
    }
  },

  sendChat: async (text) => {
    const trimmed = text.trim()
    if (!trimmed || get().chatLoading) return
    const pendingId = nextId()
    set((s) => ({
      chatLoading: true,
      messages: [
        ...s.messages,
        { id: nextId(), role: 'user', content: trimmed },
        { id: pendingId, role: 'assistant', content: '', pending: true },
      ],
    }))
    try {
      const reply = await api.chat(trimmed)
      if (reply.simulation_preview || reply.supporting_metrics.some((m) => (m.status ?? '') === 'overload')) playAlert()
      set((s) => ({
        chatLoading: false,
        messages: s.messages.map((m) =>
          m.id === pendingId
            ? {
                id: pendingId,
                role: 'assistant',
                content: reply.answer ?? reply.reply,
                intent: reply.intent,
                supporting_metrics: reply.supporting_metrics ?? [],
                simulation_preview: reply.simulation_preview ?? null,
                tool_calls: reply.tool_calls,
                suggestions: reply.suggestions,
              }
            : m,
        ),
      }))
    } catch (error) {
      const text = errorMessage(error)
      set((s) => ({
        chatLoading: false,
        messages: s.messages.map((m) =>
          m.id === pendingId ? { id: pendingId, role: 'assistant', content: `I could not answer: ${text}` } : m,
        ),
      }))
    }
  },

  clearChat: async () => {
    try {
      await api.clearChat()
      set({ messages: [] })
    } catch (error) {
      get().showToast(errorMessage(error), 'error')
    }
  },

  saveEntry: async (record) => {
    set({ savingEntry: true })
    try {
      await api.upsertDay(record)
      set({ savingEntry: false, modal: null })
      get().showToast(`Saved telemetry for ${record.date}.`, 'ok')
      await get().refresh()
      return true
    } catch (error) {
      set({ savingEntry: false })
      const detail = error instanceof Error ? error.message : 'Failed to save.'
      get().showToast(detail, 'error')
      throw error
    }
  },

  saveProfile: async (patch) => {
    try {
      const profile = await api.updateProfile(patch)
      set({ profile })
      get().showToast('Profile updated.', 'ok')
      await get().refresh()
      return true
    } catch (error) {
      get().showToast(errorMessage(error), 'error')
      return false
    }
  },

  importJson: async (text) => {
    let parsed: unknown
    try {
      parsed = JSON.parse(text)
    } catch {
      throw new Error('That is not valid JSON. Paste an array of DayRecord objects or {"records": [...]}.')
    }
    const result = await api.importRecords(parsed)
    get().showToast(`Imported ${result.imported} record${result.imported === 1 ? '' : 's'}.`, 'ok')
    set({ modal: null })
    await get().refresh()
    return result
  },

  setMathAlert: (alert) => set({ mathAlert: alert }),
  setModal: (modal, prefill = null) => set({ modal, logPrefill: prefill }),

  showToast: (text, tone = 'ok') => {
    const id = Date.now()
    set({ toast: { id, text, tone } })
    window.setTimeout(() => {
      if (get().toast?.id === id) set({ toast: null })
    }, 4000)
  },
}))

export function endOfTimelineIndex(): number {
  const { timeline, history } = useTwinStore.getState()
  return timeline ? timeline.days.length + timeline.forecast.length - 1 : (history.length || 1) - 1
}

export function todayIso(): string {
  return toIsoDate(new Date())
}
