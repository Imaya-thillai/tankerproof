/**
 * TankerProof measurement rules.
 *
 * Litres = lengthM * widthM * (afterCm - beforeCm) / 100 * 1000
 * Shortfall above RULE_SHORTFALL_PCT percent of the billed volume = receipt to vendor.
 */

export const RULE_SHORTFALL_PCT = 5

export const MIN_TANK_M = 0.5
export const MAX_TANK_M = 30
export const MIN_LEVEL_CM = 0
export const MAX_LEVEL_CM = 400
export const MIN_BILLED_L = 100
export const MAX_BILLED_L = 200_000

export type ComputedStatus = 'ok' | 'short' | 'needs_review'

export interface Readout {
  /** Whole litres that entered the tank. */
  receivedL: number
  /** Positive = missing litres. Negative = more arrived than billed. */
  shortL: number
  /** Percentage of the bill missing, 1 decimal. Negative = over-delivery. */
  shortPct: number
  status: ComputedStatus
}

export interface ReadoutInput {
  lengthM: number
  widthM: number
  beforeCm: number
  afterCm: number
  billedL: number
  pumpOff: boolean
}

export function round1(value: number): number {
  return Math.round(value * 10) / 10
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/** Raw litres gained between two level readings, before rounding. */
export function receivedLitres(lengthM: number, widthM: number, beforeCm: number, afterCm: number): number {
  const litres = ((lengthM * widthM * (afterCm - beforeCm)) / 100) * 1000
  return Number.isFinite(litres) ? litres : 0
}

/** Percentage of billed litres that is missing, rounded to one decimal. */
export function shortfallPct(billedL: number, shortL: number): number {
  if (!billedL || billedL <= 0) return 0
  return round1((shortL / billedL) * 100)
}

/**
 * The guard's confirmation and the plausibility of the readings come first:
 * a delivery that cannot be trusted is flagged for review instead of being
 * turned into a vendor receipt.
 */
export function classify(
  input: ReadoutInput,
  received: number,
  shortPct: number,
): ComputedStatus {
  if (!input.pumpOff) return 'needs_review'
  if (input.afterCm <= input.beforeCm) return 'needs_review'
  if (input.billedL <= 0) return 'needs_review'
  if (received > input.billedL * 1.05) return 'needs_review'
  if (shortPct > RULE_SHORTFALL_PCT) return 'short'
  return 'ok'
}

export function computeReadout(input: ReadoutInput): Readout {
  const lengthM = clamp(Number(input.lengthM) || 0, 0, MAX_TANK_M)
  const widthM = clamp(Number(input.widthM) || 0, 0, MAX_TANK_M)
  const beforeCm = clamp(Number(input.beforeCm) || 0, 0, MAX_LEVEL_CM)
  const afterCm = clamp(Number(input.afterCm) || 0, 0, MAX_LEVEL_CM)
  const billedL = Math.max(0, Math.round(Number(input.billedL) || 0))

  const normalized: ReadoutInput = { ...input, lengthM, widthM, beforeCm, afterCm, billedL }
  const receivedL = Math.max(0, Math.round(receivedLitres(lengthM, widthM, beforeCm, afterCm)))
  const shortL = billedL - receivedL
  const shortPct = shortfallPct(billedL, shortL)

  return { receivedL, shortL, shortPct, status: classify(normalized, receivedL, shortPct) }
}

/** Number of centimetres the level has to rise to deliver `litres` in this tank. */
export function cmForLitres(lengthM: number, widthM: number, litres: number): number {
  const area = lengthM * widthM
  if (area <= 0) return 0
  return round1((litres / 1000 / area) * 100)
}

export interface Check {
  id: 'pump' | 'rise' | 'tolerance' | 'plausible'
  label: string
  pass: boolean
}

/** The four rules a reading has to clear. Shared by the rehearsal and receipts. */
export function evaluateChecks(input: {
  pumpOff: boolean
  beforeCm: number
  afterCm: number
  billedL: number
  receivedL: number
  shortPct: number
}): Check[] {
  const rise = round1(input.afterCm - input.beforeCm)
  return [
    {
      id: 'pump',
      label: 'Pump switched off before reading',
      pass: input.pumpOff,
    },
    {
      id: 'rise',
      label: rise > 0 ? `Level rose by ${rise} cm` : 'Level did not rise',
      pass: rise > 0,
    },
    {
      id: 'tolerance',
      label:
        input.shortPct > RULE_SHORTFALL_PCT
          ? `Short by ${input.shortPct.toFixed(1)}% — over the ${RULE_SHORTFALL_PCT}% tolerance`
          : `Within the ${RULE_SHORTFALL_PCT}% tolerance`,
      pass: input.shortPct <= RULE_SHORTFALL_PCT,
    },
    {
      id: 'plausible',
      label:
        input.billedL > 0 && input.receivedL <= input.billedL * 1.05
          ? 'Received volume is plausible for the bill'
          : 'Received volume exceeds the bill — check the readings',
      pass: input.billedL > 0 && input.receivedL <= input.billedL * 1.05,
    },
  ]
}
