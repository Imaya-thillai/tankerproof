'use client'

import { usePathname } from 'next/navigation'
import type { ReactNode } from 'react'

import { SiteHeader } from '@/components/site-header'

export function Chrome({ children }: { children: ReactNode }) {
  const pathname = usePathname()

  // The vendor receipt is a standalone share link, so it renders without the society navigation.
  if (pathname?.startsWith('/r/')) return <>{children}</>

  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />
      <div className="flex-1">{children}</div>
      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-[1400px] flex-col gap-1.5 px-4 py-5 font-mono text-[10px] tracking-[0.12em] text-muted-foreground uppercase sm:flex-row sm:items-center sm:justify-between md:px-8">
          <span>TankerProof · field instrument for water deliveries</span>
          <span>Rule · short by more than 5% = receipt to vendor</span>
        </div>
      </footer>
    </div>
  )
}
