import { getAdminClient } from '@/lib/server/backend'
import { json } from '@/lib/server/http'

export const dynamic = 'force-dynamic'

export async function GET() {
  const startedAt = Date.now()
  try {
    const admin = getAdminClient()
    const { error } = await admin
      .from('society')
      .select('id', { head: true, count: 'exact' })
      .limit(1)

    if (error) {
      return json({ ok: false, error: 'database_unreachable' }, 503)
    }

    return json({
      ok: true,
      db: 'ok',
      latencyMs: Date.now() - startedAt,
      time: new Date().toISOString(),
    })
  } catch {
    return json({ ok: false, error: 'database_unreachable' }, 503)
  }
}
