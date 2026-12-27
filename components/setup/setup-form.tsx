'use client'

import { Plus, Trash2 } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, type FormEvent } from 'react'

import { Button, Field, MonoLabel, Notice, Shell, Spinner, inputStyles } from '@/components/controls'
import { useRequireRole, useSession } from '@/components/session'
import { ApiError, api } from '@/lib/api'
import { MAX_TANK_M, MIN_TANK_M } from '@/lib/calc'
import { errorMessage } from '@/lib/errors'
import { formatNumber } from '@/lib/format'
import type { SetupInput } from '@/lib/types'
import { cn } from '@/lib/utils'

interface VendorRow {
  key: string
  id?: string
  name: string
  phone: string
}

let rowSequence = 0
function nextRowKey(): string {
  rowSequence += 1
  return `vendor-row-${rowSequence}`
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

export function SetupForm() {
  const router = useRouter()
  const { me, isLoading, authorized } = useRequireRole('treasurer')
  const { setMe } = useSession()

  const [societyName, setSocietyName] = useState('')
  const [tankLength, setTankLength] = useState('4')
  const [tankWidth, setTankWidth] = useState('3')
  const [tankDepth, setTankDepth] = useState('')
  const [vendors, setVendors] = useState<VendorRow[]>([{ key: nextRowKey(), name: '', phone: '' }])
  const [guardName, setGuardName] = useState('')
  const [guardEmail, setGuardEmail] = useState('')
  const [guardPassword, setGuardPassword] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const prefilled = useRef(false)

  useEffect(() => {
    if (!me || prefilled.current) return
    prefilled.current = true
    if (me.society) {
      setSocietyName(me.society.name)
      setTankLength(String(me.society.tankLengthM))
      setTankWidth(String(me.society.tankWidthM))
      setTankDepth(me.society.tankDepthCm ? String(me.society.tankDepthCm) : '')
    }
    if (me.vendors.length > 0) {
      setVendors(
        me.vendors.map((vendor) => ({
          key: nextRowKey(),
          id: vendor.id,
          name: vendor.name,
          phone: vendor.phone ?? '',
        })),
      )
    }
  }, [me])

  if (isLoading || !authorized) {
    return (
      <Shell className="max-w-3xl">
        <div className="flex items-center gap-3 border border-border bg-card px-4 py-6 text-sm text-muted-foreground">
          <Spinner label="Loading setup" />
          {isLoading ? 'Loading your society…' : 'Checking access…'}
        </div>
      </Shell>
    )
  }

  const lengthNum = Number(tankLength)
  const widthNum = Number(tankWidth)
  const area =
    Number.isFinite(lengthNum) && Number.isFinite(widthNum) && lengthNum > 0 && widthNum > 0
      ? lengthNum * widthNum
      : null

  function updateVendor(key: string, patch: Partial<Pick<VendorRow, 'name' | 'phone'>>) {
    setVendors((rows) => rows.map((row) => (row.key === key ? { ...row, ...patch } : row)))
  }

  function addVendor() {
    if (vendors.length >= 25) return
    setVendors((rows) => [...rows, { key: nextRowKey(), name: '', phone: '' }])
  }

  function removeVendor(key: string) {
    setVendors((rows) => (rows.length <= 1 ? rows : rows.filter((row) => row.key !== key)))
  }

  function validate(): { nextErrors: Record<string, string>; payload: SetupInput | null } {
    const nextErrors: Record<string, string> = {}

    const name = societyName.trim()
    if (name.length < 2) nextErrors.societyName = 'Enter the society name (at least 2 characters).'

    const length = Number(tankLength)
    if (!Number.isFinite(length) || length < MIN_TANK_M || length > MAX_TANK_M) {
      nextErrors.tankLengthM = `Enter a length between ${MIN_TANK_M} and ${MAX_TANK_M} metres.`
    }
    const width = Number(tankWidth)
    if (!Number.isFinite(width) || width < MIN_TANK_M || width > MAX_TANK_M) {
      nextErrors.tankWidthM = `Enter a width between ${MIN_TANK_M} and ${MAX_TANK_M} metres.`
    }

    let depth: number | null = null
    if (tankDepth.trim() !== '') {
      const parsedDepth = Number(tankDepth)
      if (!Number.isFinite(parsedDepth) || parsedDepth < 30 || parsedDepth > 400) {
        nextErrors.tankDepthCm = 'Enter a depth between 30 and 400 cm, or leave it blank.'
      } else {
        depth = Math.round(parsedDepth)
      }
    }

    const vendorPayload: SetupInput['vendors'] = []
    const seen = new Set<string>()
    vendors.forEach((row, index) => {
      const vendorName = row.name.trim()
      const phone = row.phone.trim()
      const nameKey = `vendor-${index}-name`
      const phoneKey = `vendor-${index}-phone`
      if (vendorName.length < 2) {
        nextErrors[nameKey] = 'Enter a vendor name (at least 2 characters), or remove the row.'
        return
      }
      const dedupe = vendorName.toLowerCase()
      if (seen.has(dedupe)) {
        nextErrors[nameKey] = 'This vendor is already listed.'
        return
      }
      seen.add(dedupe)
      if (phone.length > 0 && (phone.length < 6 || phone.length > 24)) {
        nextErrors[phoneKey] = 'Use 6–24 characters for the phone number, or leave it blank.'
        return
      }
      vendorPayload.push({
        ...(row.id ? { id: row.id } : {}),
        name: vendorName,
        phone: phone.length > 0 ? phone : null,
      })
    })
    if (vendorPayload.length === 0 && Object.keys(nextErrors).length === 0) {
      nextErrors.vendors = 'Add at least one water vendor.'
    }

    const isEditingExisting = Boolean(me?.society && me.vendors.length > 0)
    const guard = guardName.trim()
    const email = guardEmail.trim().toLowerCase()
    const touchedGuard = Boolean(guard || email || guardPassword)

    let guardPayload: SetupInput['guard'] | undefined
    if (!isEditingExisting || touchedGuard) {
      if (guard.length < 2) nextErrors.guardName = 'Enter the guard’s name.'
      if (!EMAIL_PATTERN.test(email)) {
        nextErrors.guardEmail = 'Enter a valid email for the guard account.'
      } else if (me && email === me.email.toLowerCase()) {
        nextErrors.guardEmail = 'Use a different email from the treasurer account.'
      }
      if (guardPassword.length < 8) nextErrors.guardPassword = 'Use at least 8 characters.'
      if (!nextErrors.guardName && !nextErrors.guardEmail && !nextErrors.guardPassword) {
        guardPayload = { name: guard, email, password: guardPassword }
      }
    }

    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) return { nextErrors, payload: null }

    return {
      nextErrors,
      payload: {
        societyName: name,
        tankLengthM: length,
        tankWidthM: width,
        tankDepthCm: depth,
        vendors: vendorPayload,
        ...(guardPayload ? { guard: guardPayload } : {}),
      },
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setFormError(null)
    const { payload } = validate()
    if (!payload) return
    setSubmitting(true)
    try {
      const updated = await api.setup(payload)
      await setMe(updated)
      router.replace('/dashboard')
    } catch (caught) {
      setFormError(
        caught instanceof ApiError ? caught.message : errorMessage(caught, 'Setup could not be saved. Try again.'),
      )
      setSubmitting(false)
    }
  }

  const perfectSetup = me?.society && me.vendors.length > 0

  return (
    <Shell className="max-w-3xl">
      <header className="mb-6">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <MonoLabel className="text-foreground">Treasurer setup</MonoLabel>
          <MonoLabel>· one time</MonoLabel>
        </div>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight text-balance md:text-4xl">
          {perfectSetup ? 'Edit your society setup' : 'Set up your society'}
        </h1>
        <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-muted-foreground">
          Four details and the guard can start recording deliveries: the tank, the vendors who fill it, and the guard
          who holds the phone at the tank.
        </p>
      </header>

      {/* method="post" keeps a pre-hydration submit from putting the guard password in the URL. */}
      <form className="flex flex-col gap-5" method="post" onSubmit={handleSubmit} noValidate>
        {/* Society */}
        <section className="border border-border bg-card text-card-foreground" aria-labelledby="setup-society">
          <div className="border-b border-border px-4 py-3">
            <h2 id="setup-society" className="font-mono text-[11px] font-medium tracking-[0.16em] uppercase">
              Society
            </h2>
          </div>
          <div className="px-4 py-4">
            <Field id="society-name" label="Society name" error={errors.societyName}>
              <input
                id="society-name"
                value={societyName}
                onChange={(event) => setSocietyName(event.target.value)}
                placeholder="e.g. Sai Nivas CHS"
                autoComplete="organization"
                className={inputStyles}
                aria-invalid={errors.societyName ? true : undefined}
                aria-describedby={errors.societyName ? 'society-name-error' : undefined}
              />
            </Field>
          </div>
        </section>

        {/* Tank */}
        <section className="border border-border bg-card text-card-foreground" aria-labelledby="setup-tank">
          <div className="border-b border-border px-4 py-3">
            <h2 id="setup-tank" className="font-mono text-[11px] font-medium tracking-[0.16em] uppercase">
              Water tank
            </h2>
          </div>
          <div className="px-4 py-4">
            <div className="grid gap-4 sm:grid-cols-3">
              <Field id="tank-length" label="Length" hint="metres" error={errors.tankLengthM}>
                <input
                  id="tank-length"
                  type="number"
                  inputMode="decimal"
                  min={MIN_TANK_M}
                  max={MAX_TANK_M}
                  step={0.1}
                  value={tankLength}
                  onChange={(event) => setTankLength(event.target.value)}
                  className={cn(inputStyles, 'tabular')}
                  aria-invalid={errors.tankLengthM ? true : undefined}
                  aria-describedby={errors.tankLengthM ? 'tank-length-error' : undefined}
                />
              </Field>
              <Field id="tank-width" label="Width" hint="metres" error={errors.tankWidthM}>
                <input
                  id="tank-width"
                  type="number"
                  inputMode="decimal"
                  min={MIN_TANK_M}
                  max={MAX_TANK_M}
                  step={0.1}
                  value={tankWidth}
                  onChange={(event) => setTankWidth(event.target.value)}
                  className={cn(inputStyles, 'tabular')}
                  aria-invalid={errors.tankWidthM ? true : undefined}
                  aria-describedby={errors.tankWidthM ? 'tank-width-error' : undefined}
                />
              </Field>
              <Field id="tank-depth" label="Depth" hint="cm · optional" error={errors.tankDepthCm}>
                <input
                  id="tank-depth"
                  type="number"
                  inputMode="numeric"
                  min={30}
                  max={400}
                  step={1}
                  value={tankDepth}
                  onChange={(event) => setTankDepth(event.target.value)}
                  placeholder="210"
                  className={cn(inputStyles, 'tabular')}
                  aria-invalid={errors.tankDepthCm ? true : undefined}
                  aria-describedby={errors.tankDepthCm ? 'tank-depth-error' : undefined}
                />
              </Field>
            </div>
            <div className="tick-rail mt-5 h-2" aria-hidden="true" />
            <p className="mt-3 font-mono text-[11px] leading-relaxed text-muted-foreground">
              {area
                ? `${formatNumber(area, 2)} m² floor · every 10 cm of rise = ${formatNumber(area * 100)} L · litres = length × width × rise × 1000`
                : 'Enter the inside length and width in metres to see the litres per 10 cm of rise.'}
            </p>
          </div>
        </section>

        {/* Vendors */}
        <section className="border border-border bg-card text-card-foreground" aria-labelledby="setup-vendors">
          <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
            <h2 id="setup-vendors" className="font-mono text-[11px] font-medium tracking-[0.16em] uppercase">
              Water vendors
            </h2>
            <span className="font-mono text-[10px] text-muted-foreground">{vendors.length}/25</span>
          </div>
          <div className="px-4 py-4">
            {errors.vendors ? (
              <Notice tone="error" className="mb-3">
                {errors.vendors}
              </Notice>
            ) : null}
            <ul className="flex flex-col gap-3">
              {vendors.map((row, index) => (
                <li key={row.key}>
                  <fieldset className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,200px)_auto] sm:items-end">
                    <legend className="sr-only">Vendor {index + 1}</legend>
                    <Field id={`vendor-${index}-name`} label={`Vendor ${index + 1}`} error={errors[`vendor-${index}-name`]}>
                      <input
                        id={`vendor-${index}-name`}
                        value={row.name}
                        onChange={(event) => updateVendor(row.key, { name: event.target.value })}
                        placeholder="Tanker name"
                        className={inputStyles}
                        aria-invalid={errors[`vendor-${index}-name`] ? true : undefined}
                        aria-describedby={errors[`vendor-${index}-name`] ? `vendor-${index}-name-error` : undefined}
                      />
                    </Field>
                    <Field id={`vendor-${index}-phone`} label="Phone" hint="optional" error={errors[`vendor-${index}-phone`]}>
                      <input
                        id={`vendor-${index}-phone`}
                        type="tel"
                        value={row.phone}
                        onChange={(event) => updateVendor(row.key, { phone: event.target.value })}
                        placeholder="+91 …"
                        className={inputStyles}
                        aria-invalid={errors[`vendor-${index}-phone`] ? true : undefined}
                        aria-describedby={
                          errors[`vendor-${index}-phone`] ? `vendor-${index}-phone-error` : undefined
                        }
                      />
                    </Field>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => removeVendor(row.key)}
                      disabled={vendors.length <= 1}
                      aria-label={`Remove vendor ${index + 1}${row.name.trim() ? `: ${row.name.trim()}` : ''}`}
                    >
                      <Trash2 aria-hidden="true" />
                    </Button>
                  </fieldset>
                </li>
              ))}
            </ul>
            <Button variant="outline" className="mt-4" onClick={addVendor} disabled={vendors.length >= 25}>
              <Plus aria-hidden="true" />
              Add vendor
            </Button>
          </div>
        </section>

        {/* Guard */}
        <section className="border border-border bg-card text-card-foreground" aria-labelledby="setup-guard">
          <div className="border-b border-border px-4 py-3">
            <h2 id="setup-guard" className="font-mono text-[11px] font-medium tracking-[0.16em] uppercase">
              {perfectSetup ? 'Guard account · optional (leave blank to keep current)' : 'Guard account'}
            </h2>
          </div>
          <div className="px-4 py-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="guard-name" label="Guard name" error={errors.guardName}>
                <input
                  id="guard-name"
                  value={guardName}
                  onChange={(event) => setGuardName(event.target.value)}
                  placeholder="e.g. Ramesh Patil"
                  autoComplete="off"
                  className={inputStyles}
                  aria-invalid={errors.guardName ? true : undefined}
                  aria-describedby={errors.guardName ? 'guard-name-error' : undefined}
                />
              </Field>
              <Field id="guard-email" label="Sign-in email" error={errors.guardEmail}>
                <input
                  id="guard-email"
                  type="email"
                  inputMode="email"
                  value={guardEmail}
                  onChange={(event) => setGuardEmail(event.target.value)}
                  placeholder="guard@society.in"
                  autoComplete="off"
                  className={inputStyles}
                  aria-invalid={errors.guardEmail ? true : undefined}
                  aria-describedby={errors.guardEmail ? 'guard-email-error' : undefined}
                />
              </Field>
              <Field
                id="guard-password"
                label="Guard password"
                hint="8+ characters"
                error={errors.guardPassword}
                className="sm:col-span-2"
              >
                <input
                  id="guard-password"
                  type="password"
                  value={guardPassword}
                  onChange={(event) => setGuardPassword(event.target.value)}
                  placeholder="Set a password the guard will use"
                  autoComplete="new-password"
                  className={inputStyles}
                  aria-invalid={errors.guardPassword ? true : undefined}
                  aria-describedby={errors.guardPassword ? 'guard-password-error' : undefined}
                />
              </Field>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
              The guard signs in with this email and password on the record screen. If a guard account with this email
              already exists, its details are updated. It must be different from the treasurer&apos;s email.
            </p>
          </div>
        </section>

        {formError ? <Notice tone="error">{formError}</Notice> : null}

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="font-mono text-[10px] leading-relaxed tracking-[0.12em] text-muted-foreground uppercase">
            Saved setup opens the deliveries register
          </p>
          <Button type="submit" size="lg" disabled={submitting} aria-busy={submitting}>
            {submitting ? <Spinner label="Saving setup" /> : null}
            {submitting ? 'Saving…' : 'Save setup'}
          </Button>
        </div>
      </form>
    </Shell>
  )
}
