import type { Metadata } from 'next'

import { Rehearsal } from '@/components/rehearsal/rehearsal'

export const metadata: Metadata = {
  title: 'Public rehearsal · TankerProof',
  description:
    'Try the TankerProof rule with synthetic numbers: edit the tank size, billed litres and level readings, watch the water rise, and see when a receipt goes to the vendor.',
}

export default function Page() {
  return <Rehearsal />
}
