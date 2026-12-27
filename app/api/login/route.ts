import { NextResponse } from 'next/server'

import { ApiError } from '@/lib/errors'
import { authenticate, me } from '@/lib/mock/engine'
import { fail, readBody } from '@/lib/server/http'
import { createSession, getState, SESSION_COOKIE, SESSION_MAX_AGE_SECONDS } from '@/lib/server/store'

export async function POST(req: Request) {
  try {
    const body = await readBody<{ email?: string; password?: string }>(req)
    if (!body || typeof body !== 'object') throw new ApiError(400, 'Email and password are required.')
    const state = getState()
    const account = authenticate(state, body.email, body.password)
    const token = createSession(account)

    const response = NextResponse.json(me(state, account), { headers: { 'Cache-Control': 'no-store' } })
    response.cookies.set(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: new URL(req.url).protocol === 'https:',
      path: '/',
      maxAge: SESSION_MAX_AGE_SECONDS,
    })
    return response
  } catch (error) {
    return fail(error)
  }
}
