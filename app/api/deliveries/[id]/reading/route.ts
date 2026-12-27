import { MAX_LEVEL_CM, MIN_LEVEL_CM, round1 } from '@/lib/calc'
import { ApiError } from '@/lib/errors'
import { getAdminClient, requireMemberContext } from '@/lib/server/backend'
import { readDipPoleWithBedrock } from '@/lib/server/bedrock'
import {
  computeDeliveryOutcome,
  requireIsoDate,
  requireNumber,
  requireText,
  requireUuid,
  toDeliveryDetailDto,
  type DeliveryRow,
} from '@/lib/server/domain'
import { fail, json, readBody } from '@/lib/server/http'
import {
  createSignedReadUrl,
  isValidPhotoKeyFor,
  readPhotoForAi,
} from '@/lib/server/storage'
import type { ReadingInput } from '@/lib/types'

export const dynamic = 'force-dynamic'

const DELIVERY_COLS =
  'id, society_id, tank_id, vendor_id, billed_l, pump_off, before_cm, after_cm, before_photo, after_photo, before_at, after_at, captured_before_at, captured_after_at, ai_before_cm, ai_after_cm, received_l, short_l, short_pct, status, vendor_reply, billed_at'

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { member } = await requireMemberContext(req)
    const { id: rawId } = await params
    const id = requireUuid(rawId, 'Delivery')
    const input = await readBody<ReadingInput>(req)
    if (!input || typeof input !== 'object') {
      throw new ApiError(422, 'Reading details are required.')
    }

    const phase = input.phase
    if (phase !== 'before' && phase !== 'after') {
      throw new ApiError(422, 'Reading phase must be “before” or “after”.')
    }

    const levelCm = round1(requireNumber(input.levelCm, 'Level', MIN_LEVEL_CM, MAX_LEVEL_CM))
    const photoKey = requireText(input.photoKey, 'Photo', 8, 180)
    const capturedAt = requireIsoDate(input.capturedAt, 'Capture time')

    if (!isValidPhotoKeyFor(photoKey, member.societyId, id, phase)) {
      throw new ApiError(422, 'Photo key does not match this delivery and reading phase.')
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
    const { data: tankRow } = await admin
      .from('tank')
      .select('length_m, width_m')
      .eq('id', row.tank_id)
      .eq('society_id', member.societyId)
      .single()

    const tankLengthM = Number(tankRow?.length_m ?? member.tank!.length_m)
    const tankWidthM = Number(tankRow?.width_m ?? member.tank!.width_m)
    const vendorName = member.vendors.find((v) => v.id === row.vendor_id)?.name ?? 'Vendor'

    if (phase === 'before') {
      if (row.before_at) {
        throw new ApiError(409, 'The before reading is already recorded for this delivery.')
      }

      const photo = await readPhotoForAi(photoKey)
      const aiResult = photo
        ? await readDipPoleWithBedrock(photo.bytes, photo.contentType)
        : { ok: false, aiCm: null }

      const serverNow = new Date().toISOString()
      const pumpOff = typeof input.pumpOff === 'boolean' ? input.pumpOff : true

      const { data: updated, error: updErr } = await admin
        .from('delivery')
        .update({
          before_cm: levelCm,
          before_photo: photoKey,
          before_at: serverNow,
          captured_before_at: capturedAt,
          ai_before_cm: aiResult.aiCm,
          pump_off: pumpOff,
        })
        .eq('id', id)
        .eq('society_id', member.societyId)
        .is('before_at', null)
        .select(DELIVERY_COLS)
        .maybeSingle()

      if (updErr) throw new ApiError(500, 'Could not save before reading.')
      if (!updated) {
        throw new ApiError(409, 'The before reading is already recorded for this delivery.')
      }

      const nextRow = updated as unknown as DeliveryRow
      const beforePhotoUrl = await createSignedReadUrl(nextRow.before_photo)
      return json(
        toDeliveryDetailDto(nextRow, {
          vendorName,
          societyName: member.societyName,
          tankLengthM,
          tankWidthM,
          beforePhotoUrl,
          afterPhotoUrl: null,
        }),
      )
    }

    // phase === 'after'
    if (!row.before_at) throw new ApiError(409, 'Record the before reading first.')
    if (row.after_at) {
      throw new ApiError(409, 'The after reading is already recorded for this delivery.')
    }
    const beforeCm = Number(row.before_cm)
    if (levelCm <= beforeCm) {
      throw new ApiError(422, 'After level must be greater than the before level.')
    }

    const photo = await readPhotoForAi(photoKey)
    const aiResult = photo
      ? await readDipPoleWithBedrock(photo.bytes, photo.contentType)
      : { ok: false, aiCm: null }

    const aiBeforeCm = row.ai_before_cm === null ? null : Number(row.ai_before_cm)
    const outcome = computeDeliveryOutcome({
      lengthM: tankLengthM,
      widthM: tankWidthM,
      beforeCm,
      afterCm: levelCm,
      billedL: Number(row.billed_l),
      pumpOff: Boolean(row.pump_off),
      aiBeforeCm,
      aiAfterCm: aiResult.aiCm,
      requireAiCheck: true,
    })

    const serverNow = new Date().toISOString()
    const { data: updated, error: updErr } = await admin
      .from('delivery')
      .update({
        after_cm: levelCm,
        after_photo: photoKey,
        after_at: serverNow,
        captured_after_at: capturedAt,
        ai_after_cm: aiResult.aiCm,
        received_l: outcome.receivedL,
        short_l: outcome.shortL,
        short_pct: outcome.shortPct,
        status: outcome.status,
      })
      .eq('id', id)
      .eq('society_id', member.societyId)
      .is('after_at', null)
      .select(DELIVERY_COLS)
      .maybeSingle()

    if (updErr) throw new ApiError(500, 'Could not save after reading.')
    if (!updated) {
      throw new ApiError(409, 'The after reading is already recorded for this delivery.')
    }

    const nextRow = updated as unknown as DeliveryRow
    const [beforePhotoUrl, afterPhotoUrl] = await Promise.all([
      createSignedReadUrl(nextRow.before_photo),
      createSignedReadUrl(nextRow.after_photo),
    ])
    return json(
      toDeliveryDetailDto(nextRow, {
        vendorName,
        societyName: member.societyName,
        tankLengthM,
        tankWidthM,
        beforePhotoUrl,
        afterPhotoUrl,
      }),
    )
  } catch (error) {
    return fail(error)
  }
}
