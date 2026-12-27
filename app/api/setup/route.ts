import { MAX_TANK_M, MIN_TANK_M, round1 } from '@/lib/calc'
import { ApiError } from '@/lib/errors'
import {
  getAdminAuth,
  getAdminClient,
  loadMemberContext,
  requireSessionUser,
} from '@/lib/server/backend'
import {
  EMAIL_PATTERN,
  MAX_VENDORS,
  normalizeEmail,
  requireNumber,
  requireText,
} from '@/lib/server/domain'
import { fail, json, readBody } from '@/lib/server/http'
import type { Me, SetupInput } from '@/lib/types'

export const dynamic = 'force-dynamic'

export async function POST(req: Request) {
  try {
    const user = await requireSessionUser(req)
    const existingMember = await loadMemberContext(user.id)

    if (existingMember && existingMember.role !== 'treasurer') {
      throw new ApiError(403, 'Only the society treasurer can change setup.')
    }

    const input = await readBody<SetupInput>(req)
    if (!input || typeof input !== 'object') {
      throw new ApiError(422, 'Setup details are required.')
    }

    const societyName = requireText(input.societyName, 'Society name', 2, 80)
    const tankLengthM = round1(requireNumber(input.tankLengthM, 'Tank length', MIN_TANK_M, MAX_TANK_M))
    const tankWidthM = round1(requireNumber(input.tankWidthM, 'Tank width', MIN_TANK_M, MAX_TANK_M))
    const tankDepthCm =
      input.tankDepthCm === null || input.tankDepthCm === undefined || String(input.tankDepthCm) === ''
        ? null
        : Math.round(requireNumber(input.tankDepthCm, 'Tank depth', 30, 400))

    if (!Array.isArray(input.vendors) || input.vendors.length === 0) {
      throw new ApiError(422, 'Add at least one water vendor.')
    }
    if (input.vendors.length > MAX_VENDORS) {
      throw new ApiError(422, `Keep the vendor list to ${MAX_VENDORS} or fewer.`)
    }

    const seenNames = new Set<string>()
    const cleanedVendors = input.vendors.map((vendor) => {
      const name = requireText(vendor?.name, 'Vendor name', 2, 60)
      const key = name.toLowerCase()
      if (seenNames.has(key)) {
        throw new ApiError(422, `“${name}” is listed twice. Give each vendor a different name.`)
      }
      seenNames.add(key)
      const rawPhone = typeof vendor?.phone === 'string' ? vendor.phone.trim() : ''
      const phone = rawPhone.length > 0 ? requireText(rawPhone, 'Vendor phone', 6, 24) : null
      const id = typeof vendor?.id === 'string' && vendor.id.trim() ? vendor.id.trim() : null
      return { id, name, phone, key }
    })

    const hasGuardInput = Boolean(
      input.guard &&
        (input.guard.name?.trim() || input.guard.email?.trim() || input.guard.password?.trim()),
    )

    // Guard is required only for initial setup; when editing an existing society, leaving guard blank keeps it unchanged.
    const admin = getAdminClient()
    let hasExistingGuard = false
    if (existingMember?.societyId) {
      const { data: guardRows } = await admin
        .from('member')
        .select('user_id')
        .eq('society_id', existingMember.societyId)
        .eq('role', 'guard')
        .limit(1)
      hasExistingGuard = Boolean(guardRows && guardRows.length > 0)
    }

    let guardSpec: { name: string; email: string; password: string } | null = null
    if (hasGuardInput || !hasExistingGuard) {
      const guardName = requireText(input.guard?.name, 'Guard name', 2, 60)
      const guardEmail = normalizeEmail(requireText(input.guard?.email, 'Guard email', 5, 120))
      if (!EMAIL_PATTERN.test(guardEmail)) {
        throw new ApiError(422, 'Enter a valid email for the guard account.')
      }
      const guardPassword = requireText(input.guard?.password, 'Guard password', 8, 128)
      if (guardEmail === normalizeEmail(user.email)) {
        throw new ApiError(409, 'That email already belongs to the treasurer account. Use another email for the guard.')
      }
      guardSpec = { name: guardName, email: guardEmail, password: guardPassword }
    }

    let societyId = existingMember?.societyId ?? null

    if (!societyId) {
      const { data: createdSociety, error: socErr } = await admin
        .from('society')
        .insert({ name: societyName })
        .select('id')
        .single()
      if (socErr || !createdSociety) {
        throw new ApiError(500, 'Could not create society.')
      }
      societyId = String(createdSociety.id)

      const { error: memErr } = await admin
        .from('member')
        .insert({ society_id: societyId, user_id: user.id, role: 'treasurer' })
      if (memErr) {
        throw new ApiError(500, 'Could not assign treasurer role.')
      }
    } else {
      const { error: updSocErr } = await admin
        .from('society')
        .update({ name: societyName })
        .eq('id', societyId)
      if (updSocErr) {
        throw new ApiError(500, 'Could not update society name.')
      }
    }

    // Upsert tank dimensions
    if (existingMember?.tank) {
      const { error: tankErr } = await admin
        .from('tank')
        .update({
          length_m: tankLengthM,
          width_m: tankWidthM,
          depth_cm: tankDepthCm,
        })
        .eq('id', existingMember.tank.id)
        .eq('society_id', societyId)
      if (tankErr) throw new ApiError(500, 'Could not update tank dimensions.')
    } else {
      const { error: tankErr } = await admin.from('tank').insert({
        society_id: societyId,
        length_m: tankLengthM,
        width_m: tankWidthM,
        depth_cm: tankDepthCm,
      })
      if (tankErr) throw new ApiError(500, 'Could not create tank.')
    }

    // Sync vendors by id first (preserves delivery FKs across renames), then by case-insensitive name
    const existingVendors = existingMember?.vendors ?? []
    const existingById = new Map(existingVendors.map((v) => [v.id, v]))
    const existingByName = new Map(existingVendors.map((v) => [v.name.toLowerCase(), v]))
    const keptIds = new Set<string>()

    for (const v of cleanedVendors) {
      const prev = (v.id ? existingById.get(v.id) : undefined) ?? existingByName.get(v.key)
      if (prev) {
        keptIds.add(prev.id)
        const { error: updErr } = await admin
          .from('vendor')
          .update({ name: v.name, phone: v.phone })
          .eq('id', prev.id)
          .eq('society_id', societyId)
        if (updErr) {
          if (updErr.code === '23505') {
            throw new ApiError(409, `“${v.name}” is already used by another vendor.`)
          }
          throw new ApiError(500, 'Could not update vendor.')
        }
      } else {
        const { data: inserted, error: insErr } = await admin
          .from('vendor')
          .insert({
            society_id: societyId,
            name: v.name,
            phone: v.phone,
          })
          .select('id')
          .single()
        if (insErr || !inserted) {
          if (insErr?.code === '23505') {
            throw new ApiError(409, `“${v.name}” is already in your vendor list.`)
          }
          throw new ApiError(500, 'Could not save vendor.')
        }
        keptIds.add(String(inserted.id))
      }
    }

    // Delete vendors removed from the form if they have no delivery history
    const removedVendors = existingVendors.filter((v) => !keptIds.has(v.id))
    for (const rv of removedVendors) {
      const { data: linked } = await admin
        .from('delivery')
        .select('id')
        .eq('vendor_id', rv.id)
        .eq('society_id', societyId)
        .limit(1)
      if (linked && linked.length > 0) {
        throw new ApiError(
          409,
          `Cannot remove “${rv.name}” because it has recorded deliveries. Keep it in the list or rename it.`,
        )
      }
      await admin.from('vendor').delete().eq('id', rv.id).eq('society_id', societyId)
    }

    // Create/update guard account only when provided (or required on first setup)
    if (guardSpec) {
      const adminAuth = getAdminAuth()
      const { data: searchData } = await adminAuth.listUsers({
        search: { field: 'email', value: guardSpec.email },
        limit: 10,
      })
      const existingGuard = searchData?.users?.find(
        (u) => normalizeEmail(u.email ?? '') === guardSpec!.email,
      )

      let guardUserId: string
      if (existingGuard) {
        const { data: otherMembership } = await admin
          .from('member')
          .select('society_id, role')
          .eq('user_id', existingGuard.id)
          .maybeSingle()

        if (otherMembership && String(otherMembership.society_id) !== societyId) {
          throw new ApiError(409, 'That email already belongs to another society.')
        }
        if (otherMembership && otherMembership.role !== 'guard') {
          throw new ApiError(409, 'That email already belongs to a treasurer account.')
        }

        await adminAuth.updateUser({ userId: existingGuard.id, data: { name: guardSpec.name } })
        await adminAuth.setUserPassword({ userId: existingGuard.id, newPassword: guardSpec.password })
        guardUserId = existingGuard.id
      } else {
        const { data: created, error: createErr } = await adminAuth.createUser({
          email: guardSpec.email,
          password: guardSpec.password,
          name: guardSpec.name,
        })
        if (createErr || !created?.user?.id) {
          throw new ApiError(500, 'Could not create guard account.')
        }
        guardUserId = created.user.id
      }

      const { error: guardMemErr } = await admin.from('member').upsert(
        { society_id: societyId, user_id: guardUserId, role: 'guard' },
        { onConflict: 'society_id,user_id' },
      )
      if (guardMemErr) {
        throw new ApiError(500, 'Could not link guard account to society.')
      }
    }

    const updated = await loadMemberContext(user.id)
    const response: Me = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: updated?.role ?? 'treasurer',
      society: updated?.society ?? null,
      vendors: updated?.vendors ?? [],
    }
    return json(response)
  } catch (error) {
    return fail(error)
  }
}
