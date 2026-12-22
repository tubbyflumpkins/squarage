// The checkout contract between this site and admin's store calls, client-safe: types, the pure
// parsers for admin's answers, and the checks for what the browser sends. Checked by
// scripts/verifyCheckoutContract.ts. No network, no React, no window here.
//
// The site's three routes (app/api/checkout/...) read admin's answer with these parsers and send
// the PARSED data on, so a key the contract does not name never reaches the browser. The browser
// reads the routes' answers with the very same parsers. An answer that does not parse is `retry`.
//
// clientSecret and checkoutId are bearers. This file never logs, formats or stores them.
import { z } from 'zod'

/** The 50 states and DC, as admin accepts them. */
export const US_STATES: ReadonlyArray<readonly [code: string, name: string]> = [
  ['AL', 'Alabama'], ['AK', 'Alaska'], ['AZ', 'Arizona'], ['AR', 'Arkansas'], ['CA', 'California'],
  ['CO', 'Colorado'], ['CT', 'Connecticut'], ['DE', 'Delaware'], ['DC', 'District of Columbia'], ['FL', 'Florida'],
  ['GA', 'Georgia'], ['HI', 'Hawaii'], ['ID', 'Idaho'], ['IL', 'Illinois'], ['IN', 'Indiana'],
  ['IA', 'Iowa'], ['KS', 'Kansas'], ['KY', 'Kentucky'], ['LA', 'Louisiana'], ['ME', 'Maine'],
  ['MD', 'Maryland'], ['MA', 'Massachusetts'], ['MI', 'Michigan'], ['MN', 'Minnesota'], ['MS', 'Mississippi'],
  ['MO', 'Missouri'], ['MT', 'Montana'], ['NE', 'Nebraska'], ['NV', 'Nevada'], ['NH', 'New Hampshire'],
  ['NJ', 'New Jersey'], ['NM', 'New Mexico'], ['NY', 'New York'], ['NC', 'North Carolina'], ['ND', 'North Dakota'],
  ['OH', 'Ohio'], ['OK', 'Oklahoma'], ['OR', 'Oregon'], ['PA', 'Pennsylvania'], ['RI', 'Rhode Island'],
  ['SC', 'South Carolina'], ['SD', 'South Dakota'], ['TN', 'Tennessee'], ['TX', 'Texas'], ['UT', 'Utah'],
  ['VT', 'Vermont'], ['VA', 'Virginia'], ['WA', 'Washington'], ['WV', 'West Virginia'], ['WI', 'Wisconsin'],
  ['WY', 'Wyoming'],
]

export const MAX_CART_LINES = 50
/** An order's lines: an office order (made in admin, not from a cart) may hold up to this many; its receipt is read by the same parser. */
export const MAX_ORDER_LINES = 300
/** An order's state as admin stores it: an office order's may be typed in full ("North Carolina"). */
export const MAX_ORDER_STATE = 20
/** A request body this site's routes read: a few kilobytes is far more than a cart or an address. */
export const MAX_BODY_BYTES = 8 * 1024

export const STATUS_TOKEN = /^[A-Za-z0-9_-]{32}$/
/** A custom link's token as labs mints it (and lib/sharedDesignServer.ts reads it). A bearer: checked before admin is called, never logged. */
export const LINK_TOKEN = /^[A-Za-z0-9_-]{22}$/
/** An office order's pay token (/pay/<token>): admin's own shape, a bearer like a link's. */
export const PAY_TOKEN = /^[A-Za-z0-9_-]{22}$/
/** The most lines an office order can have and still be paid by link (admin refuses more). */
export const MAX_PAY_LINES = 100
/** A link's option number, as the link page's address carries it (labs numbers from 1 and never renumbers). */
export const LINK_OPTION_MAX = 1000
export const CHECKOUT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

export type Delivery = 'ship' | 'pickup'

// --- what admin answers -------------------------------------------------------------------

const cents = z.number().int().min(0).max(1_000_000_000)

