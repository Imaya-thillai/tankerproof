import { me, setup } from '@/lib/mock/engine'
import { fail, json, readBody } from '@/lib/server/http'
import { getState, requireAccount } from '@/lib/server/store'
import type { SetupInput } from '@/lib/types'

export async function POST(req: Request) {
  try {
    const account = requireAccount(req)
    const body = await readBody<SetupInput>(req)
    const state = getState()
    setup(state, account, body)
    return json(me(state, account))
  } catch (error) {
    return fail(error)
  }
}
