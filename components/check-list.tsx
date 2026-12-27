import type { Check } from '@/lib/calc'
import { cn } from '@/lib/utils'

interface CheckListProps {
  checks: Check[]
  className?: string
}

export function CheckList({ checks, className }: CheckListProps) {
  return (
    <ul className={cn('divide-y divide-border/60 border-t border-border', className)}>
      {checks.map((check) => (
        <li key={check.id} className="flex items-start justify-between gap-3 py-2.5">
          <span className="text-sm leading-snug">{check.label}</span>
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
  )
}