const offerSchema = z.object({
  id: z.string().min(1).max(255),
  kind: z.enum(['local_delivery', 'carrier', 'freight', 'fixed', 'free']),
  label: z.string().max(200),
  amountCents: cents,
  minDays: z.number().int().min(0).max(365).optional(),
  maxDays: z.number().int().min(0).max(365).optional(),
})
export type Offer = z.infer<typeof offerSchema>

const addressSchema = z.object({
  line1: z.string().max(300),
  line2: z.string().max(300).nullish().transform((v) => v ?? undefined),
  city: z.string().max(200),
  state: z.string().max(10),
  postal_code: z.string().max(20),
  country: z.string().max(4).optional(),
})
const shipToSchema = z.object({
  name: z.string().max(300),
  phone: z.string().max(60).nullish().transform((v) => v ?? undefined),
  address: addressSchema,
})
export type ShipTo = z.infer<typeof shipToSchema>

// The contact admin holds for the checkout: the name and phone the customer typed. A delivery's come back in
// `shipTo`; a pickup has none, so its name comes back here after a reload. Optional: an answer without it, or
// with one that is not of this shape, reads as none (never an invalid answer). An email in it is not read.
const startContactSchema = z.object({
  name: z.string().max(300).nullish().transform((v) => v ?? undefined),
  phone: z.string().max(60).nullish().transform((v) => v ?? undefined),
})
export type StartContact = z.infer<typeof startContactSchema>

const lineSchema = z.object({
  // null for a custom link's line (not a catalog row); the key may be absent
  variantId: z.string().max(255).nullish().transform((v) => v ?? null),
  title: z.string().max(500),
  variantTitle: z.string().max(500).nullish().transform((v) => v ?? ''),
  quantity: z.number().int().min(1).max(999),
  unitCents: cents,
  lineCents: cents.optional(),
  imageSrc: z.string().max(2048).nullish().transform((v) => v ?? null),
})
export type FrozenLine = z.infer<typeof lineSchema> & { lineCents: number }
const withLineTotal = (l: z.infer<typeof lineSchema>): FrozenLine => ({ ...l, lineCents: l.lineCents ?? l.unitCents * l.quantity })

const changeSchema = z.object({
  // A link's line is no catalog variant: its change names none
  variantId: z.string().max(255).nullish().transform((v) => v ?? null),
  reason: z.enum(['gone', 'price', 'quantity']),
})
export type LineChange = z.infer<typeof changeSchema>

const totalsSchema = z.object({ subtotalCents: cents, shippingCents: cents, taxCents: cents, totalCents: cents })
export type Totals = z.infer<typeof totalsSchema>

const startSchema = z.object({
  checkoutId: z.string().min(1).max(255),
  statusToken: z.string().min(1).max(255),
  clientSecret: z.string().min(1).max(1000),
  publishableKey: z.string().min(1).max(300),
  expiresAt: z.union([z.string(), z.number()]),
  delivery: z.enum(['ship', 'pickup']),
  lines: z.array(lineSchema).max(MAX_CART_LINES),
  subtotalCents: cents,
  changes: z.array(changeSchema).max(MAX_CART_LINES).default([]),
  shipping: z.object({ mode: z.enum(['calculated', 'fixed', 'free', 'pickup']), amountCents: cents.optional() }),
  shipTo: shipToSchema.nullish().transform((v) => v ?? null),
  contact: startContactSchema.optional().catch(undefined),
  options: z.array(offerSchema).max(5).default([]),
  selectedId: z.string().nullish().transform((v) => v ?? null),
})
/**
 * What the page holds of a start answer. Three keys are an office order's alone (`parseOrderStartAnswer`):
 * `number` (the order's), `taxCents` (null: Stripe works the tax out; a number: the office typed it and it is
 * already in Stripe's subtotal, as a line named "Sales tax") and the delivery's `label`. An order has no
 * checkout id: its pay token is the key of every call. A pickup's `asLine: true` is an order's too: its typed
 * amount is a line of Stripe's session, in Stripe's subtotal, and the session has no option (`pickupIsLine`).
 */
