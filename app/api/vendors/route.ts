import { requireMemberContext } from '@/lib/server/backend'
import { fail, json } from '@/lib/server/http'

export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  try {
    const { member } = await requireMemberContext(req)
    return json(member.vendors)
  } catch (error) {
    return fail(error)
  }
}
