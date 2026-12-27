import type { Metadata } from 'next'

import { DeliveryResult } from '@/components/result/delivery-result'

export const metadata: Metadata = {
  title: 'Delivery receipt',
  description: 'Received litres, shortfall, both readings and photos, status, and the vendor receipt link.',
}

export default async function ResultPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return <DeliveryResult id={id} />
}
