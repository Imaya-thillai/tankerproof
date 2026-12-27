'use client'

import { Camera } from 'lucide-react'
import type { KeyboardEvent } from 'react'

import { Notice, Spinner, buttonStyles } from '@/components/controls'
import { formatTime } from '@/lib/format'
import { cn } from '@/lib/utils'

export interface CapturedPhoto {
  blob: Blob
  previewUrl: string
  takenAt: string
}

interface PhotoCaptureProps {
  id: string
  phase: 'before' | 'after'
  photo: CapturedPhoto | null
  busy: boolean
  error: string | null
  onSelect: (file: File) => void
  onClear: () => void
}

export function PhotoCapture({ id, phase, photo, busy, error, onSelect, onClear }: PhotoCaptureProps) {
  const label = phase === 'before' ? 'Before photo' : 'After photo'

  function openPicker(event: KeyboardEvent<HTMLElement>) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      document.getElementById(id)?.click()
    }
  }

  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <label
          htmlFor={id}
          className="font-mono text-[10px] leading-none font-medium tracking-[0.16em] text-muted-foreground uppercase"
        >
          {label}
        </label>
        <span className="font-mono text-[10px] text-muted-foreground">Resized to 1600 px</span>
      </div>

      <input
        id={id}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) onSelect(file)
        }}
      />

      {photo ? (
        <div className="mt-2">
          <div className="relative overflow-hidden border border-border bg-muted">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={photo.previewUrl}
              alt={`${label} captured at ${formatTime(photo.takenAt)}`}
              className="aspect-[4/3] w-full object-cover"
            />
            <label
              htmlFor={id}
              role="button"
              tabIndex={0}
              onKeyDown={openPicker}
              aria-label={`Retake ${label.toLowerCase()}`}
              className={cn(buttonStyles({ variant: 'outline', size: 'sm' }), 'absolute right-2 bottom-2 cursor-pointer bg-card/95')}
            >
              Retake
            </label>
          </div>
          <div className="mt-2 flex items-center justify-between gap-3">
            <span className="font-mono text-[10px] tracking-[0.08em] text-muted-foreground uppercase">
              Captured {formatTime(photo.takenAt)}
            </span>
            <button
              type="button"
              onClick={onClear}
              className="inline-flex h-12 items-center rounded-[3px] px-2 font-mono text-[10px] tracking-[0.12em] text-muted-foreground uppercase underline underline-offset-4 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              Remove photo
            </button>
          </div>
        </div>
      ) : (
        <label
          htmlFor={id}
          role="button"
          tabIndex={0}
          onKeyDown={openPicker}
          aria-label={`Take ${label.toLowerCase()} with the camera or choose from gallery`}
          className={cn(
            'mt-2 flex min-h-[148px] cursor-pointer flex-col items-center justify-center gap-2 border border-dashed border-input bg-background px-4 py-6 text-center outline-none transition-colors hover:border-primary hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring',
            busy && 'pointer-events-none opacity-60',
          )}
        >
          {busy ? (
            <Spinner label="Preparing photo" className="size-6" />
          ) : (
            <Camera className="size-6 text-primary" aria-hidden="true" />
          )}
          <span className="text-[15px] font-medium">{busy ? 'Preparing photo…' : `Take ${label.toLowerCase()}`}</span>
          <span className="font-mono text-[10px] leading-relaxed tracking-[0.08em] text-muted-foreground uppercase">
            Camera or gallery · compressed on this phone
          </span>
        </label>
      )}

      {error ? (
        <Notice tone="error" className="mt-2">
          {error}
        </Notice>
      ) : null}
    </div>
  )
}
