'use client'

import type { ReactNode } from 'react'
import { SWRConfig } from 'swr'

import { SessionProvider } from './session'

export function Providers({ children }: { children: ReactNode }) {
  return (
    <SWRConfig value={{ revalidateOnFocus: false, shouldRetryOnError: false, keepPreviousData: true }}>
      <SessionProvider>{children}</SessionProvider>
    </SWRConfig>
  )
}
