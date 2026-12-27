'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { MonoLabel, Shell, inputStyles } from '@/components/controls'
import { PhoneInbox } from '@/components/rehearsal/phone-inbox'
import { ReplayTape } from '@/components/rehearsal/replay-tape'
import { TankGauge } from '@/components/rehearsal/tank-gauge'
import { ToleranceRail } from '@/components/rehearsal/tolerance-rail'
import { downloadText } from '@/lib/csv'
import { formatMetres, formatNumber, formatPct } from '@/lib/format'
import {
  DEFAULT_REHEARSAL_FIELDS,
  REHEARSAL_MS,
  REHEARSAL_VENDOR,
  buildEvidence,
  buildRehearsal,
  parseRehearsalFields,
  type RehearsalFields,
} from '@/lib/rehearsal'
import { cn } from '@/lib/utils'

interface RehearsalFieldProps {
  id: string
  label: string
  unit: string
  value: string
  min: number
  max: number
  step: number
  onChange: (value: string) => void
  onBlur: () => void
  className?: string
}

function RehearsalField({ id, label, unit, value, min, max, step, onChange, onBlur, className }: RehearsalFieldProps) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <label
        htmlFor={id}
        className="font-mono text-[10px] leading-none font-medium tracking-[0.14em] text-muted-foreground uppercase"
      >
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          type="number"
          inputMode="decimal"
          value={value}
          min={min}
          max={max}
          step={step}
          onChange={(event) => onChange(event.target.value)}
          onBlur={onBlur}
          className={cn(inputStyles, 'tabular h-12 pr-9 text-right text-lg font-medium')}
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-3 flex items-center font-mono text-[11px] text-muted-foreground"
        >
          {unit}
        </span>
      </div>
    </div>
  )
}

function easeInOutCubic(p: number): number {
  return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2
}

