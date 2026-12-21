import type { Metadata } from 'next'
import './globals.css'
import LayoutWrapper from '@/components/LayoutWrapper'
import { CartProvider } from '@/context/CartContext'
import { CookieConsentProvider } from '@/context/CookieConsentContext'
import { EmailCaptureProvider } from '@/context/EmailCaptureContext'
import CookieConsentWrapper from '@/components/CookieConsentWrapper'
import EmailCapturePopup from '@/components/EmailCapturePopup'
import StructuredData, { organizationSchema, localBusinessSchema, websiteSchema } from '@/components/StructuredData'
import { scrubbingEnabled } from '@/lib/analyticsAddress'
import { DISCOUNT_ARRIVAL_SCRIPT } from '@/lib/discountArrival'

export const metadata: Metadata = {
  metadataBase: new URL('https://www.squarage.com'),
  title: {
    default: 'Squarage Studio - Made in Los Angeles',
    template: '%s | Squarage Studio'
  },
  description: 'Functional Art & Design - LA-based design studio creating custom furniture and design pieces. Shop unique tables, shelves, and chairs handcrafted in Los Angeles.',
  keywords: ['custom furniture Los Angeles', 'handmade tables', 'design studio LA', 'functional art', 'modern furniture', 'custom shelving', 'designer chairs', 'squarage studio', 'made in LA', 'artisan furniture'],
  authors: [{ name: 'Squarage Studio', url: 'https://www.squarage.com' }],
  creator: 'Squarage Studio',
  publisher: 'Squarage Studio',
  formatDetection: {
    email: false,
    address: false,
    telephone: false,
  },
  openGraph: {
    title: 'Squarage Studio - Made in Los Angeles',
    description: 'Functional Art & Design - LA-based design studio creating custom furniture and design pieces. Shop unique tables, shelves, and chairs handcrafted in Los Angeles.',
    url: 'https://www.squarage.com',
    siteName: 'Squarage Studio',
    type: 'website',
    locale: 'en_US',
    images: [
      {
        url: '/images/og/home.jpg',
        width: 1200,
        height: 630,
        alt: 'Squarage Studio - Custom Furniture Made in Los Angeles',
      }
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Squarage Studio - Made in Los Angeles',
    description: 'Functional Art & Design - LA-based design studio creating custom furniture and design pieces.',
    site: '@squaragestudio',
    creator: '@squaragestudio',
    images: ['/images/og/home.jpg'],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-video-preview': -1,
      'max-image-preview': 'large',
      'max-snippet': -1,
    },
  },
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en">
      <head>
        {/* Admin mode only (with the switch unset nothing is rendered here). A discount code in the address
            (`?discount=`, the welcome email's link) is taken off it by this script, which the browser runs while
            it reads the page: before React, and so before any analytics tool exists. See lib/discountArrival.ts. */}
        {scrubbingEnabled() && <script id="discount-arrival" dangerouslySetInnerHTML={{ __html: DISCOUNT_ARRIVAL_SCRIPT }} />}
        <link
          rel="preload"
          href="/fonts/neue-haas-grotesk-display-pro-cufonfonts/NeueHaasDisplayRoman.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
        <link
          rel="preload"
          href="/fonts/neue-haas-grotesk-display-pro-cufonfonts/NeueHaasDisplayMediu.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
        <link
          rel="preload"
          href="/fonts/neue-haas-grotesk-display-pro-cufonfonts/NeueHaasDisplayBold.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
        <StructuredData data={organizationSchema} />
        <StructuredData data={localBusinessSchema} />
        <StructuredData data={websiteSchema} />
      </head>
      <body className="bg-cream font-neue-haas-text">
        <CookieConsentProvider>
          <EmailCaptureProvider>
            <CartProvider>
              <LayoutWrapper>
                {children}
              </LayoutWrapper>
            </CartProvider>
            <CookieConsentWrapper />
            <EmailCapturePopup />
          </EmailCaptureProvider>
        </CookieConsentProvider>
      </body>
    </html>
  )
}