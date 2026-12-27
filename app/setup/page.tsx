import type { Metadata } from 'next'

import { SetupForm } from '@/components/setup/setup-form'

export const metadata: Metadata = {
  title: 'Society setup',
  description: 'Add the society name, tank size in metres, water vendors and the guard account.',
}

export default function SetupPage() {
  return <SetupForm />
}
