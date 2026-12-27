'use client'

import { ArrowLeft, Check, Copy, ExternalLink } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useState, type FormEvent } from 'react'
import useSWR from 'swr'

import { CheckList } from '@/components/check-list'
import {
  Button,
  Field,
  MonoLabel,
  Notice,
  Shell,
  Spinner,
  StatusChip,
  buttonStyles,
  inputStyles,
} from '@/components/controls'
import { Photo } from '@/components/photo'
import { useRequireSession } from '@/components/session'
import { ApiError, api } from '@/lib/api'
import { MAX_BILLED_L, MIN_BILLED_L, RULE_SHORTFALL_PCT, evaluateChecks } from '@/lib/calc'
import { errorMessage } from '@/lib/errors'
import {
  formatCm,
  formatDateTime,
  formatLitres,
  formatMetres,
  formatNumber,
  formatPct,
} from '@/lib/format'
import type { DeliveryDetail } from '@/lib/types'
import { cn } from '@/lib/utils'

function reviewReason(delivery: DeliveryDetail): string {
  if (!delivery.pumpOff) return 'The pump was not confirmed off before the reading.'
  if (delivery.afterCm <= delivery.beforeCm) return 'The after level is not above the before level.'
  if (delivery.receivedL > delivery.billedL * 1.05) return 'The received volume is more than 5% above the bill.'
  return 'The reading needs a second look.'
}

function verdictOf(delivery: DeliveryDetail): { text: string; tone: 'danger' | 'ok' | 'neutral' } {
  if (!delivery.afterAt) {
    return {
      tone: 'neutral',
      text: 'Waiting for the after reading. The receipt is raised once both readings are in.',
    }
  }
  switch (delivery.status) {
    case 'short':
      return {
        tone: 'danger',
        text: `Short by ${formatLitres(Math.max(0, delivery.shortL))} (${formatPct(delivery.shortPct)}) — over the ${RULE_SHORTFALL_PCT}% tolerance. Receipt to vendor.`,
      }
    case 'ok':
      return {
        tone: 'ok',
        text: `Within the ${RULE_SHORTFALL_PCT}% tolerance. No receipt raised.`,
      }
    case 'needs_review':
      return {
        tone: 'danger',
        text: `Flagged for treasurer review. ${reviewReason(delivery)}`,
      }
    case 'accepted':
      return { tone: 'ok', text: 'Vendor accepted the receipt. The shortfall is agreed.' }
    case 'disputed':
      return { tone: 'danger', text: 'Vendor disputes the receipt. Read their note below and follow up.' }
    default:
      return { tone: 'neutral', text: 'Reading in progress.' }
  }
}

function ResultSkeleton() {
  return (
    <Shell className="max-w-5xl">
      <span className="sr-only" role="status">
        Loading delivery
      </span>
      <div className="h-4 w-32 animate-pulse bg-muted motion-reduce:animate-none" aria-hidden="true" />
      <div className="mt-4 h-10 w-64 animate-pulse bg-muted motion-reduce:animate-none" aria-hidden="true" />
      <div className="mt-8 grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,340px)]" aria-hidden="true">
        <div className="flex flex-col gap-5">
          <div className="h-64 animate-pulse border border-border bg-card motion-reduce:animate-none" />
          <div className="h-72 animate-pulse border border-border bg-card motion-reduce:animate-none" />
        </div>
        <div className="flex flex-col gap-5">
          <div className="h-44 animate-pulse border border-border bg-card motion-reduce:animate-none" />
          <div className="h-52 animate-pulse border border-border bg-card motion-reduce:animate-none" />
        </div>
      </div>
    </Shell>
  )
}

