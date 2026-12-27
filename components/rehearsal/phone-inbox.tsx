'use client'

import { BatteryMedium, Signal, Wifi } from 'lucide-react'

import { formatLitres, formatPct } from '@/lib/format'
import { RULE_SHORTFALL_PCT } from '@/lib/calc'

interface ReceiptSummary {
  billedL: number
  receivedL: number
  shortL: number
  shortPct: number
}

interface PhoneInboxProps {
  vendorName: string
  receipt: ReceiptSummary | null
  showReceipt: boolean
  /** Ink stamp shown in the empty inbox once the rehearsal has an outcome with no receipt. */
  stamp: string | null
}

function EmptyInbox({ stamp }: { stamp: string | null }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-10 text-center">
      <div className="w-full space-y-2.5" aria-hidden="true">
        <div className="h-px bg-border" />
        <div className="mx-auto h-px w-4/5 bg-border/80" />
        <div className="mx-auto h-px w-3/5 bg-border/60" />
      </div>
      <p className="font-mono text-[10px] tracking-[0.16em] text-muted-foreground uppercase">No receipts yet</p>
      <p className="max-w-[12rem] text-[12px] leading-snug text-muted-foreground">
        A receipt lands here when a delivery is short by more than {RULE_SHORTFALL_PCT}%.
      </p>
      {stamp ? (
        <span className="mt-2 inline-flex -rotate-3 items-center border-2 border-border px-2.5 py-1.5 font-mono text-[10px] font-semibold tracking-[0.18em] text-muted-foreground uppercase">
          {stamp}
        </span>
      ) : null}
    </div>
  )
}

function ReceiptMessage({ receipt }: { receipt: ReceiptSummary }) {
  return (
    <article className="animate-in fade-in-0 slide-in-from-top-2 border-b border-border bg-card p-4 duration-500 motion-reduce:animate-none">
      <div className="flex items-start gap-2.5">
        <span
          className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary font-mono text-[10px] font-semibold text-primary-foreground"
          aria-hidden="true"
        >
          TP
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[13px] leading-none font-semibold">TankerProof</span>
            <span className="font-mono text-[10px] text-muted-foreground">09:41</span>
          </div>
          <p className="mt-1.5 text-[13px] leading-snug font-medium text-balance">
            Delivery receipt · {formatLitres(receipt.shortL)} short
          </p>

          <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2">
            <div>
              <dt className="font-mono text-[9px] tracking-[0.12em] text-muted-foreground uppercase">Billed</dt>
              <dd className="tabular font-mono text-[13px] font-medium">{formatLitres(receipt.billedL)}</dd>
            </div>
            <div>
              <dt className="font-mono text-[9px] tracking-[0.12em] text-muted-foreground uppercase">Received</dt>
              <dd className="tabular font-mono text-[13px] font-medium">{formatLitres(receipt.receivedL)}</dd>
            </div>
          </dl>

          <p className="mt-2.5 text-[12px] leading-snug text-destructive">
            {formatPct(receipt.shortPct)} below the bill · over the {RULE_SHORTFALL_PCT}% tolerance
          </p>

          <div className="mt-3.5 flex items-center gap-2">
            <span className="inline-flex h-7 items-center rounded-[2px] bg-destructive px-2 font-mono text-[9px] tracking-[0.12em] text-destructive-foreground uppercase">
              Accept
            </span>
            <span className="inline-flex h-7 items-center rounded-[2px] border border-border px-2 font-mono text-[9px] tracking-[0.12em] text-muted-foreground uppercase">
              Dispute
            </span>
            <span className="ml-auto font-mono text-[9px] tracking-[0.1em] text-primary uppercase">Open →</span>
          </div>
        </div>
      </div>
    </article>
  )
}

export function PhoneInbox({ vendorName, receipt, showReceipt, stamp }: PhoneInboxProps) {
  const hasReceipt = showReceipt && receipt !== null

  return (
    <div className="mx-auto w-full max-w-[300px]">
      <div className="rounded-[2.5rem] border border-foreground/80 bg-card p-2.5 shadow-[0_24px_60px_-30px_rgba(0,0,0,0.5)]">
        <div className="overflow-hidden rounded-[2rem] border border-border bg-background">
          <div className="flex items-center justify-between px-5 pt-3 pb-1.5 font-mono text-[11px] font-medium">
            <span>09:41</span>
            <span className="flex items-center gap-1" aria-hidden="true">
              <Signal className="size-3" />
              <Wifi className="size-3" />
              <BatteryMedium className="size-4" />
            </span>
          </div>

          <div className="flex items-end justify-between gap-3 border-b border-border px-4 pt-1 pb-3">
            <div className="min-w-0">
              <p className="text-lg leading-none font-semibold tracking-tight">Inbox</p>
              <p className="mt-1.5 truncate font-mono text-[9px] tracking-[0.12em] text-muted-foreground uppercase">
                {vendorName} · vendor
              </p>
            </div>
            <span className="tabular font-mono text-[11px] text-muted-foreground">
              {hasReceipt ? '1 new' : '0 new'}
            </span>
          </div>

          <div className="flex min-h-[350px] flex-col" aria-live="polite">
            {hasReceipt && receipt ? <ReceiptMessage receipt={receipt} /> : <EmptyInbox stamp={stamp} />}
          </div>

          <div className="flex justify-center py-2.5" aria-hidden="true">
            <div className="h-1 w-24 rounded-full bg-border" />
          </div>
        </div>
      </div>
    </div>
  )
}
