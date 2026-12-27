'use client'

import { usePathname, useRouter } from 'next/navigation'
import { createContext, useCallback, useContext, useEffect, useMemo, type ReactNode } from 'react'
import useSWR from 'swr'

import { api } from '@/lib/api'
import type { Me, Role } from '@/lib/types'

interface SessionValue {
  /** undefined while the first /api/me call is in flight, null when signed out. */
  me: Me | null | undefined
  error: unknown
  isLoading: boolean
  refresh: () => Promise<Me | null | undefined>
  setMe: (me: Me | null) => Promise<Me | null | undefined>
  signOut: () => Promise<void>
}

const SessionContext = createContext<SessionValue | null>(null)

export function SessionProvider({ children }: { children: ReactNode }) {
  const { data, error, isLoading, mutate } = useSWR<Me | null>('session:me', () => api.getMe(), {
    revalidateOnFocus: true,
    shouldRetryOnError: false,
  })

  const refresh = useCallback(() => mutate(), [mutate])

  const setMe = useCallback(
    async (me: Me | null) => {
      await mutate(me, { revalidate: false })
      return me
    },
    [mutate],
  )

  const signOut = useCallback(async () => {
    await api.logout()
    await mutate(null, { revalidate: false })
  }, [mutate])

  const value = useMemo<SessionValue>(
    () => ({ me: data, error, isLoading, refresh, setMe, signOut }),
    [data, error, isLoading, refresh, setMe, signOut],
  )

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext)
  if (!value) throw new Error('useSession must be used inside <SessionProvider>.')
  return value
}

/** Client-side gate: bounces guests to /login and the other role to its home screen. */
export function useRequireRole(role: Role) {
  const { me, isLoading } = useSession()
  const router = useRouter()
  const pathname = usePathname()

  useEffect(() => {
    if (isLoading) return
    if (!me) {
      router.replace(`/login?next=${encodeURIComponent(pathname)}`)
      return
    }
    if (me.role !== role) {
      router.replace(me.role === 'treasurer' ? '/dashboard' : '/record')
    }
  }, [isLoading, me, role, router, pathname])

  return { me, isLoading, authorized: Boolean(me) && me?.role === role }
}

/** Client-side gate for screens both roles may open, such as a delivery receipt. */
export function useRequireSession() {
  const { me, isLoading } = useSession()
  const router = useRouter()
  const pathname = usePathname()

  useEffect(() => {
    if (!isLoading && !me) router.replace(`/login?next=${encodeURIComponent(pathname)}`)
  }, [isLoading, me, router, pathname])

  return { me, isLoading, authorized: Boolean(me) }
}
