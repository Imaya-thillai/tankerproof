import type { Metadata } from 'next'

import { Dashboard } from '@/components/dashboard/dashboard'

export const metadata: Metadata = {
  title: 'Deliveries register',
  description: 'Treasurer dashboard: deliveries table, billed vs received litres per vendor, filters and CSV export.',
}

export default function DashboardPage() {
  return <Dashboard />
}