export function DeliveryResult({ id }: { id: string }) {
  const { me, isLoading: sessionLoading, authorized } = useRequireSession()
  const query = useSWR(authorized ? ['delivery', id] : null, () => api.getDelivery(id), {
    revalidateOnFocus: true,
  })

  const [link, setLink] = useState<string | null>(null)
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'manual'>('idle')
  const [linkBusy, setLinkBusy] = useState(false)
  const [linkError, setLinkError] = useState<string | null>(null)

  const [editBilled, setEditBilled] = useState('')
  const [editStatus, setEditStatus] = useState<'ok' | 'short' | 'needs_review'>('needs_review')
  const [saveBusy, setSaveBusy] = useState(false)
  const [saveFeedback, setSaveFeedback] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)

  useEffect(() => {
    if (!query.data) return
    setEditBilled(String(query.data.billedL))
    if (query.data.status === 'ok' || query.data.status === 'short' || query.data.status === 'needs_review') {
      setEditStatus(query.data.status)
    }
  }, [query.data])

  if (sessionLoading || !authorized) {
    return (
      <Shell className="max-w-5xl">
        <div className="flex items-center gap-3 border border-border bg-card px-4 py-6 text-sm text-muted-foreground">
          <Spinner label="Checking access" />
          {sessionLoading ? 'Loading your account…' : 'Checking access…'}
        </div>
      </Shell>
    )
  }

  const backHref = me?.role === 'treasurer' ? '/dashboard' : '/record'
  const backLabel = me?.role === 'treasurer' ? 'Deliveries register' : 'Guard record'

  if (query.isLoading && !query.data) return <ResultSkeleton />

  if (query.error && !query.data) {
    const notFound = query.error instanceof ApiError && query.error.status === 404
    return (
      <Shell className="max-w-xl">
        <section className="border border-border bg-card px-4 py-6">
          <MonoLabel className="text-foreground">Delivery receipt</MonoLabel>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight">
            {notFound ? 'That delivery could not be found' : 'The receipt could not be loaded'}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            {notFound
              ? 'It may have been recorded in a different browser or the link may be incomplete.'
              : errorMessage(query.error, 'Check your connection and try again.')}
          </p>
          <div className="mt-4 flex flex-col gap-2 sm:flex-row">
            {!notFound ? (
              <Button onClick={() => void query.mutate()} disabled={query.isValidating}>
                {query.isValidating ? <Spinner label="Retrying" /> : null}
                Try again
              </Button>
            ) : null}
            <Link href={backHref} className={buttonStyles({ variant: 'outline' })}>
              <ArrowLeft aria-hidden="true" />
              {backLabel}
            </Link>
          </div>
        </section>
      </Shell>
    )
  }

  const delivery = query.data
  if (!delivery) return <ResultSkeleton />

  const readout = { receivedL: delivery.receivedL, shortL: delivery.shortL, shortPct: delivery.shortPct }
  const verdict = verdictOf(delivery)
  const checks = evaluateChecks({
    pumpOff: delivery.pumpOff,
    beforeCm: delivery.beforeCm,
    afterCm: delivery.afterCm,
    billedL: delivery.billedL,
    receivedL: delivery.receivedL,
    shortPct: delivery.shortPct,
  })
  const shortDue = delivery.shortL > 0 && delivery.status !== 'ok'

  async function copyVendorLink() {
    setLinkError(null)
    setLinkBusy(true)
    try {
      let absolute = link
      if (!absolute) {
        const receipt = await api.createReceipt(id)
        absolute = new URL(receipt.url, window.location.origin).toString()
        setLink(absolute)
      }
      try {
        await navigator.clipboard.writeText(absolute)
        setCopyState('copied')
        window.setTimeout(() => setCopyState('idle'), 2500)
      } catch {
        setCopyState('manual')
      }
    } catch (caught) {
      setLinkError(errorMessage(caught, 'The vendor link could not be created. Try again.'))
    } finally {
      setLinkBusy(false)
    }
  }

  async function handleTreasurerSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaveFeedback(null)
    const parsed = Math.round(Number(editBilled))
    if (!Number.isFinite(parsed) || parsed < MIN_BILLED_L || parsed > MAX_BILLED_L) {
      setSaveFeedback({
        tone: 'error',
        text: `Billed litres must be between ${MIN_BILLED_L} and ${MAX_BILLED_L}.`,
      })
      return
    }
    setSaveBusy(true)
    try {
      const payload: { billedL: number; status?: 'ok' | 'short' | 'needs_review' } = {
        billedL: parsed,
      }
      if (delivery?.afterAt) {
        payload.status = editStatus
      }
      const updated = await api.updateDelivery(id, payload)
      await query.mutate(updated, { revalidate: false })
      setSaveFeedback({
        tone: 'ok',
        text: 'Saved. Shortfall and percentages recalculated from the tank readings.',
      })
    } catch (caught) {
      setSaveFeedback({
        tone: 'error',
        text: caught instanceof ApiError ? caught.message : errorMessage(caught, 'Could not save changes.'),
      })
    } finally {
      setSaveBusy(false)
    }
  }

  return (
    <Shell className="max-w-5xl">
      <div className="mb-4">
        <Link href={backHref} className={buttonStyles({ variant: 'ghost', size: 'sm', className: '-ml-2' })}>
          <ArrowLeft aria-hidden="true" />
          {backLabel}
        </Link>
      </div>

      <header className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <MonoLabel className="text-foreground">Delivery receipt</MonoLabel>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-balance md:text-4xl">{delivery.vendorName}</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            {delivery.societyName} · billed {formatDateTime(delivery.billedAt)} · ref{' '}
            <span className="font-mono text-xs">{delivery.id}</span>
          </p>
        </div>
        <StatusChip status={delivery.status} className="h-7 px-2.5 text-[11px]" />
      </header>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,340px)]">
        <div className="flex flex-col gap-5">
          {/* Measurement */}
          <section className="border border-border bg-card text-card-foreground" aria-labelledby="result-measure">
            <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
              <h2 id="result-measure" className="font-mono text-[10px] font-medium tracking-[0.16em] uppercase">
                Measurement
              </h2>
              <MonoLabel>Litres from the tank</MonoLabel>
            </div>
            <div className="px-4 py-4 md:px-5 md:py-5">
              <p className="font-mono text-[10px] tracking-[0.16em] text-muted-foreground uppercase">Received</p>
              <p className="mt-1.5 flex items-baseline gap-2">
                <span className="tabular font-mono text-5xl leading-none font-semibold tracking-tight md:text-6xl">
                  {delivery.afterAt ? formatNumber(readout.receivedL) : '—'}
                </span>
                <span className="font-mono text-sm text-muted-foreground">L</span>
              </p>

              <dl className="mt-5 grid grid-cols-3 border-t border-border pt-4">
                <div>
                  <dt className="font-mono text-[10px] tracking-[0.14em] text-muted-foreground uppercase">Billed</dt>
                  <dd className="tabular mt-1.5 font-mono text-xl leading-none font-semibold">
                    {formatNumber(delivery.billedL)}
                    <span className="ml-1 font-mono text-xs font-normal text-muted-foreground">L</span>
                  </dd>
                </div>
                <div className="border-l border-border pl-4">
                  <dt className="font-mono text-[10px] tracking-[0.14em] text-muted-foreground uppercase">Shortfall</dt>
                  <dd
                    className={cn(
                      'tabular mt-1.5 font-mono text-xl leading-none font-semibold',
                      shortDue && 'text-destructive',
                    )}
                  >
                    {delivery.afterAt ? formatNumber(Math.max(0, readout.shortL)) : '—'}
                    {delivery.afterAt ? (
                      <span className="ml-1 font-mono text-xs font-normal text-muted-foreground">L</span>
                    ) : null}
                  </dd>
                </div>
                <div className="border-l border-border pl-4">
                  <dt className="font-mono text-[10px] tracking-[0.14em] text-muted-foreground uppercase">Short %</dt>
                  <dd
                    className={cn(
                      'tabular mt-1.5 font-mono text-xl leading-none font-semibold',
                      shortDue && 'text-destructive',
                    )}
                  >
                    {delivery.afterAt ? formatPct(Math.max(0, readout.shortPct)) : '—'}
                  </dd>
                </div>
              </dl>

              <p
                className={cn(
                  'mt-4 border-l-2 py-0.5 pl-3 text-sm leading-relaxed',
                  verdict.tone === 'danger'
                    ? 'border-destructive text-destructive'
                    : verdict.tone === 'ok'
                      ? 'border-primary'
                      : 'border-border text-muted-foreground',
                )}
              >
                {verdict.text}
              </p>

              {delivery.afterAt ? (
                <p className="mt-4 border-t border-border pt-3 font-mono text-[11px] leading-relaxed text-muted-foreground">
                  {formatMetres(delivery.tankLengthM)} × {formatMetres(delivery.tankWidthM)} × ({delivery.afterCm} −{' '}
                  {delivery.beforeCm}) cm ÷ 100 × 1000 = {formatNumber(readout.receivedL)} L
                </p>
              ) : null}
            </div>
          </section>

          {/* Photos */}
          <section className="border border-border bg-card text-card-foreground" aria-labelledby="result-evidence">
            <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
              <h2 id="result-evidence" className="font-mono text-[10px] font-medium tracking-[0.16em] uppercase">
                Evidence · two photos
              </h2>
              <MonoLabel>Time-stamped</MonoLabel>
            </div>
            <div className="grid gap-5 px-4 py-4 sm:grid-cols-2">
              <figure className="min-w-0">
                <Photo
                  src={delivery.beforePhotoUrl}
                  alt={`Before reading: tank gauge at ${formatCm(delivery.beforeCm)}`}
                  className="aspect-[4/3] w-full border border-border"
                />
                <figcaption className="mt-2.5">
                  <div className="flex items-baseline justify-between gap-3">
                    <MonoLabel className="text-foreground">Before</MonoLabel>
                    <span className="tabular font-mono text-lg leading-none font-semibold">
                      {formatCm(delivery.beforeCm)}
                    </span>
                  </div>
                  <p className="mt-1.5 font-mono text-[10px] tracking-[0.08em] text-muted-foreground uppercase">
                    {delivery.beforeAt ? formatDateTime(delivery.beforeAt) : 'Not captured yet'}
                  </p>
                </figcaption>
              </figure>

              <figure className="min-w-0">
                {delivery.afterAt ? (
                  <Photo
                    src={delivery.afterPhotoUrl}
                    alt={`After reading: tank gauge at ${formatCm(delivery.afterCm)}`}
                    className="aspect-[4/3] w-full border border-border"
                  />
                ) : (
                  <div className="flex aspect-[4/3] w-full items-center justify-center border border-dashed border-input bg-background px-4 text-center font-mono text-[10px] tracking-[0.14em] text-muted-foreground uppercase">
                    Awaiting after photo
                  </div>
                )}
                <figcaption className="mt-2.5">
                  <div className="flex items-baseline justify-between gap-3">
                    <MonoLabel className="text-foreground">After</MonoLabel>
                    <span className="tabular font-mono text-lg leading-none font-semibold">
                      {delivery.afterAt ? formatCm(delivery.afterCm) : '—'}
                    </span>
                  </div>
                  <p className="mt-1.5 font-mono text-[10px] tracking-[0.08em] text-muted-foreground uppercase">
                    {delivery.afterAt ? formatDateTime(delivery.afterAt) : 'After reading not saved yet'}
                  </p>
                </figcaption>
              </figure>
            </div>
          </section>
        </div>

        <div className="flex flex-col gap-5">
          {/* Vendor link */}
          <section className="border border-border bg-card text-card-foreground" aria-labelledby="result-vendor-link">
            <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
              <h2 id="result-vendor-link" className="font-mono text-[10px] font-medium tracking-[0.16em] uppercase">
                Vendor receipt
              </h2>
              <MonoLabel>
                {delivery.vendorReply ? 'Answered' : delivery.afterAt ? 'Awaiting reply' : 'Not ready'}
              </MonoLabel>
            </div>
            <div className="flex flex-col gap-3 px-4 py-4">
              {delivery.vendorReply ? (
                <div className="border border-border bg-background px-3 py-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                    <span
                      className={cn(
                        'font-mono text-[10px] font-medium tracking-[0.12em] uppercase',
                        delivery.vendorReply.action === 'dispute' ? 'text-destructive' : 'text-primary',
                      )}
                    >
                      {delivery.vendorReply.action === 'accept' ? 'Accepted by vendor' : 'Disputed by vendor'}
                    </span>
                    <span className="font-mono text-[10px] text-muted-foreground">
                      {formatDateTime(delivery.vendorReply.at)}
                    </span>
                  </div>
                  {delivery.vendorReply.note ? (
                    <p className="mt-1.5 text-sm leading-relaxed">{delivery.vendorReply.note}</p>
                  ) : (
                    <p className="mt-1.5 text-sm text-muted-foreground">No note was added.</p>
                  )}
                </div>
              ) : null}

              {delivery.afterAt ? (
                <>
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    The vendor needs no account. The link works once — for one accept or dispute.
                  </p>
                  <Button
                    variant={link ? 'outline' : 'primary'}
                    block
                    onClick={() => void copyVendorLink()}
                    disabled={linkBusy}
                    aria-busy={linkBusy}
                  >
                    {linkBusy ? (
                      <Spinner label="Preparing vendor link" />
                    ) : copyState === 'copied' ? (
                      <Check aria-hidden="true" />
                    ) : (
                      <Copy aria-hidden="true" />
                    )}
                    {linkBusy
                      ? 'Preparing link…'
                      : copyState === 'copied'
                        ? 'Link copied'
                        : delivery.vendorReply
                          ? 'Copy vendor link (closed)'
                          : 'Copy vendor link'}
                  </Button>
                  <p className="sr-only" role="status">
                    {copyState === 'copied' ? 'Vendor link copied to clipboard.' : ''}
                  </p>

                  {link ? (
                    <div>
                      <label htmlFor="vendor-link" className="sr-only">
                        Vendor receipt link
                      </label>
                      <div className="flex gap-2">
                        <input
                          id="vendor-link"
                          readOnly
                          value={link}
                          onFocus={(event) => event.currentTarget.select()}
                          className={cn(inputStyles, 'h-11 min-w-0 flex-1 text-xs')}
                        />
                        <a
                          href={link}
                          target="_blank"
                          rel="noreferrer"
                          aria-label="Open the vendor receipt in a new tab"
                          title="Open the vendor receipt"
                          className={buttonStyles({ variant: 'outline', size: 'icon' })}
                        >
                          <ExternalLink aria-hidden="true" />
                        </a>
                      </div>
                      {copyState === 'manual' ? (
                        <p className="mt-1.5 text-xs leading-relaxed text-destructive">
                          Automatic copy was blocked. Select the link above and copy it.
                        </p>
                      ) : null}
                      <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                        Open it in a new tab to see exactly what the vendor sees.
                      </p>
                    </div>
                  ) : null}

                  {linkError ? <Notice tone="error">{linkError}</Notice> : null}
                </>
              ) : (
                <p className="text-sm leading-relaxed text-muted-foreground">
                  Available once the guard saves the after reading.
                </p>
              )}
            </div>
          </section>

          {/* Checks */}
          {delivery.afterAt ? (
            <section className="border border-border bg-card text-card-foreground" aria-labelledby="result-checks">
              <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
                <h2 id="result-checks" className="font-mono text-[10px] font-medium tracking-[0.16em] uppercase">
                  Checks
                </h2>
                <MonoLabel>
                  {checks.filter((check) => check.pass).length}/{checks.length} passed
                </MonoLabel>
              </div>
              <div className="px-4 py-1.5">
                <CheckList checks={checks} className="border-t-0" />
              </div>
            </section>
          ) : null}

          {/* Treasurer controls */}
          {me?.role === 'treasurer' ? (
            <section className="border border-border bg-card text-card-foreground" aria-labelledby="result-treasurer">
              <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
                <h2 id="result-treasurer" className="font-mono text-[10px] font-medium tracking-[0.16em] uppercase">
                  Treasurer controls
                </h2>
                <MonoLabel>{delivery.vendorReply ? 'Locked' : 'Editable'}</MonoLabel>
              </div>
              <div className="px-4 py-4">
                {delivery.vendorReply ? (
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    The vendor has already answered this receipt, so billed litres and status are permanently locked.
                  </p>
                ) : (
                  <form onSubmit={handleTreasurerSave} className="flex flex-col gap-3">
                    <Field id="edit-billed-l" label="Billed litres" hint={`${MIN_BILLED_L}–${MAX_BILLED_L}`}>
                      <input
                        id="edit-billed-l"
                        type="number"
                        min={MIN_BILLED_L}
                        max={MAX_BILLED_L}
                        step={100}
                        value={editBilled}
                        onChange={(e) => setEditBilled(e.target.value)}
                        className={cn(inputStyles, 'tabular')}
                        required
                      />
                    </Field>
                    {delivery.afterAt ? (
                      <Field id="edit-status" label="Status">
                        <select
                          id="edit-status"
                          value={editStatus}
                          onChange={(e) => setEditStatus(e.target.value as 'ok' | 'short' | 'needs_review')}
                          className={inputStyles}
                        >
                          <option value="needs_review">Needs review</option>
                          <option value="short">Short</option>
                          <option value="ok">OK</option>
                        </select>
                      </Field>
                    ) : (
                      <p className="font-mono text-[10px] text-muted-foreground">
                        Status unlocks once the guard saves the after reading.
                      </p>
                    )}
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      Guard level readings and photos stay locked. Saving recomputes shortfall on the server.
                    </p>
                    {saveFeedback ? <Notice tone={saveFeedback.tone}>{saveFeedback.text}</Notice> : null}
                    <Button type="submit" disabled={saveBusy} block>
                      {saveBusy ? <Spinner label="Saving" /> : <Check aria-hidden="true" />}
                      {saveBusy ? 'Saving…' : 'Save changes'}
                    </Button>
                  </form>
                )}
              </div>
            </section>
          ) : null}

          {/* Details */}
          <section className="border border-border bg-card text-card-foreground" aria-labelledby="result-details">
            <div className="border-b border-border px-4 py-3">
              <h2 id="result-details" className="font-mono text-[10px] font-medium tracking-[0.16em] uppercase">
                Details
              </h2>
            </div>
            <dl className="divide-y divide-border/60 px-4 py-1 text-sm">
              <div className="flex items-center justify-between gap-3 py-2">
                <dt className="font-mono text-[10px] tracking-[0.12em] text-muted-foreground uppercase">Society</dt>
                <dd className="text-right font-medium">{delivery.societyName}</dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-2">
                <dt className="font-mono text-[10px] tracking-[0.12em] text-muted-foreground uppercase">Tank</dt>
                <dd className="tabular text-right font-mono text-xs">
                  {formatMetres(delivery.tankLengthM)} × {formatMetres(delivery.tankWidthM)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-2">
                <dt className="font-mono text-[10px] tracking-[0.12em] text-muted-foreground uppercase">Pump off</dt>
                <dd
                  className={cn(
                    'text-right font-mono text-xs',
                    !delivery.pumpOff && 'font-medium text-destructive',
                  )}
                >
                  {delivery.pumpOff ? 'Confirmed' : 'Not confirmed'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-2">
                <dt className="font-mono text-[10px] tracking-[0.12em] text-muted-foreground uppercase">Reference</dt>
                <dd className="text-right font-mono text-xs">{delivery.id}</dd>
              </div>
            </dl>
          </section>
        </div>
      </div>

      <div className="mt-6 flex flex-col gap-2 sm:flex-row">
        {me?.role === 'guard' ? (
          <Link href="/record" className={buttonStyles({ size: 'lg' })}>
            Record another delivery
          </Link>
        ) : (
          <Link href="/dashboard" className={buttonStyles({ size: 'lg' })}>
            Back to register
          </Link>
        )}
        <Link href="/" className={buttonStyles({ variant: 'outline', size: 'lg' })}>
          Open the rehearsal
        </Link>
      </div>
    </Shell>
  )
}
