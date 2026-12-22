// The office orders the dev mock (scripts/mockStoreFeed.ts) lets /pay/<token> pay: one per shape of
// admin's answers for an office order paid on the site (the contract: admin's storefront design,
// "Paying an office order on the site"). Written from that text, not copied from admin's code: admin's
// side was being built at the same time. Every token, number and line here is made up, and the client
// secret is no secret: Stripe's card fields cannot load with it, so the page shows everything but them.
import { mockOrderToken } from './mockOrders'

const LINES = [
  { variantId: null, title: 'Custom Warped shelf, 72 in', variantTitle: '', quantity: 1, unitCents: 240_000, lineCents: 240_000, imageSrc: null },
  { variantId: null, title: 'Install', variantTitle: '', quantity: 1, unitCents: 25_000, lineCents: 25_000, imageSrc: null },
]
const SUBTOTAL = 265_000
/** The tax the office typed on these orders (the Stripe Tax switch off). */
export const MOCK_TYPED_TAX = 25_175

type Shape =
  | { open: true; number: number; delivery: 'ship'; taxCents: number | null; amountCents: number; label: 'Shipping' | 'Local delivery' }
  | { open: true; number: number; delivery: 'pickup'; taxCents: number | null; amountCents: number; asLine?: true }
  | { open: false; problem: 'closed' | 'confirming'; order: string }

/** name -> the shape. An open one's status token is the mock order `pay-<name>` (scripts/fixtures/mockOrders.ts). */
export const MOCK_PAY: Record<string, Shape> = {
  // Shipped for a typed amount, the tax typed in the office: a "Sales tax" line in Stripe's subtotal
  ship: { open: true, number: 201, delivery: 'ship', taxCents: MOCK_TYPED_TAX, amountCents: 18_000, label: 'Shipping' },
  // The same with the Stripe Tax switch on: no typed tax, Stripe works it out from the address
  'stripe-tax': { open: true, number: 202, delivery: 'ship', taxCents: null, amountCents: 18_000, label: 'Shipping' },
  // A local delivery at no charge
  local: { open: true, number: 203, delivery: 'ship', taxCents: MOCK_TYPED_TAX, amountCents: 0, label: 'Local delivery' },
  // A pickup: no address, nothing to choose
  pickup: { open: true, number: 204, delivery: 'pickup', taxCents: MOCK_TYPED_TAX, amountCents: 0 },
  // A pickup the office typed a charge for: the session's one "Pickup" option at that amount
  'pickup-fee': { open: true, number: 206, delivery: 'pickup', taxCents: MOCK_TYPED_TAX, amountCents: 2_500 },
  // The same with the Stripe Tax switch on: the amount is the session's last line, "Pickup", so Stripe taxes it at
  // the studio; no option. The answer says `asLine: true`, and Stripe's subtotal then holds the amount
  'pickup-line': { open: true, number: 207, delivery: 'pickup', taxCents: null, amountCents: 2_500, asLine: true },
  // Paid already: 409 closed with the order's status token (the page goes to the receipt)
  paid: { open: false, problem: 'closed', order: 'office' },
  // A bank payment is clearing: 409 confirming (the page goes to the done page)
  clearing: { open: false, problem: 'confirming', order: 'pay-clearing' },
}

/** A name's pay token: 22 characters of the token's alphabet, readable in the address. */
export const mockPayToken = (name: string): string => `pay-${name}-`.padEnd(22, '0').slice(0, 22)
const nameOf = (token: unknown): string | undefined => Object.keys(MOCK_PAY).find((one) => mockPayToken(one) === token)
const NOT_FOUND = { status: 404, body: { problem: 'not_found' } }

/** POST /api/store/checkout with `source: { kind: 'order', token }`: what admin would answer. */
export function mockPayStart(token: unknown): { status: number; body: unknown } {
  const name = nameOf(token)
  if (name === undefined) return NOT_FOUND
  const shape = MOCK_PAY[name]
  if (!shape.open) return { status: 409, body: { problem: shape.problem, statusToken: mockOrderToken(shape.order) } }
  return {
    status: 200,
    body: {
      statusToken: mockOrderToken(`pay-${name}`),
      clientSecret: `cs_test_MOCK${name.replace(/[^a-z]/g, '')}_secret_MOCKMOCKMOCK`,
      publishableKey: 'pk_test_MOCKMOCKMOCKMOCKMOCKMOCK',
      expiresAt: new Date(Date.now() + 23 * 60 * 60 * 1000).toISOString(),
      number: shape.number,
      delivery: shape.delivery,
      lines: LINES,
      subtotalCents: SUBTOTAL,
      taxCents: shape.taxCents,
      shipping: shape.delivery === 'ship' ? { mode: 'fixed', amountCents: shape.amountCents, label: shape.label } : { mode: 'pickup', amountCents: shape.amountCents, ...(shape.asLine ? { asLine: true } : {}) },
      // Always empty for an office order, also after an address was sent
      changes: [], shipTo: null, contact: { name: null, phone: null }, options: [], selectedId: null,
    },
  }
}

/** POST /api/store/checkout/order/shipping: exactly one option, the order's typed amount; never "no rates". */
export function mockPayShipping(body: unknown): { status: number; body: unknown } {
  const sent = (body ?? {}) as { token?: unknown; name?: unknown; address?: { line1?: unknown; city?: unknown; state?: unknown; postal_code?: unknown } }
  const name = nameOf(sent.token)
  if (name === undefined) return NOT_FOUND
  const shape = MOCK_PAY[name]
  if (!shape.open) return { status: 409, body: { problem: shape.problem, statusToken: mockOrderToken(shape.order) } }
  if (shape.delivery === 'pickup') return { status: 409, body: { problem: 'pickup' } }
  const text = (v: unknown) => typeof v === 'string' && v.trim() !== ''
  const fields = [
    ...(text(sent.name) ? [] : ['name']),
    ...(text(sent.address?.line1) ? [] : ['line1']),
    ...(text(sent.address?.city) ? [] : ['city']),
    ...(typeof sent.address?.state === 'string' && /^[A-Z]{2}$/.test(sent.address.state) ? [] : ['state']),
    ...(typeof sent.address?.postal_code === 'string' && /^\d{5}(-?\d{4})?$/.test(sent.address.postal_code) ? [] : ['postal_code']),
  ]
  if (fields.length > 0) return { status: 422, body: { problem: 'address', fields } }
  const id = `shr_MOCK${name.replace(/[^a-z]/g, '')}${Date.now().toString(36)}` // a new id with each call, as Stripe's is
  // (the mock has no Stripe: with the switch on it answers no tax at all)
  const taxCents = shape.taxCents ?? 0
  return {
    status: 200,
    body: {
      options: [{ id, kind: shape.label === 'Local delivery' ? 'local_delivery' : 'fixed', label: shape.label, amountCents: shape.amountCents }],
      selectedId: id,
      totals: { subtotalCents: SUBTOTAL, discountCents: 0, shippingCents: shape.amountCents, taxCents, totalCents: SUBTOTAL + shape.amountCents + taxCents },
    },
  }
}
