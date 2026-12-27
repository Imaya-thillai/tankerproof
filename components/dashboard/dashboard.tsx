'use client'

import { Check, ChevronDown, Download, X } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import useSWR from 'swr'

import { Button, MonoLabel, Notice, Shell, Spinner, StatusChip, inputStyles } from '@/components/controls'
import { useRequireRole } from '@/components/session'
import { api, isMockApi } from '@/lib/api'
import { RULE_SHORTFALL_PCT, round1 } from '@/lib/calc'
import { downloadCsv } from '@/lib/csv'
import { errorMessage } from '@/lib/errors'
import {
  STATUS_LABEL,
  formatDate,
  formatLitres,
  formatNumber,
  formatPct,
  formatTime,
  monthKey,
  monthLabel,
} from '@/lib/format'
import type { Delivery, DeliveryStatus } from '@/lib/types'
import { cn } from '@/lib/utils'

const REFRESH_MS = 30_000
const STATUS_OPTIONS: DeliveryStatus[] = ['short', 'needs_review', 'accepted', 'disputed', 'ok', 'open']

interface SelectOption {
  value: string
  label: string
}

function SelectField({
  id,
  label,
  value,
  onChange,
  options,
}: {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
  options: SelectOption[]
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label
        htmlFor={id}
        className="font-mono text-[10px] leading-none font-medium tracking-[0.14em] text-muted-foreground uppercase"
      >
        {label}
      </label>
      <div className="relative">
        <select
          id={id}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className={cn(inputStyles, 'cursor-pointer appearance-none pr-9')}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <ChevronDown
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground"
        />
      </div>
    </div>
  )
}

function deliveryDate(delivery: Delivery): string | null {
  return delivery.beforeAt ?? delivery.afterAt
}

