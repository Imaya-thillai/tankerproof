import { getSharedReceipt, respondToReceipt, toDetail, type SharedBundle } from '@/lib/mock/engine'
import { fail, json, readBody, serverUrlFor } from '@/lib/server/http'
import { getState } from '@/lib/server/store'
import type { SharedReceipt } from '@/lib/types'

function present(bundle: SharedBundle): SharedReceipt {
  return {
    token: bundle.receipt.token,
    delivery: toDetail(getState(), bundle.record, serverUrlFor),
    canRespond: bundle.canRespond,
  }
}

export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await params
    return json(present(getSharedReceipt(getState(), token)))
  } catch (error) {
    return fail(error)
  }
}

export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await params
    const body = await readBody<{ action?: unknown; note?: unknown }>(req)
    return json(present(respondToReceipt(getState(), token, body)))
  } catch (error) {
    return fail(error)
  }
}
