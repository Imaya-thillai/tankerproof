import { computeReadout, round1 } from '../calc'
import { ApiError } from '../errors'
import type { Delivery, DeliveryDetail, DeliveryStatus, VendorReply } from '../types'

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
export const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const AI_DIFF_TOLERANCE_CM = 2
export const MAX_NOTE_LENGTH = 280
export const MAX_VENDORS = 12

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

export function requireUuid(value: unknown, label: string): string {
  if (typeof value !== 'string' || !UUID_PATTERN.test(value.trim())) {
    throw new ApiError(404, `${label} could not be found.`)
  }
  return value.trim().toLowerCase()
}

export function requireText(value: unknown, label: string, min: number, max: number): string {
  if (typeof value !== 'string') throw new ApiError(422, `${label} is required.`)
  const trimmed = value.trim()
  if (trimmed.length < min) throw new ApiError(422, `${label} needs at least ${min} characters.`)
  if (trimmed.length > max) throw new ApiError(422, `${label} must be under ${max} characters.`)
  return trimmed
}

export function requireNumber(value: unknown, label: string, min: number, max: number): number {
  const num = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(num)) throw new ApiError(422, `${label} must be a number.`)
  if (num < min || num > max) throw new ApiError(422, `${label} must be between ${min} and ${max}.`)
  return num
}

export function requireIsoDate(value: unknown, label: string): string {
  if (typeof value !== 'string') throw new ApiError(422, `${label} is required.`)
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) throw new ApiError(422, `${label} must be a valid date.`)
  return parsed.toISOString()
}

export interface DeliveryOutcome {
  receivedL: number
  shortL: number
  shortPct: number
  status: 'ok' | 'short' | 'needs_review'
  needsReviewReason: string | null
}

/**
 * Server-side delivery calculation and AI cross-check evaluation.
 * Never overwrites the guard's typed levels.
 */
export function computeDeliveryOutcome(input: {
  lengthM: number
  widthM: number
  beforeCm: number
  afterCm: number
  billedL: number
  pumpOff: boolean
  aiBeforeCm: number | null
  aiAfterCm: number | null
  requireAiCheck?: boolean
}): DeliveryOutcome {
  const before = round1(input.beforeCm)
  const after = round1(input.afterCm)
  if (after <= before) {
    throw new ApiError(422, 'After level must be greater than the before level.')
  }

  const readout = computeReadout({
    lengthM: input.lengthM,
    widthM: input.widthM,
    beforeCm: before,
    afterCm: after,
    billedL: input.billedL,
    pumpOff: input.pumpOff,
  })

  let needsReviewReason: string | null = null
  if (readout.status === 'needs_review') {
    needsReviewReason = 'Measurement rules flagged this delivery for review.'
  } else if (input.requireAiCheck !== false) {
    if (input.aiBeforeCm === null || input.aiAfterCm === null) {
      needsReviewReason = 'AI dip-pole check unavailable or unreadable.'
    } else if (Math.abs(input.aiBeforeCm - before) > AI_DIFF_TOLERANCE_CM) {
      needsReviewReason = `AI before reading (${input.aiBeforeCm} cm) differs from typed level (${before} cm) by more than ${AI_DIFF_TOLERANCE_CM} cm.`
    } else if (Math.abs(input.aiAfterCm - after) > AI_DIFF_TOLERANCE_CM) {
      needsReviewReason = `AI after reading (${input.aiAfterCm} cm) differs from typed level (${after} cm) by more than ${AI_DIFF_TOLERANCE_CM} cm.`
    }
  }

  return {
    receivedL: readout.receivedL,
    shortL: readout.shortL,
    shortPct: readout.shortPct,
    status: needsReviewReason ? 'needs_review' : readout.status,
    needsReviewReason,
  }
}

export interface DeliveryRow {
  id: string
  society_id: string
  tank_id: string
  vendor_id: string
  billed_l: number
  pump_off: boolean
  before_cm: number | string
  after_cm: number | string
  before_photo: string | null
  after_photo: string | null
  before_at: string | null
  after_at: string | null
  captured_before_at: string | null
  captured_after_at: string | null
  ai_before_cm: number | string | null
  ai_after_cm: number | string | null
  received_l: number
  short_l: number
  short_pct: number | string
  status: DeliveryStatus
  vendor_reply: VendorReply | null
  billed_at: string
  token_hash?: string | null
  token_expires_at?: string | null
  token_used_at?: string | null
}

export function toDeliveryDto(
  row: DeliveryRow,
  vendorName: string,
  beforePhotoUrl: string | null,
  afterPhotoUrl: string | null,
): Delivery {
  return {
    id: String(row.id),
    vendorId: String(row.vendor_id),
    vendorName,
    billedL: Number(row.billed_l),
    beforeCm: Number(row.before_cm),
    afterCm: Number(row.after_cm),
    receivedL: Number(row.received_l),
    shortL: Number(row.short_l),
    shortPct: Number(row.short_pct),
    status: row.status,
    beforeAt: row.before_at,
    afterAt: row.after_at,
    beforePhotoUrl,
    afterPhotoUrl,
    vendorReply: row.vendor_reply ? { ...row.vendor_reply } : null,
  }
}

export function toDeliveryDetailDto(
  row: DeliveryRow,
  meta: {
    vendorName: string
    societyName: string
    tankLengthM: number
    tankWidthM: number
    beforePhotoUrl: string | null
    afterPhotoUrl: string | null
  },
): DeliveryDetail {
  return {
    ...toDeliveryDto(row, meta.vendorName, meta.beforePhotoUrl, meta.afterPhotoUrl),
    pumpOff: Boolean(row.pump_off),
    tankLengthM: meta.tankLengthM,
    tankWidthM: meta.tankWidthM,
    societyName: meta.societyName,
    billedAt: row.billed_at,
  }
}
