import { ApiError } from '@/lib/errors'
import { getAdminClient, requireMemberContext } from '@/lib/server/backend'
import { MAX_VENDORS, requireText } from '@/lib/server/domain'
import { fail, json, readBody } from '@/lib/server/http'
import type { Vendor, VendorInput } from '@/lib/types'

export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  try {
    const { member } = await requireMemberContext(req)
    return json(member.vendors)
  } catch (error) {
    return fail(error)
  }
}

export async function POST(req: Request) {
  try {
    const { member } = await requireMemberContext(req)
    if (member.role !== 'treasurer') {
      throw new ApiError(403, 'Only the society treasurer can add vendors.')
    }
    if (member.vendors.length >= MAX_VENDORS) {
      throw new ApiError(422, `Keep the vendor list to ${MAX_VENDORS} or fewer.`)
    }

    const body = await readBody<VendorInput>(req)
    if (!body || typeof body !== 'object') {
      throw new ApiError(422, 'Vendor details are required.')
    }

    const name = requireText(body.name, 'Vendor name', 2, 60)
    const rawPhone = typeof body.phone === 'string' ? body.phone.trim() : ''
    const phone = rawPhone.length > 0 ? requireText(rawPhone, 'Vendor phone', 6, 24) : null

    const dup = member.vendors.some((v) => v.name.toLowerCase() === name.toLowerCase())
    if (dup) {
      throw new ApiError(409, `“${name}” is already in your vendor list.`)
    }

    const admin = getAdminClient()
    const { data, error } = await admin
      .from('vendor')
      .insert({ society_id: member.societyId, name, phone })
      .select('id, name, phone')
      .single()

    if (error || !data) {
      if (error?.code === '23505') {
        throw new ApiError(409, `“${name}” is already in your vendor list.`)
      }
      throw new ApiError(500, 'Could not add vendor.')
    }

    const created: Vendor = {
      id: String(data.id),
      name: String(data.name),
      phone: data.phone ? String(data.phone) : null,
    }
    return json(created, 201)
  } catch (error) {
    return fail(error)
  }
}
