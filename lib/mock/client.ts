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
  UploadTicket,
  Vendor,
} from '../types'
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

  async createDelivery(input: CreateDeliveryInput): Promise<DeliveryDetail> {
    await wait(260)
    const state = load()
    const account = currentAccount(state)
    const record = createDelivery(state, account, input)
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
