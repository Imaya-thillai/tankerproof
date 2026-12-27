import {
  RULE_SHORTFALL_PCT,
  computeReadout,
  evaluateChecks,
  round1,
  type Check,
  type Readout,
} from './calc'
import { formatCm, formatLitres, formatMetres, formatPct } from './format'

export const REHEARSAL_VENDOR = 'Sample Tanker Co.'

export const REHEARSAL_MS = {
  open: 0,
  pump: 900,
  beforeLevel: 1800,
  beforePhoto: 2700,
  fillStart: 3600,
  fillEnd: 6600,
  afterLevel: 6700,
  afterPhoto: 7600,
  compute: 8500,
  rule: 9400,
  outcome: 10300,
  total: 11400,
} as const

export interface RehearsalInputs {
  lengthM: number
  widthM: number
  billedL: number
  beforeCm: number
  afterCm: number
}

export type RehearsalFields = Record<keyof RehearsalInputs, string>

export const DEFAULT_REHEARSAL_INPUTS: RehearsalInputs = {
  lengthM: 4,
  widthM: 3,
  billedL: 12000,
  beforeCm: 42,
  afterCm: 127,
}

export const DEFAULT_REHEARSAL_FIELDS: RehearsalFields = {
  lengthM: '4.0',
  widthM: '3.0',
  billedL: '12000',
  beforeCm: '42',
  afterCm: '127',
}

export const REHEARSAL_BOUNDS: Record<keyof RehearsalInputs, { min: number; max: number }> = {
  lengthM: { min: 0.5, max: 30 },
  widthM: { min: 0.5, max: 30 },
  billedL: { min: 100, max: 200000 },
  beforeCm: { min: 0, max: 200 },
  afterCm: { min: 0, max: 200 },
}

function clampField(value: number, key: keyof RehearsalInputs): number {
  const { min, max } = REHEARSAL_BOUNDS[key]
  return Math.min(max, Math.max(min, value))
}

/** Turns the editable text fields into safe numbers. Empty or invalid fields fall back to defaults. */
export function parseRehearsalFields(fields: RehearsalFields): RehearsalInputs {
  const result = { ...DEFAULT_REHEARSAL_INPUTS }
  for (const key of Object.keys(DEFAULT_REHEARSAL_INPUTS) as (keyof RehearsalInputs)[]) {
    const raw = fields[key].trim()
    const num = raw === '' ? Number.NaN : Number(raw)
    if (Number.isFinite(num)) result[key] = clampField(num, key)
  }
  result.billedL = Math.round(result.billedL)
  return result
}

export function formatRehearsalFields(inputs: RehearsalInputs): RehearsalFields {
  return {
    lengthM: String(inputs.lengthM),
    widthM: String(inputs.widthM),
    billedL: String(inputs.billedL),
    beforeCm: String(inputs.beforeCm),
    afterCm: String(inputs.afterCm),
  }
}

export type StepTone = 'neutral' | 'pass' | 'fail'

export interface RehearsalStep {
  id: string
  at: number
  label: string
  detail: string
  tone: StepTone
}

export type RehearsalOutcome = 'receipt' | 'clear' | 'review'

export interface RehearsalModel {
  inputs: RehearsalInputs
  deltaCm: number
  readout: Readout
  checks: Check[]
  outcome: RehearsalOutcome
  steps: RehearsalStep[]
}

function reviewReason(inputs: RehearsalInputs, readout: Readout): string {
  if (inputs.afterCm <= inputs.beforeCm) {
    return `After level (${formatCm(inputs.afterCm)}) is not above the before level (${formatCm(inputs.beforeCm)}).`
  }
  if (readout.receivedL > inputs.billedL * 1.05) {
    return `Received (${formatLitres(readout.receivedL)}) is more than ${RULE_SHORTFALL_PCT}% above the bill.`
  }
  return 'The reading could not be trusted.'
}

