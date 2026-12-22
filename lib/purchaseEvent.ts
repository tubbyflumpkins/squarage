// The purchase event, pure: what Meta's server event and Google Analytics are told when admin says
// an order exists. No window, no network, no React. Checked by scripts/verifyPurchaseEvent.ts.
//
// Every number comes from admin's order answer (never from the browser) and every address is built
// from an origin alone, so no status token can be in anything built here.
import type { Order } from '@/lib/checkout'
import { safeAnalyticsAddress, safeReferrer, scrubbingEnabled } from '@/lib/analyticsAddress'
import { CONSENT_VERSION } from '@/lib/cookieCategories'

/** Cents to dollars, exact: 1999 is 19.99, never 19.990000000000002. NaN for anything that is not whole non-negative cents. */
export function centsToDollars(cents: number): number {
  if (!Number.isInteger(cents) || cents < 0) return Number.NaN
  return Number((cents / 100).toFixed(2))
}

/** The states in which a customer has paid. A refunded or cancelled order is not a purchase. */
const COUNTED = new Set(['paid', 'shipped', 'delivered'])

export type PurchaseChannel = 'meta' | 'ga'

/** The browser's one-per-order marks in localStorage, one per channel: keyed by the order's number, never the token. */
export const purchaseMarkKey = (number: number | string, channel: PurchaseChannel): string => `squarage_purchase_sent_${channel}_${number}`

/**
 * Which channels still owe their event: Meta (through the server route) needs marketing consent and
 * no Meta mark; Google Analytics needs analytics consent and no GA mark. A mark is set only when
 * its own send was handed over, so a failed Meta call never repeats GA and the reverse.
 */
export function purchasePlan(consent: { marketing: boolean; analytics: boolean }, marks: { meta: boolean; ga: boolean }): { meta: boolean; ga: boolean } {
  return { meta: consent.marketing && !marks.meta, ga: consent.analytics && !marks.ga }
}

/** An order number as Meta's event id may carry it. */
const SAFE_NUMBER = /^[A-Za-z0-9_-]{1,40}$/

/** The done page's address for Meta, from a page address's origin alone: no path, query or fragment of the input survives. */
export function purchaseSourceUrl(address: string): string {
  try {
    const url = new URL(address)
    if (url.protocol === 'http:' || url.protocol === 'https:') return `${url.origin}/checkout/done`
  } catch {
    // not an absolute address
  }
  return 'https://www.squarage.com/checkout/done'
}

export type GaPurchase = {
  transaction_id: string
  value: number
  currency: 'USD'
  tax: number
  shipping: number
  items: { item_name: string; item_variant: string; quantity: number; price: number }[]
}

/**
 * The page address and referrer the purchase event carries ITSELF, scrubbed (the done page's address
 * holds the status token). `gtag` is a queue from the start, so the event can be queued before the
 * scrubbed `config` has run: it must never depend on that ordering.
 */
export function purchasePageParams(href: string, referrer: string, enabled: boolean = scrubbingEnabled()): { page_location: string; page_referrer?: string } {
  const out: { page_location: string; page_referrer?: string } = { page_location: safeAnalyticsAddress(href, enabled) }
  if (referrer !== '') out.page_referrer = safeReferrer(referrer, enabled)
  return out
}

/** What the route answers once it has tried Meta: `sent` is true only when Meta answered ok. */
export const metaAnswer = (handedOver: boolean): { sent: boolean } => ({ sent: handedOver })

/** The page's reading of the route's answer: Meta's mark is set only for `sent: true`. */
export const metaMarkable = (json: unknown): boolean => (json as { sent?: unknown } | null)?.sent === true

export type BuiltPurchase = {
  /** Meta's event: no `contents` (no content ids exist, and Meta wants `{ id, quantity }`). */
  capi: { eventId: string; customData: { value: number; currency: 'USD'; num_items: number } }
  /** Google Analytics' `purchase` parameters, from the same order. */
  ga: GaPurchase
}

/** The one item name Google is sent for an order that did not come from a cart (a custom link's, or one this browser has no mark for). */
export const CUSTOM_ORDER_NAME = 'Custom order'

/**
 * The events for an order, or null when it is not a counted order. `kind` is whose checkout the done
 * page's mark says it was; it changes Google's `items` only (Meta's event carries no names). An order whose payment says it is not
 * paid is never counted, whatever its state: admin keeps the old word (paid, shipped, delivered) for an
 * order Stripe took money for that the office later marked not paid, and that is no purchase.
 */
export function buildPurchase(order: Order | null | undefined, kind: 'cart' | 'link' | 'order' | null = null): BuiltPurchase | null {
  if (!order || typeof order !== 'object' || !COUNTED.has(order.state) || !Array.isArray(order.lines)) return null
  if (order.payment?.status === 'unpaid') return null
  const number = String(order.number)
  if (!SAFE_NUMBER.test(number)) return null
  const value = centsToDollars(order.totalCents)
  if (Number.isNaN(value)) return null
  const lines = order.lines.map((l) => ({ item_name: l.title, item_variant: l.variantTitle ?? '', quantity: l.quantity, price: centsToDollars(l.unitCents) }))
  if (lines.some((i) => Number.isNaN(i.price))) return null
  // Google is sent the lines' names only for an order this browser knows to be a cart's (catalog names).
  // A link's lines, and an office order's, are typed by the studio and can hold a customer's name: one fixed name, at the subtotal.
  const subtotal = centsToDollars(order.subtotalCents)
  if (Number.isNaN(subtotal)) return null
  const items = kind === 'cart' ? lines : [{ item_name: CUSTOM_ORDER_NAME, item_variant: '', quantity: 1, price: subtotal }]
  const tax = centsToDollars(order.taxCents)
  const shipping = centsToDollars(order.shippingCents)
  if (Number.isNaN(tax) || Number.isNaN(shipping)) return null
  return {
    capi: { eventId: `purchase-${number}`, customData: { value, currency: 'USD', num_items: lines.reduce((n, i) => n + i.quantity, 0) } },
    ga: { transaction_id: number, value, currency: 'USD', tax, shipping, items },
  }
}

/** Consent from the stored blob, read as the existing helper reads it: only an explicit rejection counts. */
export function consentFromBlob(stored: string | null): { marketing: boolean; analytics: boolean } {
  try {
    if (!stored) return { marketing: true, analytics: true }
    const parsed = JSON.parse(stored)
    if (parsed.version !== CONSENT_VERSION) return { marketing: true, analytics: true }
    return { marketing: parsed.consent?.marketing !== false, analytics: parsed.consent?.analytics !== false }
  } catch {
    return { marketing: true, analytics: true }
  }
}
