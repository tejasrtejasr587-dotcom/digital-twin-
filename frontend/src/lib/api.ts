import type {
  AnomalyResponse,
  ChatReply,
  DayRecord,
  ExportPayload,
  Health,
  PartialWhatIfParams,
  Preset,
  Profile,
  Timeline,
  TwinState,
  WhatIfResult,
} from '../types'

const BASE = '/api/v1'

export class ApiError extends Error {
  status: number
  detail: unknown

  constructor(status: number, detail: unknown) {
    super(typeof detail === 'string' ? detail : `Request failed (${status})`)
    this.status = status
    this.detail = detail
  }
}

export function describeError(error: unknown): string {
  if (error instanceof ApiError) {
    const detail = error.detail
    if (typeof detail === 'string') return detail
    if (Array.isArray(detail)) {
      return detail
        .map((item) => {
          if (item && typeof item === 'object' && 'msg' in item) {
            const record = item as { loc?: unknown; msg?: unknown }
            const loc = Array.isArray(record.loc) ? record.loc.join('.') : String(record.loc ?? '')
            return loc ? `${loc}: ${String(record.msg)}` : String(record.msg)
          }
          return JSON.stringify(item)
        })
        .join('; ')
    }
    if (detail && typeof detail === 'object') {
      const record = detail as {
        message?: string
        errors?: { index?: number; errors?: { loc: string; msg: string }[] }[]
      }
      if (Array.isArray(record.errors)) {
        const lines = record.errors.map(
          (entry) => `#${entry.index ?? '?'}: ${(entry.errors ?? []).map((err) => `${err.loc}: ${err.msg}`).join(', ')}`,
        )
        return [record.message, ...lines].filter(Boolean).join(' ')
      }
      if (record.message) return record.message
    }
    return error.message
  }
  return error instanceof Error ? error.message : 'Something went wrong.'
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${BASE}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    })
  } catch (error) {
    if (init?.signal?.aborted || (error instanceof DOMException && error.name === 'AbortError')) throw error
    throw new ApiError(0, 'Cannot reach the AURA Twin API. Is the backend running on port 8000?')
  }
  if (!response.ok) {
    let detail: unknown = response.statusText
    try {
      const body = await response.json()
      detail = body?.detail ?? body
    } catch {
      /* keep status text */
    }
    throw new ApiError(response.status, detail)
  }
  return (await response.json()) as T
}

export const api = {
  health: () => request<Health>('/health'),
  twinState: (date?: string) => request<TwinState>(`/twin/state${date ? `?date=${encodeURIComponent(date)}` : ''}`),
  timeline: () => request<Timeline>('/twin/timeline'),
  anomalies: (date?: string) => request<AnomalyResponse>(`/anomalies${date ? `?date=${encodeURIComponent(date)}` : ''}`),
  presets: () => request<{ presets: Preset[] }>('/simulate/presets'),
  whatIf: (params: PartialWhatIfParams, date?: string, signal?: AbortSignal) =>
    request<WhatIfResult>('/simulate', {
      method: 'POST',
      body: JSON.stringify({ date: date ?? null, params }),
      signal,
    }),
  history: (start?: string, end?: string) => {
    const query = new URLSearchParams()
    if (start) query.set('start', start)
    if (end) query.set('end', end)
    const suffix = query.toString() ? `?${query.toString()}` : ''
    return request<DayRecord[]>(`/telemetry/history${suffix}`)
  },
  day: (date: string) => request<DayRecord>(`/telemetry/${encodeURIComponent(date)}`),
  upsertDay: (record: DayRecord) =>
    request<DayRecord>('/telemetry/log', { method: 'POST', body: JSON.stringify(record) }),
  importRecords: (body: unknown) =>
    request<{ imported: number; dates: string[] }>('/telemetry/import', { method: 'POST', body: JSON.stringify(body) }),
  profile: () => request<Profile>('/profile'),
  updateProfile: (patch: Partial<Profile>) =>
    request<Profile>('/profile', { method: 'PUT', body: JSON.stringify(patch) }),
  exportAll: () => request<ExportPayload>('/telemetry/export'),
  chat: (message: string) => request<ChatReply>('/copilot/query', { method: 'POST', body: JSON.stringify({ message }) }),
  chatHistory: () => request<{ messages: { role: 'user' | 'assistant'; content: string; tool_calls?: ChatReply['tool_calls'] }[] }>('/copilot/history'),
  clearChat: () => request<{ cleared: boolean }>('/copilot/history', { method: 'DELETE' }),
}

export function parseDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, (m ?? 1) - 1, d ?? 1)
}

export function toIsoDate(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}
