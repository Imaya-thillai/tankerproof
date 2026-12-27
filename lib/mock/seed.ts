import { cmForLitres, computeReadout, round1 } from '../calc'
import type { Account, DeliveryRecord, MockState } from './engine'

/** Synthetic demo society used whenever the mock data layer has nothing stored yet. */
export const DEMO_PASSWORD = 'demo1234'
export const DEMO_TREASURER_EMAIL = 'treasurer@tankerproof.demo'
export const DEMO_GUARD_EMAIL = 'guard@tankerproof.demo'

const BASE_ACCOUNTS: Account[] = [
  {
    id: 'u_treasurer',
    name: 'Meera Kulkarni',
    email: DEMO_TREASURER_EMAIL,
    password: DEMO_PASSWORD,
    role: 'treasurer',
  },
  {
    id: 'u_guard',
    name: 'Ramesh Patil',
    email: DEMO_GUARD_EMAIL,
    password: DEMO_PASSWORD,
    role: 'guard',
  },
]

const BEFORE_LEVELS_CM = [24, 31, 18, 38, 27, 20, 35, 22, 30, 26]

interface SeedSpec {
  vendor: number
  billedL: number
  /** Fraction of the bill that actually lands in the tank. 0.85 = 15% short. */
  factor: number
  pumpOff?: boolean
  reply?: { action: 'accept' | 'dispute'; note: string }
}

interface SeedEntry {
  day: number
  spec: SeedSpec
}

const CURRENT_MONTH: SeedEntry[] = [
  { day: 2, spec: { vendor: 0, billedL: 12000, factor: 0.85 } },
  { day: 4, spec: { vendor: 0, billedL: 10000, factor: 0.99 } },
  {
    day: 6,
    spec: {
      vendor: 1,
      billedL: 8000,
      factor: 0.93,
      reply: {
        action: 'dispute',
        note: 'Our slip shows 7,440 L delivered. The gauge was read before the water settled.',
      },
    },
  },
  {
    day: 8,
    spec: {
      vendor: 2,
      billedL: 9000,
      factor: 0.89,
      reply: { action: 'accept', note: 'Accepted. Short delivery agreed — credit note raised.' },
    },
  },
  { day: 10, spec: { vendor: 1, billedL: 6000, factor: 0.98 } },
  { day: 12, spec: { vendor: 2, billedL: 14000, factor: 0.82 } },
  { day: 14, spec: { vendor: 0, billedL: 8000, factor: 0.97, pumpOff: false } },
  { day: 16, spec: { vendor: 1, billedL: 12000, factor: 0.95 } },
  {
    day: 18,
    spec: {
      vendor: 2,
      billedL: 7000,
      factor: 0.91,
      reply: {
        action: 'dispute',
        note: 'Driver recorded 71 cm at the gauge. Please recheck the before photo.',
      },
    },
  },
  { day: 20, spec: { vendor: 0, billedL: 11000, factor: 1.01 } },
  {
    day: 22,
    spec: {
      vendor: 1,
      billedL: 9000,
      factor: 0.88,
      reply: { action: 'accept', note: 'Accepted. Short delivery confirmed, adjustment issued.' },
    },
  },
  { day: 24, spec: { vendor: 2, billedL: 8000, factor: 0.96 } },
]

const PREVIOUS_MONTH: SeedEntry[] = [
  { day: 3, spec: { vendor: 1, billedL: 10000, factor: 0.84 } },
  {
    day: 6,
    spec: {
      vendor: 0,
      billedL: 12000,
      factor: 0.9,
      reply: { action: 'accept', note: 'Accepted. We will adjust the next bill.' },
    },
  },
  { day: 9, spec: { vendor: 2, billedL: 8000, factor: 0.97 } },
  { day: 12, spec: { vendor: 0, billedL: 9000, factor: 1.0 } },
  { day: 15, spec: { vendor: 1, billedL: 14000, factor: 0.87 } },
  { day: 18, spec: { vendor: 2, billedL: 11000, factor: 0.93, pumpOff: false } },
  {
    day: 21,
    spec: {
      vendor: 0,
      billedL: 7000,
      factor: 0.92,
      reply: { action: 'dispute', note: 'Tanker log reads 6,520 L. Requesting a re-measure.' },
    },
  },
  { day: 24, spec: { vendor: 1, billedL: 6000, factor: 0.99 } },
  { day: 27, spec: { vendor: 2, billedL: 10000, factor: 0.94 } },
]

