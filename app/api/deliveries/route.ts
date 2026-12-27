import { createDelivery, listDeliveries, toDelivery, toDetail } from '@/lib/mock/engine'
import { fail, json, readBody, serverUrlFor } from '@/lib/server/http'
import { getState, requireAccount } from '@/lib/server/store'
import type { CreateDeliveryInput } from '@/lib/types'

export async function GET(req: Request) {
  try {
    const account = requireAccount(req)
    const month = new URL(req.url).searchParams.get('month')
    const records = listDeliveries(getState(), account, month)
    return json(records.map((record) => toDelivery(record, serverUrlFor)))
  } catch (error) {
    return fail(error)
  }
}

export async function POST(req: Request) {
  try {
    const account = requireAccount(req)
    const body = await readBody<CreateDeliveryInput>(req)
    const state = getState()
    const record = createDelivery(state, account, body)
    return json(toDetail(state, record, serverUrlFor), 201)
  } catch (error) {
    return fail(error)
  }
}