export type StartData = Omit<z.infer<typeof startSchema>, 'lines' | 'expiresAt' | 'checkoutId' | 'shipping'> & {
  checkoutId: string | null
  lines: FrozenLine[]
  expiresAt: number
  shipping: z.infer<typeof startSchema>['shipping'] & { label?: string; asLine?: true }
  number?: number
  taxCents?: number | null
}

/** An expiry as epoch milliseconds, from an ISO string, epoch seconds or epoch milliseconds. */
export function expiryMs(value: string | number): number {
  if (typeof value === 'number') return value < 1e11 ? value * 1000 : value
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : Number.NaN
}

export type StartResult =
  | { kind: 'ok'; data: StartData }
  | { kind: 'closed'; statusToken: string | null }
  /** An office order's alone: its payment is being confirmed (a bank payment clears for days). The done page says the rest. */
  | { kind: 'confirming'; statusToken: string }
  | { kind: 'empty' }
  | { kind: 'invalid' }
  /** A link's 404: unknown, revoked or unpayable link, or an option that does not exist. One answer for all. */
  | { kind: 'not_found' }
  | { kind: 'retry' }

const problemOf = (json: unknown): string | null => {
  const p = (json as { problem?: unknown } | null)?.problem
  return typeof p === 'string' ? p : null
}

/** Admin's start answer (its status and JSON) to what the page acts on. Never throws. */
export function parseStartAnswer(status: number, json: unknown): StartResult {
  if (status === 200) {
    const parsed = startSchema.safeParse(json)
    if (!parsed.success) return { kind: 'retry' }
    const { lines, expiresAt, ...rest } = parsed.data
    const at = expiryMs(expiresAt)
    if (!Number.isFinite(at)) return { kind: 'retry' }
    return { kind: 'ok', data: { ...rest, lines: lines.map(withLineTotal), expiresAt: at } }
  }
  const problem = problemOf(json)
  if (status === 409 && problem === 'closed') {
    const token = (json as { statusToken?: unknown }).statusToken
    return { kind: 'closed', statusToken: typeof token === 'string' && STATUS_TOKEN.test(token) ? token : null }
  }
  if (status === 422 && problem === 'empty') return { kind: 'empty' }
  if (status === 422 && problem === 'invalid') return { kind: 'invalid' }
  // Only admin's own JSON 404 says "not available" (a page-not-found from the server is no answer at all)
  if (status === 404 && problem === 'not_found') return { kind: 'not_found' }
  return { kind: 'retry' }
}

// --- an office order paid on the site (/pay/<token>) ----------------------------------------------
// Admin's same start address, asked with `source: { kind: 'order', token }`, and the order's own
// shipping address. The answers differ from a checkout's (no checkout id, the typed tax, two shapes of
// delivery, the `confirming` refusal), so they have their own parsers and nothing above changes.

const orderLineSchema = lineSchema.extend({
  // An office order's line is typed text: never a catalog row, never a photo, whatever was sent
  variantId: z.unknown().transform(() => null),
  imageSrc: z.unknown().transform(() => null),
})
const oneLine = z.string().trim().min(1).max(40).regex(/^[^\n\r]*$/)
const orderStartSchema = z.object({
  statusToken: z.string().regex(STATUS_TOKEN),
  clientSecret: z.string().min(1).max(1000),
  publishableKey: z.string().min(1).max(300),
  expiresAt: z.union([z.string(), z.number()]),
  number: z.number().int().min(0),
  delivery: z.enum(['ship', 'pickup']),
  lines: z.array(orderLineSchema).min(1).max(MAX_PAY_LINES),
  subtotalCents: cents,
  // The key must be there: null and a number are two different ways to pay
  taxCents: z.union([cents, z.null()]),
  shipping: z.union([
    z.object({ mode: z.literal('fixed'), amountCents: cents, label: oneLine }),
    // A pickup's amount is the order's typed delivery amount: 0 unless the office typed one. `asLine` (kept only as
    // `true`): the amount is the session's last line, "Pickup", not an option, so Stripe's subtotal holds it
    z.object({ mode: z.literal('pickup'), amountCents: cents.default(0), asLine: z.unknown().optional() }),
  ]),
})

