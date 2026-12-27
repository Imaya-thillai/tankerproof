import { ApiError } from '@/lib/errors'
import { getAdminClient } from '@/lib/server/backend'
import {
  MAX_NOTE_LENGTH,
  toDeliveryDetailDto,
  type DeliveryRow,
} from '@/lib/server/domain'
import { fail, json, readBody } from '@/lib/server/http'
import { createSignedReadUrl } from '@/lib/server/storage'
import {
  clientIpFromRequest,
  enforceRateLimit,
  hashVendorToken,
  isTokenExpired,
  validateVendorTokenFormat,
} from '@/lib/server/tokens'
import type { SharedReceipt, VendorReply } from '@/lib/types'

export const dynamic = 'force-dynamic'

const RECEIPT_COLS =
  'id, society_id, tank_id, vendor_id, billed_l, pump_off, before_cm, after_cm, before_photo, after_photo, before_at, after_at, captured_before_at, captured_after_at, ai_before_cm, ai_after_cm, received_l, short_l, short_pct, status, vendor_reply, billed_at, token_hash, token_expires_at, token_used_at'

async function loadReceiptPayload(
  token: string,
  row: DeliveryRow,
): Promise<SharedReceipt> {
  const admin = getAdminClient()
  const [{ data: society }, { data: tank }, { data: vendor }, beforePhotoUrl, afterPhotoUrl] =
    await Promise.all([
      admin.from('society').select('name').eq('id', row.society_id).single(),
      admin.from('tank').select('length_m, width_m').eq('id', row.tank_id).single(),
      admin.from('vendor').select('name').eq('id', row.vendor_id).single(),
      createSignedReadUrl(row.before_photo),
      createSignedReadUrl(row.after_photo),
    ])

  const canRespond =
    !row.token_used_at &&
    !row.vendor_reply &&
    row.after_at !== null &&
    !isTokenExpired(row.token_expires_at ?? null)

  return {
    token,
    delivery: toDeliveryDetailDto(row, {
      vendorName: String(vendor?.name ?? 'Vendor'),
      societyName: String(society?.name ?? 'Society'),
      tankLengthM: Number(tank?.length_m ?? 0),
      tankWidthM: Number(tank?.width_m ?? 0),
      beforePhotoUrl,
      afterPhotoUrl,
    }),
    canRespond,
  }
}

export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  try {
    const admin = getAdminClient()
    const ip = clientIpFromRequest(req)
    await enforceRateLimit(admin, `receipt:get:${ip}`, 30, 60)

    const { token: rawToken } = await params
    const token = validateVendorTokenFormat(rawToken)
    const tokenHash = hashVendorToken(token)

    const { data, error } = await admin
      .from('delivery')
      .select(RECEIPT_COLS)
      .eq('token_hash', tokenHash)
      .maybeSingle()

    if (error) throw new ApiError(500, 'Could not load receipt.')
    if (!data) throw new ApiError(404, 'This receipt link is not valid.')

    const row = data as unknown as DeliveryRow
    if (isTokenExpired(row.token_expires_at ?? null)) {
      throw new ApiError(410, 'This receipt link has expired.')
    }

    return json(await loadReceiptPayload(token, row))
  } catch (error) {
    return fail(error)
  }
}

export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  try {
    const admin = getAdminClient()
    const ip = clientIpFromRequest(req)
    await enforceRateLimit(admin, `receipt:post:${ip}`, 10, 60)

    const { token: rawToken } = await params
    const token = validateVendorTokenFormat(rawToken)
    const tokenHash = hashVendorToken(token)

    await enforceRateLimit(admin, `receipt:tok:${tokenHash.slice(0, 16)}`, 10, 60)

    const body = await readBody<{ action?: unknown; note?: unknown }>(req)
    const action = body?.action
    if (action !== 'accept' && action !== 'dispute') {
      throw new ApiError(422, 'Choose accept or dispute.')
    }
    const note = typeof body?.note === 'string' ? body.note.trim() : ''
    if (note.length > MAX_NOTE_LENGTH) {
      throw new ApiError(422, `Keep the note under ${MAX_NOTE_LENGTH} characters.`)
    }
    if (action === 'dispute' && note.length < 3) {
      throw new ApiError(422, 'Add a short note explaining the dispute.')
    }

    const { data, error } = await admin
      .from('delivery')
      .select(RECEIPT_COLS)
      .eq('token_hash', tokenHash)
      .maybeSingle()

    if (error) throw new ApiError(500, 'Could not load receipt.')
    if (!data) throw new ApiError(404, 'This receipt link is not valid.')

    const row = data as unknown as DeliveryRow
    if (isTokenExpired(row.token_expires_at ?? null)) {
      throw new ApiError(410, 'This receipt link has expired.')
    }
    if (row.token_used_at || row.vendor_reply) {
      throw new ApiError(409, 'This receipt has already been answered. Vendor links work once.')
    }
    if (!row.after_at) {
      throw new ApiError(409, 'This receipt is not ready to answer yet.')
    }

    const at = new Date().toISOString()
    const reply: VendorReply = { action, note, at }
    const status = action === 'accept' ? 'accepted' : 'disputed'

    const { data: updated, error: updErr } = await admin
      .from('delivery')
      .update({
        vendor_reply: reply,
        token_used_at: at,
        status,
      })
      .eq('id', row.id)
      .is('token_used_at', null)
      .is('vendor_reply', null)
      .select(RECEIPT_COLS)
      .maybeSingle()

    if (updErr) throw new ApiError(500, 'Could not save your reply.')
    if (!updated) {
      throw new ApiError(409, 'This receipt has already been answered. Vendor links work once.')
    }

    return json(await loadReceiptPayload(token, updated as unknown as DeliveryRow))
  } catch (error) {
    return fail(error)
  }
}
