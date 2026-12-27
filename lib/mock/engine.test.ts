import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'

import { ApiError } from '../errors'
import {
  authenticate,
  createDelivery,
  createUploadKey,
  getReceipt,
  getSharedReceipt,
  listDeliveries,
  recordReading,
  respondToReceipt,
  setup,
  toDetail,
  type Account,
  type MockState,
} from './engine'

const treasurer: Account = {
  id: 'u_t',
  name: 'Treasurer',
  email: 'treasurer@test.demo',
  password: 'demo1234',
  role: 'treasurer',
}
const guard: Account = {
  id: 'u_g',
  name: 'Guard',
  email: 'guard@test.demo',
  password: 'demo1234',
  role: 'guard',
}

function makeState(): MockState {
  return {
    version: 1,
    society: { name: 'Test CHS', tankLengthM: 4, tankWidthM: 3, tankDepthCm: 210 },
    accounts: [{ ...treasurer }, { ...guard }],
    vendors: [{ id: 'v_core', name: 'Core Tankers', phone: null }],
    deliveries: [],
    receipts: [],
    seq: 0,
  }
}

function expectApiError(fn: () => unknown, status: number, messagePart?: RegExp): ApiError {
  try {
    fn()
  } catch (error) {
    assert.ok(error instanceof ApiError, `expected ApiError, got ${String(error)}`)
    assert.equal(error.status, status)
    if (messagePart) assert.match(error.message, messagePart)
    return error
  }
  throw new Error('expected the call to throw')
}

function recordWorkedExample(state: MockState) {
  const record = createDelivery(state, guard, { vendorId: 'v_core', billedL: 12000 })
  const beforeKey = createUploadKey(state, guard, record.id, 'before').key
  recordReading(state, guard, record.id, {
    phase: 'before',
    levelCm: 42,
    photoKey: beforeKey,
    capturedAt: '2026-12-27T09:00:00.000Z',
    pumpOff: true,
  })
  const afterKey = createUploadKey(state, guard, record.id, 'after').key
  recordReading(state, guard, record.id, {
    phase: 'after',
    levelCm: 127,
    photoKey: afterKey,
    capturedAt: '2026-12-27T09:42:00.000Z',
  })
  return record
}

describe('delivery flow', () => {
  let state: MockState
  beforeEach(() => {
    state = makeState()
  })

  it('records the worked example end to end: 10200 L received, 1800 L short, 15%', () => {
    const record = recordWorkedExample(state)
    assert.equal(record.receivedL, 10200)
    assert.equal(record.shortL, 1800)
    assert.equal(record.shortPct, 15)
    assert.equal(record.status, 'short')
    assert.equal(record.beforeAt, '2026-12-27T09:00:00.000Z')
    assert.equal(record.afterAt, '2026-12-27T09:42:00.000Z')
  })

  it('starts open with no readings and blocks a receipt until the after reading exists', () => {
    const record = createDelivery(state, guard, { vendorId: 'v_core', billedL: 8000 })
    assert.equal(record.status, 'open')
    expectApiError(() => getReceipt(state, guard, record.id), 409, /no readings yet/i)
    expectApiError(() => createUploadKey(state, guard, record.id, 'after'), 409, /before reading first/i)
  })

  it('needs the before reading before an after reading is accepted', () => {
    const record = createDelivery(state, guard, { vendorId: 'v_core', billedL: 8000 })
    expectApiError(
      () =>
        recordReading(state, guard, record.id, {
          phase: 'after',
          levelCm: 90,
          photoKey: 'k',
          capturedAt: '2026-12-27T09:42:00.000Z',
        }),
      409,
      /before reading first/i,
    )
  })

  it('rejects a second reading for the same phase', () => {
    const record = recordWorkedExample(state)
    expectApiError(
      () =>
        recordReading(state, guard, record.id, {
          phase: 'after',
          levelCm: 120,
          photoKey: 'k2',
          capturedAt: '2026-12-27T09:50:00.000Z',
        }),
      409,
      /already recorded/i,
    )
  })

  it('flags needs_review when the pump was not confirmed off', () => {
    const record = createDelivery(state, guard, { vendorId: 'v_core', billedL: 12000 })
    recordReading(state, guard, record.id, {
      phase: 'before',
      levelCm: 42,
      photoKey: 'b',
      capturedAt: '2026-12-27T09:00:00.000Z',
      pumpOff: false,
    })
    recordReading(state, guard, record.id, {
      phase: 'after',
      levelCm: 127,
      photoKey: 'a',
      capturedAt: '2026-12-27T09:42:00.000Z',
    })
    assert.equal(record.receivedL, 10200)
    assert.equal(record.status, 'needs_review')
  })

  it('validates the delivery input', () => {
    expectApiError(() => createDelivery(state, guard, { vendorId: 'nope', billedL: 5000 }), 404)
    expectApiError(() => createDelivery(state, guard, { vendorId: 'v_core', billedL: 10 }), 422)
    const pending = createDelivery(state, guard, { vendorId: 'v_core', billedL: 5000 })
    expectApiError(
      () =>
        recordReading(state, guard, pending.id, {
          phase: 'before',
          levelCm: 900,
          photoKey: 'k',
          capturedAt: '2026-12-27T09:00:00.000Z',
        }),
      422,
    )
  })

  it('refuses deliveries before setup has defined a society', () => {
    state.society = null
    expectApiError(() => createDelivery(state, guard, { vendorId: 'v_core', billedL: 5000 }), 409, /setup/i)
  })
})

