'use client'

import Script from 'next/script'
import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import { useHasConsent } from '@/context/CookieConsentContext'
import { addressHoldsToken, recordingBlocked, safeAnalyticsAddress, safeReferrer, scrubbingEnabled } from '@/lib/analyticsAddress'

const GA_ID = 'G-ZCYJMQJLE1'
const CLARITY_ID = 'sy4kv4wk64'

// The ids above are fixed. Only an explicitly EMPTY NEXT_PUBLIC_GA_MEASUREMENT_ID (as
// `npm run dev:storefront` sets it) turns analytics off, GA and Clarity both, so a local
// test run sends nothing. Unset or any other value: unchanged.
const ANALYTICS_OFF = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID === ''

export default function ConsentAwareAnalytics() {
  const [mounted, setMounted] = useState(false)
  
  useEffect(() => {
    setMounted(true)
  }, [])

  // Don't render anything on server or before mounting
  if (!mounted || ANALYTICS_OFF) {
    return null
  }

  return <ConsentAwareAnalyticsContent />
}

function ConsentAwareAnalyticsContent() {
  const hasAnalyticsConsent = useHasConsent('analytics')
  const hasMarketingConsent = useHasConsent('marketing')
  const hasFunctionalConsent = useHasConsent('functional')
  const pathname = usePathname()

  // Admin mode only (with the switch unset none of this applies and tracking is as it always was).
  // A page whose address holds a token (an order, a done page, a custom link, a link's checkout):
  // Google Analytics is given the scrubbed address and referrer instead of reading the real ones,
  // and Clarity (which reads the address itself and has no way to be handed another) is never
  // loaded on any checkout or order page, token or not. Every way into and out of a token page is
  // a full page load (components/FullLoadExits.tsx), so no document holds a tool with a token.
  const tokenPage = typeof window !== 'undefined' && addressHoldsToken(window.location.href)
  const noRecording = typeof window !== 'undefined' && recordingBlocked(window.location.href)
  const referrer = typeof document !== 'undefined' && scrubbingEnabled() ? safeReferrer(document.referrer) : ''
  const safeHref = typeof window !== 'undefined' ? safeAnalyticsAddress(window.location.href) : ''
  const safePath = safeHref ? safeHref.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]+/i, '') : ''

  // Initialize Google Consent Mode
  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.dataLayer = window.dataLayer || []
      window.gtag = function() {
        window.dataLayer.push(arguments)
      }

      // Set initial consent state
      window.gtag('consent', 'default', {
        'analytics_storage': hasAnalyticsConsent ? 'granted' : 'denied',
        'ad_storage': hasMarketingConsent ? 'granted' : 'denied',
        'functionality_storage': hasFunctionalConsent ? 'granted' : 'denied',
        'personalization_storage': hasMarketingConsent ? 'granted' : 'denied',
        'wait_for_update': 2000,
      })
    }
  }, [hasAnalyticsConsent, hasMarketingConsent, hasFunctionalConsent])

  // Update consent when it changes
  useEffect(() => {
    if (typeof window !== 'undefined' && window.gtag) {
      window.gtag('consent', 'update', {
        'analytics_storage': hasAnalyticsConsent ? 'granted' : 'denied',
      })
    }
  }, [hasAnalyticsConsent])

  // Initialize Microsoft Clarity when consent is granted
  useEffect(() => {
    if (hasAnalyticsConsent && typeof window !== 'undefined' && !noRecording) {
      // Check if Clarity is already initialized
      if ('clarity' in window) return

      // Initialize Clarity
      const script = document.createElement('script')
      script.async = true
      script.src = `https://www.clarity.ms/tag/${CLARITY_ID}`
      
      // Add Clarity initialization
      const initScript = document.createElement('script')
      initScript.innerHTML = `
        window.clarity = window.clarity || function(){(window.clarity.q = window.clarity.q || []).push(arguments)};
      `
      
      document.head.appendChild(initScript)
      document.head.appendChild(script)
    }
  }, [hasAnalyticsConsent, noRecording, pathname])

  return (
    <>
      {/* Google Analytics - Always load but respect consent mode */}
      <Script
        id="google-analytics-gtm"
        strategy="afterInteractive"
        src={`https://www.googletagmanager.com/gtag/js?id=${GA_ID}`}
      />
      <Script
        id="google-analytics-config"
        strategy="afterInteractive"
        dangerouslySetInnerHTML={{
          __html: `
            window.dataLayer = window.dataLayer || [];
            function gtag(){dataLayer.push(arguments);}
            gtag('js', new Date());
            gtag('config', '${GA_ID}', {
              anonymize_ip: true,
              cookie_flags: 'SameSite=Lax;Secure'${tokenPage ? `,
              page_location: ${JSON.stringify(safeHref)},
              page_path: ${JSON.stringify(safePath)}` : ''}${referrer ? `,
              page_referrer: ${JSON.stringify(referrer)}` : ''}
            });
          `,
        }}
      />
      
      {/* Microsoft Clarity - Only loads when consent is granted via useEffect */}
    </>
  )
}

// Extend Window interface for TypeScript
declare global {
  interface Window {
    gtag: (...args: any[]) => void
    dataLayer: any[]
    clarity: (...args: any[]) => void
  }
}