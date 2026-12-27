import { ApiError } from '@/lib/errors'
import { getAdminClient, requireMemberContext } from '@/lib/server/backend'
import { requireText, requireUuid } from '@/lib/server/domain'
import { fail, json, readBody } from '@/lib/server/http'
import type { Vendor, VendorInput } from '@/lib/types'

export const dynamic = 'force-dynamic'

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { member } = await requireMemberContext(req)
    if (member.role !== 'treasurer') {
      throw new ApiError(403, 'Only the society treasurer can edit vendors.')
    }

    const { id: rawId } = await params
    const id = requireUuid(rawId, 'Vendor')
    const existing = member.vendors.find((v) => v.id === id)
    if (!existing) throw new ApiError(404, 'Vendor could not be found.')

    const body = await readBody<Partial<VendorInput>>(req)
    if (!body || typeof body !== 'object') {
      throw new ApiError(422, 'Vendor updates are required.')
    }

    const name = body.name !== undefined ? requireText(body.name, 'Vendor name', 2, 60) : existing.name
    let phone: string | null = existing.phone
    if (body.phone !== undefined) {
      const rawPhone = typeof body.phone === 'string' ? body.phone.trim() : ''
      phone = rawPhone.length > 0 ? requireText(rawPhone, 'Vendor phone', 6, 24) : null
    }

    const dup = member.vendors.some(
      (v) => v.id !== id && v.name.toLowerCase() === name.toLowerCase(),
    )
    if (dup) {
      throw new ApiError(409, `“${name}” is already used by another vendor.`)
    }

    const admin = getAdminClient()
    const { data, error } = await admin
      .from('vendor')
      .update({ name, phone })
      .eq('id', id)
      .eq('society_id', member.societyId)
      .select('id, name, phone')
      .single()

    if (error || !data) {
      if (error?.code === '23505') {
        throw new ApiError(409, `“${name}” is already used by another vendor.`)
      }
      throw new ApiError(500, 'Could not update vendor.')
    }

    const updated: Vendor = {
      id: String(data.id),
      name: String(data.name),
      phone: data.phone ? String(data.phone) : null,
    }
    return json(updated)
  } catch (error) {
    return fail(error)
  }
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { member } = await requireMemberContext(req)
    if (member.role !== 'treasurer') {
      throw new ApiError(403, 'Only the society treasurer can remove vendors.')
    }

    const { id: rawId } = await params
    const id = requireUuid(rawId, 'Vendor')
    const existing = member.vendors.find((v) => v.id === id)
    if (!existing) throw new ApiError(404, 'Vendor could not be found.')

    const admin = getAdminClient()
    const { data: linked } = await admin
      .from('delivery')
      .select('id')
      .eq('vendor_id', id)
      .eq('society_id', member.societyId)
      .limit(1)

    if (linked && linked.length > 0) {
      throw new ApiError(
        409,
        `Cannot remove “${existing.name}” because it has recorded deliveries. Rename or edit it instead.`,
      )
    }

    const { error } = await admin
      .from('vendor')
      .delete()
      .eq('id', id)
      .eq('society_id', member.societyId)

    if (error) throw new ApiError(500, 'Could not remove vendor.')
    return json({ ok: true })
  } catch (error) {
    return fail(error)
  }
}
