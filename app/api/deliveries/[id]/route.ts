import { getDeliveryRecord, toDetail } from '@/lib/mock/engine'
import { fail, json, serverUrlFor } from '@/lib/server/http'
import { getState, requireAccount } from '@/lib/server/store'

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const account = requireAccount(req)
    const { id } = await params
    const state = getState()
    const record = getDeliveryRecord(state, account, id)
    return json(toDetail(state, record, serverUrlFor))
  } catch (error) {
    return fail(error)
  }
}
