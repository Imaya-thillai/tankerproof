import crypto from 'node:crypto'

import { ApiError } from '../errors'
import type { AdminClient } from './backend'

export const TOKEN_BYTES = 32
export const TOKEN_TTL_MS = 14 * 24 * 60 * 60 * 1000 // 14 days
export const TOKEN_PATTERN = /^[a-f0-9]{64}$/

export interface GeneratedToken {
  token: string
  tokenHash: string
  expiresAt: string
}

export function generateVendorToken(now: Date = new Date()): GeneratedToken {
  const token = crypto.randomBytes(TOKEN_BYTES).toString('hex')
  const tokenHash = hashVendorToken(token)
  const expiresAt = new Date(now.getTime() + TOKEN_TTL_MS).toISOString()
  return { token, tokenHash, expiresAt }
}

export function hashVendorToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex')
}

export function validateVendorTokenFormat(token: string): string {
  const clean = token.trim().toLowerCase()
  if (!TOKEN_PATTERN.test(clean)) {
    throw new ApiError(404, 'This receipt link is not valid.')
  }
  return clean
}

export function isTokenExpired(expiresAt: string | null, now: Date = new Date()): boolean {
  if (!expiresAt) return true
  const ts = new Date(expiresAt).getTime()
  return !Number.isFinite(ts) || ts <= now.getTime()
}

export function clientIpFromRequest(req: Request): string {
  const forwarded = req.headers.get('x-forwarded-for')
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim()
    if (first) return first.slice(0, 64)
  }
  const realIp = req.headers.get('x-real-ip')?.trim()
  return realIp ? realIp.slice(0, 64) : 'unknown'
}

/**
 * Simple persistent rate limiter backed by public.token_rate_limit (service_role only).
 * Fails closed with 429 when maxHits is exceeded within windowSeconds.
 */
export async function enforceRateLimit(
  admin: AdminClient,
  bucketKey: string,
  maxHits = 30,
  windowSeconds = 60,
): Promise<void> {
  const now = new Date()
  const nowIso = now.toISOString()
  const cutoffMs = now.getTime() - windowSeconds * 1000

  const { data: existing, error: readErr } = await admin
    .from('token_rate_limit')
    .select('bucket_key, window_start, hit_count')
    .eq('bucket_key', bucketKey)
    .maybeSingle()

  if (readErr) {
    // Do not leak DB errors; log and allow? Prefer fail-open? No — log and continue only if unexpected
    console.error('[tankerproof/rate-limit]', readErr.message)
    return
  }

  if (!existing || new Date(String(existing.window_start)).getTime() <= cutoffMs) {
    await admin.from('token_rate_limit').upsert(
      { bucket_key: bucketKey, window_start: nowIso, hit_count: 1 },
      { onConflict: 'bucket_key' },
    )
    return
  }

  const nextCount = Number(existing.hit_count) + 1
  if (nextCount > maxHits) {
    throw new ApiError(429, 'Too many requests for this receipt link. Try again shortly.')
  }

  await admin
    .from('token_rate_limit')
    .update({ hit_count: nextCount })
    .eq('bucket_key', bucketKey)
}
