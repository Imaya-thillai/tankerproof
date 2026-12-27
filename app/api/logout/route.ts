import { NextResponse } from 'next/server'

import { signOutOnServer } from '@/lib/server/backend'
import { fail } from '@/lib/server/http'

export const dynamic = 'force-dynamic'

export async function POST(req: Request) {
  try {
    const clears = await signOutOnServer(req)
    const response = NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } })
    for (const c of clears) {
      response.cookies.set(c.name, c.value, c.options)
    }
    return response
  } catch (error) {
    return fail(error)
  }
}
