import { ApiError } from '@/lib/errors'
import { fail, json } from '@/lib/server/http'
import { getUploads, requireAccount } from '@/lib/server/store'

const KEY_PATTERN = /^[a-zA-Z0-9:_-]{8,160}$/
const MAX_UPLOAD_BYTES = 8 * 1024 * 1024

export async function PUT(req: Request, { params }: { params: Promise<{ key: string }> }) {
  try {
    requireAccount(req)
    const { key } = await params
    if (!KEY_PATTERN.test(key)) throw new ApiError(400, 'Invalid upload key.')

    const contentType = (req.headers.get('content-type') ?? '').split(';')[0].trim()
    if (!contentType.startsWith('image/')) throw new ApiError(415, 'Only image uploads are accepted.')

    const bytes = await req.arrayBuffer()
    if (bytes.byteLength === 0) throw new ApiError(422, 'The uploaded photo is empty.')
    if (bytes.byteLength > MAX_UPLOAD_BYTES) throw new ApiError(413, 'Photos must be under 8 MB.')

    getUploads().set(key, { contentType, bytes, storedAt: Date.now() })
    return json({ ok: true }, 201)
  } catch (error) {
    return fail(error)
  }
}

export async function GET(_req: Request, { params }: { params: Promise<{ key: string }> }) {
  try {
    const { key } = await params
    const upload = getUploads().get(key)
    if (!upload) throw new ApiError(404, 'Photo not found.')
    return new Response(upload.bytes, {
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