/** Admin's start answer for an office order's pay token. Never throws. */
export function parseOrderStartAnswer(status: number, json: unknown): StartResult {
  if (status === 200) {
    const parsed = orderStartSchema.safeParse(json)
    if (!parsed.success) return { kind: 'retry' }
    const { lines, expiresAt, shipping: sent, ...rest } = parsed.data
    // The one key that changes the pay rule is kept as `true` or not at all, and only on a pickup
    const shipping = sent.mode === 'pickup' ? { mode: sent.mode, amountCents: sent.amountCents, ...(sent.asLine === true ? { asLine: true as const } : {}) } : sent
    const at = expiryMs(expiresAt)
    if (!Number.isFinite(at)) return { kind: 'retry' }
    // The order's delivery and the session's shape are one fact said twice
    if ((rest.delivery === 'pickup') !== (shipping.mode === 'pickup')) return { kind: 'retry' }
    // Nothing of a customer is read, whatever was sent: a pay link can be forwarded, and the address is typed again
    return { kind: 'ok', data: { checkoutId: null, ...rest, shipping, lines: lines.map(withLineTotal), expiresAt: at, changes: [], shipTo: null, contact: undefined, options: [], selectedId: null } }
  }
  const problem = problemOf(json)
  if (status === 409 && (problem === 'closed' || problem === 'confirming')) {
    const token = (json as { statusToken?: unknown }).statusToken
    const known = typeof token === 'string' && STATUS_TOKEN.test(token) ? token : null
    if (problem === 'closed') return { kind: 'closed', statusToken: known }
    return known ? { kind: 'confirming', statusToken: known } : { kind: 'retry' }
  }
  if (status === 422 && problem === 'invalid') return { kind: 'invalid' }
  if (status === 404 && problem === 'not_found') return { kind: 'not_found' }
  return { kind: 'retry' }
}

const offersAnswer = z.object({
  options: z.array(offerSchema).min(1).max(5),
  selectedId: z.string().nullish().transform((v) => v ?? null),
  totals: totalsSchema,
})
const noRatesAnswer = z.object({
  problem: z.literal('no_rates'),
  clientSecret: z.string().min(1).max(1000).optional(),
})

export type ShippingResult =
  | { kind: 'offers'; options: Offer[]; selectedId: string | null; totals: Totals }
  | { kind: 'no_rates'; clientSecret: string | null }
  | { kind: 'address'; fields: string[] }
  | { kind: 'expired' }
  | { kind: 'closed' }
  | { kind: 'pickup' }
  | { kind: 'retry' }

/** Admin's shipping answer to what the page acts on. Never throws. */
export function parseShippingAnswer(status: number, json: unknown): ShippingResult {
  const problem = problemOf(json)
  if (status === 200) {
    if (problem === 'no_rates') {
      const parsed = noRatesAnswer.safeParse(json)
      return parsed.success ? { kind: 'no_rates', clientSecret: parsed.data.clientSecret ?? null } : { kind: 'retry' }
    }
    const parsed = offersAnswer.safeParse(json)
    return parsed.success ? { kind: 'offers', ...parsed.data } : { kind: 'retry' }
  }
  if (status === 422 && problem === 'address') {
    const fields = (json as { fields?: unknown }).fields
    const names = Array.isArray(fields) ? fields.filter((f): f is string => typeof f === 'string' && /^[a-z_0-9]{1,30}$/.test(f)).slice(0, 12) : []
    return { kind: 'address', fields: names.length > 0 ? names : ['address'] }
  }
  if (status === 409 && (problem === 'expired' || problem === 'closed' || problem === 'pickup')) return { kind: problem }
  return { kind: 'retry' }
}

