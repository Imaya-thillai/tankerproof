import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  RULE_SHORTFALL_PCT,
  classify,
  cmForLitres,
  computeReadout,
  evaluateChecks,
  receivedLitres,
  shortfallPct,
} from './calc'

const tank = { lengthM: 4, widthM: 3, pumpOff: true }

describe('receivedLitres', () => {
  it('matches the worked example: 4 x 3 m, 42 to 127 cm = 10200 L', () => {
    assert.equal(receivedLitres(4, 3, 42, 127), 10200)
  })

  it('is zero when the level has not moved', () => {
    assert.equal(receivedLitres(4, 3, 60, 60), 0)
  })

  it('handles fractional metres and centimetres', () => {
    assert.equal(receivedLitres(2.5, 1.8, 12.5, 112.5), 4500)
    assert.ok(Math.abs(receivedLitres(3.2, 2.1, 10, 47.5) - 2520) < 1e-6)
  })

  it('is negative if the after level is below the before level', () => {
    assert.equal(receivedLitres(4, 3, 120, 40), -9600)
  })
})

describe('shortfallPct', () => {
  it('reports 15% for 1800 L missing out of 12000 L', () => {
    assert.equal(shortfallPct(12000, 1800), 15)
  })

  it('rounds to one decimal', () => {
    assert.equal(shortfallPct(9000, 1000), 11.1)
  })

  it('is safe with a zero bill', () => {
    assert.equal(shortfallPct(0, 500), 0)
  })
})

describe('computeReadout', () => {
  it('worked example: 4 x 3 m, 42 to 127 cm, billed 12000 -> 1800 L short (15%)', () => {
    const r = computeReadout({ ...tank, beforeCm: 42, afterCm: 127, billedL: 12000 })
    assert.deepEqual(r, { receivedL: 10200, shortL: 1800, shortPct: 15, status: 'short' })
  })

  it('classifies a delivery inside the tolerance as ok', () => {
    // 4 x 3 m, 30 to 125 cm = 11400 L; billed 12000 -> 5.0% short
    const r = computeReadout({ ...tank, beforeCm: 30, afterCm: 125, billedL: 12000 })
    assert.equal(r.receivedL, 11400)
    assert.equal(r.shortPct, 5)
    assert.equal(r.status, 'ok')
  })

  it('only raises a receipt once the shortfall is strictly greater than 5%', () => {
    // 5.1% short: billed 10000, received 9490 L
    const r = computeReadout({ ...tank, beforeCm: 20, afterCm: 99.1, billedL: 10000 })
    assert.equal(r.receivedL, 9492)
    assert.ok(r.shortPct > RULE_SHORTFALL_PCT)
    assert.equal(r.status, 'short')
  })

  it('flags needs_review when the pump was not confirmed off', () => {
    const r = computeReadout({ ...tank, pumpOff: false, beforeCm: 42, afterCm: 127, billedL: 12000 })
    assert.equal(r.status, 'needs_review')
    assert.equal(r.receivedL, 10200)
  })

  it('flags needs_review when the level did not rise', () => {
    const r = computeReadout({ ...tank, beforeCm: 80, afterCm: 80, billedL: 8000 })
    assert.equal(r.receivedL, 0)
    assert.equal(r.status, 'needs_review')
  })

  it('flags needs_review when received volume exceeds the bill by more than 5%', () => {
    // 4 x 3 m, 20 to 140 cm = 14400 L against a 12000 L bill (+20%)
    const r = computeReadout({ ...tank, beforeCm: 20, afterCm: 140, billedL: 12000 })
    assert.equal(r.receivedL, 14400)
    assert.equal(r.shortPct, -20)
    assert.equal(r.status, 'needs_review')
  })

  it('treats over-delivery within 5% as ok and keeps shortL negative', () => {
    // 12480 L against 12000 L bill (-4%)
    const r = computeReadout({ ...tank, beforeCm: 20, afterCm: 124, billedL: 12000 })
    assert.equal(r.receivedL, 12480)
    assert.equal(r.shortL, -480)
    assert.equal(r.shortPct, -4)
    assert.equal(r.status, 'ok')
  })

  it('guards against non-numeric input', () => {
    const r = computeReadout({
      lengthM: Number.NaN,
      widthM: 3,
      beforeCm: 10,
      afterCm: 20,
      billedL: Number.NaN,
      pumpOff: true,
    })
    assert.equal(r.receivedL, 0)
    assert.equal(r.shortL, 0)
    assert.equal(r.status, 'needs_review')
  })
})

describe('classify', () => {
  it('checks pump, rise, bill and plausibility before the 5% rule', () => {
    const base = { ...tank, beforeCm: 40, afterCm: 130, billedL: 10000 }
    assert.equal(classify(base, 9000, 10), 'short')
    assert.equal(classify({ ...base, pumpOff: false }, 9000, 10), 'needs_review')
    assert.equal(classify({ ...base, afterCm: 39 }, 0, 100), 'needs_review')
    assert.equal(classify(base, 12000, -20), 'needs_review')
    assert.equal(classify(base, 9700, 3), 'ok')
  })
})

describe('cmForLitres', () => {
  it('is the inverse of receivedLitres for the same tank', () => {
    const rise = cmForLitres(4, 3, 10200)
    assert.equal(rise, 85)
    assert.equal(receivedLitres(4, 3, 42, 42 + rise), 10200)
  })
})

describe('evaluateChecks', () => {
  it('fails only the tolerance check for a clean short delivery', () => {
    const checks = evaluateChecks({
      pumpOff: true,
      beforeCm: 42,
      afterCm: 127,
      billedL: 12000,
      receivedL: 10200,
      shortPct: 15,
    })
    assert.deepEqual(
      checks.map((c) => [c.id, c.pass]),
      [
        ['pump', true],
        ['rise', true],
        ['tolerance', false],
        ['plausible', true],
      ],
    )
    assert.match(checks[2].label, /15\.0%/)
  })

  it('passes everything when the delivery is within tolerance', () => {
    const checks = evaluateChecks({
      pumpOff: true,
      beforeCm: 30,
      afterCm: 125,
      billedL: 12000,
      receivedL: 11400,
      shortPct: 5,
    })
    assert.ok(checks.every((c) => c.pass))
  })

  it('fails pump and rise checks when those rules are broken', () => {
    const checks = evaluateChecks({
      pumpOff: false,
      beforeCm: 80,
      afterCm: 50,
      billedL: 8000,
      receivedL: 0,
      shortPct: 100,
    })
    assert.equal(checks.find((c) => c.id === 'pump')?.pass, false)
    assert.equal(checks.find((c) => c.id === 'rise')?.pass, false)
  })
})
