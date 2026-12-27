import { me } from '@/lib/mock/engine'
import { fail, json } from '@/lib/server/http'
import { accountFromRequest, getState } from '@/lib/server/store'

export async function GET(req: Request) {
  try {
    const account = accountFromRequest(req)
    if (!account) return json(null)
    return json(me(getState(), account))
  } catch (error) {
    return fail(error)
  }
}