const orderOffersAnswer = z.object({
  options: z.array(offerSchema).length(1),
  selectedId: z.string().min(1),
  totals: totalsSchema,
})

/**
 * Admin's answer to an office order's address, in the words of a checkout's (`ShippingResult`), so the
 * page acts on it the same way. Exactly one option, the order's typed amount: an answer with none, with
 * two, with another kind, or with "no rates" is no answer. `closed` and `confirming` are both "ask what
 * became of the order" (the page asks the status call; the token is not sent on). A link that stopped
 * paying (404) is `expired`: the page starts again and the start call says so. Never throws.
 */
export function parseOrderShippingAnswer(status: number, json: unknown): ShippingResult {
  const problem = problemOf(json)
  if (status === 200) {
    if (problem !== null) return { kind: 'retry' }
    const parsed = orderOffersAnswer.safeParse(json)
    if (!parsed.success) return { kind: 'retry' }
    const [only] = parsed.data.options
    if ((only.kind !== 'fixed' && only.kind !== 'local_delivery') || parsed.data.selectedId !== only.id) return { kind: 'retry' }
    return { kind: 'offers', ...parsed.data }
  }
  if (status === 422 && problem === 'address') return parseShippingAnswer(status, json)
  if (status === 409 && (problem === 'expired' || problem === 'pickup')) return { kind: problem }
  if (status === 409 && (problem === 'closed' || problem === 'confirming')) return { kind: 'closed' }
  if (status === 404 && problem === 'not_found') return { kind: 'expired' }
  return { kind: 'retry' }
}

// `unpaid` is the sixth word (the orders redesign): admin sends it only to a caller that asked with
// `X-Store-Order-Version: 2`, and `parseStatusAnswer` keeps it only for a caller that says it asked.
const orderLineStates = ['paid', 'shipped', 'delivered', 'refunded', 'cancelled', 'unpaid'] as const
export type OrderState = (typeof orderLineStates)[number]

/** The request header that asks admin to answer about an order that is not paid, and its one value. */
export const ORDER_VERSION_HEADER = 'X-Store-Order-Version'
export const ORDER_VERSION = '2'

// --- the receipt's keys (admin's orders redesign, 2026-12-17) ------------------------------------
// Three keys an older admin does not send: `placedDay`, `payment`, `steps`. Absent (or null) reads as
// null, "not sent", and the page draws as it did before them. A value that is there and wrong is never
// guessed at: a day that is no day is no day, a row of steps with one bad step is no row at all, and a
// payment the page cannot read refuses the whole answer (it would decide between "paid" and "not paid").

/** A calendar day as admin writes it, 'YYYY-MM-DD'. */
export const ORDER_DAY = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/
/**
 * Whether the text is a day that exists: well formed, and no Feb 30, no Feb 29 outside a leap year, no
 * 31st of a 30-day month. Worked out from the numbers, never through a Date (no time zone can move it).
 */
export function isOrderDay(v: unknown): v is string {
  const parts = typeof v === 'string' ? ORDER_DAY.exec(v) : null
  if (!parts) return false
  const year = Number(parts[1]), month = Number(parts[2]), day = Number(parts[3])
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
  return day <= [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]
}
const dayOrNull = (v: unknown): string | null => (isOrderDay(v) ? v : null)

export const ORDER_STEP_KEYS = ['placed', 'in_production', 'built', 'shipped', 'ready_for_pickup', 'delivered', 'picked_up'] as const
export type OrderStepKey = (typeof ORDER_STEP_KEYS)[number]
export type OrderStep = { key: OrderStepKey; label: string; reached: boolean; day: string | null }
/** The longest row the page will draw (admin's longest has five). */
export const MAX_ORDER_STEPS = 8

const stepSchema = z.object({
  key: z.enum(ORDER_STEP_KEYS),
  // Drawn as sent, so it must be something to draw: one short line of text
  label: z.string().trim().min(1).max(40).regex(/^[^\n\r]*$/),
  reached: z.boolean(),
  day: z.unknown().transform(dayOrNull),
})

