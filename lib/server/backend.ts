import { createServerAdmin, createServerAuth } from '@aws-amplifygen3/auth-js/server'
import { createClient } from '@aws-amplifygen3/backend-client-js'
import { fromNodeProviderChain } from '@aws-sdk/credential-providers'

import { ApiError } from '../errors'
import type { Role, Society, Vendor } from '../types'
import { getBackendPublishableKey, getBackendUrl } from './env'

export type AdminClient = ReturnType<typeof createClient>

let cachedAdmin: { url: string; client: AdminClient } | null = null

/**
 * Server-only service_role client. Bypasses RLS: ALWAYS authenticate the caller
 * and check society_id / role before reading or writing tenant data.
 */
export function getAdminClient(): AdminClient {
  const url = getBackendUrl()
  if (!cachedAdmin || cachedAdmin.url !== url) {
    cachedAdmin = {
      url,
      client: createClient(url, {
        awsCredentialsProvider: fromNodeProviderChain(),
      }),
    }
  }
  return cachedAdmin.client
}

export function getAdminAuth() {
  return createServerAdmin({ baseUrl: `${getBackendUrl()}/auth` })
}

function parseCookieHeader(header: string | null): Map<string, string> {
  const map = new Map<string, string>()
  if (!header) return map
  for (const part of header.split(';')) {
    const idx = part.indexOf('=')
    if (idx < 1) continue
    const name = part.slice(0, idx).trim()
    const raw = part.slice(idx + 1).trim()
    try {
      map.set(name, decodeURIComponent(raw))
    } catch {
      map.set(name, raw)
    }
  }
  return map
}

export interface SessionCookie {
  name: string
  value: string
  options: {
    httpOnly: boolean
    secure: boolean
    sameSite: 'lax'
    path: '/'
    maxAge?: number
  }
}

export interface SessionUser {
  id: string
  email: string
  name: string
}

/**
 * Signs in via Amplify Gen 3 Better Auth and extracts the active session_token cookie.
 * Handles stale empty cookies and percent-decoding per the Amplify Gen 3 server sign-in guide.
 */
export async function signInOnServer(
  email: string,
  password: string,
): Promise<{ user: SessionUser; cookie: SessionCookie }> {
  const backendUrl = getBackendUrl()
  const publishableKey = getBackendPublishableKey()

  let response: Response
  try {
    response = await fetch(`${backendUrl}/auth/sign-in/email`, {
      method: 'POST',
      headers: {
        apikey: publishableKey,
        'content-type': 'application/json',
        origin: new URL(backendUrl).origin,
      },
      body: JSON.stringify({ email, password }),
      cache: 'no-store',
    })
  } catch {
    throw new ApiError(503, 'Authentication service is temporarily unavailable.')
  }

  const payload = (await response.json().catch(() => null)) as {
    code?: string
    message?: string
    user?: { id?: string; email?: string; name?: string }
  } | null

  if (!response.ok) {
    if (response.status === 401 || payload?.code === 'INVALID_EMAIL_OR_PASSWORD') {
      throw new ApiError(401, 'Incorrect email or password.')
    }
    if (response.status === 429) {
      throw new ApiError(429, 'Too many sign-in attempts. Please wait a minute and try again.')
    }
    throw new ApiError(response.status, payload?.message || 'Sign-in failed.')
  }

  let cookie: SessionCookie | null = null
  for (const line of response.headers.getSetCookie()) {
    const [pair, ...attributes] = line.split(';')
    const eq = pair.indexOf('=')
    if (eq < 1) continue
    const name = pair.slice(0, eq).trim()
    const rawValue = pair.slice(eq + 1)
    if (!name.endsWith('amplifygen3.session_token') || !rawValue) continue
    const maxAgeAttr = attributes
      .find((a) => a.trim().toLowerCase().startsWith('max-age='))
      ?.split('=')[1]
    cookie = {
      name,
      value: decodeURIComponent(rawValue),
      options: {
        httpOnly: true,
        secure: name.startsWith('__'),
        sameSite: 'lax',
        path: '/',
        maxAge: maxAgeAttr ? Number(maxAgeAttr) : undefined,
      },
    }
    break
  }

  if (!cookie || !payload?.user?.id) {
    throw new ApiError(502, 'Authentication succeeded without a valid session cookie.')
  }

  return {
    user: {
      id: payload.user.id,
      email: payload.user.email ?? email,
      name: payload.user.name ?? email.split('@')[0],
    },
    cookie,
  }
}

