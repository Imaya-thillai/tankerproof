import { ApiError } from '../errors'

export function json(data: unknown, status = 200): Response {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } })
}

export function fail(error: unknown): Response {
  if (error instanceof ApiError) return json({ error: error.message }, error.status)
  console.error('[tankerproof/api]', error)
  return json({ error: 'Something went wrong on the server.' }, 500)
}

export async function readBody<T>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T
  } catch {
    throw new ApiError(400, 'Request body must be valid JSON.')
  }
}

export function serverUrlFor(photoKey: string): string {
  return `/api/uploads/${encodeURIComponent(photoKey)}`
}
