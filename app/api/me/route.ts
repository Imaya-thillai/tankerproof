import { getSessionUser, loadMemberContext } from '@/lib/server/backend'
import { fail, json } from '@/lib/server/http'
import type { Me } from '@/lib/types'

export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  try {
    const user = await getSessionUser(req)
    if (!user) return json(null)

    const member = await loadMemberContext(user.id)
    const body: Me = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: member?.role ?? 'treasurer',
      society: member?.society ?? null,
      vendors: member?.vendors ?? [],
    }
    return json(body)
  } catch (error) {
    return fail(error)
  }
}