export function Dashboard() {
  const { me, isLoading, authorized } = useRequireRole('treasurer')
  const [month, setMonth] = useState<string | null>(null)
  const [vendorFilter, setVendorFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState<'all' | DeliveryStatus>('all')
  const [downloaded, setDownloaded] = useState(false)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)

  const monthsQuery = useSWR(authorized ? 'deliveries:months' : null, () => api.listDeliveries(), {
    refreshInterval: REFRESH_MS,
  })

  const months = useMemo(() => {
    const unique = new Set<string>()
    for (const item of monthsQuery.data ?? []) {
      const date = deliveryDate(item)
      if (date) unique.add(monthKey(date))
    }
    return Array.from(unique).sort().reverse()
  }, [monthsQuery.data])

  const currentMonth = monthKey(new Date())
  const activeMonth = month ?? (months.includes(currentMonth) ? currentMonth : (months[0] ?? currentMonth))
  const monthOptions = months.length > 0 ? months : [currentMonth]

  const deliveriesQuery = useSWR(
    authorized ? `deliveries:${activeMonth}` : null,
    () => api.listDeliveries(activeMonth),
    { refreshInterval: REFRESH_MS },
  )

  useEffect(() => {
    if (deliveriesQuery.data) setLastUpdated(new Date())
  }, [deliveriesQuery.data])

  if (isLoading || !authorized || !me) {
    return (
      <Shell>
        <div className="flex items-center gap-3 border border-border bg-card px-4 py-6 text-sm text-muted-foreground">
          <Spinner label="Checking access" />
          {isLoading ? 'Loading the register…' : 'Checking access…'}
        </div>
      </Shell>
    )
  }

  const deliveries = deliveriesQuery.data ?? []
  // Vendor names are the stable key here: a vendor re-added in setup with a new id still groups with its history.
  const vendorNames = Array.from(new Set(deliveries.map((item) => item.vendorName))).sort((a, b) =>
    a.localeCompare(b),
  )
  const activeVendor = vendorFilter === 'all' || vendorNames.includes(vendorFilter) ? vendorFilter : 'all'
  const rows = deliveries.filter(
    (item) =>
      (activeVendor === 'all' || item.vendorName === activeVendor) &&
      (statusFilter === 'all' || item.status === statusFilter),
  )
  const filtersActive = activeVendor !== 'all' || statusFilter !== 'all'

  const settled = rows.filter((item) => item.afterAt !== null)
  const totals = settled.reduce(
    (accumulator, item) => {
      accumulator.billed += item.billedL
      accumulator.received += item.receivedL
      if (item.shortL > 0) accumulator.short += item.shortL
      return accumulator
    },
    { billed: 0, received: 0, short: 0 },
  )
  const totalShortPct = totals.billed > 0 ? round1((totals.short / totals.billed) * 100) : 0

  const statusCounts = STATUS_OPTIONS.map((key) => ({
    key,
    count: rows.filter((item) => item.status === key).length,
  })).filter((entry) => entry.count > 0)

  const vendorGroups = new Map<string, { vendorName: string; billed: number; received: number; short: number }>()
  for (const item of settled) {
    const group = vendorGroups.get(item.vendorName) ?? {
      vendorName: item.vendorName,
      billed: 0,
      received: 0,
      short: 0,
    }
    group.billed += item.billedL
    group.received += item.receivedL
    if (item.shortL > 0) group.short += item.shortL
    vendorGroups.set(item.vendorName, group)
  }
  const vendorRows = Array.from(vendorGroups.values()).sort((a, b) => b.billed - a.billed)

  function clearFilters() {
    setVendorFilter('all')
    setStatusFilter('all')
  }

  function handleCsv() {
    if (rows.length === 0) return
    const header = [
      'Delivery ID',
      'Date',
      'Vendor',
      'Billed L',
      'Received L',
      'Short L',
      'Short %',
      'Status',
      'Vendor reply',
      'Reply note',
    ]
    const body = rows.map((item) => {
      const date = deliveryDate(item)
      return [
        item.id,
        date ? `${formatDate(date)} ${formatTime(date)}` : '',
        item.vendorName,
        item.billedL,
        item.afterAt ? item.receivedL : '',
        item.afterAt ? item.shortL : '',
        item.afterAt ? item.shortPct : '',
        STATUS_LABEL[item.status],
        item.vendorReply ? item.vendorReply.action : '',
        item.vendorReply?.note ?? '',
      ]
    })
    downloadCsv(`tankerproof-${activeMonth}-deliveries.csv`, [header, ...body])
    setDownloaded(true)
    window.setTimeout(() => setDownloaded(false), 2000)
  }

  const showTable = deliveriesQuery.data !== undefined && rows.length > 0

  return (
    <Shell>
      <header className="mb-6">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <MonoLabel className="text-foreground">Treasurer · deliveries register</MonoLabel>
          {isMockApi ? <MonoLabel>· mock data layer · sample society</MonoLabel> : null}
        </div>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight text-balance md:text-4xl">
          {me.society?.name ?? 'Your society'} deliveries
        </h1>
        <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-muted-foreground">
          Every tanker fill recorded at the tank, with the litres that actually arrived. Short by more than{' '}
          {RULE_SHORTFALL_PCT}% = receipt to vendor.
        </p>
      </header>

      {/* Totals reflect the month and filters below */}
      <dl className="grid grid-cols-2 gap-px border border-border bg-border md:grid-cols-4">
        <div className="bg-card px-4 py-4">
          <dt className="font-mono text-[10px] tracking-[0.16em] text-muted-foreground uppercase">Deliveries</dt>
          <dd className="tabular mt-2 font-mono text-3xl leading-none font-semibold">{rows.length}</dd>
          <p className="mt-2 font-mono text-[10px] text-muted-foreground">
            {settled.length} settled · {rows.length - settled.length} in progress
          </p>
        </div>
        <div className="bg-card px-4 py-4">
          <dt className="font-mono text-[10px] tracking-[0.16em] text-muted-foreground uppercase">Billed</dt>
          <dd className="tabular mt-2 font-mono text-3xl leading-none font-semibold">
            {formatNumber(totals.billed)}
            <span className="ml-1.5 font-mono text-sm font-normal text-muted-foreground">L</span>
          </dd>
          <p className="mt-2 font-mono text-[10px] text-muted-foreground">on settled bills</p>
        </div>
        <div className="bg-card px-4 py-4">
          <dt className="font-mono text-[10px] tracking-[0.16em] text-muted-foreground uppercase">Received</dt>
          <dd className="tabular mt-2 font-mono text-3xl leading-none font-semibold">
            {formatNumber(totals.received)}
            <span className="ml-1.5 font-mono text-sm font-normal text-muted-foreground">L</span>
          </dd>
          <p className="mt-2 font-mono text-[10px] text-muted-foreground">measured in the tank</p>
        </div>
        <div className="bg-card px-4 py-4">
          <dt className="font-mono text-[10px] tracking-[0.16em] text-muted-foreground uppercase">Shortfall</dt>
          <dd
            className={cn(
              'tabular mt-2 font-mono text-3xl leading-none font-semibold',
              totals.short > 0 && 'text-destructive',
            )}
          >
            {formatNumber(totals.short)}
            <span
              className={cn(
                'ml-1.5 font-mono text-sm font-normal',
                totals.short > 0 ? 'text-destructive' : 'text-muted-foreground',
              )}
            >
              L
            </span>
          </dd>
          <p
            className={cn(
              'tabular mt-2 font-mono text-[10px]',
              totals.short > 0 ? 'text-destructive' : 'text-muted-foreground',
            )}
          >
            {formatPct(totalShortPct)} of billed
          </p>
        </div>
      </dl>

      {statusCounts.length > 0 ? (
        <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 font-mono text-[10px] tracking-[0.1em] text-muted-foreground uppercase">
          {statusCounts.map((entry) => (
            <span key={entry.key}>
              {entry.count} · {STATUS_LABEL[entry.key]}
            </span>
          ))}
        </p>
      ) : null}

      {/* Per-vendor bars */}
      <section className="mt-5 border border-border bg-card text-card-foreground" aria-labelledby="vendor-bars-title">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border px-4 py-3">
          <h2 id="vendor-bars-title" className="font-mono text-[10px] font-medium tracking-[0.16em] uppercase">
            Billed vs received · per vendor · {monthLabel(activeMonth)}
          </h2>
          <div className="flex items-center gap-4 font-mono text-[9px] tracking-[0.1em] text-muted-foreground uppercase">
            <span className="flex items-center gap-1.5">
              <span className="size-2.5 bg-primary" aria-hidden="true" />
              Received
            </span>
            <span className="flex items-center gap-1.5">
              <span className="hatch-short size-2.5 border border-destructive/40" aria-hidden="true" />
              Shortfall
            </span>
          </div>
        </div>

        {vendorRows.length === 0 ? (
          <p className="px-4 py-6 text-sm leading-relaxed text-muted-foreground">
            No settled deliveries for this selection yet. Bars appear once a delivery has both readings.
          </p>
        ) : (
          <ul className="divide-y divide-border/60">
            {vendorRows.map((vendor) => {
              const receivedWidth = vendor.billed > 0 ? Math.min(100, (vendor.received / vendor.billed) * 100) : 0
              const shortWidth =
                vendor.billed > 0 ? Math.min(100 - receivedWidth, Math.max(0, (vendor.short / vendor.billed) * 100)) : 0
              const vendorShortPct = vendor.billed > 0 ? round1((vendor.short / vendor.billed) * 100) : 0
              const overTolerance = vendor.short > 0 && vendorShortPct > RULE_SHORTFALL_PCT
              return (
                <li key={vendor.vendorName} className="px-4 py-3.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                    <span className="text-sm font-medium">{vendor.vendorName}</span>
                    <span
                      className={cn(
                        'tabular font-mono text-[11px]',
                        overTolerance ? 'text-destructive' : 'text-muted-foreground',
                      )}
                    >
                      {vendor.short > 0
                        ? `Short ${formatLitres(vendor.short)} · ${formatPct(vendorShortPct)}`
                        : 'Within tolerance'}
                    </span>
                  </div>
                  <div
                    className="mt-2 flex h-3 w-full overflow-hidden border border-border bg-background"
                    role="img"
                    aria-label={`${vendor.vendorName}: billed ${formatLitres(vendor.billed)}, received ${formatLitres(vendor.received)}, short ${formatLitres(vendor.short)}.`}
                  >
                    <span className="h-full bg-primary" style={{ width: `${receivedWidth}%` }} />
                    {vendor.short > 0 ? (
                      <span className="hatch-short h-full opacity-70" style={{ width: `${shortWidth}%` }} />
                    ) : null}
                  </div>
                  <p className="tabular mt-1.5 flex flex-wrap gap-x-5 gap-y-0.5 font-mono text-[10px] text-muted-foreground">
                    <span>Billed {formatLitres(vendor.billed)}</span>
                    <span>Received {formatLitres(vendor.received)}</span>
                    <span className={cn(vendor.short > 0 && 'text-destructive')}>
                      Short {formatLitres(vendor.short)}
                    </span>
                  </p>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {/* Register */}
      <section className="mt-5 border border-border bg-card text-card-foreground" aria-labelledby="register-title">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border px-4 py-3">
          <h2 id="register-title" className="font-mono text-[10px] font-medium tracking-[0.16em] uppercase">
            Deliveries
          </h2>
          <p className="flex items-center gap-2 font-mono text-[10px] tracking-[0.08em] text-muted-foreground uppercase">
            <span
              aria-hidden="true"
              className={cn(
                'size-1.5 rounded-full',
                deliveriesQuery.isValidating ? 'animate-pulse bg-primary motion-reduce:animate-none' : 'bg-border',
              )}
            />
            <span role="status">
              {deliveriesQuery.isValidating && deliveriesQuery.data
                ? 'Refreshing…'
                : `Auto-refresh ${REFRESH_MS / 1000}s`}
              {lastUpdated ? ` · updated ${formatTime(lastUpdated)}` : ''}
            </span>
          </p>
        </div>

        <div className="grid gap-3 border-b border-border px-4 py-3.5 sm:grid-cols-2 lg:grid-cols-[repeat(3,minmax(0,1fr))_auto] lg:items-end">
          <SelectField
            id="filter-month"
            label="Month"
            value={activeMonth}
            onChange={(value) => setMonth(value)}
            options={monthOptions.map((key) => ({ value: key, label: monthLabel(key) }))}
          />
          <SelectField
            id="filter-vendor"
            label="Vendor"
            value={activeVendor}
            onChange={setVendorFilter}
            options={[
              { value: 'all', label: 'All vendors' },
              ...vendorNames.map((name) => ({ value: name, label: name })),
            ]}
          />
          <SelectField
            id="filter-status"
            label="Status"
            value={statusFilter}
            onChange={(value) => setStatusFilter(value as 'all' | DeliveryStatus)}
            options={[
              { value: 'all', label: 'All statuses' },
              ...STATUS_OPTIONS.map((key) => ({ value: key, label: STATUS_LABEL[key] })),
            ]}
          />
          <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-1">
            <Button onClick={handleCsv} disabled={rows.length === 0} aria-label="Download filtered deliveries as CSV">
              {downloaded ? <Check aria-hidden="true" /> : <Download aria-hidden="true" />}
              {downloaded ? 'Saved' : 'CSV'}
            </Button>
            <Button variant="outline" onClick={clearFilters} disabled={!filtersActive} aria-label="Clear vendor and status filters">
              <X aria-hidden="true" />
              Clear
            </Button>
          </div>
        </div>

        {deliveriesQuery.error && !deliveriesQuery.data ? (
          <div className="px-4 py-5">
            <Notice tone="error">
              <span className="font-medium">The register could not be loaded.</span>
              <span>{errorMessage(deliveriesQuery.error, 'Check your connection and try again.')}</span>
              <Button
                variant="outline"
                size="sm"
                className="mt-2 self-start"
                onClick={() => void deliveriesQuery.mutate()}
                disabled={deliveriesQuery.isValidating}
              >
                {deliveriesQuery.isValidating ? <Spinner label="Retrying" /> : null}
                Try again
              </Button>
            </Notice>
          </div>
        ) : deliveriesQuery.isLoading && !deliveriesQuery.data ? (
          <div className="px-4 py-4" role="status">
            <span className="sr-only">Loading deliveries</span>
            <div className="flex flex-col gap-2" aria-hidden="true">
              {[0, 1, 2, 3].map((row) => (
                <div key={row} className="h-11 animate-pulse bg-muted motion-reduce:animate-none" />
              ))}
            </div>
          </div>
        ) : deliveries.length === 0 ? (
          <div className="px-4 py-8">
            <h3 className="text-lg font-semibold">No deliveries in {monthLabel(activeMonth)}</h3>
            <p className="mt-1.5 max-w-md text-sm leading-relaxed text-muted-foreground">
              Deliveries appear here as soon as the guard finishes a reading at the tank. This page re-checks every 30
              seconds.
            </p>
            {months.length === 0 ? (
              <Link
                href="/setup"
                className="mt-4 inline-block font-mono text-[11px] tracking-[0.12em] text-primary uppercase underline-offset-4 hover:underline"
              >
                Check society setup
              </Link>
            ) : null}
          </div>
        ) : rows.length === 0 ? (
          <div className="px-4 py-8">
            <h3 className="text-lg font-semibold">No deliveries match these filters</h3>
            <p className="mt-1.5 text-sm text-muted-foreground">
              {monthLabel(activeMonth)} has {deliveries.length} {deliveries.length === 1 ? 'delivery' : 'deliveries'}{' '}
              with the current vendor and status off.
            </p>
            <Button variant="outline" className="mt-4" onClick={clearFilters}>
              Clear filters
            </Button>
          </div>
        ) : showTable ? (
          <>
            {/* Mobile cards */}
            <ul className="divide-y divide-border/70 md:hidden">
              {rows.map((item) => {
                const date = deliveryDate(item)
                return (
                  <li key={item.id}>
                    <Link
                      href={`/result/${item.id}`}
                      className="block px-4 py-3.5 outline-none transition-colors hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <span className="font-medium">{item.vendorName}</span>
                        <StatusChip status={item.status} />
                      </div>
                      <div className="mt-2 flex items-end justify-between gap-3">
                        <div className="tabular flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] text-muted-foreground">
                          <span>{date ? formatDate(date, { year: false }) : '—'}</span>
                          <span>Billed {formatLitres(item.billedL)}</span>
                          <span>Received {item.afterAt ? formatLitres(item.receivedL) : '—'}</span>
                        </div>
                        <span
                          className={cn(
                            'tabular shrink-0 font-mono text-xs',
                            item.shortL > 0 && 'font-medium text-destructive',
                          )}
                        >
                          {item.afterAt ? (item.shortL > 0 ? `Short ${formatLitres(item.shortL)}` : 'OK') : ''}
                        </span>
                      </div>
                    </Link>
                  </li>
                )
              })}
            </ul>

            {/* Desktop table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[760px] border-collapse text-left text-sm">
                <caption className="sr-only">Deliveries for {monthLabel(activeMonth)}</caption>
                <thead>
                  <tr className="border-b border-border font-mono text-[10px] tracking-[0.12em] text-muted-foreground uppercase">
                    <th scope="col" className="py-2.5 pr-3 pl-4 font-medium">
                      Date
                    </th>
                    <th scope="col" className="px-3 font-medium">
                      Vendor
                    </th>
                    <th scope="col" className="px-3 text-right font-medium">
                      Billed L
                    </th>
                    <th scope="col" className="px-3 text-right font-medium">
                      Received L
                    </th>
                    <th scope="col" className="px-3 text-right font-medium">
                      Short
                    </th>
                    <th scope="col" className="px-3 font-medium">
                      Status
                    </th>
                    <th scope="col" className="py-2.5 pr-4 pl-3 text-right font-medium">
                      <span className="sr-only">Receipt</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((item) => {
                    const date = deliveryDate(item)
                    return (
                      <tr key={item.id} className="border-b border-border/60 last:border-b-0 hover:bg-muted/50">
                        <td className="py-3 pr-3 pl-4 font-mono text-xs whitespace-nowrap">
                          {date ? formatDate(date, { year: false }) : '—'}
                        </td>
                        <td className="px-3 py-3">
                          <span className="block font-medium">{item.vendorName}</span>
                          <span className="block font-mono text-[10px] text-muted-foreground">{item.id}</span>
                        </td>
                        <td className="tabular px-3 py-3 text-right font-mono text-xs">{formatNumber(item.billedL)}</td>
                        <td className="tabular px-3 py-3 text-right font-mono text-xs">
                          {item.afterAt ? formatNumber(item.receivedL) : '—'}
                        </td>
                        <td
                          className={cn(
                            'tabular px-3 py-3 text-right font-mono text-xs',
                            item.shortL > 0 && 'font-medium text-destructive',
                          )}
                        >
                          {item.afterAt ? (
                            <>
                              {formatNumber(item.shortL)}
                              <span className="block text-[10px] font-normal text-muted-foreground">
                                {formatPct(item.shortPct)}
                              </span>
                            </>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="px-3 py-3">
                          <StatusChip status={item.status} />
                        </td>
                        <td className="py-3 pr-4 pl-3 text-right">
                          <Link
                            href={`/result/${item.id}`}
                            aria-label={`Open receipt for ${item.vendorName}${date ? `, ${formatDate(date)}` : ''}`}
                            className="inline-flex h-9 items-center rounded-[3px] border border-border bg-card px-3 font-mono text-[10px] tracking-[0.12em] uppercase outline-none hover:border-foreground/50 hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            Open
                          </Link>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </>
        ) : null}
      </section>
    </Shell>
  )
}
