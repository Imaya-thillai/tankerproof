'use client'

import { Delete } from 'lucide-react'
import { useRef } from 'react'

import { cn } from '@/lib/utils'

interface NumericKeypadProps {
  value: string
  onChange: (next: string) => void
  allowDecimal?: boolean
  /** Maximum number of digits, ignoring the decimal point. */
  maxDigits?: number
  label: string
  className?: string
}

const KEY_CLASS =
  'flex h-14 items-center justify-center rounded-[3px] border border-border bg-card font-mono text-xl font-medium tabular text-foreground outline-none transition-colors hover:bg-muted active:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card disabled:opacity-40'

/** Touch keypad for readings. The input above it stays editable so a hardware keyboard works too. */
export function NumericKeypad({
  value,
  onChange,
  allowDecimal = true,
  maxDigits = 6,
  label,
  className,
}: NumericKeypadProps) {
  // A ref keeps fast consecutive taps composing correctly even before React re-renders the prop.
  const valueRef = useRef(value)
  valueRef.current = value

  function commit(next: string) {
    valueRef.current = next
    onChange(next)
  }

  function press(key: string) {
    const current = valueRef.current
    if (key === 'backspace') {
      commit(current.slice(0, -1))
      return
    }
    if (key === '.') {
      if (!allowDecimal || current.includes('.')) return
      commit(current === '' ? '0.' : `${current}.`)
      return
    }
    const digits = current.replace('.', '')
    if (digits.length >= maxDigits) return
    if (current.includes('.')) {
      const decimals = current.split('.')[1] ?? ''
      if (decimals.length >= 1) return
    }
    if (current === '0') {
      commit(key)
      return
    }
    commit(`${current}${key}`)
  }

  return (
    <div role="group" aria-label={`${label} keypad`} className={cn('grid grid-cols-3 gap-2', className)}>
      {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((key) => (
        <button key={key} type="button" className={KEY_CLASS} onClick={() => press(key)} aria-label={key}>
          {key}
        </button>
      ))}

      {allowDecimal ? (
        <button type="button" className={KEY_CLASS} onClick={() => press('.')} aria-label="Decimal point">
          .
        </button>
      ) : (
        <span aria-hidden="true" />
      )}

      <button type="button" className={KEY_CLASS} onClick={() => press('0')} aria-label="0">
        0
      </button>

      <button
        type="button"
        className={KEY_CLASS}
        onClick={() => press('backspace')}
        aria-label="Delete last digit"
        disabled={value === ''}
      >
        <Delete className="size-5" aria-hidden="true" />
      </button>
    </div>
  )
}

/** Keeps typed or keyed values to digits with at most one decimal place. */
export function sanitizeNumeric(raw: string, allowDecimal: boolean, maxDigits: number, maxDecimals = 1): string {
  const cleaned = raw.replace(allowDecimal ? /[^0-9.]/g : /[^0-9]/g, '')
  if (!allowDecimal) return cleaned.slice(0, maxDigits)
  const [whole, ...rest] = cleaned.split('.')
  if (rest.length === 0) return whole.slice(0, maxDigits)
  return `${whole.slice(0, maxDigits)}.${rest.join('').slice(0, maxDecimals)}`
}