export async function signOutOnServer(req: Request): Promise<SessionCookie[]> {
  const cookieHeader = req.headers.get('cookie') ?? ''
  const backendUrl = getBackendUrl()
  const publishableKey = getBackendPublishableKey()

  if (cookieHeader) {
    await fetch(`${backendUrl}/auth/sign-out`, {
      method: 'POST',
      headers: {
        apikey: publishableKey,
        cookie: cookieHeader,
        origin: new URL(backendUrl).origin,
      },
      cache: 'no-store',
    }).catch(() => undefined)
  }

  const parsed = parseCookieHeader(cookieHeader)
  const clears: SessionCookie[] = []
  for (const name of parsed.keys()) {
    if (name.endsWith('amplifygen3.session_token')) {
      clears.push({
        name,
        value: '',
        options: {
          httpOnly: true,
          secure: name.startsWith('__'),
          sameSite: 'lax',
          path: '/',
          maxAge: 0,
        },
      })
    }
  }
  if (clears.length === 0) {
    clears.push(
      {
        name: 'amplifygen3.session_token',
        value: '',
        options: { httpOnly: true, secure: false, sameSite: 'lax', path: '/', maxAge: 0 },
      },
      {
        name: '__Host-amplifygen3.session_token',
        value: '',
        options: { httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 0 },
      },
    )
  }
  return clears
}

export async function getSessionUser(req: Request): Promise<SessionUser | null> {
  if (!req.headers.get('cookie')) return null

  const auth = createServerAuth({
    baseUrl: `${getBackendUrl()}/auth`,
    publishableKey: getBackendPublishableKey(),
    cookies: req,
  })

  const { data, error } = await auth.getUser()
  if (error || !data?.user) return null
  return {
    id: data.user.id,
    email: data.user.email ?? '',
    name: data.user.name ?? (data.user.email ?? '').split('@')[0],
  }
}

export async function requireSessionUser(req: Request): Promise<SessionUser> {
  const user = await getSessionUser(req)
  if (!user) throw new ApiError(401, 'Sign in to continue.')
  return user
}

export interface TankRow {
  id: string
  society_id: string
  length_m: number | string
  width_m: number | string
  depth_cm: number | null
}

export interface MemberContext {
  societyId: string
  societyName: string
  role: Role
  tank: TankRow | null
  society: Society | null
  vendors: Vendor[]
}

export async function loadMemberContext(userId: string): Promise<MemberContext | null> {
  const admin = getAdminClient()
  const { data: memberRow, error: memberError } = await admin
    .from('member')
    .select('society_id, role')
    .eq('user_id', userId)
    .limit(1)
    .maybeSingle()

  if (memberError) {
    throw new ApiError(500, 'Could not load society membership.')
  }
  if (!memberRow) return null

  const societyId = String(memberRow.society_id)
  const role = memberRow.role as Role

  const [{ data: societyRow, error: societyErr }, { data: tankRow, error: tankErr }, { data: vendorRows, error: vendorErr }] =
    await Promise.all([
      admin.from('society').select('id, name').eq('id', societyId).single(),
      admin
        .from('tank')
        .select('id, society_id, length_m, width_m, depth_cm')
        .eq('society_id', societyId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
      admin
        .from('vendor')
        .select('id, name, phone')
        .eq('society_id', societyId)
        .order('created_at', { ascending: true }),
    ])

  if (societyErr || tankErr || vendorErr || !societyRow) {
    throw new ApiError(500, 'Could not load society details.')
  }

  const tank = (tankRow as TankRow | null) ?? null
  const society: Society | null = tank
    ? {
        name: String(societyRow.name),
        tankLengthM: Number(tank.length_m),
        tankWidthM: Number(tank.width_m),
        tankDepthCm: tank.depth_cm === null ? null : Number(tank.depth_cm),
      }
    : null

  const vendors: Vendor[] = (vendorRows ?? []).map((row) => ({
    id: String(row.id),
    name: String(row.name),
    phone: row.phone ? String(row.phone) : null,
  }))

  return {
    societyId,
    societyName: String(societyRow.name),
    role,
    tank,
    society,
    vendors,
  }
}

export async function requireMemberContext(req: Request): Promise<{
  user: SessionUser
  member: MemberContext
}> {
  const user = await requireSessionUser(req)
  const member = await loadMemberContext(user.id)
  if (!member || !member.tank) {
    throw new ApiError(409, 'Finish society setup before recording deliveries.')
  }
  return { user, member }
}