/**
 * The row of steps, whole or not at all. null: not sent, or not a row the page can trust (an unknown
 * key, a key twice, a step reached after one that is not, too many): the page then draws no tracker
 * and says the order's state in words, as it did before the row existed. `[]` is admin's own "no
 * tracker" (cancelled, refunded in full) and is kept.
 */
export function readOrderSteps(value: unknown): OrderStep[] | null {
  if (!Array.isArray(value) || value.length > MAX_ORDER_STEPS) return null
  const steps: OrderStep[] = []
  for (const one of value) {
    const parsed = stepSchema.safeParse(one)
    if (!parsed.success) return null
    const step = parsed.data
    if (steps.some((s) => s.key === step.key)) return null
    const before = steps[steps.length - 1]
    // Every step up to the one the order is at is reached: a reached step after one that is not is no row
    if (step.reached && before && !before.reached) return null
    // A day belongs to a step that was reached
    steps.push({ key: step.key, label: step.label, reached: step.reached, day: step.reached ? step.day : null })
  }
  return steps
}

const paymentSchema = z.object({
  // Whether it was paid: never guessed. An unknown word refuses the answer
  status: z.enum(['paid', 'unpaid', 'refunded']),
  day: z.unknown().transform(dayOrNull),
  // How it was paid is a courtesy: a word the page does not know is left out ("Paid Dec 5, 2026")
  how: z.unknown().transform((v): 'cash' | 'transfer' | 'online' | null => (v === 'cash' || v === 'transfer' || v === 'online' ? v : null)),
  // An amount like every other in the answer (whole cents, 0 to the same ceiling); anything else refuses the answer
  refundedCents: cents.nullish().transform((v) => v ?? 0),
})
export type OrderPayment = z.infer<typeof paymentSchema>

const shipmentSchema = z.object({
  carrier: z.string().max(100).nullish().transform((v) => v ?? ''),
  trackingNumber: z.string().max(200).nullish().transform((v) => v ?? ''),
  trackingUrl: z.string().max(2048).nullish().transform((v) => v ?? null),
  status: z.string().max(60).nullish().transform((v) => v ?? ''),
})
export type Shipment = z.infer<typeof shipmentSchema>

const orderSchema = z.object({
  state: z.enum(orderLineStates),
  number: z.union([z.number().int(), z.string().max(40)]),
  // Admin's order lines carry no variant id (by design: no ids but the order's number), so the key may be absent
  lines: z.array(lineSchema.extend({ variantId: z.string().max(255).nullish().transform((v) => v ?? null) })).max(MAX_ORDER_LINES).default([]),
  subtotalCents: cents,
  discountCents: cents.default(0),
  shippingCents: cents,
  taxCents: cents,
  totalCents: cents,
  delivery: z.enum(['shipping', 'local_delivery', 'pickup']),
  shipTo: z.object({ city: z.string().max(200), state: z.string().max(MAX_ORDER_STATE) }).nullish().transform((v) => v ?? null),
  shipments: z.array(shipmentSchema).max(20).default([]),
  placedDay: z.unknown().transform(dayOrNull),
  payment: paymentSchema.nullish().transform((v) => v ?? null),
  steps: z.unknown().transform(readOrderSteps),
  // Read below: kept only as `true`, and only for an order that is not paid
  clearing: z.unknown(),
})
/**
 * `clearing` (admin's addition for an office order paid on the site): there only, as `true`, on an order that
 * is not paid while a bank payment for it is clearing. Admin says it to the caller that asked the new way; an
 * older admin never says it, and anything but `true` is "not said".
 */
export type Order = Omit<z.infer<typeof orderSchema>, 'lines' | 'clearing'> & { lines: FrozenLine[]; clearing?: true }

