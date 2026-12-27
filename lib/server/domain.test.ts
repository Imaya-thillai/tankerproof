import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { ApiError } from '../errors'
import { parseAiReadingResponse } from './bedrock'
import { computeDeliveryOutcome } from './domain'
import {
  TOKEN_TTL_MS,
  generateVendorToken,
  hashVendorToken,
  isTokenExpired,
  validateVendorTokenFormat,
} from './tokens'

const baseTank = { lengthM: 4, widthM: 3, pumpOff: true }

describe('computeDeliveryOutcome', () => {
  it('computes litres server-side and marks short when shortfall > 5%', () => {
    const out = computeDeliveryOutcome({
      ...baseTank,
      beforeCm: 42,
      afterCm: 127,
      billedL: 12000,
      aiBeforeCm: 42.5,
      aiAfterCm: 126.0,
    })
    assert.equal(out.receivedL, 10200)
    assert.equal(out.shortL, 1800)
    assert.equal(out.shortPct, 15)
    assert.equal(out.status, 'short')
    assert.equal(out.needsReviewReason, null)
  })

  it('marks ok when shortfall is <= 5% and AI matches within 2 cm', () => {
    const out = computeDeliveryOutcome({
      ...baseTank,
      beforeCm: 30,
      afterCm: 125,
      billedL: 12000,
      aiBeforeCm: 32, // exactly 2 cm diff -> allowed
      aiAfterCm: 123, // exactly 2 cm diff -> allowed
    })
    assert.equal(out.receivedL, 11400)
    assert.equal(out.shortPct, 5)
    assert.equal(out.status, 'ok')
  })

  it('flags needs_review when AI before reading differs by > 2 cm', () => {
    const out = computeDeliveryOutcome({
      ...baseTank,
      beforeCm: 42,
      afterCm: 127,
      billedL: 12000,
      aiBeforeCm: 44.1,
      aiAfterCm: 127,
    })
    assert.equal(out.status, 'needs_review')
    assert.match(out.needsReviewReason ?? '', /before reading/i)
  })

  it('flags needs_review when AI after reading differs by > 2 cm', () => {
    const out = computeDeliveryOutcome({
      ...baseTank,
      beforeCm: 42,
      afterCm: 127,
      billedL: 12000,
      aiBeforeCm: 42,
      aiAfterCm: 124.9,
    })
    assert.equal(out.status, 'needs_review')
    assert.match(out.needsReviewReason ?? '', /after reading/i)
  })

  it('flags needs_review when Bedrock fails (null AI readings)', () => {
    const out = computeDeliveryOutcome({
      ...baseTank,
      beforeCm: 42,
      afterCm: 127,
      billedL: 12000,
      aiBeforeCm: null,
      aiAfterCm: 127,
    })
    assert.equal(out.status, 'needs_review')
    assert.match(out.needsReviewReason ?? '', /unavailable/i)
  })

  it('rejects afterCm <= beforeCm with 422', () => {
    assert.throws(
      () =>
        computeDeliveryOutcome({
          ...baseTank,
          beforeCm: 80,
          afterCm: 80,
          billedL: 8000,
          aiBeforeCm: 80,
          aiAfterCm: 80,
        }),
      (err: unknown) => err instanceof ApiError && err.status === 422,
    )
    assert.throws(
      () =>
        computeDeliveryOutcome({
          ...baseTank,
          beforeCm: 90,
          afterCm: 50,
          billedL: 8000,
          aiBeforeCm: 90,
          aiAfterCm: 50,
        }),
      (err: unknown) => err instanceof ApiError && err.status === 422,
    )
  })
})

describe('parseAiReadingResponse', () => {
  it('parses valid JSON responses including wrapped prose', () => {
    assert.deepEqual(parseAiReadingResponse('{"levelCm": 42.3}'), { ok: true, aiCm: 42.3 })
    assert.deepEqual(parseAiReadingResponse('Reading: ```json\n{"levelCm": 127.04}\n```'), {
      ok: true,
      aiCm: 127,
    })
  })

  it('fails closed on null, malformed JSON, or out-of-range values', () => {
    assert.equal(parseAiReadingResponse('{"levelCm": null}').ok, false)
    assert.equal(parseAiReadingResponse('not json').ok, false)
    assert.equal(parseAiReadingResponse('{"levelCm": 999}').ok, false)
    assert.equal(parseAiReadingResponse('{"levelCm": -5}').ok, false)
  })
})

describe('vendor tokens', () => {
  it('generates 32 random bytes (64 hex chars), hashes with SHA-256, and expires in 14 days', () => {
    const now = new Date('2026-12-27T00:00:00.000Z')
    const a = generateVendorToken(now)
    const b = generateVendorToken(now)

    assert.match(a.token, /^[a-f0-9]{64}$/)
    assert.notEqual(a.token, b.token)
    assert.equal(a.tokenHash, hashVendorToken(a.token))
    assert.notEqual(a.tokenHash, a.token)
    assert.equal(new Date(a.expiresAt).getTime() - now.getTime(), TOKEN_TTL_MS)

    assert.equal(validateVendorTokenFormat(a.token), a.token)
    assert.throws(() => validateVendorTokenFormat('short'), (err: unknown) => err instanceof ApiError && err.status === 404)

    assert.equal(isTokenExpired(a.expiresAt, new Date('2027-01-09T23:59:59.000Z')), false)
    assert.equal(isTokenExpired(a.expiresAt, new Date('2027-01-10T00:00:00.000Z')), true)
    assert.equal(isTokenExpired(null, now), true)
  })
})
