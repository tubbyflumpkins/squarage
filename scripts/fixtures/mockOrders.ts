// The orders the dev mock (scripts/mockStoreFeed.ts) answers for GET /api/store/order/<token>, one
// per shape of admin's order answer, so /order/<token> can be looked at without admin. The shapes
// are admin's (scripts/fixtures/adminAnswers.ts copies them from admin's tests); only the lines differ:
// they use the sample feed's products and photos. Every name, token and number here is made up.
import * as admin from './adminAnswers'

const PHOTOS = 'http://127.0.0.1:3199/photos'
const LINES = [
  { title: 'Wall Mounted Shelf', variantTitle: 'Birch / 36"', quantity: 1, unitCents: 89_500, lineCents: 89_500, imageSrc: `${PHOTOS}/warped_side.jpg?photo=wms-birch-36in` },
  { title: 'Tabouret', variantTitle: 'Squarage', quantity: 2, unitCents: 42_500, lineCents: 85_000, imageSrc: `${PHOTOS}/pose/posegallery/4.jpg?photo=tabouret-0` },
]
const MONEY = { lines: LINES, subtotalCents: 174_500, discountCents: 0, shippingCents: 9_500, taxCents: 16_578, totalCents: 200_578 }
const PICKUP_MONEY = { ...MONEY, shippingCents: 0, totalCents: 191_078 }
// A website order paid with a 10% code: the discount is on the lines, not on the shipping, and the tax is on the discounted lines
const DISCOUNT_MONEY = { lines: LINES, subtotalCents: 174_500, discountCents: 17_450, shippingCents: 9_500, taxCents: 14_920, totalCents: 181_470 }
const OFFICE_LINES = [
  { title: 'Custom Warped shelf, 72 in', variantTitle: '', quantity: 1, unitCents: 240_000, lineCents: 240_000, imageSrc: null },
  { title: 'Install', variantTitle: '', quantity: 1, unitCents: 25_000, lineCents: 25_000, imageSrc: null },
]
const OFFICE_MONEY = { lines: OFFICE_LINES, subtotalCents: 265_000, discountCents: 15_000, shippingCents: 0, taxCents: 23_750, totalCents: 273_750 }

/** An office order that is not paid and has a payment link: the office's lines, no discount, the amounts typed. */
function payOrder(number: number, o: { delivery: string; shipTo: null; shippingCents: number; taxCents: number }): Record<string, unknown> {
  return { ...admin.ADMIN_RECEIPT_UNPAID, lines: OFFICE_LINES, subtotalCents: 265_000, discountCents: 0, shippingCents: o.shippingCents, taxCents: o.taxCents, totalCents: 265_000 + o.shippingCents + o.taxCents, number, placedDay: '2026-12-20', delivery: o.delivery, shipTo: o.shipTo, steps: null }
}

const reachedThrough = (steps: typeof admin.ADMIN_STEPS_SHIPPED, last: number, days: (string | null)[]) =>
  steps.map((step, i) => (i <= last ? { ...step, reached: true, day: days[i] ?? null } : { ...step, reached: false, day: null }))
const SHIP_DAYS = ['2026-12-05', '2026-12-08', '2026-12-14', '2026-12-15', '2026-12-18']

