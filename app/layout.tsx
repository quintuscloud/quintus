import type { Metadata, Viewport } from 'next'
import { Geist, Geist_Mono } from 'next/font/google'
import './globals.css'

const geist = Geist({ subsets: ['latin'], variable: '--font-geist' })
const geistMono = Geist_Mono({ subsets: ['latin'], variable: '--font-geist-mono' })

export const metadata: Metadata = {
  metadataBase: new URL('https://quintus.cloud'),
  openGraph: {
    type: 'website',
    url: 'https://quintus.cloud',
    siteName: 'Quintus',
    title: 'Quintus — Post-Quantum Security',
    description: 'Post-quantum vault, transaction decoder and a live exposure scanner for Robinhood Chain.',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Quintus — Post-Quantum Security',
    description: 'Post-quantum vault, transaction decoder and a live exposure scanner for Robinhood Chain.',
  },
  title: 'Quintus — Post-Quantum Security',
  description: 'Post-quantum security for Robinhood Chain: offline post-quantum key custody, transaction inspection, and a quantum exposure scanner. Guardian agents and MCP are planned extensions.',
  icons: {
    icon: [
      { url: '/icon-light-32x32.png', media: '(prefers-color-scheme: light)' },
      { url: '/icon-dark-32x32.png', media: '(prefers-color-scheme: dark)' },
      { url: '/icon.svg', type: 'image/svg+xml' },
    ],
    apple: '/apple-icon.png',
  },
}

export const viewport: Viewport = {
  colorScheme: 'light',
  themeColor: '#fafafa',
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en" className="bg-background">
      <body className={`${geist.variable} ${geistMono.variable} antialiased`}>
        {children}
      </body>
    </html>
  )
}
