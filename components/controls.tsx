import { cva, type VariantProps } from 'class-variance-authority'
import type { ComponentProps, ReactNode } from 'react'

import { STATUS_LABEL } from '@/lib/format'
import type { DeliveryStatus } from '@/lib/types'
import { cn } from '@/lib/utils'

export const buttonStyles = cva(
  'inline-flex items-center justify-center gap-2 rounded-[3px] border font-mono text-[11px] font-medium uppercase tracking-[0.14em] whitespace-nowrap outline-none transition-colors select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-45 aria-disabled:pointer-events-none aria-disabled:opacity-45 [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        primary: 'border-primary bg-primary text-primary-foreground hover:bg-primary/90',
        outline: 'border-border bg-card text-foreground hover:border-foreground/50 hover:bg-muted',
        ghost: 'border-transparent bg-transparent text-muted-foreground hover:bg-muted hover:text-foreground',
        danger: 'border-destructive bg-destructive text-destructive-foreground hover:bg-destructive/90',
        dangerOutline: 'border-destructive/70 bg-transparent text-destructive hover:bg-destructive/10',
      },
      size: {
        md: 'h-11 px-4',
        lg: 'h-12 px-5 text-xs',
        sm: 'h-9 px-3',
        icon: 'size-11 p-0',
      },
      block: {
        true: 'w-full',
      },
    },
    defaultVariants: { variant: 'primary', size: 'md' },
  },
)

type ButtonProps = ComponentProps<'button'> & VariantProps<typeof buttonStyles>

export function Button({ className, variant, size, block, type = 'button', ...props }: ButtonProps) {
  return <button type={type} className={cn(buttonStyles({ variant, size, block }), className)} {...props} />
}

export function MonoLabel({ className, ...props }: ComponentProps<'span'>) {
  return (
    <span
      className={cn(
        'font-mono text-[10px] leading-none font-medium tracking-[0.16em] text-muted-foreground uppercase',
        className,
      )}
      {...props}
    />
  )
}

export const inputStyles =
  'h-11 w-full rounded-[3px] border border-input bg-background px-3 font-mono text-base text-foreground placeholder:text-muted-foreground/70 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none disabled:opacity-50 aria-invalid:border-destructive'

interface FieldProps {
  id: string
  label: string
  hint?: ReactNode
  error?: string | null
  className?: string
  children: ReactNode
}

export function Field({ id, label, hint, error, className, children }: FieldProps) {
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <div className="flex items-baseline justify-between gap-3">
        <label
          htmlFor={id}
          className="font-mono text-[10px] leading-none font-medium tracking-[0.16em] text-muted-foreground uppercase"
        >
          {label}
        </label>
        {hint ? <span className="font-mono text-[10px] text-muted-foreground">{hint}</span> : null}
      </div>
      {children}
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-sm leading-snug text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  )
}

const STATUS_STYLES: Record<DeliveryStatus, string> = {
  open: 'border-border text-muted-foreground',
  ok: 'border-primary/50 bg-primary/10 text-primary',
  short: 'border-destructive/60 bg-destructive/10 text-destructive',
  needs_review: 'border-destructive/70 border-dashed bg-destructive/5 text-destructive',
  accepted: 'border-primary bg-primary text-primary-foreground',
  disputed: 'border-destructive bg-destructive text-destructive-foreground',
}

export function StatusChip({ status, className }: { status: DeliveryStatus; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex h-6 items-center gap-1.5 rounded-[2px] border px-2 font-mono text-[10px] leading-none tracking-[0.1em] whitespace-nowrap uppercase',
        STATUS_STYLES[status],
        className,
      )}
    >
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      {STATUS_LABEL[status]}
    </span>
  )
}

const NOTICE_TONES = {
  error: 'border-destructive/60 bg-destructive/10 text-destructive',
  warn: 'border-destructive/50 bg-destructive/5 text-foreground',
  info: 'border-border bg-muted text-foreground',
  ok: 'border-primary/50 bg-primary/10 text-foreground',
} as const

interface NoticeProps extends Omit<ComponentProps<'div'>, 'children'> {
  tone?: keyof typeof NOTICE_TONES
  children: ReactNode
}

export function Notice({ tone = 'info', className, children, ...props }: NoticeProps) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cn('border px-3 py-2.5 text-sm leading-relaxed', NOTICE_TONES[tone], className)}
      {...props}
    >
      {children}
    </div>
  )
}

export function Spinner({ className, label = 'Loading' }: { className?: string; label?: string }) {
  return (
    <svg
      className={cn('size-4 animate-spin', className)}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      role="status"
      aria-label={label}
    >
      <circle cx="12" cy="12" r="9" opacity="0.25" />
      <path d="M21 12a9 9 0 0 0-9-9" />
    </svg>
  )
}

export function Shell({ className, ...props }: ComponentProps<'main'>) {
  return <main className={cn('mx-auto w-full max-w-[1400px] px-4 py-6 md:px-8 md:py-10', className)} {...props} />
}
