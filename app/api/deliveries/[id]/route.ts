import { MAX_BILLED_L, MIN_BILLED_L, RULE_SHORTFALL_PCT, shortfallPct } from '@/lib/calc'
import { ApiError } from '@/lib/errors'
import { getAdminClient, requireMemberContext } from '@/lib/server/backend'
import {
  requireNumber,
  requireUuid,
  toDeliveryDetailDto,
  type DeliveryRow,
} from '@/lib/server/domain'
import { fail, json, readBody } from '@/lib/server/http'
import { createSignedReadUrl } from '@/lib/server/storage'
import type { UpdateDeliveryInput } from '@/lib/types'

export const dynamic = 'force-dynamic'

const DELIVERY_COLS =
  'id, society_id, tank_id, vendor_id, billed_l, pump_off, before_cm, after_cm, before_photo, after_photo, before_at, after_at, captured_before_at, captured_after_at, ai_before_cm, ai_after_cm, received_l, short_l, short_pct, status, vendor_reply, billed_at'

const ALLOWED_TREASURER_STATUSES = new Set(['ok', 'short', 'needs_review'])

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

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { member } = await requireMemberContext(req)
    if (member.role !== 'treasurer') {
      throw new ApiError(403, 'Only the society treasurer can modify billed litres or status.')
    }

    const { id: rawId } = await params
    const id = requireUuid(rawId, 'Delivery')
    const body = await readBody<UpdateDeliveryInput>(req)
    if (!body || typeof body !== 'object') {
      throw new ApiError(422, 'Update details are required.')
    }
    if (body.billedL === undefined && body.status === undefined) {
      throw new ApiError(422, 'Provide billedL or status to update.')
    }

    const admin = getAdminClient()
    const { data: existingData, error: fetchErr } = await admin
      .from('delivery')
      .select(DELIVERY_COLS)
      .eq('id', id)
      .eq('society_id', member.societyId)
      .maybeSingle()

    if (fetchErr) throw new ApiError(500, 'Could not load delivery.')
    if (!existingData) throw new ApiError(404, 'That delivery could not be found.')

    const row = existingData as unknown as DeliveryRow
    if (row.vendor_reply) {
      throw new ApiError(409, 'This receipt has already been answered by the vendor and is locked.')
    }

    const patch: Record<string, unknown> = {}

    if (body.billedL !== undefined) {
      const nextBilledL = Math.round(
        requireNumber(body.billedL, 'Billed litres', MIN_BILLED_L, MAX_BILLED_L),
      )
      patch.billed_l = nextBilledL

      if (row.after_at) {
        const receivedL = Number(row.received_l)
        const nextShortL = nextBilledL - receivedL
        const nextShortPct = shortfallPct(nextBilledL, nextShortL)
        patch.short_l = nextShortL
        patch.short_pct = nextShortPct
        // Recompute default status from updated bill unless treasurer explicitly overrides status too
        if (body.status === undefined) {
          if (row.status === 'needs_review') {
            patch.status = 'needs_review'
          } else if (receivedL > nextBilledL * 1.05 || !row.pump_off) {
            patch.status = 'needs_review'
          } else {
            patch.status = nextShortPct > RULE_SHORTFALL_PCT ? 'short' : 'ok'
          }
        }
      }
    }

    if (body.status !== undefined) {
      if (!row.after_at) {
        throw new ApiError(409, 'Wait for the guard’s after reading before changing delivery status.')
      }
      if (!ALLOWED_TREASURER_STATUSES.has(body.status)) {
        throw new ApiError(422, 'Status can be set to ok, short, or needs_review.')
      }
      patch.status = body.status
    }

    const { data: updated, error: updErr } = await admin
      .from('delivery')
      .update(patch)
      .eq('id', id)
      .eq('society_id', member.societyId)
      .is('vendor_reply', null)
      .select(DELIVERY_COLS)
      .maybeSingle()

    if (updErr) throw new ApiError(500, 'Could not update delivery.')
    if (!updated) {
      throw new ApiError(409, 'This receipt has already been answered by the vendor and is locked.')
    }

    const nextRow = updated as unknown as DeliveryRow
    const vendorName = member.vendors.find((v) => v.id === nextRow.vendor_id)?.name ?? 'Vendor'
    const { data: tankRow } = await admin
      .from('tank')
      .select('length_m, width_m')
      .eq('id', nextRow.tank_id)
      .eq('society_id', member.societyId)
      .single()

    const [beforePhotoUrl, afterPhotoUrl] = await Promise.all([
      createSignedReadUrl(nextRow.before_photo),
      createSignedReadUrl(nextRow.after_photo),
    ])

    return json(
      toDeliveryDetailDto(nextRow, {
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
