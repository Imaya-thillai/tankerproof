import crypto from 'node:crypto'
import {
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'

import { ApiError } from '../errors'
import type { ReadingPhase } from '../types'
import { getS3Config, isLocalBackend } from './env'

export const PRESIGNED_TTL_SECONDS = 300 // 5 minutes
export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024 // 8 MB
export const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])
export const UPLOAD_KEY_PATTERN = /^[a-zA-Z0-9:._-]{8,180}$/

export interface LocalUpload {
  contentType: string
  bytes: Uint8Array
  storedAt: number
}

const globalLocalStore = globalThis as unknown as {
  __tankerproofLocalUploads?: Map<string, LocalUpload>
}

export function getLocalUploads(): Map<string, LocalUpload> {
  if (!globalLocalStore.__tankerproofLocalUploads) {
    globalLocalStore.__tankerproofLocalUploads = new Map()
  }
  return globalLocalStore.__tankerproofLocalUploads
}

let cachedS3: { region: string; client: S3Client } | null = null

function getS3Client(region: string): S3Client {
  if (!cachedS3 || cachedS3.region !== region) {
    cachedS3 = { region, client: new S3Client({ region }) }
  }
  return cachedS3.client
}

export function buildPhotoKey(societyId: string, deliveryId: string, phase: ReadingPhase): string {
  const nonce = crypto.randomBytes(8).toString('hex')
  return `${societyId}_${deliveryId}_${phase}_${nonce}.jpg`
}

export function isValidPhotoKeyFor(
  photoKey: string,
  societyId: string,
  deliveryId: string,
  phase: ReadingPhase,
): boolean {
  if (!UPLOAD_KEY_PATTERN.test(photoKey)) return false
  return photoKey.startsWith(`${societyId}_${deliveryId}_${phase}_`)
}

export function normalizeImageContentType(raw: string | null | undefined): string {
  const clean = (raw ?? 'image/jpeg').split(';')[0].trim().toLowerCase()
  if (!ALLOWED_IMAGE_TYPES.has(clean)) {
    throw new ApiError(415, 'Only JPEG, PNG, or WebP images are accepted.')
  }
  return clean
}

export async function createSignedUploadUrl(
  key: string,
  contentType = 'image/jpeg',
): Promise<{ url: string; key: string; expiresIn: number; maxBytes: number }> {
  const validType = normalizeImageContentType(contentType)
  const s3 = getS3Config()

  if (!s3) {
    if (!isLocalBackend()) {
      throw new ApiError(500, 'Photo storage bucket (BUCKET_NAME) is not configured.')
    }
    return {
      url: `/api/uploads/${encodeURIComponent(key)}`,
      key,
      expiresIn: PRESIGNED_TTL_SECONDS,
      maxBytes: MAX_UPLOAD_BYTES,
    }
  }

  const client = getS3Client(s3.region)
  const command = new PutObjectCommand({
    Bucket: s3.bucket,
    Key: key,
    ContentType: validType,
    ServerSideEncryption: 'AES256',
  })
  const url = await getSignedUrl(client, command, {
    expiresIn: PRESIGNED_TTL_SECONDS,
    signableHeaders: new Set(['content-type']),
  })
  return { url, key, expiresIn: PRESIGNED_TTL_SECONDS, maxBytes: MAX_UPLOAD_BYTES }
}

export async function createSignedReadUrl(photoKey: string | null): Promise<string | null> {
  if (!photoKey) return null
  if (photoKey === 'seed:before') return '/sim/before.jpg'
  if (photoKey === 'seed:after') return '/sim/after.jpg'

  const s3 = getS3Config()
  if (!s3) {
    if (isLocalBackend()) {
      return `/api/uploads/${encodeURIComponent(photoKey)}`
    }
    return null
  }

  const client = getS3Client(s3.region)
  const command = new GetObjectCommand({
    Bucket: s3.bucket,
    Key: photoKey,
  })
  return getSignedUrl(client, command, { expiresIn: PRESIGNED_TTL_SECONDS })
}

export async function readPhotoForAi(
  photoKey: string,
): Promise<{ bytes: Uint8Array; contentType: string } | null> {
  if (photoKey.startsWith('seed:')) return null

  const s3 = getS3Config()
  if (!s3) {
    if (!isLocalBackend()) return null
    const local = getLocalUploads().get(photoKey)
    if (!local) throw new ApiError(422, 'Upload the photo before saving this reading.')
    return { bytes: local.bytes, contentType: local.contentType }
  }

  const client = getS3Client(s3.region)
  let head
  try {
    head = await client.send(new HeadObjectCommand({ Bucket: s3.bucket, Key: photoKey }))
  } catch {
    throw new ApiError(422, 'Uploaded photo could not be found in storage.')
  }

  const contentType = normalizeImageContentType(head.ContentType)
  const size = head.ContentLength ?? 0
  if (size <= 0) throw new ApiError(422, 'The uploaded photo is empty.')
  if (size > MAX_UPLOAD_BYTES) throw new ApiError(413, 'Photos must be under 8 MB.')

  const obj = await client.send(new GetObjectCommand({ Bucket: s3.bucket, Key: photoKey }))
  if (!obj.Body) return null
  const bytes = await obj.Body.transformToByteArray()
  return { bytes, contentType }
}
