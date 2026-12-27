import { MAX_BILLED_L, MIN_BILLED_L } from '@/lib/calc'
import { ApiError } from '@/lib/errors'
import { monthKey } from '@/lib/format'
import { getAdminClient, requireMemberContext } from '@/lib/server/backend'
import {
  requireNumber,
  requireUuid,
  toDeliveryDetailDto,
  toDeliveryDto,
  type DeliveryRow,
} from '@/lib/server/domain'
import { fail, json, readBody } from '@/lib/server/http'
import { createSignedReadUrl } from '@/lib/server/storage'
import type { CreateDeliveryInput } from '@/lib/types'

export const dynamic = 'force-dynamic'

const DELIVERY_COLS =
  'id, society_id, tank_id, vendor_id, billed_l, pump_off, before_cm, after_cm, before_photo, after_photo, before_at, after_at, captured_before_at, captured_after_at, ai_before_cm, ai_after_cm, received_l, short_l, short_pct, status, vendor_reply, billed_at'

export async function GET(req: Request) {
  try {
    const { member } = await requireMemberContext(req)
    if (member.role !== 'treasurer') {
      throw new ApiError(403, 'Only the treasurer can open the deliveries register.')
    }

    const month = new URL(req.url).searchParams.get('month')
    if (month !== null && month !== '' && !/^\d{4}-\d{2}$/.test(month)) {
      throw new ApiError(422, 'Month must look like YYYY-MM.')
    }

    const admin = getAdminClient()
    const { data: rows, error } = await admin
      .from('delivery')
      .select(DELIVERY_COLS)
      .eq('society_id', member.societyId)
      .order('billed_at', { ascending: false })

    if (error) throw new ApiError(500, 'Could not load deliveries.')

    const vendorNames = new Map(member.vendors.map((v) => [v.id, v.name]))
    const filtered = ((rows ?? []) as unknown as DeliveryRow[]).filter(
      (row) => !month || monthKey(row.billed_at) === month,
    )

    const dtos = await Promise.all(
      filtered.map(async (row) => {
        const [beforeUrl, afterUrl] = await Promise.all([
          createSignedReadUrl(row.before_photo),
          createSignedReadUrl(row.after_photo),
        ])
        return toDeliveryDto(row, vendorNames.get(row.vendor_id) ?? 'Vendor', beforeUrl, afterUrl)
      }),
    )

    return json(dtos)
  } catch (error) {
    return fail(error)
  }
}

export async function POST(req: Request) {
  try {
    const { member } = await requireMemberContext(req)
    const body = await readBody<CreateDeliveryInput>(req)
    if (!body || typeof body !== 'object') {
      throw new ApiError(422, 'Delivery details are required.')
    }

    const vendorId = requireUuid(body.vendorId, 'Vendor')
    const vendor = member.vendors.find((item) => item.id === vendorId)
    if (!vendor) {
      throw new ApiError(404, 'Pick a vendor from the society list.')
    }
    const billedL = Math.round(requireNumber(body.billedL, 'Billed litres', MIN_BILLED_L, MAX_BILLED_L))

    const admin = getAdminClient()
    const { data: created, error } = await admin
      .from('delivery')
      .insert({
        society_id: member.societyId,
        tank_id: member.tank!.id,
        vendor_id: vendor.id,
        billed_l: billedL,
        status: 'open',
      })
      .select(DELIVERY_COLS)
      .single()

    if (error || !created) {
      throw new ApiError(500, 'Could not create delivery.')
    }

    const row = created as unknown as DeliveryRow
    return json(
      toDeliveryDetailDto(row, {
        vendorName: vendor.name,
        societyName: member.societyName,
        tankLengthM: Number(member.tank!.length_m),
        tankWidthM: Number(member.tank!.width_m),
        beforePhotoUrl: null,
        afterPhotoUrl: null,
      }),
      201,
    )
  } catch (error) {
    return fail(error)
  }
}
