import { ApiError } from '@/lib/errors'
import { getAdminClient, requireMemberContext } from '@/lib/server/backend'
import { requireUuid, toDeliveryDetailDto, type DeliveryRow } from '@/lib/server/domain'
import { fail, json } from '@/lib/server/http'
import { createSignedReadUrl } from '@/lib/server/storage'

export const dynamic = 'force-dynamic'

const DELIVERY_COLS =
  'id, society_id, tank_id, vendor_id, billed_l, pump_off, before_cm, after_cm, before_photo, after_photo, before_at, after_at, captured_before_at, captured_after_at, ai_before_cm, ai_after_cm, received_l, short_l, short_pct, status, vendor_reply, billed_at'

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { member } = await requireMemberContext(req)
    const { id: rawId } = await params
    const id = requireUuid(rawId, 'Delivery')

    const admin = getAdminClient()
    const { data, error } = await admin
      .from('delivery')
      .select(DELIVERY_COLS)
      .eq('id', id)
      .eq('society_id', member.societyId)
      .maybeSingle()

    if (error) throw new ApiError(500, 'Could not load delivery.')
    if (!data) throw new ApiError(404, 'That delivery could not be found.')

    const row = data as unknown as DeliveryRow
    const vendorName = member.vendors.find((v) => v.id === row.vendor_id)?.name ?? 'Vendor'

    const { data: tankRow } = await admin
      .from('tank')
      .select('length_m, width_m')
      .eq('id', row.tank_id)
      .eq('society_id', member.societyId)
      .single()

    const [beforePhotoUrl, afterPhotoUrl] = await Promise.all([
      createSignedReadUrl(row.before_photo),
      createSignedReadUrl(row.after_photo),
    ])

    return json(
      toDeliveryDetailDto(row, {
        vendorName,
        societyName: member.societyName,
        tankLengthM: Number(tankRow?.length_m ?? member.tank!.length_m),
        tankWidthM: Number(tankRow?.width_m ?? member.tank!.width_m),
        beforePhotoUrl,
        afterPhotoUrl,
      }),
    )
  } catch (error) {
    return fail(error)
  }
}
