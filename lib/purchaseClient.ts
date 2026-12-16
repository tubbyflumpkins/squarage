'use client'

// The browser's half of the purchase event: once per order, after the done page's poll first shows
// one. Admin mode only (the done page exists only there). The server route sends Meta's event with
// admin's own numbers; this file then reports the same order to Google Analytics.
import { CONSENT_STORAGE_KEY } from '@/lib/cookieCategories'
import { consentFromBlob, parsePurchaseAnswer, purchaseMarkKey } from '@/lib/purchaseEvent'

function readConsent() {
  try {
    return consentFromBlob(window.localStorage.getItem(CONSENT_STORAGE_KEY))
  } catch {
    return consentFromBlob(null)
  }
}

/**
 * Tell Meta (through the route) and Google Analytics about a paid order, at most once per order.
 * The mark is set before the call, so a reload, Back or a second tab cannot send it twice. It is
 * removed only when nothing could have been sent (no order answer, a failed call), so a later visit
 * may try again. A rejection of marketing means no call at all; of analytics, no GA event.
 */
export async function reportPurchase(token: string, number: number | string): Promise<void> {
  if (typeof window === 'undefined') return
  const consent = readConsent()
  if (!consent.marketing) return
  const key = purchaseMarkKey(number)
  try {
    if (window.localStorage.getItem(key)) return
    window.localStorage.setItem(key, String(Date.now()))
  } catch {
    return // no storage, no mark, so no event: never risk sending twice
  }
  const unmark = () => {
    try { window.localStorage.removeItem(key) } catch { /* nothing to remove */ }
  }
  try {
    const response = await fetch('/api/checkout/purchase', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
      cache: 'no-store',
    })
    const json: unknown = await response.json().catch(() => null)
    const parsed = response.ok ? parsePurchaseAnswer(json) : null
    if (!parsed || !('ga' in parsed)) return unmark()
    if (consent.analytics && typeof window.gtag === 'function') window.gtag('event', 'purchase', parsed.ga)
  } catch {
    unmark()
  }
}
