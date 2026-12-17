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
/** A request body this site's routes read: a few kilobytes is far more than a cart or an address. */
export const MAX_BODY_BYTES = 8 * 1024

export const STATUS_TOKEN = /^[A-Za-z0-9_-]{32}$/
/** A custom link's token as labs mints it (and lib/sharedDesignServer.ts reads it). A bearer: checked before admin is called, never logged. */
export const LINK_TOKEN = /^[A-Za-z0-9_-]{22}$/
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
  options: z.array(offerSchema).max(5).default([]),
  selectedId: z.string().nullish().transform((v) => v ?? null),
})
export type StartData = Omit<z.infer<typeof startSchema>, 'lines' | 'expiresAt'> & { lines: FrozenLine[]; expiresAt: number }

/** An expiry as epoch milliseconds, from an ISO string, epoch seconds or epoch milliseconds. */
export function expiryMs(value: string | number): number {
  if (typeof value === 'number') return value < 1e11 ? value * 1000 : value
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : Number.NaN
}

export type StartResult =
  | { kind: 'ok'; data: StartData }
  | { kind: 'closed'; statusToken: string | null }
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

const orderLineStates = ['paid', 'shipped', 'delivered', 'refunded', 'cancelled'] as const
export type OrderState = (typeof orderLineStates)[number]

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
  lines: z.array(lineSchema.extend({ variantId: z.string().max(255).nullish().transform((v) => v ?? null) })).max(MAX_CART_LINES).default([]),
  subtotalCents: cents,
  discountCents: cents.default(0),
  shippingCents: cents,
  taxCents: cents,
  totalCents: cents,
  delivery: z.enum(['shipping', 'local_delivery', 'pickup']),
  shipTo: z.object({ city: z.string().max(200), state: z.string().max(10) }).nullish().transform((v) => v ?? null),
  shipments: z.array(shipmentSchema).max(20).default([]),
})
export type Order = Omit<z.infer<typeof orderSchema>, 'lines'> & { lines: FrozenLine[] }

export type StatusResult =
  | { kind: 'open' }
  | { kind: 'confirming' }
  | { kind: 'expired' }
  | { kind: 'order'; order: Order }
  | { kind: 'not_found' }
  | { kind: 'retry' }

/** Admin's order-status answer to what the done page and the order page show. Never throws. */
export function parseStatusAnswer(status: number, json: unknown): StatusResult {
  if (status === 404) return { kind: 'not_found' }
  if (status !== 200) return { kind: 'retry' }
  const state = (json as { state?: unknown } | null)?.state
  if (state === 'open' || state === 'confirming' || state === 'expired') return { kind: state }
  const parsed = orderSchema.safeParse(json)
  if (!parsed.success) return { kind: 'retry' }
  return { kind: 'order', order: { ...parsed.data, lines: parsed.data.lines.map(withLineTotal) } }
}

/** What a route sends to the browser for a parsed answer: the same wire shape admin uses, only the keys the contract names. */
export function startWire(result: StartResult): { status: number; body: unknown } {
  switch (result.kind) {
    case 'ok': return { status: 200, body: { ...result.data } }
    case 'closed': return { status: 409, body: { problem: 'closed', ...(result.statusToken ? { statusToken: result.statusToken } : {}) } }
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
    case 'order': return { status: 200, body: { ...result.order } }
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
