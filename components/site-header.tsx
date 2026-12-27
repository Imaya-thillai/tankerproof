'use client'

import { LogOut } from 'lucide-react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'

import { buttonStyles } from '@/components/controls'
import { useSession } from '@/components/session'
import { ThemeToggle } from '@/components/theme-toggle'
import { cn } from '@/lib/utils'

const NAV_ITEMS = [
  { href: '/', label: 'Rehearsal' },
  { href: '/record', label: 'Guard record' },
  { href: '/dashboard', label: 'Treasurer' },
  { href: '/setup', label: 'Setup' },
]

function LogoMark() {
  return (
    <svg viewBox="0 0 20 20" className="size-5" aria-hidden="true">
      <rect x="1" y="1" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M1.8 11.6c2.8-.9 4.6.8 7.3.1 2.7-.7 4.8.5 8.1-.5v7H1.8z"
        fill="var(--primary)"
      />
      <path d="M5 4.2v3M9 4.2v2M13 4.2v3" stroke="currentColor" strokeWidth="1.3" />
    </svg>
  )
}

function isActive(pathname: string | null, href: string): boolean {
  if (!pathname) return false
  return href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`)
}

export function SiteHeader() {
  const pathname = usePathname()
  const { me, signOut } = useSession()
  const home = me?.role === 'treasurer' ? '/dashboard' : '/record'

  return (
    <header className="sticky top-0 z-30 border-b border-border bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/85">
      <div className="mx-auto flex max-w-[1400px] flex-wrap items-center gap-x-5 px-4 md:flex-nowrap md:px-8">
        <Link
          href="/"
          className="flex h-14 items-center gap-2.5 rounded-[3px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label="TankerProof — public rehearsal"
        >
          <LogoMark />
          <span className="font-mono text-[13px] font-semibold tracking-[0.2em]">TANKERPROOF</span>
        </Link>

        <nav
          aria-label="Primary"
          className="order-3 -mx-4 flex w-[calc(100%+2rem)] items-center gap-1 overflow-x-auto border-t border-border px-4 md:order-2 md:mx-0 md:ml-auto md:w-auto md:border-t-0 md:px-0"
        >
          {NAV_ITEMS.map((item) => {
            const active = isActive(pathname, item.href)
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'inline-flex h-11 items-center border-b-2 px-2.5 font-mono text-[11px] tracking-[0.12em] whitespace-nowrap uppercase outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring md:h-14',
                  active
                    ? 'border-primary text-foreground'
                    : 'border-transparent text-muted-foreground hover:text-foreground',
                )}
              >
                {item.label}
              </Link>
            )
          })}
        </nav>

        <div className="order-2 ml-auto flex items-center gap-1 md:order-3 md:ml-0">
          <ThemeToggle />
          {me ? (
            <>
              <Link
                href={home}
                className="hidden items-center gap-2 rounded-[3px] px-2 py-1 font-mono text-[11px] tracking-[0.08em] text-muted-foreground uppercase outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring sm:inline-flex"
              >
                <span className="size-1.5 rounded-full bg-primary" aria-hidden="true" />
                {me.name.split(' ')[0]} · {me.role}
              </Link>
              <button
                type="button"
                onClick={() => void signOut()}
                aria-label={`Sign out ${me.name}`}
                title="Sign out"
                className={buttonStyles({ variant: 'ghost', size: 'icon' })}
              >
                <LogOut aria-hidden="true" />
              </button>
            </>
          ) : (
            <Link href="/login" className={buttonStyles({ variant: 'outline', size: 'sm' })}>
              Sign in
            </Link>
          )}
        </div>
      </div>
    </header>
  )
}
