import {
  MAX_BILLED_L,
  MAX_LEVEL_CM,
  MAX_TANK_M,
  MIN_BILLED_L,
  MIN_LEVEL_CM,
  MIN_TANK_M,
  computeReadout,
  round1,
} from '../calc'
import { ApiError } from '../errors'
import { monthKey } from '../format'
import type {
  CreateDeliveryInput,
  Delivery,
  DeliveryDetail,
  DeliveryStatus,
  Me,
  ReadingInput,
  ReadingPhase,
  Role,
  SetupInput,
  Society,
  Vendor,
  VendorReply,
} from '../types'

export interface Account {
  id: string
  name: string
  email: string
  password: string
  role: Role
}

export interface DeliveryRecord {
  id: string
  vendorId: string
  vendorName: string
  billedL: number
  pumpOff: boolean
  tankLengthM: number
  tankWidthM: number
  billedAt: string
  beforeCm: number
  beforeAt: string | null
  beforePhotoKey: string | null
  afterCm: number
  afterAt: string | null
  afterPhotoKey: string | null
  receivedL: number
  shortL: number
  shortPct: number
  status: DeliveryStatus
  vendorReply: VendorReply | null
}

export interface ReceiptRecord {
  token: string
  deliveryId: string
  usedAt: string | null
}

export interface MockState {
  version: 1
  society: Society | null
  accounts: Account[]
  vendors: Vendor[]
  deliveries: DeliveryRecord[]
  receipts: ReceiptRecord[]
  seq: number
}

export interface SharedBundle {
  receipt: ReceiptRecord
  record: DeliveryRecord
  canRespond: boolean
}

export type UrlFor = (photoKey: string) => string

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const MAX_NOTE_LENGTH = 280
const MAX_VENDORS = 12

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

export function randomHex(bytes: number): string {
  const buffer = new Uint8Array(bytes)
  crypto.getRandomValues(buffer)
  return Array.from(buffer, (b) => b.toString(16).padStart(2, '0')).join('')
}

function nowIso(): string {
  return new Date().toISOString()
}

function requireText(value: unknown, label: string, min: number, max: number): string {
  if (typeof value !== 'string') throw new ApiError(422, `${label} is required.`)
  const trimmed = value.trim()
  if (trimmed.length < min) throw new ApiError(422, `${label} needs at least ${min} characters.`)
  if (trimmed.length > max) throw new ApiError(422, `${label} must be under ${max} characters.`)
  return trimmed
}

function requireNumber(value: unknown, label: string, min: number, max: number): number {
  const num = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(num)) throw new ApiError(422, `${label} must be a number.`)
  if (num < min || num > max) throw new ApiError(422, `${label} must be between ${min} and ${max}.`)
  return num
}

function requireIsoDate(value: unknown, label: string): string {
  if (typeof value !== 'string') throw new ApiError(422, `${label} is required.`)
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) throw new ApiError(422, `${label} must be a valid date.`)
  return parsed.toISOString()
}

export function findAccount(state: MockState, email: string): Account | undefined {
  const needle = normalizeEmail(email)
  return state.accounts.find((account) => account.email === needle)
}

export function authenticate(state: MockState, email: unknown, password: unknown): Account {
  const account = typeof email === 'string' ? findAccount(state, email) : undefined
  if (!account || typeof password !== 'string' || account.password !== password) {
    throw new ApiError(401, 'Incorrect email or password.')
  }
  return account
}

export function me(state: MockState, account: Account): Me {
  return {
    id: account.id,
    name: account.name,
    email: account.email,
    role: account.role,
    society: state.society ? { ...state.society } : null,
    vendors: state.vendors.map((vendor) => ({ ...vendor })),
  }
}

