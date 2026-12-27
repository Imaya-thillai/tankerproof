'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

import { flushQueue, listQueue, type QueuedDelivery } from '@/lib/queue'
import type { DeliveryDetail } from '@/lib/types'

/**
 * Keeps the IndexedDB queue in view and drains it whenever the browser reports
 * a connection again (or on mount, which covers a reload while back online).
 */
export function useOfflineQueue() {
  const [pending, setPending] = useState<QueuedDelivery[]>([])
  const [synced, setSynced] = useState<DeliveryDetail[]>([])
  const [syncing, setSyncing] = useState(false)
  const [syncFailed, setSyncFailed] = useState(false)
  const flushing = useRef(false)

  const refresh = useCallback(async () => {
    try {
      setPending(await listQueue())
    } catch {
      setPending([])
    }
  }, [])

  const flush = useCallback(async () => {
    if (flushing.current) return
    if (typeof navigator !== 'undefined' && !navigator.onLine) return
    flushing.current = true
    setSyncing(true)
    try {
      const waiting = await listQueue()
      if (waiting.length > 0) {
        const result = await flushQueue()
        if (result.synced.length > 0) {
          setSynced((current) => [...result.synced, ...current])
        }
        setSyncFailed(result.failed > 0)
      }
    } catch {
      setSyncFailed(true)
    } finally {
      flushing.current = false
      setSyncing(false)
      await refresh()
    }
  }, [refresh])

  useEffect(() => {
    void refresh().then(() => flush())
    const handleOnline = () => void flush()
    window.addEventListener('online', handleOnline)
    return () => window.removeEventListener('online', handleOnline)
  }, [refresh, flush])

  const clearSynced = useCallback(() => setSynced([]), [])

  return { pending, synced, syncing, syncFailed, refresh, flush, clearSynced }
}
