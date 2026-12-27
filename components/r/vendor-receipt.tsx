'use client'

import { Check } from 'lucide-react'
import { useState } from 'react'
import useSWR from 'swr'

import { CheckList } from '@/components/check-list'
import { Button, MonoLabel, Notice, Spinner, StatusChip, buttonStyles, inputStyles } from '@/components/controls'
import { Photo } from '@/components/photo'
import { ApiError, api } from '@/lib/api'
import { RULE_SHORTFALL_PCT, evaluateChecks } from '@/lib/calc'
import { errorMessage } from '@/lib/errors'
import {
  formatCm,
  formatDate,
  formatDateTime,
  formatLitres,
  formatMetres,
  formatNumber,
  formatPct,
} from '@/lib/format'
import type { DeliveryDetail } from '@/lib/types'
import { cn } from '@/lib/utils'

function receiptDate(delivery: DeliveryDetail): string | null {
  return delivery.beforeAt ?? delivery.afterAt ?? delivery.billedAt
}

function reviewReason(delivery: DeliveryDetail): string {
  if (!delivery.pumpOff) return 'the pump was not confirmed off before the reading'
  if (delivery.afterCm <= delivery.beforeCm) return 'the after level is not above the before level'
  if (delivery.receivedL > delivery.billedL * 1.05) return 'the received volume is more than 5% above the bill'
  return 'the reading needs a second look'
}

interface Summary {
  headline: string
  sentence: string
  tone: 'danger' | 'ok' | 'neutral'
}

function summarize(delivery: DeliveryDetail): Summary {
  if (!delivery.afterAt) {
    return {
      headline: 'Readings in progress',
      sentence: 'The society has not finished measuring this delivery yet. Check back shortly.',
      tone: 'neutral',
    }
  }
  if (delivery.status === 'needs_review') {
    return {
      headline: `Held for review · ${formatLitres(Math.max(0, delivery.shortL))} short`,
      sentence: `The society flagged this reading for review because ${reviewReason(delivery)}. No receipt is due until that check is done.`,
      tone: 'danger',
    }
  }
  if (delivery.shortPct > RULE_SHORTFALL_PCT) {
    return {
      headline: `Short by ${formatLitres(Math.max(0, delivery.shortL))} · ${formatPct(delivery.shortPct)}`,
      sentence: `The society's rule asks for a receipt whenever a delivery is short by more than ${RULE_SHORTFALL_PCT}% of the bill.`,
      tone: 'danger',
    }
  }
  return {
    headline:
      delivery.shortPct > 0
        ? `Within ${RULE_SHORTFALL_PCT}% · ${formatPct(delivery.shortPct)} short`
        : `Within ${RULE_SHORTFALL_PCT}% · matches the bill`,
    sentence: `The society's rule asks for a receipt only when a delivery is short by more than ${RULE_SHORTFALL_PCT}% of the bill.`,
    tone: 'ok',
  }
}

function BrandMark() {
  return (
    <span className="flex items-center gap-2.5">
      <svg viewBox="0 0 20 20" className="size-5" aria-hidden="true">
        <rect x="1" y="1" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="M1.8 11.6c2.8-.9 4.6.8 7.3.1 2.7-.7 4.8.5 8.1-.5v7H1.8z" fill="var(--primary)" />
        <path d="M5 4.2v3M9 4.2v2M13 4.2v3" stroke="currentColor" strokeWidth="1.3" />
      </svg>
      <span className="font-mono text-[13px] font-semibold tracking-[0.2em]">TANKERPROOF</span>
    </span>
  )
}

function ReceiptSkeleton() {
  return (
    <div aria-hidden="true">
      <span className="sr-only" role="status">
        Opening receipt
      </span>
      <div className="h-4 w-40 animate-pulse bg-muted motion-reduce:animate-none" />
      <div className="mt-4 h-10 w-64 animate-pulse bg-muted motion-reduce:animate-none" />
      <div className="mt-6 h-56 animate-pulse border border-border bg-card motion-reduce:animate-none" />
      <div className="mt-5 h-80 animate-pulse border border-border bg-card motion-reduce:animate-none" />
    </div>
  )
}

