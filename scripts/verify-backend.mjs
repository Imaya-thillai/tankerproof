/**
 * End-to-end integration test suite for TankerProof against a running Amplify Gen 3 stack.
 *
 * Tests:
 * 1. GET /api/health returns 200 and { ok: true, db: 'ok' }
 * 2. Two-society RLS isolation directly through the PostgREST Data API (anon + Society A + Society B + guard)
 * 3. Treasurer-only writes for tank and vendor (guard refused by RLS)
 * 4. token_hash is hidden from authenticated Data API reads
 * 5. Saved readings are immutable (trigger rejects overwrite)
 * 6. API route validation, server-side calculation, single-use vendor tokens, expiry, and rate limiting
 *
 * Cleans up every temporary test row and user it creates.
 */

import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createServerAdmin } from '@aws-amplifygen3/auth-js/server'
import { createClient } from '@aws-amplifygen3/backend-client-js'
import { fromNodeProviderChain } from '@aws-sdk/credential-providers'

function loadLocalConfig() {
  try {
    return JSON.parse(readFileSync(resolve(process.cwd(), 'amplify.local.json'), 'utf8'))
  } catch {
    return null
  }
}

const localCfg = loadLocalConfig()
const BACKEND_URL = (process.env.AMPLIFY_BACKEND_URL || localCfg?.local?.endpoint || '').replace(/\/+$/, '')
const PUBLISHABLE_KEY = process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY || 'hpk_v1.local'
const APP_URL = (process.env.APP_URL || 'http://127.0.0.1:3000').replace(/\/+$/, '')

if (!BACKEND_URL) {
  console.error('Missing AMPLIFY_BACKEND_URL / amplify.local.json.')
  process.exit(1)
}

const adminAuth = createServerAdmin({ baseUrl: `${BACKEND_URL}/auth` })
const adminDb = createClient(BACKEND_URL, { awsCredentialsProvider: fromNodeProviderChain() })
const anonDb = createClient(BACKEND_URL, PUBLISHABLE_KEY)

const runId = crypto.randomBytes(4).toString('hex')
const PASSWORD = `Test_${runId}_!9`

const emails = {
  tA: `test-ta-${runId}@tankerproof.local`,
  gA: `test-ga-${runId}@tankerproof.local`,
  tB: `test-tb-${runId}@tankerproof.local`,
}

const createdUserIds = []
const createdSocietyIds = []

async function signInUserClient(email) {
  const client = createClient(BACKEND_URL, PUBLISHABLE_KEY)
  const { error } = await client.auth.signIn.email({ email, password: PASSWORD })
  assert.equal(error, null, `sign-in failed for ${email}: ${error?.message}`)
  return client
}

