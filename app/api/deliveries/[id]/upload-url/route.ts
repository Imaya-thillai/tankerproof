import { ApiError } from '@/lib/errors'
import { getAdminClient, requireMemberContext } from '@/lib/server/backend'
import { requireUuid } from '@/lib/server/domain'
import { fail, json, readBody } from '@/lib/server/http'
import { buildPhotoKey, createSignedUploadUrl } from '@/lib/server/storage'

export const dynamic = 'force-dynamic'

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { member } = await requireMemberContext(req)
    const { id: rawId } = await params
    const id = requireUuid(rawId, 'Delivery')
    const body = await readBody<{ phase?: unknown; contentType?: unknown }>(req)
    const phase = body?.phase
    if (phase !== 'before' && phase !== 'after') {
      throw new ApiError(422, 'Photo phase must be “before” or “after”.')
    }

    const admin = getAdminClient()
    const { data: row, error } = await admin
      .from('delivery')
      .select('id, society_id, before_at, after_at')
      .eq('id', id)
      .eq('society_id', member.societyId)
      .maybeSingle()

    if (error) throw new ApiError(500, 'Could not load delivery.')
    if (!row) throw new ApiError(404, 'That delivery could not be found.')

    if (phase === 'before' && row.before_at) {
      throw new ApiError(409, 'The before reading is already recorded for this delivery.')
    }
    if (phase === 'after') {
      if (!row.before_at) throw new ApiError(409, 'Record the before reading first.')
      if (row.after_at) throw new ApiError(409, 'The after reading is already recorded for this delivery.')
    }

    const key = buildPhotoKey(member.societyId, id, phase)
    const contentType = typeof body?.contentType === 'string' ? body.contentType : 'image/jpeg'
    const ticket = await createSignedUploadUrl(key, contentType)
    return json({ url: ticket.url, key: ticket.key })
  } catch (error) {
    return fail(error)
  }
}
