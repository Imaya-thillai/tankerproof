/**
 * Centralised, lazy runtime environment readers.
 * Values are read inside functions so `next build` succeeds without cloud env vars.
 */

const DEFAULT_AWS_REGION = 'ap-south-1'

export function getBackendUrl(): string {
  const url = process.env.AMPLIFY_BACKEND_URL?.trim()
  if (!url) {
    throw new Error('AMPLIFY_BACKEND_URL is not configured.')
  }
  return url.replace(/\/+$/, '')
}

export function getBackendPublishableKey(): string {
  const key = process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY?.trim()
  if (!key) {
    throw new Error('AMPLIFY_BACKEND_PUBLISHABLE_KEY is not configured.')
  }
  return key
}

export function isLocalBackend(): boolean {
  const raw = process.env.AMPLIFY_BACKEND_URL?.trim()
  if (!raw) return false
  try {
    const host = new URL(raw).hostname
    return host === 'localhost' || host === '127.0.0.1' || host === '::1'
  } catch {
    return false
  }
}

export function getS3Config(): { bucket: string; region: string } | null {
  const bucket = process.env.BUCKET_NAME?.trim()
  if (!bucket) return null
  const region =
    process.env.BUCKET_REGION?.trim() ||
    process.env.AWS_REGION?.trim() ||
    DEFAULT_AWS_REGION
  return { bucket, region }
}

export function getBedrockConfig(): { region: string; modelId: string | null } {
  const region =
    process.env.BEDROCK_REGION?.trim() ||
    process.env.AWS_REGION?.trim() ||
    DEFAULT_AWS_REGION
  const modelId =
    process.env.BEDROCK_MODEL_ID?.trim() ||
    process.env.AI_MODEL_ID?.trim() ||
    null
  return { region, modelId }
}

export function getAllowedOrigin(): string | null {
  return process.env.APP_ORIGIN?.trim() || process.env.ALLOWED_ORIGIN?.trim() || null
}
