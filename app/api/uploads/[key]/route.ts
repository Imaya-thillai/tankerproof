import { ApiError } from '@/lib/errors'
import { requireMemberContext } from '@/lib/server/backend'
import { getS3Config, isLocalBackend } from '@/lib/server/env'
import { fail, json } from '@/lib/server/http'
import {
  MAX_UPLOAD_BYTES,
  UPLOAD_KEY_PATTERN,
  getLocalUploads,
  normalizeImageContentType,
} from '@/lib/server/storage'

export const dynamic = 'force-dynamic'

function ensureLocalFallback() {
  if (getS3Config() || !isLocalBackend()) {
    throw new ApiError(404, 'Direct local upload route is disabled when S3 is configured.')
  }
}

export async function PUT(req: Request, { params }: { params: Promise<{ key: string }> }) {
  try {
    ensureLocalFallback()
    const { member } = await requireMemberContext(req)
    const { key } = await params
    if (!UPLOAD_KEY_PATTERN.test(key) || !key.startsWith(`${member.societyId}_`)) {
      throw new ApiError(403, 'Invalid upload key for this society.')
    }

    const contentType = normalizeImageContentType(req.headers.get('content-type'))
    const bytes = new Uint8Array(await req.arrayBuffer())
    if (bytes.byteLength === 0) throw new ApiError(422, 'The uploaded photo is empty.')
    if (bytes.byteLength > MAX_UPLOAD_BYTES) throw new ApiError(413, 'Photos must be under 8 MB.')

    getLocalUploads().set(key, { contentType, bytes, storedAt: Date.now() })
    return json({ ok: true }, 201)
  } catch (error) {
    return fail(error)
  }
}

export async function GET(req: Request, { params }: { params: Promise<{ key: string }> }) {
  try {
    ensureLocalFallback()
    const { member } = await requireMemberContext(req)
    const { key } = await params
    if (!UPLOAD_KEY_PATTERN.test(key) || !key.startsWith(`${member.societyId}_`)) {
      throw new ApiError(403, 'Access denied.')
    }
    const upload = getLocalUploads().get(key)
    if (!upload) throw new ApiError(404, 'Photo not found.')
    return new Response(Buffer.from(upload.bytes), {
      status: 200,
      headers: {
        'Content-Type': upload.contentType,
        'Content-Length': String(upload.bytes.byteLength),
        'Cache-Control': 'private, max-age=300',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch (error) {
    return fail(error)
  }
}