/** name → admin's answer body (status 200). `unpaid` is answered only with the header; the checkout states have no order. */
export const MOCK_ORDERS: Record<string, Record<string, unknown>> = {
  // A new website order: paid online, at its first step
  'paid-online': { ...admin.ADMIN_RECEIPT_ONLINE, ...MONEY, number: 102, state: 'paid', shipments: [], placedDay: '2026-12-05', payment: { status: 'paid', day: '2026-12-05', how: 'online', refundedCents: 0 }, steps: reachedThrough(admin.ADMIN_STEPS_SHIPPED, 0, SHIP_DAYS) },
  'in-production': { ...admin.ADMIN_RECEIPT_ONLINE, ...MONEY, number: 103, state: 'paid', shipments: [], placedDay: '2026-12-05', payment: { status: 'paid', day: '2026-12-05', how: 'online', refundedCents: 0 }, steps: reachedThrough(admin.ADMIN_STEPS_SHIPPED, 1, SHIP_DAYS) },
  // Paid online with a discount code: a Discount row above Shipping. The answer names no code
  'paid-discount': { ...admin.ADMIN_RECEIPT_ONLINE, ...DISCOUNT_MONEY, number: 119, state: 'paid', shipments: [], placedDay: '2026-12-19', payment: { status: 'paid', day: '2026-12-19', how: 'online', refundedCents: 0 }, steps: reachedThrough(admin.ADMIN_STEPS_SHIPPED, 0, ['2026-12-19']) },
  // Shipped with a label: tracking under the tracker
  shipped: { ...admin.ADMIN_RECEIPT_ONLINE, ...MONEY, number: 104, placedDay: '2026-12-05', payment: { status: 'paid', day: '2026-12-05', how: 'online', refundedCents: 0 }, steps: reachedThrough(admin.ADMIN_STEPS_SHIPPED, 3, SHIP_DAYS) },
  // Shipped, the step set by hand: no shipment, no tracking; one step's day was not recorded
  'hand-shipped': { ...admin.ADMIN_RECEIPT_HAND_SHIPPED, ...MONEY, number: 105, placedDay: '2026-12-05', payment: { status: 'paid', day: '2026-12-06', how: 'transfer', refundedCents: 0 }, steps: reachedThrough(admin.ADMIN_STEPS_SHIPPED, 3, ['2026-12-05', null, '2026-12-14', '2026-12-15']) },
  delivered: { ...admin.ADMIN_RECEIPT_ONLINE, ...MONEY, number: 106, state: 'delivered', placedDay: '2026-12-05', payment: { status: 'paid', day: '2026-12-05', how: 'online', refundedCents: 0 }, steps: reachedThrough(admin.ADMIN_STEPS_SHIPPED, 4, SHIP_DAYS), shipments: [{ carrier: 'UPS', trackingNumber: '1Z999AA10123456784', trackingUrl: 'https://track.example.invalid/1Z999AA10123456784', status: 'delivered' }] },
  'paid-cash': { ...admin.ADMIN_RECEIPT_CASH, ...MONEY, number: 107, placedDay: '2026-12-05', payment: { status: 'paid', day: '2026-12-05', how: 'cash', refundedCents: 0 }, steps: reachedThrough(admin.ADMIN_STEPS_SHIPPED, 2, SHIP_DAYS) },
  'paid-transfer': { ...admin.ADMIN_RECEIPT_TRANSFER, ...MONEY, number: 108, placedDay: '2026-12-05', payment: { status: 'paid', day: '2026-12-07', how: 'transfer', refundedCents: 0 }, steps: reachedThrough(admin.ADMIN_STEPS_SHIPPED, 1, SHIP_DAYS) },
  // An old order that does not say how it was paid
  'paid-how-unknown': { ...admin.ADMIN_RECEIPT_HOW_NULL, ...MONEY, number: 9, placedDay: '2026-11-02', payment: { status: 'paid', day: '2026-11-02', how: null, refundedCents: 0 }, steps: reachedThrough(admin.ADMIN_STEPS_SHIPPED, 0, ['2026-11-02']) },
  'part-refund': { ...admin.ADMIN_RECEIPT_PART_REFUND, ...MONEY, number: 109, placedDay: '2026-12-05', payment: { status: 'paid', day: '2026-12-05', how: 'online', refundedCents: 42_500 }, steps: reachedThrough(admin.ADMIN_STEPS_SHIPPED, 2, SHIP_DAYS) },
  refunded: { ...admin.ADMIN_RECEIPT_REFUNDED, ...MONEY, number: 110, placedDay: '2026-12-05', payment: { status: 'refunded', day: '2026-12-05', how: 'online', refundedCents: 200_578 } },
  cancelled: { ...admin.ADMIN_RECEIPT_CANCELLED, ...MONEY, number: 111, placedDay: '2026-12-05', payment: { status: 'paid', day: '2026-12-05', how: 'cash', refundedCents: 0 } },
  'cancelled-unpaid': { ...admin.ADMIN_RECEIPT_CANCELLED_UNPAID, ...OFFICE_MONEY, number: 112, placedDay: '2026-12-05', delivery: 'pickup', shipTo: null },
  // Not paid: answered only to a caller that sends X-Store-Order-Version: 2 (else the JSON 404)
  unpaid: { ...admin.ADMIN_RECEIPT_UNPAID, ...OFFICE_MONEY, number: 113, placedDay: '2026-12-18', delivery: 'local_delivery', shipTo: { city: 'Pasadena', state: 'CA' }, steps: reachedThrough(admin.ADMIN_STEPS_LOCAL, 0, ['2026-12-18']) },
  // Not paid, and the office already moved it on
  'unpaid-in-production': { ...admin.ADMIN_RECEIPT_UNPAID, ...OFFICE_MONEY, number: 114, placedDay: '2026-12-10', delivery: 'pickup', shipTo: null, steps: reachedThrough(admin.ADMIN_STEPS_PICKUP_READY, 1, ['2026-12-10', '2026-12-12']) },
  // Stripe took money for it and the office later marked it not paid. With the header it is `unpaid`; without,
  // admin still answers, with the old word (MOCK_OLD_WORD) beside the same payment
  held: { ...admin.ADMIN_RECEIPT_HELD_ASKED, ...MONEY, number: 118, placedDay: '2026-12-05', payment: { status: 'unpaid', day: null, how: null, refundedCents: 5_000 }, steps: reachedThrough(admin.ADMIN_STEPS_SHIPPED, 1, SHIP_DAYS) },
  'pickup-ready': { ...admin.ADMIN_RECEIPT_PICKUP_READY, ...PICKUP_MONEY, number: 115, placedDay: '2026-12-05', payment: { status: 'paid', day: '2026-12-05', how: 'online', refundedCents: 0 }, steps: reachedThrough(admin.ADMIN_STEPS_PICKUP_READY, 3, SHIP_DAYS) },
  'picked-up': { ...admin.ADMIN_RECEIPT_PICKUP_READY, ...PICKUP_MONEY, number: 116, state: 'delivered', placedDay: '2026-12-05', payment: { status: 'paid', day: '2026-12-05', how: 'cash', refundedCents: 0 }, steps: reachedThrough(admin.ADMIN_STEPS_PICKUP_READY, 4, SHIP_DAYS) },
  'local-delivery': { ...admin.ADMIN_RECEIPT_LOCAL, ...MONEY, number: 117, shipTo: { city: 'Los Angeles', state: 'CA' }, shippingCents: 7_500, totalCents: 198_578, placedDay: '2026-12-05', payment: { status: 'paid', day: '2026-12-05', how: 'online', refundedCents: 0 }, steps: reachedThrough(admin.ADMIN_STEPS_LOCAL, 2, SHIP_DAYS) },
  // Made in the office: no variant, no photo on any line; paid in cash; a five-digit number
  office: { ...admin.ADMIN_RECEIPT_OFFICE, ...OFFICE_MONEY, number: 12345, placedDay: '2026-12-05', delivery: 'pickup', shipTo: null, payment: { status: 'paid', day: '2026-12-05', how: 'cash', refundedCents: 0 }, steps: reachedThrough(admin.ADMIN_STEPS_PICKUP_READY, 2, SHIP_DAYS) },
  // An answer from before the redesign: none of the new keys (what admin sends until the orders work joins)
  old: { ...admin.ADMIN_ORDER_PAID, ...MONEY, number: 64 },
  'old-shipped': { ...admin.ADMIN_ORDER_SHIPPED, ...MONEY, number: 65 },
  'old-pickup': { ...admin.ADMIN_ORDER_PICKUP, ...PICKUP_MONEY, number: 66 },
  // Office orders with a payment link (/pay/<token>, scripts/fixtures/mockPayLinks.ts): not paid, each with a Stripe
  // session, so a caller without the header is answered `open` (MOCK_PLAIN_STATE). An order with a discount has no link.
  'pay-ship': payOrder(201, { delivery: 'shipping', shipTo: null, shippingCents: 18_000, taxCents: 25_175 }),
  // The Stripe Tax switch on: the typed tax is not charged, and Stripe's is not known until it is paid
  'pay-stripe-tax': payOrder(202, { delivery: 'shipping', shipTo: null, shippingCents: 18_000, taxCents: 0 }),
  'pay-local': payOrder(203, { delivery: 'local_delivery', shipTo: null, shippingCents: 0, taxCents: 25_175 }),
  'pay-pickup': payOrder(204, { delivery: 'pickup', shipTo: null, shippingCents: 0, taxCents: 25_175 }),
  'pay-pickup-fee': payOrder(206, { delivery: 'pickup', shipTo: null, shippingCents: 2_500, taxCents: 25_175 }),
  // The Stripe Tax switch on: the amount is a line of the session (the order itself reads the same: it is its delivery amount)
  'pay-pickup-line': payOrder(207, { delivery: 'pickup', shipTo: null, shippingCents: 2_500, taxCents: 0 }),
  // Paid from a bank account, which is clearing: still `unpaid` with the header, where admin adds `clearing: true`;
  // `confirming` without
  'pay-clearing': { ...payOrder(205, { delivery: 'pickup', shipTo: null, shippingCents: 0, taxCents: 25_175 }), clearing: true },
  // The three checkout states (no order)
  open: admin.ADMIN_STATUS_OPEN,
  confirming: admin.ADMIN_STATUS_CONFIRMING,
  expired: admin.ADMIN_STATUS_EXPIRED,
}