export function setup(state: MockState, account: Account, input: SetupInput): void {
  if (account.role !== 'treasurer') {
    throw new ApiError(403, 'Only the society treasurer can change setup.')
  }
  if (!input || typeof input !== 'object') throw new ApiError(422, 'Setup details are required.')

  const societyName = requireText(input.societyName, 'Society name', 2, 80)
  const tankLengthM = round1(requireNumber(input.tankLengthM, 'Tank length', MIN_TANK_M, MAX_TANK_M) * 10) / 10
  const tankWidthM = round1(requireNumber(input.tankWidthM, 'Tank width', MIN_TANK_M, MAX_TANK_M) * 10) / 10
  const tankDepthCm =
    input.tankDepthCm === null || input.tankDepthCm === undefined || String(input.tankDepthCm) === ''
      ? null
      : Math.round(requireNumber(input.tankDepthCm, 'Tank depth', 30, 400))

  if (!Array.isArray(input.vendors) || input.vendors.length === 0) {
    throw new ApiError(422, 'Add at least one water vendor.')
  }
  if (input.vendors.length > MAX_VENDORS) {
    throw new ApiError(422, `Keep the vendor list to ${MAX_VENDORS} or fewer.`)
  }
  const seenNames = new Set<string>()
  // Editing setup keeps the id of vendors whose name is unchanged so past deliveries stay filterable.
  const existingByName = new Map(state.vendors.map((vendor) => [vendor.name.toLowerCase(), vendor]))
  const nextVendors: Vendor[] = input.vendors.map((vendor) => {
    const name = requireText(vendor?.name, 'Vendor name', 2, 60)
    const key = name.toLowerCase()
    if (seenNames.has(key)) throw new ApiError(422, `“${name}” is listed twice. Give each vendor a different name.`)
    seenNames.add(key)
    const rawPhone = typeof vendor.phone === 'string' ? vendor.phone.trim() : ''
    const phone = rawPhone.length > 0 ? requireText(rawPhone, 'Vendor phone', 6, 24) : null
    return {
      id: existingByName.get(key)?.id ?? `v_${randomHex(4)}`,
      name,
      phone,
    }
  })

  const guardName = requireText(input.guard?.name, 'Guard name', 2, 60)
  const guardEmail = normalizeEmail(requireText(input.guard?.email, 'Guard email', 5, 120))
  if (!EMAIL_PATTERN.test(guardEmail)) throw new ApiError(422, 'Enter a valid email for the guard account.')
  const guardPassword = requireText(input.guard?.password, 'Guard password', 8, 100)

  const existing = findAccount(state, guardEmail)
  if (existing && existing.role !== 'guard') {
    throw new ApiError(409, 'That email already belongs to the treasurer account. Use another email for the guard.')
  }

  state.society = { name: societyName, tankLengthM, tankWidthM, tankDepthCm }
  state.vendors = nextVendors

  if (existing) {
    existing.name = guardName
    existing.password = guardPassword
  } else {
    state.accounts.push({
      id: `u_${randomHex(4)}`,
      name: guardName,
      email: guardEmail,
      password: guardPassword,
      role: 'guard',
    })
  }
}

export function listVendors(state: MockState): Vendor[] {
  return state.vendors.map((vendor) => ({ ...vendor }))
}

function findDelivery(state: MockState, id: string): DeliveryRecord {
  const record = state.deliveries.find((delivery) => delivery.id === id)
  if (!record) throw new ApiError(404, 'That delivery could not be found.')
  return record
}

function findReceipt(state: MockState, token: string): ReceiptRecord {
  const receipt = state.receipts.find((item) => item.token === token)
  if (!receipt) throw new ApiError(404, 'This receipt link is not valid.')
  return receipt
}

