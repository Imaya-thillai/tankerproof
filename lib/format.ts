import type { DeliveryStatus } from './types'

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const MONTHS_LONG = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

function toDate(value: string | number | Date): Date {
  return value instanceof Date ? value : new Date(value)
}

/** Local-time YYYY-MM key, the same shape the API's ?month= filter expects. */
export function monthKey(value: string | number | Date): string {
  const d = toDate(value)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

export function monthLabel(key: string): string {
  const [year, month] = key.split('-').map(Number)
  if (!year || !month || month < 1 || month > 12) return key
  return `${MONTHS_LONG[month - 1]} ${year}`
}

export function formatNumber(value: number, digits = 0): string {
  return value.toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits })
}

export function formatLitres(value: number): string {
  return `${formatNumber(Math.round(value))} L`
}

export function formatPct(value: number): string {
  return `${value.toFixed(1)}%`
}

export function formatCm(value: number): string {
  return `${Number.isInteger(value) ? value : value.toFixed(1)} cm`
}

export function formatMetres(value: number): string {
  return `${value.toFixed(2).replace(/0+$/, '').replace(/\.$/, '.0')} m`
}

export function formatDate(value: string | number | Date, opts: { year?: boolean } = {}): string {
  const d = toDate(value)
  const base = `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`
  return opts.year === false ? base : `${base} ${d.getFullYear()}`
}

export function formatTime(value: string | number | Date): string {
  const d = toDate(value)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export function formatDateTime(value: string | number | Date): string {
  return `${formatDate(value)} · ${formatTime(value)}`
}

export const STATUS_LABEL: Record<DeliveryStatus, string> = {
  open: 'In progress',
  ok: 'OK',
  short: 'Short',
  needs_review: 'Needs review',
  accepted: 'Accepted',
  disputed: 'Disputed',
}

/** A status counts as a confirmed shortfall when the litres are missing and nobody has answered for them yet. */
export function isOpenShortfall(status: DeliveryStatus): boolean {
  return status === 'short' || status === 'disputed'
}