describe('vendor receipt', () => {
  let state: MockState
  beforeEach(() => {
    state = makeState()
  })

  it('creates one stable token per delivery', () => {
    const record = recordWorkedExample(state)
    const first = getReceipt(state, treasurer, record.id)
    const second = getReceipt(state, treasurer, record.id)
    assert.equal(first.token, second.token)
    assert.equal(state.receipts.length, 1)
  })

  it('lets the vendor accept once and closes the link', () => {
    const record = recordWorkedExample(state)
    const { token } = getReceipt(state, treasurer, record.id)

    const before = getSharedReceipt(state, token)
    assert.equal(before.canRespond, true)

    const answered = respondToReceipt(state, token, { action: 'accept', note: '' })
    assert.equal(answered.canRespond, false)
    assert.equal(record.status, 'accepted')
    assert.deepEqual(record.vendorReply?.action, 'accept')
    assert.ok(record.vendorReply?.at)

    expectApiError(() => respondToReceipt(state, token, { action: 'dispute', note: 'Changed my mind.' }), 409, /already been answered/i)
    assert.equal(getSharedReceipt(state, token).canRespond, false)
  })

  it('requires a short note to dispute', () => {
    const record = recordWorkedExample(state)
    const { token } = getReceipt(state, treasurer, record.id)
    expectApiError(() => respondToReceipt(state, token, { action: 'dispute', note: ' ' }), 422, /short note/i)
    expectApiError(() => respondToReceipt(state, token, { action: 'dispute', note: 'x'.repeat(281) }), 422)
    expectApiError(() => respondToReceipt(state, token, { action: 'ignore', note: 'hello' }), 422)

    const disputed = respondToReceipt(state, token, { action: 'dispute', note: 'Slip shows 12,000 L.' })
    assert.equal(disputed.record.status, 'disputed')
    assert.equal(record.vendorReply?.note, 'Slip shows 12,000 L.')
  })

  it('rejects unknown tokens and not-ready receipts', () => {
    expectApiError(() => getSharedReceipt(state, 'r_missing'), 404)
    const open = createDelivery(state, guard, { vendorId: 'v_core', billedL: 5000 })
    const receipt = { token: 'r_pending', deliveryId: open.id, usedAt: null }
    state.receipts.push(receipt)
    assert.equal(getSharedReceipt(state, receipt.token).canRespond, false)
    expectApiError(() => respondToReceipt(state, receipt.token, { action: 'accept', note: '' }), 409, /not ready/i)
  })
})

describe('register and roles', () => {
  let state: MockState
  beforeEach(() => {
    state = makeState()
  })

  it('filters deliveries by month for the treasurer only', () => {
    const record = recordWorkedExample(state)
    record.billedAt = '2026-11-14T08:00:00.000Z'
    const vm = toDetail(state, record, (key) => `/uploads/${key}`)
    assert.equal(vm.beforePhotoUrl, `/uploads/${record.beforePhotoKey}`)
    assert.equal(vm.tankLengthM, 4)

    assert.equal(listDeliveries(state, treasurer, '2026-11').length, 1)
    assert.equal(listDeliveries(state, treasurer, '2026-12').length, 0)
    assert.equal(listDeliveries(state, treasurer).length, 1)
    expectApiError(() => listDeliveries(state, guard), 403)
    expectApiError(() => listDeliveries(state, treasurer, '14-2026'), 422)
  })

  it('rejects a bad password', () => {
    expectApiError(() => authenticate(state, 'treasurer@test.demo', 'wrong'), 401)
    assert.equal(authenticate(state, 'Treasurer@Test.Demo', 'demo1234').id, 'u_t')
  })
})

describe('setup', () => {
  let state: MockState
  beforeEach(() => {
    state = makeState()
  })

  const validSetup = {
    societyName: 'Neelgiri CHS',
    tankLengthM: 5,
    tankWidthM: 2.5,
    tankDepthCm: 200,
    vendors: [
      { name: 'Core Tankers', phone: '+91 90000 00001' },
      { name: 'New Vendor', phone: null },
    ],
    guard: { name: 'Suresh Yadav', email: 'suresh@test.demo', password: 'longenough1' },
  }

  it('lets only the treasurer change setup', () => {
    expectApiError(() => setup(state, guard, validSetup), 403)
  })

  it('keeps vendor ids for unchanged names and adds a guard account', () => {
    setup(state, treasurer, validSetup)
    assert.equal(state.society?.name, 'Neelgiri CHS')
    assert.equal(state.vendors.find((vendor) => vendor.name === 'Core Tankers')?.id, 'v_core')
    const added = state.accounts.find((account) => account.email === 'suresh@test.demo')
    assert.equal(added?.role, 'guard')
    assert.equal(authenticate(state, 'suresh@test.demo', 'longenough1').name, 'Suresh Yadav')
  })

  it('rejects duplicate vendors, bad tank sizes and the treasurer email for the guard', () => {
    expectApiError(
      () => setup(state, treasurer, { ...validSetup, vendors: [{ name: 'A One' }, { name: 'a one' }] }),
      422,
      /listed twice/i,
    )
    expectApiError(() => setup(state, treasurer, { ...validSetup, tankLengthM: 0.1 }), 422)
    expectApiError(() => setup(state, treasurer, { ...validSetup, tankWidthM: 99 }), 422)
    expectApiError(
      () => setup(state, treasurer, { ...validSetup, guard: { name: 'Me', email: 'treasurer@test.demo', password: 'longenough1' } }),
      409,
      /treasurer/i,
    )
    expectApiError(
      () => setup(state, treasurer, { ...validSetup, guard: { name: 'Me', email: 'not-an-email', password: 'longenough1' } }),
      422,
    )
    expectApiError(
      () => setup(state, treasurer, { ...validSetup, vendors: [] }),
      422,
      /at least one/i,
    )
    expectApiError(
      () => setup(state, treasurer, { ...validSetup, guard: { name: 'G', email: 'g@test.demo', password: 'short' } }),
      422,
    )
  })
})