export function createDelivery(state: MockState, _account: Account, input: CreateDeliveryInput): DeliveryRecord {
  if (!state.society) throw new ApiError(409, 'Finish society setup before recording deliveries.')
  if (!input || typeof input !== 'object') throw new ApiError(422, 'Delivery details are required.')

  const vendor = state.vendors.find((item) => item.id === input.vendorId)
  if (!vendor) throw new ApiError(404, 'Pick a vendor from the society list.')
  const billedL = Math.round(requireNumber(input.billedL, 'Billed litres', MIN_BILLED_L, MAX_BILLED_L))

  state.seq += 1
  const record: DeliveryRecord = {
    id: `d_${String(state.seq).padStart(4, '0')}${randomHex(2)}`,
    vendorId: vendor.id,
    vendorName: vendor.name,
    billedL,
    pumpOff: true,
    tankLengthM: state.society.tankLengthM,
    tankWidthM: state.society.tankWidthM,
    billedAt: nowIso(),
    beforeCm: 0,
    beforeAt: null,
    beforePhotoKey: null,
    afterCm: 0,
    afterAt: null,
    afterPhotoKey: null,
    receivedL: 0,
    shortL: 0,
    shortPct: 0,
    status: 'open',
    vendorReply: null,
  }
  state.deliveries.push(record)
  return record
}

export function createUploadKey(
  state: MockState,
  _account: Account,
  deliveryId: string,
  phase: unknown,
): { key: string } {
  if (phase !== 'before' && phase !== 'after') {
    throw new ApiError(422, 'Photo phase must be “before” or “after”.')
  }
  const record = findDelivery(state, deliveryId)
  if (phase === 'before' && record.beforeAt) {
    throw new ApiError(409, 'The before reading is already recorded for this delivery.')
  }
  if (phase === 'after') {
    if (!record.beforeAt) throw new ApiError(409, 'Record the before reading first.')
    if (record.afterAt) throw new ApiError(409, 'The after reading is already recorded for this delivery.')
  }
  return { key: `${record.id}-${phase}-${randomHex(8)}` }
}

export function recordReading(
  state: MockState,
  _account: Account,
  deliveryId: string,
  input: ReadingInput,
): DeliveryRecord {
  if (!input || typeof input !== 'object') throw new ApiError(422, 'Reading details are required.')
  const phase: ReadingPhase = input.phase
  if (phase !== 'before' && phase !== 'after') {
    throw new ApiError(422, 'Reading phase must be “before” or “after”.')
  }
  const record = findDelivery(state, deliveryId)
  const levelCm = round1(requireNumber(input.levelCm, 'Level', MIN_LEVEL_CM, MAX_LEVEL_CM))
  const photoKey = requireText(input.photoKey, 'Photo', 1, 160)
  const capturedAt = requireIsoDate(input.capturedAt, 'Capture time')

  if (phase === 'before') {
    if (record.beforeAt) throw new ApiError(409, 'The before reading is already recorded for this delivery.')
    record.beforeCm = levelCm
    record.beforeAt = capturedAt
    record.beforePhotoKey = photoKey
    if (typeof input.pumpOff === 'boolean') record.pumpOff = input.pumpOff
    return record
  }

  if (!record.beforeAt) throw new ApiError(409, 'Record the before reading first.')
  if (record.afterAt) throw new ApiError(409, 'The after reading is already recorded for this delivery.')

  record.afterCm = levelCm
  record.afterAt = capturedAt
  record.afterPhotoKey = photoKey

  const readout = computeReadout({
    lengthM: record.tankLengthM,
    widthM: record.tankWidthM,
    beforeCm: record.beforeCm,
    afterCm: record.afterCm,
    billedL: record.billedL,
    pumpOff: record.pumpOff,
  })
  record.receivedL = readout.receivedL
  record.shortL = readout.shortL
  record.shortPct = readout.shortPct
  record.status = readout.status
  return record
}

export function listDeliveries(state: MockState, account: Account, month?: string | null): DeliveryRecord[] {
  if (account.role !== 'treasurer') {
    throw new ApiError(403, 'Only the treasurer can open the deliveries register.')
  }
  if (month !== null && month !== undefined && month !== '' && !/^\d{4}-\d{2}$/.test(month)) {
    throw new ApiError(422, 'Month must look like YYYY-MM.')
  }
  return state.deliveries
    .filter((record) => !month || monthKey(record.billedAt) === month)
    .sort((a, b) => b.billedAt.localeCompare(a.billedAt))
}