/**
 * Whether the state and the payment say the same thing about the money. They are two keys of one answer,
 * and the receipt must never draw an order that is not paid as paid.
 *
 * - `unpaid` is only ever said with a payment that says unpaid.
 * - To a caller that asked (`asksUnpaid`, the order page) admin says `unpaid` of every order that is not
 *   paid and not cancelled or refunded: a payment that says unpaid beside any other word contradicts
 *   itself, and the answer is refused.
 * - To a caller that did not ask, admin never says `unpaid`. For the one order not paid that it still
 *   answers such a caller about (Stripe took money for it and the office later marked it not paid),
 *   it keeps its old word (paid, shipped, delivered) beside a payment that says unpaid, on purpose: the
 *   done page reads that as it always did. It draws no payment line.
 * - An answer with no `payment` (an older admin) can only be one of the five words of before.
 */
export function orderMoneyAgrees(state: OrderState, payment: OrderPayment | null, asksUnpaid: boolean): boolean {
  if (state === 'unpaid') return payment?.status === 'unpaid'
  // A cancelled order may never have been paid
  if (payment?.status === 'unpaid' && asksUnpaid) return state === 'cancelled'
  return true
}

export type StatusResult =
  | { kind: 'open' }
  | { kind: 'confirming' }
  | { kind: 'expired' }
  | { kind: 'order'; order: Order }
  | { kind: 'not_found' }
  | { kind: 'retry' }

/**
 * Admin's order-status answer to what the done page and the order page show. Never throws.
 * `asksUnpaid`: the caller asked admin with `X-Store-Order-Version: 2` (the order page's read alone).
 * For any other caller an order that is not paid is "not found", the answer admin itself gives a
 * caller that did not ask: the done page and the purchase event can never hold one.
 */
export function parseStatusAnswer(status: number, json: unknown, asksUnpaid = false): StatusResult {
  if (status === 404) return { kind: 'not_found' }
  if (status !== 200) return { kind: 'retry' }
  const state = (json as { state?: unknown } | null)?.state
  if (state === 'open' || state === 'confirming' || state === 'expired') return { kind: state }
  const parsed = orderSchema.safeParse(json)
  if (!parsed.success) return { kind: 'retry' }
  if (!orderMoneyAgrees(parsed.data.state, parsed.data.payment, asksUnpaid)) return { kind: 'retry' }
  if (parsed.data.state === 'unpaid' && !asksUnpaid) return { kind: 'not_found' }
  const { clearing, ...data } = parsed.data
  return { kind: 'order', order: { ...data, lines: data.lines.map(withLineTotal), ...(clearing === true && data.state === 'unpaid' ? { clearing: true as const } : {}) } }
}

/** What a route sends to the browser for a parsed answer: the same wire shape admin uses, only the keys the contract names. */
export function startWire(result: StartResult): { status: number; body: unknown } {
  switch (result.kind) {
    case 'ok': return { status: 200, body: { ...result.data } }
    case 'closed': return { status: 409, body: { problem: 'closed', ...(result.statusToken ? { statusToken: result.statusToken } : {}) } }
    case 'confirming': return { status: 409, body: { problem: 'confirming', statusToken: result.statusToken } }
    case 'empty': return { status: 422, body: { problem: 'empty' } }
    case 'invalid': return { status: 422, body: { problem: 'invalid' } }
    case 'not_found': return { status: 404, body: { problem: 'not_found' } }
    default: return { status: 503, body: { problem: 'retry' } }
  }
}

export function shippingWire(result: ShippingResult): { status: number; body: unknown } {
  switch (result.kind) {
    case 'offers': return { status: 200, body: { options: result.options, selectedId: result.selectedId, totals: result.totals } }
    case 'no_rates': return { status: 200, body: { options: [], problem: 'no_rates', ...(result.clientSecret ? { clientSecret: result.clientSecret } : {}) } }
    case 'address': return { status: 422, body: { problem: 'address', fields: result.fields } }
    case 'expired': case 'closed': case 'pickup': return { status: 409, body: { problem: result.kind } }
    default: return { status: 503, body: { problem: 'retry' } }
  }
}

