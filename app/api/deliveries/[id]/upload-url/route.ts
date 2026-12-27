import { createUploadKey } from '@/lib/mock/engine'
import { fail, json, readBody, serverUrlFor } from '@/lib/server/http'
import { getState, requireAccount } from '@/lib/server/store'

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const account = requireAccount(req)
    const { id } = await params
    const body = await readBody<{ phase?: string }>(req)
    const { key } = createUploadKey(getState(), account, id, body?.phase)
    return json({ url: serverUrlFor(key), key })
  } catch (error) {
    return fail(error)
  }
}
