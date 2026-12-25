import type { Status } from '../types'

export const STATUS_COLOR: Record<Status, string> = {
  optimal: '#2DD4BF',
  caution: '#F59E0B',
  overload: '#F43F5E',
}

export const STATUS_GLOW: Record<Status, string> = {
  optimal: 'rgba(45, 212, 191, 0.35)',
  caution: 'rgba(245, 158, 11, 0.38)',
  overload: 'rgba(244, 63, 94, 0.45)',
}

export const STATUS_BG: Record<Status, string> = {
  optimal: 'bg-optimal/15 text-optimal border border-optimal/30',
  caution: 'bg-caution/15 text-caution border border-caution/30',
  overload: 'bg-overload/15 text-overload border border-overload/30',
}

export const STATUS_LABEL: Record<Status, string> = {
  optimal: 'Optimal',
  caution: 'Caution',
  overload: 'Overload',
}

export const SIM_COLOR = '#A78BFA'
export const HOLO_COLOR = '#38BDF8'
export const SIM_GLOW = 'rgba(167, 139, 250, 0.42)'

export function signed(value: number, digits = 1): string {
  const fixed = Math.abs(value).toFixed(digits)
  if (Number(fixed) === 0) return (0).toFixed(digits)
  return `${value > 0 ? '+' : '−'}${fixed}`
}

export function formatClock(hour: number): string {
  const h = ((hour % 24) + 24) % 24
  const hours = Math.floor(h)
  const minutes = Math.round((h - hours) * 60)
  const mm = minutes === 60 ? 0 : minutes
  const hh = minutes === 60 ? (hours + 1) % 24 : hours
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`
}

export function formatBedtime(hour: number): string {
  const h = hour % 24
  return `${formatClock(h)}${hour >= 24 ? ' (+1d)' : ''}`
}

export function formatDateLabel(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  const date = new Date(y, m - 1, d)
  return date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
}

export function formatNumber(value: number, digits = 0): string {
  return value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  return 'Something went wrong.'
}