export function getDeliveryRecord(state: MockState, _account: Account, id: string): DeliveryRecord {
  return findDelivery(state, id)
}

export function getReceipt(state: MockState, _account: Account, id: string): ReceiptRecord {
  const record = findDelivery(state, id)
  if (!record.afterAt) {
    throw new ApiError(409, 'This delivery has no readings yet, so there is no receipt to send.')
  }
  let receipt = state.receipts.find((item) => item.deliveryId === record.id)
  if (!receipt) {
    receipt = { token: `r_${randomHex(16)}`, deliveryId: record.id, usedAt: null }
    state.receipts.push(receipt)
  }
  return receipt
}

export function getSharedReceipt(state: MockState, token: string): SharedBundle {
  const receipt = findReceipt(state, token)
  const record = state.deliveries.find((delivery) => delivery.id === receipt.deliveryId)
  if (!record) throw new ApiError(404, 'This receipt link is not valid.')
  return {
    receipt,
    record,
    canRespond: receipt.usedAt === null && record.vendorReply === null && record.afterAt !== null,
  }
}

export function respondToReceipt(
  state: MockState,
  token: string,
  input: { action?: unknown; note?: unknown },
): SharedBundle {
  const receipt = findReceipt(state, token)
  const record = state.deliveries.find((delivery) => delivery.id === receipt.deliveryId)
  if (!record) throw new ApiError(404, 'This receipt link is not valid.')
  if (receipt.usedAt || record.vendorReply) {
    throw new ApiError(409, 'This receipt has already been answered. Vendor links work once.')
  }
  if (!record.afterAt) throw new ApiError(409, 'This receipt is not ready to answer yet.')

  const action = input?.action
  if (action !== 'accept' && action !== 'dispute') {
    throw new ApiError(422, 'Choose accept or dispute.')
  }
  const note = typeof input.note === 'string' ? input.note.trim() : ''
  if (note.length > MAX_NOTE_LENGTH) {
    throw new ApiError(422, `Keep the note under ${MAX_NOTE_LENGTH} characters.`)
  }
  if (action === 'dispute' && note.length < 3) {
    throw new ApiError(422, 'Add a short note explaining the dispute.')
  }

  const at = nowIso()
  record.vendorReply = { action, note, at }
  record.status = action === 'accept' ? 'accepted' : 'disputed'
  receipt.usedAt = at
  return { receipt, record, canRespond: false }
}

export function toDelivery(record: DeliveryRecord, urlFor: UrlFor): Delivery {
  return {
    id: record.id,
    vendorId: record.vendorId,
    vendorName: record.vendorName,
    billedL: record.billedL,
    beforeCm: record.beforeCm,
    afterCm: record.afterCm,
    receivedL: record.receivedL,
    shortL: record.shortL,
    shortPct: record.shortPct,
    status: record.status,
    beforeAt: record.beforeAt,
    afterAt: record.afterAt,
    beforePhotoUrl: record.beforePhotoKey ? urlFor(record.beforePhotoKey) : null,
    afterPhotoUrl: record.afterPhotoKey ? urlFor(record.afterPhotoKey) : null,
    vendorReply: record.vendorReply ? { ...record.vendorReply } : null,
  }
}

export function toDetail(state: MockState, record: DeliveryRecord, urlFor: UrlFor): DeliveryDetail {
  return {
    ...toDelivery(record, urlFor),
    pumpOff: record.pumpOff,
    tankLengthM: record.tankLengthM,
    tankWidthM: record.tankWidthM,
    societyName: state.society?.name ?? 'Society',
    billedAt: record.billedAt,
  }
}
