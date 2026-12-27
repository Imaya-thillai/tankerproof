import { NextResponse } from 'next/server'

import { ApiError } from '@/lib/errors'
import { loadMemberContext, signInOnServer } from '@/lib/server/backend'
import { EMAIL_PATTERN, normalizeEmail } from '@/lib/server/domain'
import { fail, readBody } from '@/lib/server/http'
import type { Me } from '@/lib/types'

export const dynamic = 'force-dynamic'

export async function POST(req: Request) {
  try {
    const body = await readBody<{ email?: unknown; password?: unknown }>(req)
    if (!body || typeof body !== 'object') {
      throw new ApiError(400, 'Email and password are required.')
    }
    if (typeof body.email !== 'string' || typeof body.password !== 'string') {
      throw new ApiError(422, 'Enter your email and password.')
    }
    const email = normalizeEmail(body.email)
    if (!EMAIL_PATTERN.test(email) || body.password.length < 1 || body.password.length > 128) {
      throw new ApiError(401, 'Incorrect email or password.')
    }

    const { user, cookie } = await signInOnServer(email, body.password)
    const member = await loadMemberContext(user.id)

    const payload: Me = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: member?.role ?? 'treasurer',
      society: member?.society ?? null,
      vendors: member?.vendors ?? [],
    }

    const response = NextResponse.json(payload, { headers: { 'Cache-Control': 'no-store' } })
    response.cookies.set(cookie.name, cookie.value, cookie.options)
    return response
  } catch (error) {
    return fail(error)
  }
}
