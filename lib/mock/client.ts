import type { ApiClient } from '../api'
import { ApiError } from '../errors'
import { putPhoto } from '../idb'
import type {
  CreateDeliveryInput,
  Delivery,
  DeliveryDetail,
  Me,
  ReadingInput,
  ReadingPhase,
  SetupInput,
  SharedReceipt,
  UpdateDeliveryInput,
  UploadTicket,
  Vendor,
  VendorInput,
} from '../types'
import { RULE_SHORTFALL_PCT, shortfallPct } from '../calc'
import {
  authenticate,
  createDelivery,
  createUploadKey,
  findAccount,
  getDeliveryRecord,
  getReceipt,
  getSharedReceipt,
  listDeliveries,
  listVendors,
  me,
  recordReading,
  respondToReceipt,
  setup,
  toDelivery,
  toDetail,
  type Account,
  type MockState,
  type SharedBundle,
} from './engine'
import { createSeedState } from './seed'

const STATE_KEY = 'tankerproof.mock.state.v1'
const SESSION_KEY = 'tankerproof.mock.session'
const UPLOAD_SCHEME = 'mock-upload://'
export const MOCK_PHOTO_SCHEME = 'mock-photo:'

let cache: MockState | null = null
let sessionEmail: string | null | undefined

function hasWindow(): boolean {
  return typeof window !== 'undefined'
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function load(): MockState {
  if (cache) return cache
  if (hasWindow()) {
    try {
      const raw = window.localStorage.getItem(STATE_KEY)
      if (raw) {
        const parsed = JSON.parse(raw) as MockState
        if (parsed && parsed.version === 1 && Array.isArray(parsed.deliveries)) {
          cache = parsed
          return cache
        }
      }
    } catch {
      // Corrupt or blocked storage falls back to a fresh seeded society.
    }
  }
  cache = createSeedState(new Date())
  save()
  return cache
}

function save(): void {
  if (!cache || !hasWindow()) return
  try {
    window.localStorage.setItem(STATE_KEY, JSON.stringify(cache))
  } catch {
    // A full or private-mode store should not break the flow in progress.
  }
}

function getSessionEmail(): string | null {
  if (!hasWindow()) return null
  if (sessionEmail !== undefined) return sessionEmail
  try {
    sessionEmail = window.localStorage.getItem(SESSION_KEY)
  } catch {
    sessionEmail = null
  }
  return sessionEmail
}

function setSessionEmail(email: string | null): void {
  sessionEmail = email
  if (!hasWindow()) return
  try {
    if (email) window.localStorage.setItem(SESSION_KEY, email)
    else window.localStorage.removeItem(SESSION_KEY)
  } catch {
    // Session simply lasts for this tab when storage is blocked.
  }
}

function currentAccount(state: MockState): Account {
  const email = getSessionEmail()
  const account = email ? findAccount(state, email) : undefined
  if (!account) throw new ApiError(401, 'Sign in to continue.')
  return account
}

function urlFor(photoKey: string): string {
  if (photoKey.startsWith('seed:')) return `/sim/${photoKey.slice('seed:'.length)}.jpg`
  return `${MOCK_PHOTO_SCHEME}${photoKey}`
}

function sharedReceipt(state: MockState, bundle: SharedBundle): SharedReceipt {
  return {
    token: bundle.receipt.token,
    delivery: toDetail(state, bundle.record, urlFor),
    canRespond: bundle.canRespond,
  }
}

export function resolveMockPhotoKey(src: string): string | null {
  return src.startsWith(MOCK_PHOTO_SCHEME) ? src.slice(MOCK_PHOTO_SCHEME.length) : null
}

export const mockClient: ApiClient = {
  async getMe(): Promise<Me | null> {
    await wait(40)
    if (!hasWindow()) return null
    const state = load()
    const email = getSessionEmail()
    const account = email ? findAccount(state, email) : undefined
    return account ? me(state, account) : null
  },

  async login(emailInput: string, password: string): Promise<Me> {
    await wait(320)
    const state = load()
    const account = authenticate(state, emailInput, password)
    setSessionEmail(account.email)
    return me(state, account)
  },

  async logout(): Promise<void> {
    await wait(60)
    setSessionEmail(null)
  },

  async setup(input: SetupInput): Promise<Me> {
    await wait(380)
    const state = load()
    const account = currentAccount(state)
    setup(state, account, input)
    save()
    return me(state, account)
  },

  async getVendors(): Promise<Vendor[]> {
    await wait(90)
    return listVendors(load())
  },

  async createVendor(input: VendorInput): Promise<Vendor> {
    await wait(120)
    const state = load()
    const account = currentAccount(state)
    if (account.role !== 'treasurer') throw new ApiError(403, 'Only the treasurer can add vendors.')
    const name = input.name.trim()
    if (name.length < 2) throw new ApiError(422, 'Vendor name needs at least 2 characters.')
    if (state.vendors.some((v) => v.name.toLowerCase() === name.toLowerCase())) {
      throw new ApiError(409, `“${name}” is already in your vendor list.`)
    }
    const created: Vendor = { id: `v_${Date.now().toString(36)}`, name, phone: input.phone?.trim() || null }
    state.vendors.push(created)
    save()
    return { ...created }
  },

  async updateVendor(id: string, input: Partial<VendorInput>): Promise<Vendor> {
    await wait(120)
    const state = load()
    const account = currentAccount(state)
    if (account.role !== 'treasurer') throw new ApiError(403, 'Only the treasurer can edit vendors.')
    const vendor = state.vendors.find((v) => v.id === id)
    if (!vendor) throw new ApiError(404, 'Vendor could not be found.')
    if (input.name !== undefined) vendor.name = input.name.trim()
    if (input.phone !== undefined) vendor.phone = input.phone?.trim() || null
    for (const d of state.deliveries) {
      if (d.vendorId === id) d.vendorName = vendor.name
    }
    save()
    return { ...vendor }
  },

  async deleteVendor(id: string): Promise<void> {
    await wait(120)
    const state = load()
    const account = currentAccount(state)
    if (account.role !== 'treasurer') throw new ApiError(403, 'Only the treasurer can remove vendors.')
    if (state.deliveries.some((d) => d.vendorId === id)) {
      throw new ApiError(409, 'Cannot remove a vendor that has recorded deliveries.')
    }
    state.vendors = state.vendors.filter((v) => v.id !== id)
    save()
  },

  async createDelivery(input: CreateDeliveryInput): Promise<DeliveryDetail> {
    await wait(260)
    const state = load()
    const account = currentAccount(state)
    const record = createDelivery(state, account, input)
    save()
    return toDetail(state, record, urlFor)
  },

  async updateDelivery(id: string, input: UpdateDeliveryInput): Promise<DeliveryDetail> {
    await wait(160)
    const state = load()
    const account = currentAccount(state)
    if (account.role !== 'treasurer') throw new ApiError(403, 'Only the treasurer can modify deliveries.')
    const record = getDeliveryRecord(state, account, id)
    if (record.vendorReply) throw new ApiError(409, 'Vendor-answered receipt cannot be edited.')
    if (input.billedL !== undefined) {
      record.billedL = Math.round(input.billedL)
      if (record.afterAt) {
        record.shortL = record.billedL - record.receivedL
        record.shortPct = shortfallPct(record.billedL, record.shortL)
        if (input.status === undefined && record.status !== 'needs_review') {
          record.status = record.shortPct > RULE_SHORTFALL_PCT ? 'short' : 'ok'
        }
      }
    }
    if (input.status !== undefined) {
      if (!record.afterAt) throw new ApiError(409, 'Wait for the after reading before changing status.')
      record.status = input.status
    }
    save()
    return toDetail(state, record, urlFor)
  },

  async getUploadUrl(id: string, phase: ReadingPhase): Promise<UploadTicket> {
    await wait(140)
    const state = load()
    const account = currentAccount(state)
    const { key } = createUploadKey(state, account, id, phase)
    return { url: `${UPLOAD_SCHEME}${key}`, key }
  },

  async uploadPhoto(url: string, blob: Blob): Promise<void> {
    await wait(150)
    if (!url.startsWith(UPLOAD_SCHEME)) throw new ApiError(400, 'Unknown upload target.')
    await putPhoto(url.slice(UPLOAD_SCHEME.length), blob)
  },

  async postReading(id: string, input: ReadingInput): Promise<DeliveryDetail> {
    await wait(240)
    const state = load()
    const account = currentAccount(state)
    const record = recordReading(state, account, id, input)
    save()
    return toDetail(state, record, urlFor)
  },

  async listDeliveries(month?: string): Promise<Delivery[]> {
    await wait(220)
    const state = load()
    const account = currentAccount(state)
    return listDeliveries(state, account, month).map((record) => toDelivery(record, urlFor))
  },

  async getDelivery(id: string): Promise<DeliveryDetail> {
    await wait(180)
    const state = load()
    const account = currentAccount(state)
    const record = getDeliveryRecord(state, account, id)
    return toDetail(state, record, urlFor)
  },

  async createReceipt(id: string): Promise<{ url: string }> {
    await wait(240)
    const state = load()
    const account = currentAccount(state)
    const receipt = getReceipt(state, account, id)
    save()
    return { url: `/r/${receipt.token}` }
  },

  async getSharedReceipt(token: string): Promise<SharedReceipt> {
    await wait(220)
    const state = load()
    return sharedReceipt(state, getSharedReceipt(state, token))
  },

  async respondSharedReceipt(
    token: string,
    input: { action: 'accept' | 'dispute'; note: string },
  ): Promise<SharedReceipt> {
    await wait(380)
    const state = load()
    const bundle = respondToReceipt(state, token, input)
    save()
    return sharedReceipt(state, bundle)
  },
}
