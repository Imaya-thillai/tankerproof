import type { Metadata } from 'next'

import { LoginForm } from '@/components/login/login-form'

export const metadata: Metadata = {
  title: 'Sign in',
  description: 'Sign in to your society on TankerProof as a treasurer or a guard.',
}

export default function LoginPage() {
  return <LoginForm />
}
