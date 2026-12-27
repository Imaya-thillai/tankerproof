'use client'

import { ArrowLeft, Check, CloudOff, X } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useRef, useState } from 'react'
import useSWR from 'swr'

import { Button, MonoLabel, Notice, Shell, Spinner, buttonStyles, inputStyles } from '@/components/controls'
import { NumericKeypad, sanitizeNumeric } from '@/components/numeric-keypad'
import { PhotoCapture, type CapturedPhoto } from '@/components/record/photo-capture'
import { useRequireRole } from '@/components/session'
import { useOfflineQueue } from '@/hooks/use-offline-queue'
import { useOnline } from '@/hooks/use-online'
import { ApiError, api } from '@/lib/api'
import { MAX_BILLED_L, MAX_LEVEL_CM, MIN_BILLED_L } from '@/lib/calc'
import { errorMessage } from '@/lib/errors'
import { formatCm, formatLitres, formatNumber, formatTime } from '@/lib/format'
import { resizePhoto } from '@/lib/image'
import {
  enqueueDelivery,
  newQueueId,
  removeQueuedDelivery,
  submitQueuedDelivery,
  type QueuedDelivery,
} from '@/lib/queue'
import { cn } from '@/lib/utils'

type Step = 'vendor' | 'before' | 'after'

const STEPS: { id: Step; label: string; title: string }[] = [
  { id: 'vendor', label: 'Vendor & bill', title: 'Who delivered, and what does the bill say?' },
  { id: 'before', label: 'Before reading', title: 'Before the tanker fills' },
  { id: 'after', label: 'After reading', title: 'After the tanker fills' },
]

interface FieldErrors {
  vendor?: string
  billed?: string
  beforeLevel?: string
  afterLevel?: string
}

function parseLevel(text: string): number | null {
  if (text.trim() === '') return null
  const value = Number(text)
  if (!Number.isFinite(value) || value < 0 || value > MAX_LEVEL_CM) return null
  return Math.round(value * 10) / 10
}

function parseBilled(text: string): number | null {
  if (text.trim() === '') return null
  const value = Number(text)
  if (!Number.isFinite(value) || value < MIN_BILLED_L || value > MAX_BILLED_L) return null
  return Math.round(value)
}

interface ReadingInputProps {
  id: string
  label: string
  unit: string
  value: string
  onChange: (next: string) => void
  allowDecimal?: boolean
  maxDigits?: number
  hint?: string
  error?: string | null
}

function ReadingInput({
  id,
  label,
  unit,
  value,
  onChange,
  allowDecimal = true,
  maxDigits = 3,
  hint,
  error,
}: ReadingInputProps) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <label
          htmlFor={id}
          className="font-mono text-[10px] leading-none font-medium tracking-[0.16em] text-muted-foreground uppercase"
        >
          {label}
        </label>
        <span className="font-mono text-[10px] text-muted-foreground">{hint ?? unit}</span>
      </div>
      <div className="relative mt-2">
        <input
          id={id}
          inputMode={allowDecimal ? 'decimal' : 'numeric'}
          autoComplete="off"
          enterKeyHint="done"
          value={value}
          placeholder="0"
          onChange={(event) => onChange(sanitizeNumeric(event.target.value, allowDecimal, maxDigits))}
          className={cn(
            inputStyles,
            'tabular h-16 pr-12 text-center text-4xl font-semibold',
            error && 'border-destructive',
          )}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-4 flex items-center font-mono text-xs text-muted-foreground"
        >
          {unit}
        </span>
      </div>
      {error ? (
        <p id={`${id}-error`} role="alert" className="mt-1.5 text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <NumericKeypad
        className="mt-3"
        value={value}
        onChange={(next) => onChange(sanitizeNumeric(next, allowDecimal, maxDigits))}
        allowDecimal={allowDecimal}
        maxDigits={maxDigits}
        label={label}
      />
    </div>
  )
}

