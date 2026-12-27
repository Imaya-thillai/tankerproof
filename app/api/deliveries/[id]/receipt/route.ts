import { ApiError } from '@/lib/errors'
import { getAdminClient, requireMemberContext } from '@/lib/server/backend'
import { requireUuid } from '@/lib/server/domain'
import { fail, json } from '@/lib/server/http'
import { generateVendorToken } from '@/lib/server/tokens'

export const dynamic = 'force-dynamic'

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { member } = await requireMemberContext(req)
    const { id: rawId } = await params
    const id = requireUuid(rawId, 'Delivery')

    const admin = getAdminClient()
    const { data: row, error } = await admin
      .from('delivery')
      .select('id, society_id, after_at, vendor_reply, token_used_at')
      .eq('id', id)
      .eq('society_id', member.societyId)
      .maybeSingle()

    if (error) throw new ApiError(500, 'Could not load delivery.')
    if (!row) throw new ApiError(404, 'That delivery could not be found.')
    if (!row.after_at) {
      throw new ApiError(409, 'This delivery has no readings yet, so there is no receipt to send.')
    }
    if (row.vendor_reply || row.token_used_at) {
      throw new ApiError(409, 'This receipt has already been answered by the vendor.')
    }

    const { token, tokenHash, expiresAt } = generateVendorToken()
    const { error: updErr } = await admin
      .from('delivery')
      .update({
        token_hash: tokenHash,
        token_expires_at: expiresAt,
      })
      .eq('id', id)
      .eq('society_id', member.societyId)
      .is('vendor_reply', null)

    if (updErr) {
      throw new ApiError(500, 'Could not generate vendor receipt link.')
    }

    return json({ url: `/r/${token}` })
  } catch (error) {
    return fail(error)
  }
}