export function buildRehearsal(inputs: RehearsalInputs): RehearsalModel {
  const readout = computeReadout({ ...inputs, pumpOff: true })
  const deltaCm = round1(inputs.afterCm - inputs.beforeCm)
  const checks = evaluateChecks({
    pumpOff: true,
    beforeCm: inputs.beforeCm,
    afterCm: inputs.afterCm,
    billedL: inputs.billedL,
    receivedL: readout.receivedL,
    shortPct: readout.shortPct,
  })
  const outcome: RehearsalOutcome =
    readout.status === 'short' ? 'receipt' : readout.status === 'ok' ? 'clear' : 'review'

  const ruleStep: RehearsalStep =
    outcome === 'receipt'
      ? {
          id: 'rule',
          at: REHEARSAL_MS.rule,
          label: `Rule check · short by ${formatPct(readout.shortPct)}`,
          detail: `${formatLitres(readout.shortL)} missing — above the ${RULE_SHORTFALL_PCT}% tolerance, so a receipt goes to the vendor.`,
          tone: 'fail',
        }
      : outcome === 'clear'
        ? {
            id: 'rule',
            at: REHEARSAL_MS.rule,
            label: `Rule check · inside ${RULE_SHORTFALL_PCT}% tolerance`,
            detail:
              readout.shortPct > 0
                ? `Short by ${formatPct(readout.shortPct)} — inside the ${RULE_SHORTFALL_PCT}% tolerance. No receipt.`
                : 'Received matches the bill within tolerance. No receipt.',
            tone: 'pass',
          }
        : {
            id: 'rule',
            at: REHEARSAL_MS.rule,
            label: 'Rule check · held for review',
            detail: `${reviewReason(inputs, readout)} No receipt is raised until the treasurer checks it.`,
            tone: 'fail',
          }

  const outcomeStep: RehearsalStep =
    outcome === 'receipt'
      ? {
          id: 'outcome',
          at: REHEARSAL_MS.outcome,
          label: 'Receipt sent to the vendor inbox',
          detail: 'Billed vs received, both readings and both photos. The vendor can accept or dispute it — once.',
          tone: 'fail',
        }
      : outcome === 'clear'
        ? {
            id: 'outcome',
            at: REHEARSAL_MS.outcome,
            label: 'No receipt raised',
            detail: "The vendor's inbox stays empty. The reading is still filed for the register.",
            tone: 'pass',
          }
        : {
            id: 'outcome',
            at: REHEARSAL_MS.outcome,
            label: 'Held for the treasurer',
            detail: 'The vendor is not contacted. The delivery is flagged needs review.',
            tone: 'fail',
          }

  const steps: RehearsalStep[] = [
    {
      id: 'open',
      at: REHEARSAL_MS.open,
      label: 'Delivery opened',
      detail: `Guard picks ${REHEARSAL_VENDOR} · bill entered at ${formatLitres(inputs.billedL)}`,
      tone: 'neutral',
    },
    {
      id: 'pump',
      at: REHEARSAL_MS.pump,
      label: 'Pump switched off',
      detail: 'Confirmed at the starter before any level is read',
      tone: 'pass',
    },
    {
      id: 'before-level',
      at: REHEARSAL_MS.beforeLevel,
      label: 'BEFORE level read',
      detail: `${formatCm(inputs.beforeCm)} on the tank gauge`,
      tone: 'neutral',
    },
    {
      id: 'before-photo',
      at: REHEARSAL_MS.beforePhoto,
      label: 'BEFORE photo sealed',
      detail: 'Time-stamped and attached to the delivery',
      tone: 'neutral',
    },
    {
      id: 'fill',
      at: REHEARSAL_MS.fillStart,
      label: 'Tanker fills the tank',
      detail:
        deltaCm > 0
          ? `Water rises ${deltaCm} cm — from ${formatCm(inputs.beforeCm)} to ${formatCm(inputs.afterCm)}`
          : 'Water level does not rise while the tanker runs',
      tone: 'neutral',
    },
    {
      id: 'after-level',
      at: REHEARSAL_MS.afterLevel,
      label: 'AFTER level read',
      detail: `${formatCm(inputs.afterCm)} on the tank gauge`,
      tone: 'neutral',
    },
    {
      id: 'after-photo',
      at: REHEARSAL_MS.afterPhoto,
      label: 'AFTER photo sealed',
      detail: 'Time-stamped and attached to the delivery',
      tone: 'neutral',
    },
    {
      id: 'compute',
      at: REHEARSAL_MS.compute,
      label: 'Litres computed',
      detail: `${formatMetres(inputs.lengthM)} × ${formatMetres(inputs.widthM)} × ${deltaCm} cm × 10 = ${formatLitres(readout.receivedL)}`,
      tone: 'neutral',
    },
    ruleStep,
    outcomeStep,
  ]

  return { inputs, deltaCm, readout, checks, outcome, steps }
}

export interface RehearsalEvidence {
  kind: 'tankerproof.rehearsal.evidence'
  version: 1
  simulation: true
  note: string
  generatedAt: string
  rule: { statement: string; thresholdPct: number }
  inputs: { tankLengthM: number; tankWidthM: number; billedL: number; beforeCm: number; afterCm: number }
  formula: string
  result: { receivedL: number; shortL: number; shortPct: number; outcome: RehearsalOutcome; receiptRaised: boolean }
  checks: { id: string; label: string; pass: boolean }[]
  tape: { atMs: number; at: string; label: string; detail: string; result: StepTone }[]
}

export function buildEvidence(model: RehearsalModel, now: Date = new Date()): RehearsalEvidence {
  const { inputs, readout } = model
  return {
    kind: 'tankerproof.rehearsal.evidence',
    version: 1,
    simulation: true,
    note: 'Synthetic rehearsal data exported from the public TankerProof rehearsal. No real delivery took place.',
    generatedAt: now.toISOString(),
    rule: { statement: 'Short by more than 5% = receipt to vendor', thresholdPct: RULE_SHORTFALL_PCT },
    inputs: {
      tankLengthM: inputs.lengthM,
      tankWidthM: inputs.widthM,
      billedL: inputs.billedL,
      beforeCm: inputs.beforeCm,
      afterCm: inputs.afterCm,
    },
    formula: `litres = ${inputs.lengthM} m * ${inputs.widthM} m * (${inputs.afterCm} cm - ${inputs.beforeCm} cm) / 100 * 1000`,
    result: {
      receivedL: readout.receivedL,
      shortL: readout.shortL,
      shortPct: readout.shortPct,
      outcome: model.outcome,
      receiptRaised: model.outcome === 'receipt',
    },
    checks: model.checks.map((check) => ({ id: check.id, label: check.label, pass: check.pass })),
    tape: model.steps.map((step) => ({
      atMs: step.at,
      at: `T+${(step.at / 1000).toFixed(1)}s`,
      label: step.label,
      detail: step.detail,
      result: step.tone,
    })),
  }
}