/**
 * The orders not paid that admin answers every caller about (Stripe took money for them), and the word their
 * state keeps for a caller that did not send the header: admin's old rule, from the shipments.
 */
export const MOCK_OLD_WORD: Record<string, string> = { held: 'paid' }

/**
 * The orders not paid that hold a Stripe session or a clearing bank payment (an office order being paid on
 * the site): a caller that did not send the header is answered with the checkout's word, never the 404.
 */
export const MOCK_PLAIN_STATE: Record<string, 'open' | 'confirming'> = {
  'pay-ship': 'open', 'pay-stripe-tax': 'open', 'pay-local': 'open', 'pay-pickup': 'open', 'pay-pickup-fee': 'open', 'pay-pickup-line': 'open', 'pay-clearing': 'confirming',
}

/** A name's status token: 32 characters of the token's alphabet, readable in the address. */
export const mockOrderToken = (name: string): string => `mock-${name}-`.padEnd(32, '0').slice(0, 32)

/** The answer the mock gives for a token: what admin would, the header included. */
export function mockOrderAnswer(token: string, versionHeader: string | undefined): { status: number; body: unknown } {
  const name = Object.keys(MOCK_ORDERS).find((one) => mockOrderToken(one) === token)
  const body = name === undefined ? undefined : MOCK_ORDERS[name]
  if (name === undefined || !body) return { status: 404, body: admin.ADMIN_NOT_FOUND }
  if (body.state === 'unpaid' && versionHeader !== '2') {
    // An order that is not paid (and not cancelled) is answered only to a caller that asked with exactly `2`,
    // unless Stripe took money for it: then every caller is answered, and one that did not ask gets the old word
    // (an office order being paid on the site: `open` while its session is, `confirming` while a payment clears)
    const plain = MOCK_PLAIN_STATE[name]
    if (plain !== undefined) return { status: 200, body: { state: plain } }
    const oldWord = MOCK_OLD_WORD[name]
    return oldWord === undefined ? { status: 404, body: admin.ADMIN_NOT_FOUND } : { status: 200, body: { ...body, state: oldWord } }
  }
  return { status: 200, body }
}
