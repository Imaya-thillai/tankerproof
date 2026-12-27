import { recordReading, toDetail } from '@/lib/mock/engine'
import { fail, json, readBody, serverUrlFor } from '@/lib/server/http'
import { getState, requireAccount } from '@/lib/server/store'
import type { ReadingInput } from '@/lib/types'

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const account = requireAccount(req)
    const { id } = await params
    const body = await readBody<ReadingInput>(req)
    const state = getState()
    const record = recordReading(state, account, id, body)
    return json(toDetail(state, record, serverUrlFor))
  } catch (error) {
    return fail(error)
  }
}