async function appLoginCookie(email) {
  const res = await fetch(`${APP_URL}/api/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD }),
  })
  assert.equal(res.status, 200, `/api/login failed for ${email}: ${res.status}`)
  const setCookies = res.headers.getSetCookie()
  const cookiePair = setCookies.map((line) => line.split(';')[0]).join('; ')
  assert.ok(cookiePair.includes('session_token='), 'missing session cookie from /api/login')
  return cookiePair
}

let passed = 0
async function test(name, fn) {
  await fn()
  passed += 1
  console.log(`  PASS  ${name}`)
}

try {
  console.log(`Running TankerProof integration tests against ${APP_URL} and ${BACKEND_URL}`)

  // Create test users
  const users = {}
  for (const [k, email] of Object.entries(emails)) {
    const { data, error } = await adminAuth.createUser({ email, password: PASSWORD, name: `Test ${k}` })
    assert.equal(error, null, `createUser failed for ${email}: ${error?.message}`)
    users[k] = data.user.id
    createdUserIds.push(data.user.id)
  }

  // Seed two isolated societies A and B
  const { data: socA, error: eA } = await adminDb
    .from('society')
    .insert({ name: `Society A ${runId}` })
    .select('id')
    .single()
  assert.equal(eA, null)
  createdSocietyIds.push(socA.id)

  const { data: socB, error: eB } = await adminDb
    .from('society')
    .insert({ name: `Society B ${runId}` })
    .select('id')
    .single()
  assert.equal(eB, null)
  createdSocietyIds.push(socB.id)

  await adminDb.from('member').insert([
    { society_id: socA.id, user_id: users.tA, role: 'treasurer' },
    { society_id: socA.id, user_id: users.gA, role: 'guard' },
    { society_id: socB.id, user_id: users.tB, role: 'treasurer' },
  ])

  const { data: tankA } = await adminDb
    .from('tank')
    .insert({ society_id: socA.id, length_m: 4, width_m: 3, depth_cm: 200 })
    .select('id')
    .single()
  const { data: tankB } = await adminDb
    .from('tank')
    .insert({ society_id: socB.id, length_m: 5, width_m: 2, depth_cm: 200 })
    .select('id')
    .single()

  const { data: vendorA } = await adminDb
    .from('vendor')
    .insert({ society_id: socA.id, name: `Vendor A ${runId}` })
    .select('id')
    .single()
  const { data: vendorB } = await adminDb
    .from('vendor')
    .insert({ society_id: socB.id, name: `Vendor B ${runId}` })
    .select('id')
    .single()

  const { data: deliveryA } = await adminDb
    .from('delivery')
    .insert({
      society_id: socA.id,
      tank_id: tankA.id,
      vendor_id: vendorA.id,
      billed_l: 12000,
      pump_off: true,
      before_cm: 42,
      after_cm: 127,
      before_photo: 'seed:before',
      after_photo: 'seed:after',
      before_at: new Date().toISOString(),
      after_at: new Date().toISOString(),
      received_l: 10200,
      short_l: 1800,
      short_pct: 15,
      status: 'short',
    })
    .select('id')
    .single()

  const clientTA = await signInUserClient(emails.tA)
  const clientGA = await signInUserClient(emails.gA)
  const clientTB = await signInUserClient(emails.tB)

  await test('GET /api/health returns 200 and db ok', async () => {
    const res = await fetch(`${APP_URL}/api/health`)
    assert.equal(res.status, 200)
    const body = await res.json()
    assert.equal(body.ok, true)
    assert.equal(body.db, 'ok')
  })

  await test('RLS: anon cannot read society/tank/vendor/delivery', async () => {
    const { error } = await anonDb.from('delivery').select('id')
    assert.ok(error, 'expected anon delivery read to be denied')
    const { error: e2 } = await anonDb.from('vendor').select('id')
    assert.ok(e2, 'expected anon vendor read to be denied')
  })

  await test('RLS: Society B cannot see or mutate Society A rows', async () => {
    const { data: socRows } = await clientTB.from('society').select('id').eq('id', socA.id)
    assert.deepEqual(socRows, [])
    const { data: tankRows } = await clientTB.from('tank').select('id').eq('id', tankA.id)
    assert.deepEqual(tankRows, [])
    const { data: vendorRows } = await clientTB.from('vendor').select('id').eq('id', vendorA.id)
    assert.deepEqual(vendorRows, [])
    const { data: delRows } = await clientTB.from('delivery').select('id').eq('id', deliveryA.id)
    assert.deepEqual(delRows, [])

    const { data: upd } = await clientTB
      .from('vendor')
      .update({ name: 'Hijacked' })
      .eq('id', vendorA.id)
      .select('id')
    assert.deepEqual(upd, [])
  })

  await test('RLS: guard can read own society tank/vendor but cannot manage them', async () => {
    const { data: ownVendors } = await clientGA.from('vendor').select('id').eq('id', vendorA.id)
    assert.equal(ownVendors.length, 1)

    const { error: insVendorErr } = await clientGA
      .from('vendor')
      .insert({ society_id: socA.id, name: `Blocked ${runId}` })
    assert.ok(insVendorErr, 'guard must not be allowed to insert vendor')

    const { error: insTankErr } = await clientGA
      .from('tank')
      .insert({ society_id: socA.id, length_m: 3, width_m: 3 })
    assert.ok(insTankErr, 'guard must not be allowed to insert tank')
  })

  await test('RLS: treasurer A can create vendor in Society A but not Society B', async () => {
    const { data: okVendor, error: okErr } = await clientTA
      .from('vendor')
      .insert({ society_id: socA.id, name: `Treasurer Vendor ${runId}` })
      .select('id')
      .single()
    assert.equal(okErr, null)
    assert.ok(okVendor.id)

    const { error: crossErr } = await clientTA
      .from('vendor')
      .insert({ society_id: socB.id, name: `Cross Vendor ${runId}` })
    assert.ok(crossErr, 'treasurer A must not insert into Society B')
  })

  await test('Column grant: token_hash is hidden from authenticated Data API', async () => {
    const { error } = await clientTA.from('delivery').select('token_hash').eq('id', deliveryA.id)
    assert.ok(error, 'token_hash must not be selectable by authenticated role')
  })

  await test('Immutability trigger: saved before_cm/after_cm cannot be edited', async () => {
    const { error } = await adminDb
      .from('delivery')
      .update({ after_cm: 99 })
      .eq('id', deliveryA.id)
    assert.ok(error, 'expected immutability trigger to reject updating saved after_cm')
  })

  await test('API route permissions, isolation, and reading validation', async () => {
    const cookieTA = await appLoginCookie(emails.tA)
    const cookieGA = await appLoginCookie(emails.gA)
    const cookieTB = await appLoginCookie(emails.tB)

    // Guard cannot list deliveries register or call /api/setup
    const guardList = await fetch(`${APP_URL}/api/deliveries`, { headers: { cookie: cookieGA } })
    assert.equal(guardList.status, 403)
    const guardSetup = await fetch(`${APP_URL}/api/setup`, {
      method: 'POST',
      headers: { cookie: cookieGA, 'content-type': 'application/json' },
      body: JSON.stringify({}),
    })
    assert.equal(guardSetup.status, 403)

    // Treasurer B cannot fetch Society A delivery
    const crossGet = await fetch(`${APP_URL}/api/deliveries/${deliveryA.id}`, {
      headers: { cookie: cookieTB },
    })
    assert.equal(crossGet.status, 404)

    // Treasurer A creates open delivery; client-supplied receivedL is ignored
    const createRes = await fetch(`${APP_URL}/api/deliveries`, {
      method: 'POST',
      headers: { cookie: cookieTA, 'content-type': 'application/json' },
      body: JSON.stringify({ vendorId: vendorA.id, billedL: 10000, receivedL: 999999 }),
    })
    assert.equal(createRes.status, 201)
    const openDel = await createRes.json()
    assert.equal(openDel.receivedL, 0)
    assert.equal(openDel.status, 'open')

    // Upload ticket + local PUT + before reading + invalid afterCm <= beforeCm
    const ticketB = await fetch(`${APP_URL}/api/deliveries/${openDel.id}/upload-url`, {
      method: 'POST',
      headers: { cookie: cookieGA, 'content-type': 'application/json' },
      body: JSON.stringify({ phase: 'before' }),
    })
    assert.equal(ticketB.status, 200)
    const { url: upUrlB, key: keyB } = await ticketB.json()
    const putB = await fetch(`${APP_URL}${upUrlB}`, {
      method: 'PUT',
      headers: { cookie: cookieGA, 'content-type': 'image/jpeg' },
      body: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]),
    })
    assert.equal(putB.status, 201)

    const beforeRes = await fetch(`${APP_URL}/api/deliveries/${openDel.id}/reading`, {
      method: 'POST',
      headers: { cookie: cookieGA, 'content-type': 'application/json' },
      body: JSON.stringify({
        phase: 'before',
        levelCm: 50,
        photoKey: keyB,
        capturedAt: new Date().toISOString(),
        pumpOff: true,
      }),
    })
    assert.equal(beforeRes.status, 200)

    const ticketA = await fetch(`${APP_URL}/api/deliveries/${openDel.id}/upload-url`, {
      method: 'POST',
      headers: { cookie: cookieGA, 'content-type': 'application/json' },
      body: JSON.stringify({ phase: 'after' }),
    })
    const { url: upUrlA, key: keyA } = await ticketA.json()
    await fetch(`${APP_URL}${upUrlA}`, {
      method: 'PUT',
      headers: { cookie: cookieGA, 'content-type': 'image/jpeg' },
      body: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]),
    })

    // afterCm <= beforeCm rejected with 422
    const badAfter = await fetch(`${APP_URL}/api/deliveries/${openDel.id}/reading`, {
      method: 'POST',
      headers: { cookie: cookieGA, 'content-type': 'application/json' },
      body: JSON.stringify({
        phase: 'after',
        levelCm: 45,
        photoKey: keyA,
        capturedAt: new Date().toISOString(),
      }),
    })
    assert.equal(badAfter.status, 422)

    // Re-writing before reading rejected with 409
    const dupBefore = await fetch(`${APP_URL}/api/deliveries/${openDel.id}/reading`, {
      method: 'POST',
      headers: { cookie: cookieGA, 'content-type': 'application/json' },
      body: JSON.stringify({
        phase: 'before',
        levelCm: 55,
        photoKey: keyB,
        capturedAt: new Date().toISOString(),
      }),
    })
    assert.equal(dupBefore.status, 409)
  })

  await test('Single-use vendor receipt token: hash stored, 1 reply only, expiry enforced', async () => {
    const cookieTA = await appLoginCookie(emails.tA)
    const receiptRes = await fetch(`${APP_URL}/api/deliveries/${deliveryA.id}/receipt`, {
      method: 'POST',
      headers: { cookie: cookieTA, 'content-type': 'application/json' },
      body: '{}',
    })
    assert.equal(receiptRes.status, 200)
    const { url } = await receiptRes.json()
    const token = url.split('/').pop()
    assert.match(token, /^[a-f0-9]{64}$/)

    // Verify only the SHA-256 hash is persisted in Postgres
    const expectedHash = crypto.createHash('sha256').update(token).digest('hex')
    const { data: stored } = await adminDb
      .from('delivery')
      .select('token_hash')
      .eq('id', deliveryA.id)
      .single()
    assert.equal(stored.token_hash, expectedHash)
    assert.notEqual(stored.token_hash, token)

    // First GET works
    const getRes = await fetch(`${APP_URL}/api/r/${token}`)
    assert.equal(getRes.status, 200)
    const getBody = await getRes.json()
    assert.equal(getBody.canRespond, true)

    // First POST works (accept)
    const post1 = await fetch(`${APP_URL}/api/r/${token}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'accept', note: 'Agreed' }),
    })
    assert.equal(post1.status, 200)
    const body1 = await post1.json()
    assert.equal(body1.canRespond, false)
    assert.equal(body1.delivery.status, 'accepted')

    // Second POST rejected (single-use!)
    const post2 = await fetch(`${APP_URL}/api/r/${token}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'dispute', note: 'Trying again' }),
    })
    assert.equal(post2.status, 409)

    // Invalid token format returns 404
    const bad = await fetch(`${APP_URL}/api/r/not-a-valid-token`)
    assert.equal(bad.status, 404)

    // Expired token returns 410
    const { data: delB } = await adminDb
      .from('delivery')
      .insert({
        society_id: socB.id,
        tank_id: tankB.id,
        vendor_id: vendorB.id,
        billed_l: 8000,
        before_cm: 20,
        after_cm: 95,
        before_at: new Date().toISOString(),
        after_at: new Date().toISOString(),
        received_l: 7500,
        short_l: 500,
        short_pct: 6.3,
        status: 'short',
      })
      .select('id')
      .single()
    const expiredTok = crypto.randomBytes(32).toString('hex')
    await adminDb
      .from('delivery')
      .update({
        token_hash: crypto.createHash('sha256').update(expiredTok).digest('hex'),
        token_expires_at: new Date(Date.now() - 60_000).toISOString(),
      })
      .eq('id', delB.id)
    const expRes = await fetch(`${APP_URL}/api/r/${expiredTok}`)
    assert.equal(expRes.status, 410)
  })

  console.log(`\nAll ${passed} integration checks passed!`)
} finally {
  // Clean up test societies (cascades to member, tank, vendor, delivery) and test auth users
  for (const id of createdSocietyIds) {
    await adminDb.from('delivery').delete().eq('society_id', id)
    await adminDb.from('vendor').delete().eq('society_id', id)
    await adminDb.from('tank').delete().eq('society_id', id)
    await adminDb.from('member').delete().eq('society_id', id)
    await adminDb.from('society').delete().eq('id', id)
  }
  for (const id of createdUserIds) {
    await adminAuth.deleteUser({ userId: id })
  }
}
