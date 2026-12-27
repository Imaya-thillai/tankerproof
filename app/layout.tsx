import { Archivo, IBM_Plex_Mono } from 'next/font/google'
import type { Metadata, Viewport } from 'next'

import { Chrome } from '@/components/chrome'
import { Providers } from '@/components/providers'
import './globals.css'

const archivo = Archivo({
  variable: '--font-archivo',
  subsets: ['latin'],
  display: 'swap',
})

const plexMono = IBM_Plex_Mono({
  variable: '--font-plex-mono',
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  display: 'swap',
})

export const metadata: Metadata = {
  title: {
    default: 'TankerProof — did the tanker deliver the litres on its bill?',
    template: '%s · TankerProof',
  },
  description:
    'TankerProof reads the society water tank before and after a tanker fill, works out the litres that actually arrived, and raises a receipt to the vendor when the shortfall is more than 5%.',
  applicationName: 'TankerProof',
  icons: {
    icon: [{ url: '/icon.svg', type: 'image/svg+xml' }],
  },
}

export const viewport: Viewport = {
  colorScheme: 'light dark',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#e8e7e1' },
    { media: '(prefers-color-scheme: dark)', color: '#0d1011' },
  ],
  width: 'device-width',
  initialScale: 1,
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${archivo.variable} ${plexMono.variable} bg-background`}>
      <body className="font-sans antialiased">
        <Providers>
          <Chrome>{children}</Chrome>
        </Providers>
      </body>
    </html>
  )
}
