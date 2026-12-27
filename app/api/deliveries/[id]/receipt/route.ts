import { getReceipt } from '@/lib/mock/engine'
import { fail, json } from '@/lib/server/http'
import { getState, requireAccount } from '@/lib/server/store'

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const account = requireAccount(req)
    const { id } = await params
    const receipt = getReceipt(getState(), account, id)
    return json({ url: `/r/${receipt.token}` })
  } catch (error) {
    return fail(error)
  }
}
