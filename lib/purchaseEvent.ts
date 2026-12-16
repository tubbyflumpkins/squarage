// The purchase event, pure: what Meta's server event and Google Analytics are told when admin says
// an order exists. No window, no network, no React. Checked by scripts/verifyPurchaseEvent.ts.
//
// Every number comes from admin's order answer (never from the browser) and every address is built
// from an origin alone, so no status token can be in anything built here.
import type { Order } from '@/lib/checkout'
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

export type BuiltPurchase = {
  /** Meta's event: no `contents` (no content ids exist, and Meta wants `{ id, quantity }`). */
  capi: { eventId: string; customData: { value: number; currency: 'USD'; num_items: number } }
  /** Google Analytics' `purchase` parameters, from the same order. */
  ga: GaPurchase
}

/** The events for an order, or null when it is not a counted order. */
export function buildPurchase(order: Order | null | undefined): BuiltPurchase | null {
  if (!order || typeof order !== 'object' || !COUNTED.has(order.state) || !Array.isArray(order.lines)) return null
  const number = String(order.number)
  if (!SAFE_NUMBER.test(number)) return null
  const value = centsToDollars(order.totalCents)
  if (Number.isNaN(value)) return null
  const items = order.lines.map((l) => ({ item_name: l.title, item_variant: l.variantTitle ?? '', quantity: l.quantity, price: centsToDollars(l.unitCents) }))
  if (items.some((i) => Number.isNaN(i.price))) return null
  const tax = centsToDollars(order.taxCents)
  const shipping = centsToDollars(order.shippingCents)
  if (Number.isNaN(tax) || Number.isNaN(shipping)) return null
  return {
    capi: { eventId: `purchase-${number}`, customData: { value, currency: 'USD', num_items: items.reduce((n, i) => n + i.quantity, 0) } },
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
