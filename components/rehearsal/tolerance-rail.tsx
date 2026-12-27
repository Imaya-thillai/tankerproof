'use client'

import { RULE_SHORTFALL_PCT, type ComputedStatus } from '@/lib/calc'
import { formatPct } from '@/lib/format'
import { cn } from '@/lib/utils'

const SCALE_MAX_PCT = 20
const THRESHOLD_POSITION = (RULE_SHORTFALL_PCT / SCALE_MAX_PCT) * 100

interface ToleranceRailProps {
  shortPct: number
  status: ComputedStatus
}

/** A scale from 0% to 20% missing, with the 5% rule marked where a receipt becomes due. */
export function ToleranceRail({ shortPct, status }: ToleranceRailProps) {
  const flagged = shortPct > RULE_SHORTFALL_PCT || status === 'needs_review'
  const rawPosition = (shortPct / SCALE_MAX_PCT) * 100
  const markerPosition = Math.min(100, Math.max(0, rawPosition))
  const labelPosition = Math.min(90, Math.max(10, markerPosition))

  return (
    <div
      role="img"
      aria-label={`Shortfall scale from 0 to ${SCALE_MAX_PCT} percent missing. Current shortfall ${formatPct(shortPct)}. Receipts start past the ${RULE_SHORTFALL_PCT} percent rule.`}
    >
      <div className="relative h-12">
        <div className="absolute top-0 -translate-x-1/2" style={{ left: `${labelPosition}%` }}>
          <span
            className={cn(
              'tabular inline-flex h-6 items-center rounded-[2px] px-1.5 font-mono text-[11px] font-semibold',
              flagged ? 'bg-destructive text-destructive-foreground' : 'bg-foreground text-background',
            )}
          >
            {formatPct(shortPct)}
          </span>
        </div>

        <div className="absolute inset-x-0 bottom-1 h-2 border border-border bg-card">
          <div className="absolute inset-y-0 left-0 bg-primary/25" style={{ width: `${THRESHOLD_POSITION}%` }} />
          <div
            className="hatch-short absolute inset-y-0 right-0 opacity-45"
            style={{ width: `${100 - THRESHOLD_POSITION}%` }}
          />
        </div>

        <div className="absolute bottom-0 h-4 w-px -translate-x-1/2 bg-foreground" style={{ left: `${THRESHOLD_POSITION}%` }} />
        <div
          className={cn(
            'absolute bottom-0 h-5 w-0.5 -translate-x-1/2',
            flagged ? 'bg-destructive' : 'bg-foreground',
          )}
          style={{ left: `${markerPosition}%` }}
        />
      </div>

      <div className="relative mt-1.5 h-4 font-mono text-[9px] tracking-[0.1em] text-muted-foreground uppercase">
        <span className="absolute left-0">0%</span>
        <span className="absolute -translate-x-1/2 text-foreground" style={{ left: `${THRESHOLD_POSITION}%` }}>
          {RULE_SHORTFALL_PCT}% rule
        </span>
        <span className="absolute right-0">{SCALE_MAX_PCT}%+</span>
      </div>
    </div>
  )
}
