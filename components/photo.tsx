'use client'

import { useEffect, useState } from 'react'

import { getPhotoBlob } from '@/lib/idb'
import { resolveMockPhotoKey } from '@/lib/mock/client'
import { cn } from '@/lib/utils'

interface PhotoProps {
  src: string | null | undefined
  alt: string
  className?: string
}

/**
 * Renders a delivery photo. Mock-mode uploads are stored in IndexedDB and
 * addressed as mock-photo:<key>; everything else (seed images, /api/uploads,
 * blob URLs) is loaded directly.
 */
export function Photo({ src, alt, className }: PhotoProps) {
  const needsLookup = Boolean(src && resolveMockPhotoKey(src))
  const [resolved, setResolved] = useState<string | null>(() => (src && !needsLookup ? src : null))
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    let objectUrl: string | null = null
    setFailed(false)

    if (!src) {
      setResolved(null)
      return
    }
    const key = resolveMockPhotoKey(src)
    if (!key) {
      setResolved(src)
      return
    }

    setResolved(null)
    getPhotoBlob(key)
      .then((blob) => {
        if (cancelled) return
        if (!blob) {
          setFailed(true)
          return
        }
        objectUrl = URL.createObjectURL(blob)
        setResolved(objectUrl)
      })
      .catch(() => {
        if (!cancelled) setFailed(true)
      })

    return () => {
      cancelled = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [src])

  if (!src || failed) {
    return (
      <div
        className={cn(
          'flex items-center justify-center border border-border bg-muted font-mono text-[10px] tracking-[0.14em] text-muted-foreground uppercase',
          className,
        )}
      >
        Photo unavailable
      </div>
    )
  }

  if (!resolved) {
    return <div className={cn('animate-pulse bg-muted motion-reduce:animate-none', className)} aria-hidden="true" />
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={resolved} alt={alt} className={cn('bg-muted object-cover', className)} />
  )
}
