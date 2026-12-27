'use client'

import { Check, Pencil, Plus, Trash2, Truck, X } from 'lucide-react'
import { useState, type FormEvent } from 'react'

import { Button, Field, MonoLabel, Notice, Spinner, inputStyles } from '@/components/controls'
import { useSession } from '@/components/session'
import { ApiError, api } from '@/lib/api'
import { MAX_BILLED_L, MIN_BILLED_L, RULE_SHORTFALL_PCT, round1 } from '@/lib/calc'
import { errorMessage } from '@/lib/errors'
import { formatLitres, formatPct } from '@/lib/format'
import type { Delivery, Vendor } from '@/lib/types'
import { cn } from '@/lib/utils'

interface VendorManagerProps {
  vendors: Vendor[]
  deliveries: Delivery[]
  monthLabelText: string
  activeVendor: string
  onSelectVendor: (vendorName: string) => void
  onDataChanged: () => void
}

export function VendorManager({
  vendors,
  deliveries,
  monthLabelText,
  activeVendor,
  onSelectVendor,
  onDataChanged,
}: VendorManagerProps) {
  const { me, setMe } = useSession()

  const [showAdd, setShowAdd] = useState(false)
  const [newName, setNewName] = useState('')
  const [newPhone, setNewPhone] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editName, setEditName] = useState('')
  const [editPhone, setEditPhone] = useState('')
  const [assigningVendor, setAssigningVendor] = useState<Vendor | null>(null)
  const [assignBilled, setAssignBilled] = useState('10000')
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)

  async function refreshSessionVendors() {
    try {
      const updatedVendors = await api.getVendors()
      if (me) await setMe({ ...me, vendors: updatedVendors })
    } catch {
      // Fallback: SWR mutate still refreshes deliveries
    }
    onDataChanged()
  }

  async function handleAdd(e: FormEvent) {
    e.preventDefault()
    setFeedback(null)
    const name = newName.trim()
    const phone = newPhone.trim()
    if (name.length < 2) {
      setFeedback({ tone: 'error', text: 'Enter a vendor name (at least 2 characters).' })
      return
    }
    setBusy(true)
    try {
      await api.createVendor({ name, phone: phone || null })
      setNewName('')
      setNewPhone('')
      setShowAdd(false)
      setFeedback({ tone: 'ok', text: `Added vendor “${name}”.` })
      await refreshSessionVendors()
    } catch (caught) {
      setFeedback({
        tone: 'error',
        text: caught instanceof ApiError ? caught.message : errorMessage(caught, 'Could not add vendor.'),
      })
    } finally {
      setBusy(false)
    }
  }

  function startEdit(vendor: Vendor) {
    setFeedback(null)
    setAssigningVendor(null)
    setEditingId(vendor.id)
    setEditName(vendor.name)
    setEditPhone(vendor.phone ?? '')
  }

  async function handleSaveEdit(e: FormEvent) {
    e.preventDefault()
    if (!editingId) return
    setFeedback(null)
    const name = editName.trim()
    const phone = editPhone.trim()
    if (name.length < 2) {
      setFeedback({ tone: 'error', text: 'Enter a vendor name (at least 2 characters).' })
      return
    }
    setBusy(true)
    try {
      await api.updateVendor(editingId, { name, phone: phone || null })
      setEditingId(null)
      setFeedback({ tone: 'ok', text: `Updated “${name}”.` })
      await refreshSessionVendors()
    } catch (caught) {
      setFeedback({
        tone: 'error',
        text: caught instanceof ApiError ? caught.message : errorMessage(caught, 'Could not update vendor.'),
      })
    } finally {
      setBusy(false)
    }
  }

  async function handleDelete(vendor: Vendor) {
    setFeedback(null)
    setBusy(true)
    try {
      await api.deleteVendor(vendor.id)
      if (activeVendor === vendor.name) onSelectVendor('all')
      setFeedback({ tone: 'ok', text: `Removed “${vendor.name}”.` })
      await refreshSessionVendors()
    } catch (caught) {
      setFeedback({
        tone: 'error',
        text: caught instanceof ApiError ? caught.message : errorMessage(caught, 'Could not remove vendor.'),
      })
    } finally {
      setBusy(false)
    }
  }

  async function handleAssignTrip(e: FormEvent) {
    e.preventDefault()
    if (!assigningVendor) return
    setFeedback(null)
    const billedL = Math.round(Number(assignBilled))
    if (!Number.isFinite(billedL) || billedL < MIN_BILLED_L || billedL > MAX_BILLED_L) {
      setFeedback({ tone: 'error', text: `Billed litres must be between ${MIN_BILLED_L} and ${MAX_BILLED_L}.` })
      return
    }
    setBusy(true)
    try {
      const created = await api.createDelivery({ vendorId: assigningVendor.id, billedL })
      setFeedback({
        tone: 'ok',
        text: `Assigned ${formatLitres(billedL)} trip to ${assigningVendor.name} (ref ${created.id.slice(0, 8)}). Waiting for guard reading.`,
      })
      setAssigningVendor(null)
      onDataChanged()
    } catch (caught) {
      setFeedback({
        tone: 'error',
        text: caught instanceof ApiError ? caught.message : errorMessage(caught, 'Could not assign trip.'),
      })
    } finally {
      setBusy(false)
    }
  }

  // Merge all registered society vendors with any historical vendor names in this month's deliveries
  const statsByVendor = new Map<
    string,
    {
      vendor: Vendor | null
      vendorName: string
      trips: number
      openTrips: number
      reviewTrips: number
      disputedTrips: number
      billed: number
      received: number
      short: number
    }
  >()

  for (const v of vendors) {
    statsByVendor.set(v.name, {
      vendor: v,
      vendorName: v.name,
      trips: 0,
      openTrips: 0,
      reviewTrips: 0,
      disputedTrips: 0,
      billed: 0,
      received: 0,
      short: 0,
    })
  }

  for (const d of deliveries) {
    const entry = statsByVendor.get(d.vendorName) ?? {
      vendor: vendors.find((v) => v.id === d.vendorId) ?? null,
      vendorName: d.vendorName,
      trips: 0,
      openTrips: 0,
      reviewTrips: 0,
      disputedTrips: 0,
      billed: 0,
      received: 0,
      short: 0,
    }
    entry.trips += 1
    if (!d.afterAt) entry.openTrips += 1
    else {
      entry.billed += d.billedL
      entry.received += d.receivedL
      if (d.shortL > 0) entry.short += d.shortL
    }
    if (d.status === 'needs_review') entry.reviewTrips += 1
    if (d.status === 'disputed') entry.disputedTrips += 1
    statsByVendor.set(d.vendorName, entry)
  }

  const rows = Array.from(statsByVendor.values()).sort(
    (a, b) => b.billed - a.billed || a.vendorName.localeCompare(b.vendorName),
  )

  return (
    <section className="mt-5 border border-border bg-card text-card-foreground" aria-labelledby="vendor-bars-title">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border px-4 py-3">
        <div>
          <h2 id="vendor-bars-title" className="font-mono text-[10px] font-medium tracking-[0.16em] uppercase">
            Vendors &amp; per-vendor dashboard · {monthLabelText}
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="hidden items-center gap-4 font-mono text-[9px] tracking-[0.1em] text-muted-foreground uppercase sm:flex">
            <span className="flex items-center gap-1.5">
              <span className="size-2.5 bg-primary" aria-hidden="true" />
              Received
            </span>
            <span className="flex items-center gap-1.5">
              <span className="hatch-short size-2.5 border border-destructive/40" aria-hidden="true" />
              Shortfall
            </span>
          </div>
          <Button
            size="sm"
            variant={showAdd ? 'outline' : 'primary'}
            onClick={() => {
              setFeedback(null)
              setEditingId(null)
              setAssigningVendor(null)
              setShowAdd((v) => !v)
            }}
          >
            {showAdd ? <X aria-hidden="true" /> : <Plus aria-hidden="true" />}
            {showAdd ? 'Cancel' : 'Add vendor'}
          </Button>
        </div>
      </div>

      {feedback ? (
        <div className="border-b border-border px-4 py-3">
          <Notice tone={feedback.tone}>{feedback.text}</Notice>
        </div>
      ) : null}

      {showAdd ? (
        <form
          onSubmit={handleAdd}
          className="grid gap-3 border-b border-border bg-muted/30 px-4 py-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,220px)_auto] sm:items-end"
        >
          <Field id="new-vendor-name" label="Vendor name">
            <input
              id="new-vendor-name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g. Shree Jal Tankers"
              className={inputStyles}
              required
            />
          </Field>
          <Field id="new-vendor-phone" label="Phone" hint="optional">
            <input
              id="new-vendor-phone"
              type="tel"
              value={newPhone}
              onChange={(e) => setNewPhone(e.target.value)}
              placeholder="+91 …"
              className={inputStyles}
            />
          </Field>
          <Button type="submit" disabled={busy}>
            {busy ? <Spinner label="Adding" /> : <Check aria-hidden="true" />}
            Save vendor
          </Button>
        </form>
      ) : null}

      {rows.length === 0 ? (
        <p className="px-4 py-6 text-sm leading-relaxed text-muted-foreground">
          No vendors yet. Add your first water vendor above to start assigning tanker deliveries.
        </p>
      ) : (
        <ul className="divide-y divide-border/60">
          {rows.map((entry) => {
            const receivedWidth = entry.billed > 0 ? Math.min(100, (entry.received / entry.billed) * 100) : 0
            const shortWidth =
              entry.billed > 0
                ? Math.min(100 - receivedWidth, Math.max(0, (entry.short / entry.billed) * 100))
                : 0
            const vendorShortPct = entry.billed > 0 ? round1((entry.short / entry.billed) * 100) : 0
            const overTolerance = entry.short > 0 && vendorShortPct > RULE_SHORTFALL_PCT
            const isSelected = activeVendor === entry.vendorName
            const isEditing = entry.vendor && editingId === entry.vendor.id
            const isAssigning = entry.vendor && assigningVendor?.id === entry.vendor.id

            return (
              <li
                key={entry.vendorName}
                className={cn('px-4 py-3.5 transition-colors', isSelected && 'bg-primary/5')}
              >
                {isEditing ? (
                  <form
                    onSubmit={handleSaveEdit}
                    className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,220px)_auto] sm:items-end"
                  >
                    <Field id={`edit-vendor-${entry.vendor!.id}-name`} label="Vendor name">
                      <input
                        id={`edit-vendor-${entry.vendor!.id}-name`}
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        className={inputStyles}
                        required
                      />
                    </Field>
                    <Field id={`edit-vendor-${entry.vendor!.id}-phone`} label="Phone" hint="optional">
                      <input
                        id={`edit-vendor-${entry.vendor!.id}-phone`}
                        type="tel"
                        value={editPhone}
                        onChange={(e) => setEditPhone(e.target.value)}
                        className={inputStyles}
                      />
                    </Field>
                    <div className="flex gap-2">
                      <Button type="submit" size="sm" disabled={busy}>
                        Save
                      </Button>
                      <Button variant="outline" size="sm" onClick={() => setEditingId(null)}>
                        Cancel
                      </Button>
                    </div>
                  </form>
                ) : (
                  <>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onSelectVendor(isSelected ? 'all' : entry.vendorName)}
                            className="text-left text-sm font-medium underline-offset-4 hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            {entry.vendorName}
                          </button>
                          {isSelected ? (
                            <span className="border border-primary/50 bg-primary/10 px-1.5 py-0.5 font-mono text-[9px] tracking-[0.1em] text-primary uppercase">
                              Filtered
                            </span>
                          ) : null}
                          {entry.reviewTrips > 0 ? (
                            <span className="border border-dashed border-destructive/60 px-1.5 py-0.5 font-mono text-[9px] tracking-[0.1em] text-destructive uppercase">
                              {entry.reviewTrips} review
                            </span>
                          ) : null}
                          {entry.disputedTrips > 0 ? (
                            <span className="border border-destructive bg-destructive/10 px-1.5 py-0.5 font-mono text-[9px] tracking-[0.1em] text-destructive uppercase">
                              {entry.disputedTrips} disputed
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-1 font-mono text-[10px] text-muted-foreground">
                          {entry.vendor?.phone ?? 'No phone'} · {entry.trips} {entry.trips === 1 ? 'trip' : 'trips'}
                          {entry.openTrips > 0 ? ` (${entry.openTrips} open)` : ''}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={cn(
                            'tabular mr-2 font-mono text-[11px]',
                            overTolerance ? 'text-destructive' : 'text-muted-foreground',
                          )}
                        >
                          {entry.billed === 0
                            ? 'No settled trips'
                            : entry.short > 0
                              ? `Short ${formatLitres(entry.short)} · ${formatPct(vendorShortPct)}`
                              : 'Within tolerance'}
                        </span>
                        {entry.vendor ? (
                          <>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setFeedback(null)
                                setEditingId(null)
                                setShowAdd(false)
                                setAssigningVendor(isAssigning ? null : entry.vendor)
                              }}
                              aria-label={`Assign delivery to ${entry.vendorName}`}
                            >
                              <Truck aria-hidden="true" />
                              Assign trip
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => startEdit(entry.vendor!)}
                              aria-label={`Edit ${entry.vendorName}`}
                            >
                              <Pencil aria-hidden="true" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => void handleDelete(entry.vendor!)}
                              disabled={busy || entry.trips > 0}
                              title={
                                entry.trips > 0
                                  ? 'Cannot remove a vendor with recorded deliveries'
                                  : 'Remove vendor'
                              }
                              aria-label={`Remove ${entry.vendorName}`}
                            >
                              <Trash2 aria-hidden="true" />
                            </Button>
                          </>
                        ) : null}
                      </div>
                    </div>

                    <div
                      className="mt-2.5 flex h-2.5 w-full overflow-hidden border border-border bg-background"
                      role="img"
                      aria-label={`${entry.vendorName}: billed ${formatLitres(entry.billed)}, received ${formatLitres(entry.received)}, short ${formatLitres(entry.short)}.`}
                    >
                      <span className="h-full bg-primary" style={{ width: `${receivedWidth}%` }} />
                      {entry.short > 0 ? (
                        <span className="hatch-short h-full opacity-70" style={{ width: `${shortWidth}%` }} />
                      ) : null}
                    </div>

                    <div className="tabular mt-1.5 flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-muted-foreground">
                      <span className="flex flex-wrap gap-x-4">
                        <span>Billed {formatLitres(entry.billed)}</span>
                        <span>Received {formatLitres(entry.received)}</span>
                        <span className={cn(entry.short > 0 && 'text-destructive')}>
                          Short {formatLitres(entry.short)}
                        </span>
                      </span>
                      <MonoLabel className="text-[9px]">Click name to filter register</MonoLabel>
                    </div>

                    {isAssigning ? (
                      <form
                        onSubmit={handleAssignTrip}
                        className="mt-3 flex flex-wrap items-end gap-3 border border-border bg-muted/30 px-3 py-3"
                      >
                        <Field
                          id={`assign-billed-${entry.vendor!.id}`}
                          label={`Assign trip to ${entry.vendorName} (billed litres)`}
                          className="min-w-[200px] flex-1"
                        >
                          <input
                            id={`assign-billed-${entry.vendor!.id}`}
                            type="number"
                            min={MIN_BILLED_L}
                            max={MAX_BILLED_L}
                            step={500}
                            value={assignBilled}
                            onChange={(e) => setAssignBilled(e.target.value)}
                            className={cn(inputStyles, 'tabular')}
                            required
                          />
                        </Field>
                        <Button type="submit" size="sm" disabled={busy}>
                          {busy ? <Spinner label="Assigning" /> : <Check aria-hidden="true" />}
                          Create open trip
                        </Button>
                        <Button variant="outline" size="sm" onClick={() => setAssigningVendor(null)}>
                          Cancel
                        </Button>
                      </form>
                    ) : null}
                  </>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