export function statusWire(result: StatusResult): { status: number; body: unknown } {
  switch (result.kind) {
    case 'open': case 'confirming': case 'expired': return { status: 200, body: { state: result.kind } }
    case 'order': {
      // An answer from before the receipt's keys goes out as it always did: a key admin did not send is not sent on
      const { placedDay, payment, steps, ...rest } = result.order
      return { status: 200, body: { ...rest, ...(placedDay === null ? {} : { placedDay }), ...(payment === null ? {} : { payment }), ...(steps === null ? {} : { steps }) } }
    }
    case 'not_found': return { status: 404, body: { problem: 'not_found' } }
    default: return { status: 503, body: { problem: 'retry' } }
  }
}

// --- what the browser sends to this site's routes ----------------------------------------------

const contactSchema = z.object({
  name: z.string().max(200).optional(),
  email: z.string().max(320).optional(),
  phone: z.string().max(40).optional(),
})

const cartSource = z.object({
  lines: z.array(z.object({
    variantId: z.string().min(1).max(255),
    quantity: z.number().int().min(1).max(99),
    unitCents: z.number().int().min(0).max(999_999_999).optional(),
  })).max(MAX_CART_LINES),
})

const linkSource = z.object({
  token: z.string().regex(LINK_TOKEN),
  option: z.number().int().min(1).max(LINK_OPTION_MAX),
}).strict()

export const startRequestSchema = z.object({
  checkoutId: z.string().max(255).nullish(),
  delivery: z.enum(['ship', 'pickup']),
  contact: contactSchema.nullish(),
  // A cart's lines, or a custom link's `{ token, option }`: exactly one of the two
  lines: cartSource.shape.lines.optional(),
  link: linkSource.optional(),
}).refine((r) => (r.lines === undefined) !== (r.link === undefined))

/**
 * What admin's start call takes for a request the browser made: the `source` is built here. A link
 * always ships (the site does not know a link's shape: admin decides it from the link and says it
 * in `shipping.mode`). Null when the request is neither a cart nor a link.
 */
export function adminStartBody(request: z.infer<typeof startRequestSchema>): Record<string, unknown> | null {
  const id = request.checkoutId ? { checkoutId: request.checkoutId } : {}
  const contact = request.contact ? { contact: request.contact } : {}
  if (request.link && !request.lines) {
    return { ...id, source: { kind: 'link', token: request.link.token, option: request.link.option }, delivery: 'ship', ...contact }
  }
  if (request.lines && !request.link) {
    return { ...id, source: { kind: 'cart', lines: request.lines }, delivery: request.delivery, ...contact }
  }
  return null
}

export const shippingRequestSchema = z.object({
  name: z.string().max(200),
  phone: z.string().max(40).optional(),
  address: z.object({
    line1: z.string().max(300),
    line2: z.string().max(300).optional(),
    city: z.string().max(200),
    state: z.string().max(10),
    postal_code: z.string().max(20),
    country: z.literal('US').default('US'),
  }),
})
export type ShippingRequest = z.infer<typeof shippingRequestSchema>

/** An office order's start, from the browser: the pay token and nothing else (no delivery, no contact, never a price). */
export const orderStartRequestSchema = z.object({ token: z.string().regex(PAY_TOKEN) }).strict()

/** What admin's start call takes for an office order: the source alone. */
export function adminOrderStartBody(token: string): Record<string, unknown> {
  return { source: { kind: 'order', token } }
}

/** An office order's address, from the browser: a checkout's own, with the pay token in the body (never in an address). */
export const orderShippingRequestSchema = shippingRequestSchema.extend({ token: z.string().regex(PAY_TOKEN) })
export type OrderShippingRequest = z.infer<typeof orderShippingRequestSchema>

export function adminOrderShippingBody(request: OrderShippingRequest): Record<string, unknown> {
  return { token: request.token, name: request.name, ...(request.phone ? { phone: request.phone } : {}), address: request.address }
}
