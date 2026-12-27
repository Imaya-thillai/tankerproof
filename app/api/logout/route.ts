import { NextResponse } from 'next/server'

import { fail } from '@/lib/server/http'
import { destroySession, SESSION_COOKIE } from '@/lib/server/store'

export async function POST(req: Request) {
  try {
    destroySession(req)
    const response = NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } })
    response.cookies.set(SESSION_COOKIE, '', { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 0 })
    return response
  } catch (error) {
    return fail(error)
  }
}