export function Rehearsal() {
  const [fields, setFields] = useState<RehearsalFields>(DEFAULT_REHEARSAL_FIELDS)
  const inputs = useMemo(() => parseRehearsalFields(fields), [fields])
  const model = useMemo(() => buildRehearsal(inputs), [inputs])

  const total = REHEARSAL_MS.total
  const [t, setT] = useState<number>(total)
  const [running, setRunning] = useState(false)
  const startedRef = useRef(0)
  const frameRef = useRef(0)

  const start = useCallback(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setRunning(false)
      setT(total)
      return
    }
    startedRef.current = performance.now()
    setT(0)
    setRunning(true)
  }, [total])

  useEffect(() => {
    if (!running) return
    const tick = () => {
      const elapsed = performance.now() - startedRef.current
      if (elapsed >= total) {
        setT(total)
        setRunning(false)
        return
      }
      setT(elapsed)
      frameRef.current = requestAnimationFrame(tick)
    }
    frameRef.current = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frameRef.current)
  }, [running, total])

  // Play once on arrival so the first thing a visitor sees is the water rising.
  useEffect(() => {
    const id = window.setTimeout(() => start(), 500)
    return () => window.clearTimeout(id)
  }, [start])

  function handleField(key: keyof RehearsalFields, value: string) {
    setFields((previous) => ({ ...previous, [key]: value }))
    setRunning(false)
    setT(total)
  }

  function handleFieldBlur(key: keyof RehearsalFields) {
    setFields((previous) => {
      const parsed = parseRehearsalFields(previous)
      return { ...previous, [key]: String(parsed[key]) }
    })
  }

  function handleReset() {
    setFields(DEFAULT_REHEARSAL_FIELDS)
    setRunning(false)
    setT(0)
  }

  function handleExport() {
    const evidence = buildEvidence(model)
    const stamp = evidence.generatedAt.slice(0, 19).replace(/[:T]/g, '-')
    downloadText(`tankerproof-rehearsal-${stamp}.json`, JSON.stringify(evidence, null, 2), 'application/json')
  }

  const watermark = useMemo(() => {
    const { fillStart, fillEnd } = REHEARSAL_MS
    const before = model.inputs.beforeCm
    const after = model.inputs.afterCm
    if (t <= fillStart) return before
    if (t >= fillEnd) return after
    return before + (after - before) * easeInOutCubic((t - fillStart) / (fillEnd - fillStart))
  }, [t, model.inputs.beforeCm, model.inputs.afterCm])

  const phase = running
    ? t < REHEARSAL_MS.fillStart
      ? 'ARMED'
      : t < REHEARSAL_MS.fillEnd
        ? 'FILLING'
        : 'SEALING'
    : t >= total
      ? 'SEALED'
      : 'READY'

  const complete = t >= total
  const outcomeDue = t >= REHEARSAL_MS.outcome
  const receiptVisible = outcomeDue && model.outcome === 'receipt'
  const stamp = outcomeDue && model.outcome === 'clear' ? 'NO RECEIPT RAISED' : outcomeDue && model.outcome === 'review' ? 'HELD FOR REVIEW' : null

  const { readout } = model
  const shortfallDue = readout.shortL > 0
  const verdict =
    model.outcome === 'receipt'
      ? `Short by ${formatPct(readout.shortPct)}. Receipt raised to the vendor.`
      : model.outcome === 'clear'
        ? 'Within the 5% tolerance. No receipt raised.'
        : 'Reading held for review. No receipt raised.'

  return (
    <Shell>
      <header className="mb-6 md:mb-8">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="inline-flex h-6 items-center border border-foreground bg-foreground px-2 font-mono text-[10px] font-semibold tracking-[0.18em] text-background uppercase">
            Simulation
          </span>
          <MonoLabel>Public rehearsal · no login · synthetic data</MonoLabel>
        </div>
        <h1 className="mt-4 max-w-3xl text-3xl leading-[1.04] font-semibold tracking-tight text-balance md:text-5xl">
          Did the tanker deliver the litres on its bill?
        </h1>
        <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-pretty text-muted-foreground md:text-base">
          Edit the readings and watch the tank fill. If the shortfall is more than 5% of the bill, TankerProof puts a
          receipt with both readings in the vendor&apos;s inbox.
        </p>
      </header>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,320px)_minmax(0,1fr)_minmax(0,380px)] lg:items-start xl:gap-6">
        {/* Left: rule, values, live readout */}
        <div className="flex flex-col gap-5">
          <section className="border border-border bg-card text-card-foreground">
            <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
              <MonoLabel className="text-foreground">The rule</MonoLabel>
              <MonoLabel>On every delivery</MonoLabel>
            </div>
            <div className="px-4 py-4">
              <p className="text-[22px] leading-[1.15] font-semibold tracking-tight text-balance">
                Short by more than <span className="text-primary">5%</span> = receipt to vendor.
              </p>
              <p className="mt-2.5 text-[13px] leading-relaxed text-muted-foreground">
                Litres are measured from the tank, not the invoice. Anything past 5% becomes a receipt the vendor can
                accept or dispute.
              </p>
              <div className="mt-4">
                <ToleranceRail shortPct={readout.shortPct} status={readout.status} />
              </div>
              <p className="mt-2 font-mono text-[10px] text-muted-foreground">short % = (billed − received) ÷ billed</p>
            </div>
          </section>

          <section className="border border-border bg-card text-card-foreground">
            <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
              <MonoLabel className="text-foreground">Test values</MonoLabel>
              <MonoLabel>Edit freely</MonoLabel>
            </div>
            <div className="grid grid-cols-2 gap-x-3 gap-y-3.5 px-4 py-4">
              <RehearsalField
                id="tank-length"
                label="Tank length"
                unit="m"
                value={fields.lengthM}
                min={0.5}
                max={30}
                step={0.1}
                onChange={(value) => handleField('lengthM', value)}
                onBlur={() => handleFieldBlur('lengthM')}
              />
              <RehearsalField
                id="tank-width"
                label="Tank width"
                unit="m"
                value={fields.widthM}
                min={0.5}
                max={30}
                step={0.1}
                onChange={(value) => handleField('widthM', value)}
                onBlur={() => handleFieldBlur('widthM')}
              />
              <RehearsalField
                id="billed-litres"
                label="Billed litres"
                unit="L"
                value={fields.billedL}
                min={100}
                max={200000}
                step={100}
                onChange={(value) => handleField('billedL', value)}
                onBlur={() => handleFieldBlur('billedL')}
                className="col-span-2"
              />
              <RehearsalField
                id="before-level"
                label="Before level"
                unit="cm"
                value={fields.beforeCm}
                min={0}
                max={200}
                step={1}
                onChange={(value) => handleField('beforeCm', value)}
                onBlur={() => handleFieldBlur('beforeCm')}
              />
              <RehearsalField
                id="after-level"
                label="After level"
                unit="cm"
                value={fields.afterCm}
                min={0}
                max={200}
                step={1}
                onChange={(value) => handleField('afterCm', value)}
                onBlur={() => handleFieldBlur('afterCm')}
              />
            </div>
            <p className="border-t border-border px-4 py-3 font-mono text-[10px] leading-relaxed text-muted-foreground">
              Same sum guards use on site · this rehearsal skips the photos
            </p>
          </section>

          <section className="border border-border bg-card text-card-foreground" aria-label="Live readout">
            <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
              <MonoLabel className="text-foreground">Live readout</MonoLabel>
              <MonoLabel
                className={cn(
                  model.outcome === 'receipt' && 'text-destructive',
                  model.outcome === 'clear' && 'text-primary',
                )}
              >
                {model.outcome === 'receipt' ? 'Receipt due' : model.outcome === 'clear' ? 'Within tolerance' : 'Needs review'}
              </MonoLabel>
            </div>
            <dl>
              <div className="border-b border-border px-4 py-3.5">
                <dt className="font-mono text-[10px] tracking-[0.16em] text-muted-foreground uppercase">Received</dt>
                <dd className="mt-1.5 flex items-baseline gap-2">
                  <span className="tabular font-mono text-5xl leading-none font-semibold tracking-tight">
                    {formatNumber(readout.receivedL)}
                  </span>
                  <span className="font-mono text-sm text-muted-foreground">L</span>
                </dd>
              </div>
              <div className="grid grid-cols-2">
                <div className="border-r border-border px-4 py-3">
                  <dt className="font-mono text-[10px] tracking-[0.16em] text-muted-foreground uppercase">Shortfall</dt>
                  <dd
                    className={cn(
                      'tabular mt-1.5 font-mono text-2xl leading-none font-semibold',
                      shortfallDue ? 'text-destructive' : 'text-foreground',
                    )}
                  >
                    {formatNumber(Math.max(0, readout.shortL))}
                    <span className="ml-1 font-mono text-xs font-normal text-muted-foreground">L</span>
                  </dd>
                  {readout.shortL < 0 ? (
                    <p className="mt-1.5 text-[11px] leading-snug text-muted-foreground">
                      Over-delivered by {formatNumber(-readout.shortL)} L
                    </p>
                  ) : null}
                </div>
                <div className="px-4 py-3">
                  <dt className="font-mono text-[10px] tracking-[0.16em] text-muted-foreground uppercase">Short %</dt>
                  <dd
                    className={cn(
                      'tabular mt-1.5 font-mono text-2xl leading-none font-semibold',
                      shortfallDue && readout.shortPct > 5 ? 'text-destructive' : 'text-foreground',
                    )}
                  >
                    {formatPct(Math.max(0, readout.shortPct))}
                  </dd>
                </div>
              </div>
            </dl>
            <p className="border-t border-border px-4 py-3 font-mono text-[11px] leading-relaxed text-muted-foreground">
              {formatMetres(inputs.lengthM)} × {formatMetres(inputs.widthM)} × {model.deltaCm} cm × 10 ={' '}
              {formatNumber(readout.receivedL)} L
            </p>
          </section>
        </div>

        {/* Centre: tank drawing + vendor inbox phone */}
        <div className="flex flex-col gap-5">
          <TankGauge
            lengthM={inputs.lengthM}
            widthM={inputs.widthM}
            beforeCm={inputs.beforeCm}
            afterCm={inputs.afterCm}
            levelCm={watermark}
            running={running}
            clockMs={t}
            phase={phase}
          />

          <PhoneInbox
            vendorName={REHEARSAL_VENDOR}
            receipt={{
              billedL: inputs.billedL,
              receivedL: readout.receivedL,
              shortL: Math.max(0, readout.shortL),
              shortPct: readout.shortPct,
            }}
            showReceipt={receiptVisible}
            stamp={stamp}
          />

          <p className="text-center font-mono text-[10px] leading-relaxed tracking-[0.12em] text-muted-foreground uppercase">
            Simulation · sample vendor inbox · nothing is sent
          </p>
        </div>

        {/* Right: replay tape, checks, actions */}
        <ReplayTape
          model={model}
          t={t}
          running={running}
          complete={complete}
          onReplay={start}
          onReset={handleReset}
          onExport={handleExport}
        />
      </div>

      <p className="sr-only" aria-live="polite">
        {complete ? verdict : ''}
      </p>
    </Shell>
  )
}
