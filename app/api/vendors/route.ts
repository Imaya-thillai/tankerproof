import { listVendors } from '@/lib/mock/engine'
import { fail, json } from '@/lib/server/http'
import { getState, requireAccount } from '@/lib/server/store'

export async function GET(req: Request) {
  try {
    requireAccount(req)
    return json(listVendors(getState()))
  } catch (error) {
    return fail(error)
  }
}
