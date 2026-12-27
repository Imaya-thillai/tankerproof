import type { Metadata } from 'next'

import { RecordFlow } from '@/components/record/record-flow'

export const metadata: Metadata = {
  title: 'Record a delivery',
  description: 'Guard flow: pick the vendor and bill, then capture the before and after tank level and photo.',
}

export default function RecordPage() {
  return <RecordFlow />
}