function nextId(state: MockState): string {
  state.seq += 1
  return `d_${String(state.seq).padStart(4, '0')}`
}

function buildMonth(state: MockState, monthStart: Date, entries: SeedEntry[], now: Date): void {
  const society = state.society
  if (!society) return
  const depthLimitCm = (society.tankDepthCm ?? 200) - 10

  entries.forEach(({ day, spec }, index) => {
    const billedAt = new Date(
      monthStart.getFullYear(),
      monthStart.getMonth(),
      day,
      8 + (index % 5),
      10 + ((index * 13) % 45),
      0,
      0,
    )
    if (billedAt.getTime() > now.getTime()) return

    const vendor = state.vendors[spec.vendor]
    const beforeCm = BEFORE_LEVELS_CM[index % BEFORE_LEVELS_CM.length]
    const deltaCm = Math.min(
      cmForLitres(society.tankLengthM, society.tankWidthM, spec.billedL * spec.factor),
      depthLimitCm - beforeCm,
    )
    const afterCm = round1(beforeCm + deltaCm)
    const readout = computeReadout({
      lengthM: society.tankLengthM,
      widthM: society.tankWidthM,
      beforeCm,
      afterCm,
      billedL: spec.billedL,
      pumpOff: spec.pumpOff ?? true,
    })
    const afterAt = new Date(billedAt.getTime() + (28 + (index % 4) * 7) * 60_000)

    const record: DeliveryRecord = {
      id: nextId(state),
      vendorId: vendor.id,
      vendorName: vendor.name,
      billedL: spec.billedL,
      pumpOff: spec.pumpOff ?? true,
      tankLengthM: society.tankLengthM,
      tankWidthM: society.tankWidthM,
      billedAt: billedAt.toISOString(),
      beforeCm,
      beforeAt: billedAt.toISOString(),
      beforePhotoKey: 'seed:before',
      afterCm,
      afterAt: afterAt.toISOString(),
      afterPhotoKey: 'seed:after',
      receivedL: readout.receivedL,
      shortL: readout.shortL,
      shortPct: readout.shortPct,
      status: readout.status,
      vendorReply: null,
    }

    if (spec.reply && record.status === 'short') {
      record.status = spec.reply.action === 'accept' ? 'accepted' : 'disputed'
      record.vendorReply = {
        action: spec.reply.action,
        note: spec.reply.note,
        at: new Date(afterAt.getTime() + (2 + index) * 3_600_000).toISOString(),
      }
    }

    state.deliveries.push(record)
  })
}

/** One delivery that the guard has started but not finished, so the register shows the open state. */
function addOpenDelivery(state: MockState, now: Date): void {
  const society = state.society
  const vendor = state.vendors[1]
  if (!society || !vendor) return
  state.deliveries.push({
    id: nextId(state),
    vendorId: vendor.id,
    vendorName: vendor.name,
    billedL: 10000,
    pumpOff: true,
    tankLengthM: society.tankLengthM,
    tankWidthM: society.tankWidthM,
    billedAt: new Date(now.getTime() - 25 * 60_000).toISOString(),
    beforeCm: 29,
    beforeAt: new Date(now.getTime() - 18 * 60_000).toISOString(),
    beforePhotoKey: 'seed:before',
    afterCm: 0,
    afterAt: null,
    afterPhotoKey: null,
    receivedL: 0,
    shortL: 0,
    shortPct: 0,
    status: 'open',
    vendorReply: null,
  })
}

export function createSeedState(now: Date = new Date()): MockState {
  const state: MockState = {
    version: 1,
    society: {
      name: 'Sai Nivas CHS',
      tankLengthM: 4,
      tankWidthM: 3,
      tankDepthCm: 210,
    },
    accounts: BASE_ACCOUNTS.map((account) => ({ ...account })),
    vendors: [
      { id: 'v_jal', name: 'Shree Jal Tankers', phone: '+91 98200 41127' },
      { id: 'v_ganga', name: 'Ganga Aqua Supply', phone: '+91 98670 22840' },
      { id: 'v_sahyadri', name: 'Sahyadri Water Movers', phone: null },
    ],
    deliveries: [],
    receipts: [],
    seq: 0,
  }

  const previous = new Date(now.getFullYear(), now.getMonth() - 1, 1)
  buildMonth(state, previous, PREVIOUS_MONTH, now)
  buildMonth(state, new Date(now.getFullYear(), now.getMonth(), 1), CURRENT_MONTH, now)
  addOpenDelivery(state, now)
  return state
}
