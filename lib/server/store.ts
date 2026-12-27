import { ApiError } from '../errors'
import { randomHex, type Account, type MockState } from '../mock/engine'
import { createSeedState } from '../mock/seed'

/**
 * In-memory reference adapter for the /api route handlers.
 *
 * It exists so the HTTP client in lib/api.ts has a working server to talk to
 * without any database. State lives in the server process only and resets on
 * restart, which is fine for the mock data layer but not for real deliveries.
 */

export interface StoredUpload {
  contentType: string
  bytes: ArrayBuffer
  storedAt: number
}

interface ServerBag {
  state?: MockState
  uploads?: Map<string, StoredUpload>
  sessions?: Map<string, string>
}

const globalBag = globalThis as unknown as { __tankerproofServer?: ServerBag }

interface FilledBag {
  state: MockState
  uploads: Map<string, StoredUpload>
  sessions: Map<string, string>
}

function bag(): FilledBag {
  if (!globalBag.__tankerproofServer) globalBag.__tankerproofServer = {}
  const current = globalBag.__tankerproofServer
  if (!current.state) current.state = createSeedState(new Date())
  if (!current.uploads) current.uploads = new Map()
  if (!current.sessions) current.sessions = new Map()
  return current as FilledBag
}

export const SESSION_COOKIE = 'tp_session'
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7

export function getState(): MockState {
  return bag().state
}

export function getUploads(): Map<string, StoredUpload> {
  return bag().uploads
}

function parseCookies(header: string | null): Record<string, string> {
  const jar: Record<string, string> = {}
  if (!header) return jar
  for (const part of header.split(';')) {
    const index = part.indexOf('=')
    if (index < 1) continue
    const name = part.slice(0, index).trim()
    const value = part.slice(index + 1).trim()
    jar[name] = decodeURIComponent(value)
  }
  return jar
}

export function sessionToken(req: Request): string | null {
  return parseCookies(req.headers.get('cookie'))[SESSION_COOKIE] ?? null
}

export function createSession(account: Account): string {
  const token = randomHex(24)
  bag().sessions.set(token, account.email)
  return token
}

export function destroySession(req: Request): void {
  const token = sessionToken(req)
  if (token) bag().sessions.delete(token)
}

export function accountFromRequest(req: Request): Account | null {
  const token = sessionToken(req)
  if (!token) return null
  const email = bag().sessions.get(token)
  if (!email) return null
  return getState().accounts.find((account) => account.email === email) ?? null
}

export function requireAccount(req: Request): Account {
  const account = accountFromRequest(req)
  if (!account) throw new ApiError(401, 'Sign in to continue.')
  return account
}
