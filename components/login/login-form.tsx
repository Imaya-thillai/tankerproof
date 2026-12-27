'use client'

import { Eye, EyeOff, LogIn } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, type FormEvent } from 'react'

import { Button, Field, MonoLabel, Notice, Shell, Spinner, inputStyles } from '@/components/controls'
import { useSession } from '@/components/session'
import { ApiError, api } from '@/lib/api'
import { errorMessage } from '@/lib/errors'
import { DEMO_GUARD_EMAIL, DEMO_PASSWORD, DEMO_TREASURER_EMAIL } from '@/lib/mock/seed'
import { cn } from '@/lib/utils'

const DEMO_ACCOUNTS = [
  { role: 'Treasurer', email: DEMO_TREASURER_EMAIL },
  { role: 'Guard', email: DEMO_GUARD_EMAIL },
]

function safeNextPath(): string | null {
  if (typeof window === 'undefined') return null
  const next = new URLSearchParams(window.location.search).get('next')
  if (!next) return null
  // Only same-origin paths, so ?next= can never bounce someone to another site.
  if (!next.startsWith('/') || next.startsWith('//') || next.startsWith('/login')) return null
  return next
}

const ROLE_NOTES = [
  { role: 'Treasurer', text: 'Sets up the society and tank, watches the register, sends receipts to vendors.' },
  { role: 'Guard', text: 'Records each delivery at the tank — before and after photos and levels, online or off.' },
  { role: 'Vendor', text: 'Needs no account. Opens a private receipt link and accepts or disputes it once.' },
]

export function LoginForm() {
  const router = useRouter()
  const { me, setMe } = useSession()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function signIn(emailValue: string, passwordValue: string) {
    setError(null)
    const cleanEmail = emailValue.trim()
    if (!cleanEmail || !passwordValue) {
      setError('Enter your email and password.')
      return
    }
    setSubmitting(true)
    try {
      const signedIn = await api.login(cleanEmail, passwordValue)
      await setMe(signedIn)
      const target = safeNextPath() ?? (signedIn.role === 'treasurer' ? '/dashboard' : '/record')
      router.replace(target)
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : errorMessage(caught, 'Sign in failed. Try again.'),
      )
      setSubmitting(false)
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void signIn(email, password)
  }

  function useDemo(demoEmail: string) {
    setEmail(demoEmail)
    setPassword(DEMO_PASSWORD)
    void signIn(demoEmail, DEMO_PASSWORD)
  }

  return (
    <Shell className="max-w-5xl">
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,340px)] lg:gap-10">
        <section className="border border-border bg-card text-card-foreground" aria-labelledby="login-title">
          <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3 md:px-6">
            <MonoLabel className="text-foreground">Sign in</MonoLabel>
            <MonoLabel>Society account</MonoLabel>
          </div>

          <div className="px-4 py-5 md:px-6 md:py-6">
            <h1 id="login-title" className="text-2xl font-semibold tracking-tight text-balance md:text-3xl">
              Sign in to your society
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              Treasurers set up the tank and read the register. Guards record deliveries at the tank.
            </p>

            {me ? (
              <Notice tone="ok" className="mt-4">
                You&apos;re signed in as {me.name} ({me.role}).{' '}
                <Link
                  className="font-medium underline underline-offset-4"
                  href={me.role === 'treasurer' ? '/dashboard' : '/record'}
                >
                  Continue
                </Link>
              </Notice>
            ) : null}

            {/* method="post" keeps a pre-hydration submit from putting the password in the URL. */}
            <form className="mt-5 flex flex-col gap-4" method="post" onSubmit={handleSubmit} noValidate>
              <Field id="login-email" label="Email">
                <input
                  id="login-email"
                  name="email"
                  type="email"
                  autoComplete="username"
                  inputMode="email"
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  className={inputStyles}
                  aria-invalid={error && (!email || !password) ? true : undefined}
                />
              </Field>

              <Field id="login-password" label="Password">
                <div className="relative">
                  <input
                    id="login-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    className={cn(inputStyles, 'pr-12')}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((visible) => !visible)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showPassword}
                    className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-[3px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {showPassword ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
                  </button>
                </div>
              </Field>

              {error ? <Notice tone="error">{error}</Notice> : null}

              <Button type="submit" size="lg" block disabled={submitting} aria-busy={submitting}>
                {submitting ? <Spinner label="Signing in" /> : <LogIn aria-hidden="true" />}
                {submitting ? 'Signing in…' : 'Sign in'}
              </Button>
            </form>

            <div className="mt-6 border-t border-border pt-4">
              <div className="flex items-baseline justify-between gap-3">
                <MonoLabel className="text-foreground">Demo accounts</MonoLabel>
                <span className="font-mono text-[10px] text-muted-foreground">password {DEMO_PASSWORD}</span>
              </div>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {DEMO_ACCOUNTS.map((account) => (
                  <Button
                    key={account.email}
                    variant="outline"
                    block
                    disabled={submitting}
                    onClick={() => useDemo(account.email)}
                    aria-label={`Sign in with the ${account.role.toLowerCase()} demo account`}
                  >
                    {account.role} demo
                  </Button>
                ))}
              </div>
              <dl className="mt-3 grid gap-1 font-mono text-[10px] leading-relaxed text-muted-foreground">
                {DEMO_ACCOUNTS.map((account) => (
                  <div key={account.email} className="flex flex-wrap justify-between gap-x-3">
                    <dt>{account.role}</dt>
                    <dd>{account.email}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                Demo accounts belong to the sample society in the mock data layer.
              </p>
            </div>
          </div>
        </section>

        <aside className="flex flex-col gap-4 self-start" aria-label="Who uses TankerProof">
          <MonoLabel>Who uses TankerProof</MonoLabel>
          {ROLE_NOTES.map((note) => (
            <div key={note.role} className="border-t border-border pt-3">
              <h2 className="font-mono text-[11px] font-semibold tracking-[0.14em] uppercase">{note.role}</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{note.text}</p>
            </div>
          ))}
          <div className="border-t border-border pt-3">
            <Link
              href="/"
              className="font-mono text-[11px] tracking-[0.12em] text-primary uppercase underline-offset-4 hover:underline"
            >
              Try the public rehearsal first
            </Link>
          </div>
        </aside>
      </div>
    </Shell>
  )
}
