'use client'

import { Download, Play, RotateCcw } from 'lucide-react'

import { Button, MonoLabel } from '@/components/controls'
import type { RehearsalModel } from '@/lib/rehearsal'
import { cn } from '@/lib/utils'

interface ReplayTapeProps {
  model: RehearsalModel
  t: number
  running: boolean
  complete: boolean
  onReplay: () => void
  onReset: () => void
  onExport: () => void
}

export function ReplayTape({ model, t, running, complete, onReplay, onReset, onExport }: ReplayTapeProps) {
  const passed = model.checks.filter((check) => check.pass).length
  const statusLabel = running
    ? `REC · T+${(t / 1000).toFixed(1)}s`
    : complete
      ? 'Tape complete'
      : 'Tape idle'

  return (
    <section className="border border-border bg-card text-card-foreground" aria-label="Replay tape">
      <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
        <MonoLabel className="text-foreground">Replay tape</MonoLabel>
        <span className="flex items-center gap-2 font-mono text-[10px] tracking-[0.14em] text-muted-foreground uppercase">
          <span
            aria-hidden="true"
            className={cn(
              'size-1.5 rounded-full',
              running ? 'animate-pulse bg-primary motion-reduce:animate-none' : complete ? 'bg-foreground' : 'bg-border',
            )}
          />
          <span className="tabular">{statusLabel}</span>
        </span>
      </div>

      <ol aria-label="Steps in the rehearsal">
        {model.steps.map((step) => {
          const revealed = t >= step.at
          return (
            <li
              key={step.id}
              className="grid grid-cols-[50px_12px_minmax(0,1fr)] items-start gap-x-2.5 border-b border-border/70 px-4 py-2.5 last:border-b-0"
            >
              <span
                className={cn(
                  'tabular pt-0.5 font-mono text-[10px] leading-4',
                  revealed ? 'text-muted-foreground' : 'text-muted-foreground/60',
                )}
              >
                T+{(step.at / 1000).toFixed(1)}s
              </span>
              <span
                aria-hidden="true"
                className={cn(
                  'mt-1 size-2',
                  !revealed
                    ? 'border border-border'
                    : step.tone === 'fail'
                      ? 'bg-destructive'
                      : step.tone === 'pass'
                        ? 'bg-primary'
                        : 'bg-foreground',
                )}
              />
              <div className={cn('min-w-0', !revealed && 'opacity-45')}>
                <p
                  className={cn(
                    'text-[13px] leading-snug font-medium',
                    revealed && step.tone === 'fail' && 'text-destructive',
                    revealed && 'animate-in fade-in-0 duration-300 motion-reduce:animate-none',
                  )}
                >
                  {step.label}
                </p>
                {revealed ? (
                  <p className="mt-0.5 font-mono text-[11px] leading-relaxed text-muted-foreground">{step.detail}</p>
                ) : null}
              </div>
            </li>
          )
        })}
      </ol>

      <div className="border-t border-border px-4 py-3">
        <div className="flex items-center justify-between gap-3">
          <MonoLabel className="text-foreground">Checks</MonoLabel>
          <span className="tabular font-mono text-[10px] text-muted-foreground">
            {passed}/{model.checks.length} passed
          </span>
        </div>
        <ul className="mt-1.5">
          {model.checks.map((check) => (
            <li
              key={check.id}
              className="flex items-start justify-between gap-3 border-b border-border/60 py-1.5 last:border-b-0"
            >
              <span className="text-[12.5px] leading-snug">{check.label}</span>
              <span
                className={cn(
                  'inline-flex h-5 shrink-0 items-center rounded-[2px] border px-1.5 font-mono text-[9px] tracking-[0.12em] uppercase',
                  check.pass
                    ? 'border-primary/60 text-primary'
                    : 'border-destructive bg-destructive/10 text-destructive',
                )}
              >
                {check.pass ? 'Pass' : 'Fail'}
              </span>
            </li>
          ))}
        </ul>
      </div>

      <div className="grid grid-cols-2 gap-2 border-t border-border px-4 py-3">
        <Button variant="primary" onClick={onReplay} disabled={running} aria-label="Replay the rehearsal">
          <Play aria-hidden="true" />
          {running ? 'Playing' : 'Replay'}
        </Button>
        <Button variant="outline" onClick={onReset} aria-label="Reset the rehearsal to its starting state">
          <RotateCcw aria-hidden="true" />
          Reset
        </Button>
        <Button variant="outline" block className="col-span-2" onClick={onExport}>
          <Download aria-hidden="true" />
          Export evidence (JSON)
        </Button>
      </div>
    </section>
  )
}
