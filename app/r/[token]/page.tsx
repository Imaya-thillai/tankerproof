import type { Metadata } from 'next'

import { VendorReceipt } from '@/components/r/vendor-receipt'

export const metadata: Metadata = {
  title: 'Vendor receipt',
  description: 'Review a TankerProof delivery receipt and accept or dispute it once.',
  robots: { index: false, follow: false },
}

export default async function VendorReceiptPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  return <VendorReceipt token={token} />
}