function SummaryStrip({
  vendorName,
  billedL,
  beforeCm,
}: {
  vendorName: string
  billedL: number
  beforeCm?: number | null
}) {
  return (
    <dl className="grid grid-cols-2 gap-3 border border-border bg-background px-3.5 py-3 sm:grid-cols-3">
      <div className="col-span-2 min-w-0 sm:col-span-1">
        <dt className="font-mono text-[9px] tracking-[0.14em] text-muted-foreground uppercase">Vendor</dt>
        <dd className="mt-0.5 truncate text-sm font-medium">{vendorName}</dd>
      </div>
      <div>
        <dt className="font-mono text-[9px] tracking-[0.14em] text-muted-foreground uppercase">Billed</dt>
        <dd className="tabular mt-0.5 font-mono text-sm font-medium">{formatLitres(billedL)}</dd>
      </div>
      {beforeCm != null ? (
        <div>
          <dt className="font-mono text-[9px] tracking-[0.14em] text-muted-foreground uppercase">Before</dt>
          <dd className="tabular mt-0.5 font-mono text-sm font-medium">{formatCm(beforeCm)}</dd>
        </div>
      ) : null}
    </dl>
  )
}

export function RecordFlow() {
  const router = useRouter()
  const { me, isLoading, authorized } = useRequireRole('guard')
  const online = useOnline()
  const { pending, synced, syncing, syncFailed, refresh, flush, clearSynced } = useOfflineQueue()

  const vendorsQuery = useSWR(authorized ? 'vendors' : null, () => api.getVendors(), { revalidateOnFocus: true })
  const vendors = vendorsQuery.data ?? []

  const [step, setStep] = useState<Step>('vendor')
  const [queued, setQueued] = useState(false)

  const [vendorId, setVendorId] = useState<string | null>(null)
  const [billedText, setBilledText] = useState('')
  const [pumpOff, setPumpOff] = useState(false)
  const [pumpTouched, setPumpTouched] = useState(false)

  const [beforePhoto, setBeforePhoto] = useState<CapturedPhoto | null>(null)
  const [beforeLevel, setBeforeLevel] = useState('')
  const [afterPhoto, setAfterPhoto] = useState<CapturedPhoto | null>(null)
  const [afterLevel, setAfterLevel] = useState('')

  const [errors, setErrors] = useState<FieldErrors>({})
  const [photoError, setPhotoError] = useState<string | null>(null)
  const [busy, setBusy] = useState<'before' | 'after' | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)

  const selectedVendor = useMemo(() => vendors.find((vendor) => vendor.id === vendorId) ?? null, [vendors, vendorId])

  const headingRef = useRef<HTMLHeadingElement | null>(null)
  const hasMounted = useRef(false)
  useEffect(() => {
    if (!hasMounted.current) {
      hasMounted.current = true
      return
    }
    headingRef.current?.focus()
  }, [step, queued])

  const photosRef = useRef({ before: beforePhoto, after: afterPhoto })
  photosRef.current = { before: beforePhoto, after: afterPhoto }
  useEffect(
    () => () => {
      const { before, after } = photosRef.current
      if (before) URL.revokeObjectURL(before.previewUrl)
      if (after) URL.revokeObjectURL(after.previewUrl)
    },
    [],
  )

  if (isLoading || !authorized || !me) {
    return (
      <Shell className="max-w-xl">
        <div className="flex items-center gap-3 border border-border bg-card px-4 py-6 text-sm text-muted-foreground">
          <Spinner label="Checking access" />
          {isLoading ? 'Loading your account…' : 'Checking access…'}
        </div>
      </Shell>
    )
  }

  const stepIndex = STEPS.findIndex((item) => item.id === step)
  const billedParsed = parseBilled(billedText)
  const beforeParsed = parseLevel(beforeLevel)
  const afterParsed = parseLevel(afterLevel)

  const canContinue = vendorId !== null && selectedVendor !== null && billedParsed !== null
  const canNextBefore = beforePhoto !== null && beforeParsed !== null && busy !== 'before'
  const canFinish = afterPhoto !== null && afterParsed !== null && busy !== 'after' && !submitting
  const levelNotRising = beforeParsed !== null && afterParsed !== null && afterParsed <= beforeParsed

  function handlePhoto(phase: 'before' | 'after', file: File) {
    setPhotoError(null)
    setBusy(phase)
    void (async () => {
      try {
        const blob = await resizePhoto(file)
        const captured: CapturedPhoto = {
          blob,
          previewUrl: URL.createObjectURL(blob),
          takenAt: new Date().toISOString(),
        }
        if (phase === 'before') {
          if (beforePhoto) URL.revokeObjectURL(beforePhoto.previewUrl)
          setBeforePhoto(captured)
        } else {
          if (afterPhoto) URL.revokeObjectURL(afterPhoto.previewUrl)
          setAfterPhoto(captured)
        }
      } catch (caught) {
        setPhotoError(errorMessage(caught, 'That photo could not be prepared. Try taking it again.'))
      } finally {
        setBusy(null)
      }
    })()
  }

  function clearPhoto(phase: 'before' | 'after') {
    setPhotoError(null)
    if (phase === 'before') {
      if (beforePhoto) URL.revokeObjectURL(beforePhoto.previewUrl)
      setBeforePhoto(null)
    } else {
      if (afterPhoto) URL.revokeObjectURL(afterPhoto.previewUrl)
      setAfterPhoto(null)
    }
  }

  function handleNextFromVendor() {
    const next: FieldErrors = {}
    if (!vendorId || !selectedVendor) next.vendor = 'Pick the vendor who delivered.'
    if (billedParsed === null) {
      next.billed = `Enter billed litres between ${formatNumber(MIN_BILLED_L)} and ${formatNumber(MAX_BILLED_L)}.`
    }
    setErrors(next)
    if (Object.keys(next).length === 0) setStep('before')
  }

  function handleNextFromBefore() {
    if (!beforePhoto) {
      setPhotoError('Add the before photo.')
      return
    }
    if (beforeParsed === null) {
      setErrors((current) => ({ ...current, beforeLevel: 'Enter the before level in centimetres (0–400).' }))
      return
    }
    setErrors({})
    setStep('after')
  }

  async function handleFinish() {
    if (!selectedVendor || !beforePhoto || !afterPhoto || beforeParsed === null || afterParsed === null || billedParsed === null) {
      setSubmitError('Check the billed litres and both level readings, then try again.')
      return
    }
    setSubmitError(null)
    setSubmitting(true)

    const payload: QueuedDelivery = {
      id: newQueueId(),
      createdAt: new Date().toISOString(),
      vendorId: selectedVendor.id,
      vendorName: selectedVendor.name,
      billedL: billedParsed,
      pumpOff,
      before: { blob: beforePhoto.blob, levelCm: beforeParsed, capturedAt: beforePhoto.takenAt },
      after: { blob: afterPhoto.blob, levelCm: afterParsed, capturedAt: afterPhoto.takenAt },
    }

    // Write to the queue first so a dropped connection mid-upload can resume instead of starting over.
    let storedLocally = false
    try {
      await enqueueDelivery(payload)
      storedLocally = true
    } catch {
      storedLocally = false
    }

    if (!navigator.onLine) {
      if (storedLocally) {
        await refresh()
        setQueued(true)
        setSubmitting(false)
        return
      }
      setSubmitError('This browser could not store the delivery offline. Keep this page open until you have signal, then try again.')
      setSubmitting(false)
      return
    }

    try {
      const saved = await submitQueuedDelivery(payload)
      router.push(`/result/${saved.id}`)
    } catch (caught) {
      const network = caught instanceof ApiError && caught.status === 0
      if (network && storedLocally) {
        await refresh()
        setQueued(true)
        setSubmitting(false)
        return
      }
      if (!network) {
        try {
          await removeQueuedDelivery(payload.id)
        } catch {
          // Nothing to clean up when the queue write was never possible.
        }
        await refresh()
      }
      setSubmitError(
        network
          ? 'No connection, and this browser could not queue the delivery. Try again when you have signal.'
          : errorMessage(caught, 'The delivery could not be saved. Try again.'),
      )
      setSubmitting(false)
    }
  }

  function resetForNext() {
    clearPhoto('before')
    clearPhoto('after')
    setVendorId(null)
    setBilledText('')
    setPumpOff(false)
    setPumpTouched(false)
    setBeforeLevel('')
    setAfterLevel('')
    setErrors({})
    setPhotoError(null)
    setSubmitError(null)
    setQueued(false)
    setStep('vendor')
  }

  const noVendors = vendorsQuery.data !== undefined && vendors.length === 0

  return (
    <Shell className="max-w-xl">
      <header className="mb-5">
        <div className="flex items-center justify-between gap-3">
          <MonoLabel className="text-foreground">Guard record</MonoLabel>
          <span
            className={cn(
              'inline-flex h-6 items-center gap-1.5 border px-2 font-mono text-[10px] tracking-[0.12em] uppercase',
              online ? 'border-border text-muted-foreground' : 'border-destructive text-destructive',
            )}
          >
            <span aria-hidden="true" className={cn('size-1.5 rounded-full', online ? 'bg-primary' : 'bg-destructive')} />
            {online ? 'Online' : 'Offline · queued locally'}
          </span>
        </div>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight">Record a delivery</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {me.name} · Guard{me.society ? ` · ${me.society.name}` : ''}
        </p>

        {!queued ? (
          <div className="mt-5">
            <div className="grid grid-cols-3 gap-1.5" aria-hidden="true">
              {STEPS.map((item, index) => (
                <span
                  key={item.id}
                  className={cn(
                    'h-1.5',
                    index < stepIndex ? 'bg-foreground' : index === stepIndex ? 'bg-primary' : 'bg-border',
                  )}
                />
              ))}
            </div>
            <div className="mt-2 flex items-center justify-between gap-3">
              <MonoLabel className="text-foreground">
                Step {stepIndex + 1} of 3 · {STEPS[stepIndex].label}
              </MonoLabel>
              {pending.length > 0 ? <MonoLabel>{pending.length} waiting to send</MonoLabel> : null}
            </div>
          </div>
        ) : null}
      </header>

      {synced.length > 0 ? (
        <Notice tone="ok" className="mb-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="font-medium">
                {synced.length === 1 ? 'Queued delivery sent' : `${synced.length} queued deliveries sent`}
              </p>
              <ul className="mt-1.5 flex flex-col gap-1">
                {synced.map((item) => (
                  <li key={item.id}>
                    <Link
                      href={`/result/${item.id}`}
                      className="block font-mono text-xs leading-relaxed break-words underline underline-offset-4 hover:text-primary"
                    >
                      {item.vendorName} · {formatLitres(item.receivedL)} received · open receipt
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
            <button
              type="button"
              onClick={clearSynced}
              aria-label="Dismiss sent notice"
              className="-m-2 flex size-10 shrink-0 items-center justify-center rounded-[3px] outline-none hover:bg-background/50 focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
        </Notice>
      ) : null}

      {pending.length > 0 && !queued ? (
        <section className="mb-5 border border-border bg-card" aria-label="Queued deliveries">
          <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-2.5">
            <MonoLabel className="text-foreground">Waiting to send · {pending.length}</MonoLabel>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void flush()}
              disabled={!online || syncing}
              aria-busy={syncing}
            >
              {syncing ? <Spinner label="Sending queued deliveries" /> : null}
              {syncing ? 'Sending…' : 'Try now'}
            </Button>
          </div>
          <ul className="divide-y divide-border/60">
            {pending.map((item) => (
              <li key={item.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                <span className="min-w-0 truncate">{item.vendorName}</span>
                <span className="tabular shrink-0 font-mono text-[11px] text-muted-foreground">
                  {formatLitres(item.billedL)} · {formatTime(item.createdAt)}
                </span>
              </li>
            ))}
          </ul>
          {syncFailed ? (
            <p className="border-t border-border px-4 py-2.5 text-sm text-destructive">
              Some queued deliveries could not be sent. They stay queued — try again in a moment.
            </p>
          ) : !online ? (
            <p className="border-t border-border px-4 py-2.5 font-mono text-[10px] tracking-[0.08em] text-muted-foreground uppercase">
              Sends itself when the connection returns
            </p>
          ) : null}
        </section>
      ) : null}

      {queued && pending.length === 0 && synced.length > 0 ? (
        <section className="border border-border bg-card text-center" role="status">
          <div className="flex flex-col items-center gap-3 px-4 py-8">
            <span className="flex size-12 items-center justify-center rounded-full border border-primary/50 bg-primary/10 text-primary">
              <Check className="size-5" aria-hidden="true" />
            </span>
            <h2 ref={headingRef} tabIndex={-1} className="text-xl font-semibold tracking-tight outline-none">
              Delivery sent
            </h2>
            <p className="max-w-sm text-sm leading-relaxed text-muted-foreground">
              The connection is back and the queued delivery reached the register — {synced[0].vendorName},{' '}
              {formatLitres(synced[0].receivedL)} received.
            </p>
            <div className="mt-2 flex w-full flex-col gap-2">
              <Link href={`/result/${synced[0].id}`} className={buttonStyles({ size: 'lg', block: true, className: 'h-14' })}>
                Open receipt
              </Link>
              <Button variant="outline" block onClick={resetForNext}>
                Record another delivery
              </Button>
            </div>
          </div>
        </section>
      ) : null}

      {queued && !(pending.length === 0 && synced.length > 0) ? (
        <section className="border border-border bg-card text-center" role="status">
          <div className="flex flex-col items-center gap-3 px-4 py-8">
            <span className="flex size-12 items-center justify-center rounded-full border border-primary/50 bg-primary/10 text-primary">
              <CloudOff className="size-5" aria-hidden="true" />
            </span>
            <h2 ref={headingRef} tabIndex={-1} className="text-xl font-semibold tracking-tight outline-none">
              Saved on this phone
            </h2>
            <p className="max-w-sm text-sm leading-relaxed text-muted-foreground">
              No connection right now. The delivery — both photos and both levels — is queued in this browser and
              sends itself when the signal returns.
            </p>
            {pending.length > 0 ? (
              <p className="font-mono text-[11px] tracking-[0.12em] text-muted-foreground uppercase">
                {pending.length} waiting to send · {pending[0]?.vendorName}
              </p>
            ) : null}
            <div className="mt-2 flex w-full flex-col gap-2">
              <Button size="lg" block className="h-14" onClick={resetForNext}>
                Record another delivery
              </Button>
              <Button variant="outline" block onClick={() => void flush()} disabled={!online || syncing}>
                {syncing ? 'Sending…' : online ? 'Try sending now' : 'Waiting for signal'}
              </Button>
            </div>
          </div>
        </section>
      ) : null}

      {!queued && noVendors ? (
        <section className="border border-border bg-card px-4 py-6">
          <h2 className="text-lg font-semibold">No vendors yet</h2>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
            Your treasurer needs to add the water vendors in setup before a delivery can be recorded.
          </p>
          <Link href="/" className="mt-4 inline-block font-mono text-[11px] tracking-[0.12em] text-primary uppercase underline-offset-4 hover:underline">
            Back to the rehearsal
          </Link>
        </section>
      ) : null}

      {!queued && !noVendors && step === 'vendor' ? (
        <section className="border border-border bg-card text-card-foreground">
          <header className="border-b border-border px-4 py-3">
            <h2 ref={headingRef} tabIndex={-1} className="text-base font-semibold outline-none">
              {STEPS[0].title}
            </h2>
          </header>

          <div className="flex flex-col gap-5 px-4 py-4">
            <fieldset>
              <legend className="font-mono text-[10px] leading-none font-medium tracking-[0.16em] text-muted-foreground uppercase">
                Vendor
              </legend>
              {vendorsQuery.error ? (
                <Notice tone="error" className="mt-2">
                  <span>Vendors could not be loaded.</span>
                  <Button variant="outline" size="sm" className="mt-2 self-start" onClick={() => void vendorsQuery.mutate()}>
                    Try again
                  </Button>
                </Notice>
              ) : vendorsQuery.data === undefined ? (
                <p className="mt-3 flex items-center gap-2 text-sm text-muted-foreground">
                  <Spinner label="Loading vendors" /> Loading vendors…
                </p>
              ) : (
                <div className="mt-2.5 flex flex-col gap-2">
                  {vendors.map((vendor) => (
                    <label
                      key={vendor.id}
                      className={cn(
                        'flex min-h-14 cursor-pointer items-center gap-3 border px-3.5 py-3 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring',
                        vendorId === vendor.id
                          ? 'border-primary bg-primary/10'
                          : 'border-border bg-background hover:border-foreground/40',
                      )}
                    >
                      <input
                        type="radio"
                        name="vendor"
                        value={vendor.id}
                        checked={vendorId === vendor.id}
                        onChange={() => {
                          setVendorId(vendor.id)
                          setErrors((current) => ({ ...current, vendor: undefined }))
                        }}
                        className="size-4 shrink-0 accent-[var(--primary)]"
                      />
                      <span className="min-w-0 flex-1 text-[15px] font-medium">{vendor.name}</span>
                      {vendor.phone ? (
                        <span className="hidden shrink-0 font-mono text-[10px] text-muted-foreground sm:inline">
                          {vendor.phone}
                        </span>
                      ) : null}
                    </label>
                  ))}
                </div>
              )}
              {errors.vendor ? (
                <p role="alert" className="mt-2 text-sm text-destructive">
                  {errors.vendor}
                </p>
              ) : null}
            </fieldset>

            <ReadingInput
              id="billed-litres"
              label="Billed litres"
              unit="L"
              hint="As printed on the bill"
              value={billedText}
              onChange={(next) => {
                setBilledText(next)
                setErrors((current) => ({ ...current, billed: undefined }))
              }}
              allowDecimal={false}
              maxDigits={6}
              error={errors.billed}
            />

            <div>
              <label className="flex min-h-14 cursor-pointer items-center gap-3 border border-border bg-background px-3.5 py-3">
                <input
                  type="checkbox"
                  checked={pumpOff}
                  onChange={(event) => {
                    setPumpOff(event.target.checked)
                    setPumpTouched(true)
                  }}
                  className="size-5 shrink-0 accent-[var(--primary)]"
                />
                <span className="flex-1">
                  <span className="block text-[15px] font-medium">Pump is off</span>
                  <span className="block text-xs leading-snug text-muted-foreground">
                    Starter switched off at the pump before reading the tank.
                  </span>
                </span>
              </label>
              {!pumpOff && pumpTouched ? (
                <Notice tone="warn" className="mt-2 text-[13px]">
                  Not confirmed. You can still record this delivery, but it will be flagged for the treasurer to
                  review.
                </Notice>
              ) : null}
            </div>
          </div>

          <footer className="flex flex-col gap-2 border-t border-border px-4 py-4">
            <p className="font-mono text-[10px] tracking-[0.1em] text-muted-foreground uppercase">
              {canContinue ? 'Ready for the before reading' : 'Pick a vendor and enter the billed litres'}
            </p>
            <Button size="lg" block className="h-14" onClick={handleNextFromVendor} disabled={!canContinue}>
              Next · before reading
            </Button>
          </footer>
        </section>
      ) : null}

      {!queued && step === 'before' && selectedVendor && billedParsed !== null ? (
        <section className="border border-border bg-card text-card-foreground">
          <header className="border-b border-border px-4 py-3">
            <h2 ref={headingRef} tabIndex={-1} className="text-base font-semibold outline-none">
              {STEPS[1].title}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              Read the gauge, photograph it, then key in the level.
            </p>
          </header>

          <div className="flex flex-col gap-5 px-4 py-4">
            <SummaryStrip vendorName={selectedVendor.name} billedL={billedParsed} />

            <PhotoCapture
              id="before-photo"
              phase="before"
              photo={beforePhoto}
              busy={busy === 'before'}
              error={photoError}
              onSelect={(file) => handlePhoto('before', file)}
              onClear={() => clearPhoto('before')}
            />

            <ReadingInput
              id="before-level"
              label="Before level"
              unit="cm"
              hint="Gauge reading"
              value={beforeLevel}
              onChange={(next) => {
                setBeforeLevel(next)
                setErrors((current) => ({ ...current, beforeLevel: undefined }))
              }}
              maxDigits={3}
              error={errors.beforeLevel}
            />
          </div>

          <footer className="flex flex-col gap-2 border-t border-border px-4 py-4">
            <p className="font-mono text-[10px] tracking-[0.1em] text-muted-foreground uppercase">
              {canNextBefore ? 'Ready for the after reading' : 'Photo and level are both needed'}
            </p>
            <Button size="lg" block className="h-14" onClick={handleNextFromBefore} disabled={!canNextBefore}>
              Next · after reading
            </Button>
            <Button variant="ghost" block className="h-12" onClick={() => setStep('vendor')}>
              <ArrowLeft aria-hidden="true" />
              Back to vendor &amp; bill
            </Button>
          </footer>
        </section>
      ) : null}

      {!queued && step === 'after' && selectedVendor && billedParsed !== null && beforeParsed !== null ? (
        <section className="border border-border bg-card text-card-foreground">
          <header className="border-b border-border px-4 py-3">
            <h2 ref={headingRef} tabIndex={-1} className="text-base font-semibold outline-none">
              {STEPS[2].title}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              When the tanker stops, read the gauge again and photograph it.
            </p>
          </header>

          <div className="flex flex-col gap-5 px-4 py-4">
            <SummaryStrip vendorName={selectedVendor.name} billedL={billedParsed} beforeCm={beforeParsed} />

            <PhotoCapture
              id="after-photo"
              phase="after"
              photo={afterPhoto}
              busy={busy === 'after'}
              error={photoError}
              onSelect={(file) => handlePhoto('after', file)}
              onClear={() => clearPhoto('after')}
            />

            <ReadingInput
              id="after-level"
              label="After level"
              unit="cm"
              hint={`Was ${formatCm(beforeParsed)} before`}
              value={afterLevel}
              onChange={(next) => {
                setAfterLevel(next)
                setErrors((current) => ({ ...current, afterLevel: undefined }))
              }}
              maxDigits={3}
              error={errors.afterLevel}
            />

            {levelNotRising ? (
              <Notice tone="warn" className="text-[13px]">
                The after level is not above the before level ({formatCm(beforeParsed)}). You can still finish, but
                this delivery will be flagged for the treasurer to review.
              </Notice>
            ) : null}

            {submitError ? <Notice tone="error">{submitError}</Notice> : null}
          </div>

          <footer className="flex flex-col gap-2 border-t border-border px-4 py-4">
            <p className="font-mono text-[10px] tracking-[0.1em] text-muted-foreground uppercase">
              {canFinish
                ? pumpOff
                  ? 'Both readings ready · saved on submit'
                  : 'Ready · will be flagged for review (pump not confirmed)'
                : 'Photo and level are both needed'}
            </p>
            <Button
              size="lg"
              block
              className="h-14"
              onClick={() => void handleFinish()}
              disabled={!canFinish}
              aria-busy={submitting}
            >
              {submitting ? <Spinner label="Saving delivery" /> : null}
              {submitting ? 'Saving delivery…' : 'Finish delivery'}
            </Button>
            <Button variant="ghost" block className="h-12" onClick={() => setStep('before')} disabled={submitting}>
              <ArrowLeft aria-hidden="true" />
              Back to before reading
            </Button>
          </footer>
        </section>
      ) : null}
    </Shell>
  )
}
