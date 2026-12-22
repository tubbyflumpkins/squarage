'use client'

// The browser's half of the purchase event, run once the done page's poll first shows an order
// (admin mode only: the done page exists only there). Two channels, each with its own mark in
// localStorage keyed by the order's number, set only when that channel's send was handed over:
//   Google Analytics: built here from the status answer the page already holds and sent at once
//     (waiting briefly for gtag); mark set after gtag was called. The lines' names go only for an
//     order known to be a cart's: by the done page's mark, or, when a card payment made on the
//     checkout page took that mark away, by the kind that page's note says for this token
//     (`purchaseKind`). A link's lines are typed text, so its order, and one with neither, sends
//     the one name "Custom order".
//   Meta: the server route is asked to send the Conversions API event from admin's own answer;
//     mark set only when the route says Meta answered ok (`sent: true`); one attempt per page load.
// A failed Meta call leaves only Meta's mark unset, so a later visit retries Meta and never
// repeats Google Analytics. Marketing rejected: no Meta call. Analytics rejected: no GA event.
import { CONSENT_STORAGE_KEY } from '@/lib/cookieCategories'
import { buildPurchase, consentFromBlob, metaMarkable, purchaseMarkKey, purchasePageParams, purchasePlan, type PurchaseChannel } from '@/lib/purchaseEvent'
import { PAID_HERE_KEY, purchaseKind, type CheckoutKind } from '@/lib/checkoutPage'
import type { Order } from '@/lib/checkout'

const GTAG_TRIES = 6
const GTAG_WAIT_MS = 1000

const readMark = (channel: PurchaseChannel, number: string): boolean | null => {
  try { return window.localStorage.getItem(purchaseMarkKey(number, channel)) !== null } catch { return null }
}
const setMark = (channel: PurchaseChannel, number: string) => {
  try { window.localStorage.setItem(purchaseMarkKey(number, channel), String(Date.now())) } catch { /* the event was sent; a missing mark is the lesser harm */ }
}

const inFlight = new Set<string>()

async function sendGa(number: string, params: Record<string, unknown>): Promise<boolean> {
  for (let i = 0; i < GTAG_TRIES; i++) {
    if (typeof window.gtag === 'function') {
      window.gtag('event', 'purchase', { ...params, ...purchasePageParams(window.location.href, document.referrer) })
      return true
    }
    await new Promise((resolve) => setTimeout(resolve, GTAG_WAIT_MS))
  }
  return false // gtag never came (analytics blanked or blocked): give up quietly
}

async function sendMeta(token: string): Promise<boolean> {
  try {
    const response = await fetch('/api/checkout/purchase', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
      cache: 'no-store',
    })
    if (!response.ok) return false
    return metaMarkable(await response.json().catch(() => null))
  } catch {
    return false
  }
}

export async function reportPurchase(token: string, order: Order, kind: CheckoutKind | null): Promise<void> {
  if (typeof window === 'undefined') return
  // (the note of the checkout page, this tab's: read here, where the purchase is built, and never sent anywhere)
  let note: string | null = null
  try { note = window.sessionStorage.getItem(PAID_HERE_KEY) } catch { /* storage blocked: no note */ }
  const built = buildPurchase(order, purchaseKind(kind, note, token))
  if (!built) return
  const number = built.ga.transaction_id
  if (inFlight.has(number)) return
  const metaMark = readMark('meta', number)
  const gaMark = readMark('ga', number)
  if (metaMark === null || gaMark === null) return // no storage: never risk sending twice
  let consent
  try { consent = consentFromBlob(window.localStorage.getItem(CONSENT_STORAGE_KEY)) } catch { consent = consentFromBlob(null) }
  const plan = purchasePlan(consent, { meta: metaMark, ga: gaMark })
  if (!plan.meta && !plan.ga) return
  inFlight.add(number)
  try {
    await Promise.all([
      plan.ga ? sendGa(number, built.ga).then((ok) => { if (ok) setMark('ga', number) }) : undefined,
      plan.meta ? sendMeta(token).then((ok) => { if (ok) setMark('meta', number) }) : undefined,
    ])
  } finally {
    inFlight.delete(number)
  }
}
