import { api } from './api'
import { idbDelete, idbGetAll, idbPut } from './idb'
import type { DeliveryDetail } from './types'

const QUEUE_STORE = 'queue' as const

export interface QueuedPhoto {
  blob: Blob
  levelCm: number
  capturedAt: string
}

/** A guard's finished delivery that could not reach the API yet. Blobs live in IndexedDB. */
export interface QueuedDelivery {
  id: string
  createdAt: string
  vendorId: string
  vendorName: string
  billedL: number
  pumpOff: boolean
  before: QueuedPhoto
  after: QueuedPhoto
  /** Set once the delivery row exists, so a retry resumes instead of duplicating. */
  deliveryId?: string
}

export function newQueueId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  return `q_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
}

export async function enqueueDelivery(item: QueuedDelivery): Promise<void> {
  await idbPut(QUEUE_STORE, item.id, item)
}

export async function listQueue(): Promise<QueuedDelivery[]> {
  const items = await idbGetAll<QueuedDelivery>(QUEUE_STORE)
  return items.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}

export async function removeQueuedDelivery(id: string): Promise<void> {
  await idbDelete(QUEUE_STORE, id)
}

/** Replays one queued delivery step by step; safe to call again after a partial failure. */
export async function submitQueuedDelivery(input: QueuedDelivery): Promise<DeliveryDetail> {
  const item: QueuedDelivery = { ...input }
  let deliveryId = item.deliveryId

  if (!deliveryId) {
    const created = await api.createDelivery({ vendorId: item.vendorId, billedL: item.billedL })
    deliveryId = created.id
    item.deliveryId = deliveryId
    await idbPut(QUEUE_STORE, item.id, item)
  }

  let current = await api.getDelivery(deliveryId)
  if (!current.beforeAt) {
    const ticket = await api.getUploadUrl(deliveryId, 'before')
    await api.uploadPhoto(ticket.url, item.before.blob)
    current = await api.postReading(deliveryId, {
      phase: 'before',
      levelCm: item.before.levelCm,
      photoKey: ticket.key,
      capturedAt: item.before.capturedAt,
      pumpOff: item.pumpOff,
    })
  }
  if (!current.afterAt) {
    const ticket = await api.getUploadUrl(deliveryId, 'after')
    await api.uploadPhoto(ticket.url, item.after.blob)
    current = await api.postReading(deliveryId, {
      phase: 'after',
      levelCm: item.after.levelCm,
      photoKey: ticket.key,
      capturedAt: item.after.capturedAt,
    })
  }

  await removeQueuedDelivery(item.id)
  return current
}

export interface FlushResult {
  synced: DeliveryDetail[]
  failed: number
}

export async function flushQueue(): Promise<FlushResult> {
  const items = await listQueue()
  const synced: DeliveryDetail[] = []
  let failed = 0

  for (const item of items) {
    try {
      synced.push(await submitQueuedDelivery(item))
    } catch {
      failed += 1
    }
  }
  return { synced, failed }
}
