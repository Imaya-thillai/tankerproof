import { ApiError } from './errors'
import { mockClient } from './mock/client'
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
} from './types'

/**
 * Every screen talks to the data layer through this interface and nothing else.
 * NEXT_PUBLIC_USE_MOCK=true selects the in-browser mock (localStorage + IndexedDB);
 * otherwise the calls go to the /api route handlers.
 */
export interface ApiClient {
  getMe(): Promise<Me | null>
  login(email: string, password: string): Promise<Me>
  logout(): Promise<void>
  setup(input: SetupInput): Promise<Me>
  getVendors(): Promise<Vendor[]>
  createVendor(input: VendorInput): Promise<Vendor>
  updateVendor(id: string, input: Partial<VendorInput>): Promise<Vendor>
  deleteVendor(id: string): Promise<void>
  createDelivery(input: CreateDeliveryInput): Promise<DeliveryDetail>
  updateDelivery(id: string, input: UpdateDeliveryInput): Promise<DeliveryDetail>
  getUploadUrl(id: string, phase: ReadingPhase): Promise<UploadTicket>
  uploadPhoto(url: string, blob: Blob): Promise<void>
  postReading(id: string, input: ReadingInput): Promise<DeliveryDetail>
  listDeliveries(month?: string): Promise<Delivery[]>
  getDelivery(id: string): Promise<DeliveryDetail>
  createReceipt(id: string): Promise<{ url: string }>
  getSharedReceipt(token: string): Promise<SharedReceipt>
  respondSharedReceipt(
    token: string,
    input: { action: 'accept' | 'dispute'; note: string },
  ): Promise<SharedReceipt>
}

const USE_MOCK = process.env.NEXT_PUBLIC_USE_MOCK === 'true'

export const isMockApi = USE_MOCK

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response
  try {
    response = await fetch(path, {
      credentials: 'same-origin',
      cache: 'no-store',
      ...init,
      headers: {
        ...(init?.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(init?.headers ?? {}),
      },
    })
  } catch {
    throw new ApiError(0, 'Cannot reach TankerProof. Check your connection and try again.')
  }

  const contentType = response.headers.get('content-type') ?? ''
  const body: unknown = contentType.includes('application/json') ? await response.json().catch(() => null) : null

  if (!response.ok) {
    const message =
      body && typeof body === 'object' && 'error' in body && typeof body.error === 'string'
        ? body.error
        : `Request failed (${response.status}).`
    throw new ApiError(response.status, message)
  }
  return body as T
}

const httpClient: ApiClient = {
  getMe: () => request<Me | null>('/api/me'),
  login: (email, password) =>
    request<Me>('/api/login', { method: 'POST', body: JSON.stringify({ email, password }) }),
  logout: async () => {
    await request<{ ok: true }>('/api/logout', { method: 'POST', body: '{}' })
  },
  setup: (input) => request<Me>('/api/setup', { method: 'POST', body: JSON.stringify(input) }),
  getVendors: () => request<Vendor[]>('/api/vendors'),
  createVendor: (input) =>
    request<Vendor>('/api/vendors', { method: 'POST', body: JSON.stringify(input) }),
  updateVendor: (id, input) =>
    request<Vendor>(`/api/vendors/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),
  deleteVendor: async (id) => {
    await request<{ ok: true }>(`/api/vendors/${encodeURIComponent(id)}`, { method: 'DELETE' })
  },
  createDelivery: (input) =>
    request<DeliveryDetail>('/api/deliveries', { method: 'POST', body: JSON.stringify(input) }),
  updateDelivery: (id, input) =>
    request<DeliveryDetail>(`/api/deliveries/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),
  getUploadUrl: (id, phase) =>
    request<UploadTicket>(`/api/deliveries/${encodeURIComponent(id)}/upload-url`, {
      method: 'POST',
      body: JSON.stringify({ phase }),
    }),
  uploadPhoto: async (url, blob) => {
    let response: Response
    try {
      response = await fetch(url, { method: 'PUT', body: blob, headers: { 'Content-Type': 'image/jpeg' } })
    } catch {
      throw new ApiError(0, 'Photo upload was interrupted. Check your connection.')
    }
    if (!response.ok) throw new ApiError(response.status, 'The photo could not be uploaded.')
  },
  postReading: (id, input) =>
    request<DeliveryDetail>(`/api/deliveries/${encodeURIComponent(id)}/reading`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  listDeliveries: (month) =>
    request<Delivery[]>(`/api/deliveries${month ? `?month=${encodeURIComponent(month)}` : ''}`),
  getDelivery: (id) => request<DeliveryDetail>(`/api/deliveries/${encodeURIComponent(id)}`),
  createReceipt: (id) =>
    request<{ url: string }>(`/api/deliveries/${encodeURIComponent(id)}/receipt`, {
      method: 'POST',
      body: '{}',
    }),
  getSharedReceipt: (token) => request<SharedReceipt>(`/api/r/${encodeURIComponent(token)}`),
  respondSharedReceipt: (token, input) =>
    request<SharedReceipt>(`/api/r/${encodeURIComponent(token)}`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
}

export const api: ApiClient = USE_MOCK ? mockClient : httpClient

export { ApiError }