export function VendorReceipt({ token }: { token: string }) {
  const query = useSWR(['receipt', token], () => api.getSharedReceipt(token), {
    revalidateOnFocus: false,
    shouldRetryOnError: false,
  })

  const [note, setNote] = useState('')
  const [actionBusy, setActionBusy] = useState<'accept' | 'dispute' | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  async function reply(action: 'accept' | 'dispute') {
    setActionError(null)
    const cleanNote = note.trim()
    if (action === 'dispute' && cleanNote.length < 3) {
      setActionError('Add a short note so the society can follow up on the dispute.')
      return
    }
    setActionBusy(action)
    try {
      const updated = await api.respondSharedReceipt(token, { action, note: cleanNote })
      await query.mutate(updated, { revalidate: false })
    } catch (caught) {
      setActionError(errorMessage(caught, 'Your reply could not be sent. Check your connection and try again.'))
      if (caught instanceof ApiError && caught.status === 409) void query.mutate()
    } finally {
      setActionBusy(null)
    }
  }

  const receipt = query.data
  const delivery = receipt?.delivery
  const date = delivery ? receiptDate(delivery) : null

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col px-4 py-6 md:px-6 md:py-10">
      <div className="flex items-center justify-between gap-4 border-b border-border pb-4">
        <BrandMark />
        <MonoLabel>Vendor receipt</MonoLabel>
      </div>

      {query.isLoading && !receipt ? <ReceiptSkeleton /> : null}

      {query.error && !receipt ? (
        <section className="mt-8 border border-border bg-card px-4 py-6">
          {query.error instanceof ApiError && query.error.status === 404 ? (
            <>
              <MonoLabel className="text-foreground">Receipt link</MonoLabel>
              <h1 className="mt-2 text-2xl font-semibold tracking-tight">This receipt link is not valid</h1>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                Check the link the society sent you, or ask them to share it again. Each receipt has its own private
                link.
              </p>
            </>
          ) : (
            <>
              <MonoLabel className="text-foreground">Receipt link</MonoLabel>
              <h1 className="mt-2 text-2xl font-semibold tracking-tight">The receipt could not be opened</h1>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                {errorMessage(query.error, 'Check your connection and try again.')}
              </p>
              <Button
                className="mt-4"
                onClick={() => void query.mutate()}
                disabled={query.isValidating}
                aria-busy={query.isValidating}
              >
                {query.isValidating ? <Spinner label="Retrying" /> : null}
                Try again
              </Button>
            </>
          )}
          <p className="mt-5">
            <a
              href="/"
              className="font-mono text-[11px] tracking-[0.12em] text-primary uppercase underline-offset-4 hover:underline"
            >
              What is TankerProof?
            </a>
          </p>
        </section>
      ) : null}

      {receipt && delivery ? (
        <>
          <header className="mt-6">
            <MonoLabel className="text-foreground">
              Delivery receipt{date ? ` · ${formatDate(date)}` : ''}
            </MonoLabel>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight text-balance md:text-4xl">
              {delivery.societyName}
            </h1>
            <p className="mt-1.5 text-sm text-muted-foreground">
              Issued to {delivery.vendorName} · ref <span className="font-mono text-xs">{delivery.id}</span>
            </p>
          </header>

          {(() => {
            const summary = summarize(delivery)
            return (
              <section className="mt-6 border border-border bg-card text-card-foreground" aria-labelledby="vendor-measure">
                <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
                  <h2 id="vendor-measure" className="font-mono text-[10px] font-medium tracking-[0.16em] uppercase">
                    Measured in the society tank
                  </h2>
                  <StatusChip status={delivery.status} />
                </div>
                <div className="px-4 py-4 md:px-5 md:py-5">
                  <dl className="grid gap-5 sm:grid-cols-2">
                    <div>
                      <dt className="font-mono text-[10px] tracking-[0.14em] text-muted-foreground uppercase">
                        Billed by you
                      </dt>
                      <dd className="mt-1.5 flex items-baseline gap-2">
                        <span className="tabular font-mono text-4xl leading-none font-semibold tracking-tight">
                          {formatNumber(delivery.billedL)}
                        </span>
                        <span className="font-mono text-sm text-muted-foreground">L</span>
                      </dd>
                    </div>
                    <div>
                      <dt className="font-mono text-[10px] tracking-[0.14em] text-muted-foreground uppercase">
                        Received in the tank
                      </dt>
                      <dd className="mt-1.5 flex items-baseline gap-2">
                        <span className="tabular font-mono text-4xl leading-none font-semibold tracking-tight">
                          {delivery.afterAt ? formatNumber(delivery.receivedL) : '—'}
                        </span>
                        <span className="font-mono text-sm text-muted-foreground">L</span>
                      </dd>
                    </div>
                  </dl>

                  <div
                    className={cn(
                      'mt-5 border-l-2 py-0.5 pl-3.5',
                      summary.tone === 'danger'
                        ? 'border-destructive'
                        : summary.tone === 'ok'
                          ? 'border-primary'
                          : 'border-border',
                    )}
                  >
                    <p
                      className={cn(
                        'tabular font-mono text-xl leading-snug font-semibold',
                        summary.tone === 'danger' && 'text-destructive',
                      )}
                    >
                      {summary.headline}
                    </p>
                    <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{summary.sentence}</p>
                  </div>

                  {delivery.afterAt ? (
                    <p className="mt-4 border-t border-border pt-3 font-mono text-[11px] leading-relaxed text-muted-foreground">
                      {formatMetres(delivery.tankLengthM)} × {formatMetres(delivery.tankWidthM)} × ({delivery.afterCm} −{' '}
                      {delivery.beforeCm}) cm ÷ 100 × 1000 = {formatNumber(delivery.receivedL)} L
                    </p>
                  ) : null}
                </div>
              </section>
            )
          })()}

          {delivery.afterAt ? (
            <>
              <section className="mt-5 border border-border bg-card text-card-foreground" aria-labelledby="vendor-evidence">
                <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
                  <h2 id="vendor-evidence" className="font-mono text-[10px] font-medium tracking-[0.16em] uppercase">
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
                        {delivery.beforeAt ? formatDateTime(delivery.beforeAt) : 'Time not recorded'}
                      </p>
                    </figcaption>
                  </figure>
                  <figure className="min-w-0">
                    <Photo
                      src={delivery.afterPhotoUrl}
                      alt={`After reading: tank gauge at ${formatCm(delivery.afterCm)}`}
                      className="aspect-[4/3] w-full border border-border"
                    />
                    <figcaption className="mt-2.5">
                      <div className="flex items-baseline justify-between gap-3">
                        <MonoLabel className="text-foreground">After</MonoLabel>
                        <span className="tabular font-mono text-lg leading-none font-semibold">
                          {formatCm(delivery.afterCm)}
                        </span>
                      </div>
                      <p className="mt-1.5 font-mono text-[10px] tracking-[0.08em] text-muted-foreground uppercase">
                        {delivery.afterAt ? formatDateTime(delivery.afterAt) : 'Time not recorded'}
                      </p>
                    </figcaption>
                  </figure>
                </div>
              </section>

              <section className="mt-5 border border-border bg-card text-card-foreground" aria-labelledby="vendor-checks">
                <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
                  <h2 id="vendor-checks" className="font-mono text-[10px] font-medium tracking-[0.16em] uppercase">
                    Checks the society ran
                  </h2>
                  <MonoLabel>
                    {delivery.pumpOff ? 'Pump off confirmed' : 'Pump not confirmed'}
                  </MonoLabel>
                </div>
                <div className="px-4 py-1.5">
                  <CheckList
                    checks={evaluateChecks({
                      pumpOff: delivery.pumpOff,
                      beforeCm: delivery.beforeCm,
                      afterCm: delivery.afterCm,
                      billedL: delivery.billedL,
                      receivedL: delivery.receivedL,
                      shortPct: delivery.shortPct,
                    })}
                    className="border-t-0"
                  />
                </div>
              </section>
            </>
          ) : null}

          {/* Reply */}
          <section className="mt-5 border border-border bg-card text-card-foreground" aria-labelledby="vendor-reply">
            <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
              <h2 id="vendor-reply" className="font-mono text-[10px] font-medium tracking-[0.16em] uppercase">
                Your reply
              </h2>
              <MonoLabel>{receipt.canRespond ? 'One use only' : 'Closed'}</MonoLabel>
            </div>

            {delivery.vendorReply ? (
              <div className="flex flex-col gap-2 px-4 py-4">
                <p
                  className={cn(
                    'font-mono text-[11px] font-medium tracking-[0.12em] uppercase',
                    delivery.vendorReply.action === 'dispute' ? 'text-destructive' : 'text-primary',
                  )}
                >
                  {delivery.vendorReply.action === 'accept' ? 'Receipt accepted' : 'Receipt disputed'}
                </p>
                <p className="text-sm leading-relaxed">
                  {delivery.vendorReply.note || 'No note was added.'}
                </p>
                <p className="font-mono text-[10px] tracking-[0.08em] text-muted-foreground uppercase">
                  Answered {formatDateTime(delivery.vendorReply.at)} · link closed
                </p>
                <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                  This receipt has been answered once and can no longer be changed.
                </p>
              </div>
            ) : receipt.canRespond ? (
              <div className="flex flex-col gap-4 px-4 py-4">
                <p className="text-sm leading-relaxed text-muted-foreground">
                  Accept the receipt, or dispute it with a short note. This link works once — your answer is final.
                </p>
                <div>
                  <label
                    htmlFor="reply-note"
                    className="font-mono text-[10px] leading-none font-medium tracking-[0.14em] text-muted-foreground uppercase"
                  >
                    Note <span className="normal-case">(required to dispute)</span>
                  </label>
                  <textarea
                    id="reply-note"
                    rows={3}
                    maxLength={280}
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                    placeholder="e.g. Our slip shows 7,440 L — the gauge was read before the tank settled."
                    className={cn(inputStyles, 'mt-2 h-auto resize-y py-2.5 font-sans text-sm leading-relaxed')}
                  />
                  <p className="tabular mt-1 text-right font-mono text-[10px] text-muted-foreground">
                    {note.length}/280
                  </p>
                </div>

                {actionError ? <Notice tone="error">{actionError}</Notice> : null}

                <div className="grid gap-2 sm:grid-cols-2">
                  <Button
                    size="lg"
                    className="h-14"
                    onClick={() => void reply('accept')}
                    disabled={actionBusy !== null}
                    aria-busy={actionBusy === 'accept'}
                  >
                    {actionBusy === 'accept' ? <Spinner label="Sending acceptance" /> : <Check aria-hidden="true" />}
                    {actionBusy === 'accept' ? 'Sending…' : 'Accept receipt'}
                  </Button>
                  <Button
                    variant="dangerOutline"
                    size="lg"
                    className="h-14"
                    onClick={() => void reply('dispute')}
                    disabled={actionBusy !== null}
                    aria-busy={actionBusy === 'dispute'}
                  >
                    {actionBusy === 'dispute' ? <Spinner label="Sending dispute" /> : null}
                    {actionBusy === 'dispute' ? 'Sending…' : 'Dispute receipt'}
                  </Button>
                </div>
              </div>
            ) : (
              <p className="px-4 py-4 text-sm leading-relaxed text-muted-foreground">
                Waiting for the society to finish the readings. This page opens for a reply once both readings are
                saved.
              </p>
            )}
          </section>

          <footer className="mt-8 border-t border-border pt-4 font-mono text-[10px] leading-relaxed tracking-[0.1em] text-muted-foreground uppercase">
            Sent by {delivery.societyName} with TankerProof · short by more than {RULE_SHORTFALL_PCT}% = receipt to
            vendor
          </footer>
        </>
      ) : null}

      <p className="mt-6">
        <a href="/" className={buttonStyles({ variant: 'ghost', size: 'sm', className: '-ml-2' })}>
          How TankerProof measures a tanker
        </a>
      </p>
    </main>
  )
}
