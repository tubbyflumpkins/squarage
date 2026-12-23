// Admin's own answers, as literals, for scripts/verifyCheckoutContract.ts. They are copied from admin's
// code and tests (~/code/admin_squarage, read only), NOT written by this site, so a key admin never sends
// (or a null it does send) that the site's parsers mishandle fails a check here instead of a customer's page.
// No email, name, street, token or secret is in any of them.

/**
 * The paid order the status call answers. From src/store/orderStatus.test.ts: `order()` (number 41,
 * paid 71_500, shipping 1500, tax 321) read through `orderAnswer`/`answerLines` (the test "lines take
 * the variant's title and the photo from the frozen line"). Key set: the test "exactly the allowed
 * keys" and tests/e2e/storeOrder.spec.ts line 91. No line has a variantId.
 */
export const ADMIN_ORDER_PAID = {
  state: 'paid',
  number: 41,
  lines: [
    { title: 'Shelf', variantTitle: 'Oak', quantity: 2, unitCents: 30_000, lineCents: 60_000, imageSrc: 'https://photos.invalid/shelf.jpg' },
    { title: 'Stool', variantTitle: '', quantity: 1, unitCents: 10_000, lineCents: 10_000, imageSrc: null },
  ],
  subtotalCents: 70_000,
  discountCents: 0,
  shippingCents: 1500,
  taxCents: 321,
  totalCents: 71_500,
  delivery: 'shipping',
  shipTo: { city: 'Austin', state: 'TX' },
  shipments: [],
}

/** The same order shipped: the shipment keys are `carrier, status, trackingNumber, trackingUrl` (orderStatus.test.ts "exactly the allowed keys"; storeOrder.spec.ts line 127). */
export const ADMIN_ORDER_SHIPPED = {
  ...ADMIN_ORDER_PAID,
  state: 'shipped',
  shipments: [{ carrier: 'UPS', trackingNumber: '1Z-E2E', trackingUrl: 'https://track.example.invalid/1Z-E2E', status: 'in_transit' }],
}

/** A pickup: no shipTo, no shipping (storeOrder.spec.ts line 105; orderStatus.test.ts "shipTo null"). */
export const ADMIN_ORDER_PICKUP = { ...ADMIN_ORDER_PAID, delivery: 'pickup', shipTo: null, shippingCents: 0, totalCents: 70_321 }

/** A shipment whose carrier and tracking are null (orderStatus.ts `shipments` is `string | null` for carrier, trackingNumber, trackingUrl). */
export const ADMIN_ORDER_SHIPMENT_NULLS = { ...ADMIN_ORDER_SHIPPED, shipments: [{ carrier: null, trackingNumber: null, trackingUrl: null, status: 'label_created' }] }

// --- the receipt's keys (admin's orders redesign, 2026-12-17) -----------------------------------
// From the orders branch (~/code/admin_orders, read only): src/store/orderStatus.test.ts, "the receipt
// keys" and "exactly the allowed keys" (the answer's keys are the old ones plus `placedDay`, `payment`,
// `steps`; `payment` is `day, how, refundedCents, status`; a step is `day, key, label, reached`), and
// the contract's section "The order answer since the orders redesign". The same order() as above:
// number 41, placed and paid 2026-12-10.

/** The test "placedDay, payment (whether, when and how, never by whom) and the steps to draw": a shipping order at Shipped. */
export const ADMIN_STEPS_SHIPPED = [
  { key: 'placed', label: 'Order placed', reached: true, day: '2026-12-10' },
  { key: 'in_production', label: 'In production', reached: true, day: '2026-12-11' },
  { key: 'built', label: 'Built', reached: true, day: '2026-12-14' },
  { key: 'shipped', label: 'Shipped', reached: true, day: '2026-12-15' },
  { key: 'delivered', label: 'Delivered', reached: false, day: null },
]
/** A new order: only Placed is reached (the same row, at its first step). */
export const ADMIN_STEPS_PLACED = ADMIN_STEPS_SHIPPED.map((step, i) => (i === 0 ? step : { ...step, reached: false, day: null }))
/** "the pickup and the local delivery have their own rows": a pickup that is ready, and a local delivery's four. */
export const ADMIN_STEPS_PICKUP_READY = [
  { key: 'placed', label: 'Order placed', reached: true, day: '2026-12-10' },
  { key: 'in_production', label: 'In production', reached: true, day: '2026-12-11' },
  { key: 'built', label: 'Built', reached: true, day: '2026-12-14' },
  { key: 'ready_for_pickup', label: 'Ready for pickup', reached: true, day: '2026-12-15' },
  { key: 'picked_up', label: 'Picked up', reached: false, day: null },
]
export const ADMIN_STEPS_LOCAL = [
  { key: 'placed', label: 'Order placed', reached: true, day: '2026-12-10' },
  { key: 'in_production', label: 'In production', reached: false, day: null },
  { key: 'built', label: 'Built', reached: false, day: null },
  { key: 'delivered', label: 'Delivered', reached: false, day: null },
]

const PAID_ONLINE = { status: 'paid', day: '2026-12-10', how: 'online', refundedCents: 0 }

/** Paid online, shipped with a label (state and shipments move together). */
export const ADMIN_RECEIPT_ONLINE = { ...ADMIN_ORDER_SHIPPED, placedDay: '2026-12-10', payment: PAID_ONLINE, steps: ADMIN_STEPS_SHIPPED }
/** "how it was paid is one of three words or null": cash, a transfer, and an old order that does not say. */
export const ADMIN_RECEIPT_CASH = { ...ADMIN_ORDER_PAID, placedDay: '2026-12-10', payment: { ...PAID_ONLINE, how: 'cash' }, steps: ADMIN_STEPS_PLACED }
export const ADMIN_RECEIPT_TRANSFER = { ...ADMIN_RECEIPT_CASH, payment: { ...PAID_ONLINE, how: 'transfer' } }
export const ADMIN_RECEIPT_HOW_NULL = { ...ADMIN_RECEIPT_CASH, payment: { ...PAID_ONLINE, how: null } }
/** "a part refund stays paid with its amount". */
export const ADMIN_RECEIPT_PART_REFUND = { ...ADMIN_RECEIPT_CASH, payment: { ...PAID_ONLINE, refundedCents: 500 } }
/** "cancelled or refunded in full: no steps to draw": refunded in full (everything Stripe took, 71_500). */
export const ADMIN_RECEIPT_REFUNDED = { ...ADMIN_RECEIPT_CASH, state: 'refunded', payment: { status: 'refunded', day: '2026-12-10', how: 'online', refundedCents: 71_500 }, steps: [] }
/** Cancelled after it was paid, and cancelled never paid (the contract: answered to every caller, `payment.status: 'unpaid'`). */
export const ADMIN_RECEIPT_CANCELLED = { ...ADMIN_RECEIPT_CASH, state: 'cancelled', payment: PAID_ONLINE, steps: [] }
export const ADMIN_RECEIPT_CANCELLED_UNPAID = { ...ADMIN_RECEIPT_CASH, state: 'cancelled', payment: { status: 'unpaid', day: null, how: null, refundedCents: 0 }, steps: [] }
/** Not paid (only to a caller that sent `X-Store-Order-Version: 2`): the sixth state, the total is the total due, the steps are sent like any order's. */
export const ADMIN_RECEIPT_UNPAID = { ...ADMIN_RECEIPT_CASH, state: 'unpaid', payment: { status: 'unpaid', day: null, how: null, refundedCents: 0 } }
/**
 * An order Stripe took money for that the office later marked not paid (the test "a caller that did not ask is
 * never told unpaid": `held`, paidDay null, refundedCents 500). Every caller is answered about it. Without the
 * header the state keeps the old rule's word, `paid`, beside a payment that says unpaid; with it the state is `unpaid`.
 */
export const ADMIN_RECEIPT_HELD_NOT_ASKED = { ...ADMIN_RECEIPT_CASH, state: 'paid', payment: { status: 'unpaid', day: null, how: null, refundedCents: 500 } }
export const ADMIN_RECEIPT_HELD_ASKED = { ...ADMIN_RECEIPT_HELD_NOT_ASKED, state: 'unpaid' }
/** A step the office set by hand: shipped, and no shipment (the contract: "the page must draw that without tracking"). */
export const ADMIN_RECEIPT_HAND_SHIPPED = { ...ADMIN_RECEIPT_ONLINE, shipments: [] }
/** A pickup that is ready for pickup is `paid` (nothing has shipped; the steps say the rest). */
export const ADMIN_RECEIPT_PICKUP_READY = { ...ADMIN_ORDER_PICKUP, placedDay: '2026-12-10', payment: PAID_ONLINE, steps: ADMIN_STEPS_PICKUP_READY }
export const ADMIN_RECEIPT_LOCAL = { ...ADMIN_ORDER_PAID, delivery: 'local_delivery', placedDay: '2026-12-10', payment: PAID_ONLINE, steps: ADMIN_STEPS_LOCAL }
/** An order made in the office: every line has `variantTitle: ''` (never null) and `imageSrc: null`; here paid in cash. */
export const ADMIN_RECEIPT_OFFICE = {
  ...ADMIN_RECEIPT_CASH,
  lines: [
    { title: 'Custom shelf', variantTitle: '', quantity: 1, unitCents: 60_000, lineCents: 60_000, imageSrc: null },
    { title: 'Delivery and install', variantTitle: '', quantity: 1, unitCents: 10_000, lineCents: 10_000, imageSrc: null },
  ],
}

export const ADMIN_STATUS_OPEN = { state: 'open' }
export const ADMIN_STATUS_CONFIRMING = { state: 'confirming' }
export const ADMIN_STATUS_EXPIRED = { state: 'expired' }
export const ADMIN_NOT_FOUND = { problem: 'not_found' } // orderStatus.ts NOT_FOUND (status 404, JSON)

/**
 * The start call's 200: `started()` in src/store/start.ts, every key it names; lines are `answerLines`
 * (variantId, title, variantTitle, quantity, unitCents, lineCents, imageSrc: start.ts and the
 * `AnswerLine` type in src/store/checkout.ts). A first start has no shipTo and no options; the
 * reload shape (shipTo and options set) is src/store/start.test.ts / shipping.test.ts's stored row.
 */
export const ADMIN_START_FIRST = {
  checkoutId: '123e4567-e89b-42d3-a456-426614174000',
  statusToken: 'abcdefghijklmnopqrstuvwxyz012345',
  clientSecret: 'cs_test_FAKEFAKEFAKE_secret_FAKE',
  publishableKey: 'pk_test_FAKE',
  expiresAt: '2026-12-16T18:00:00.000Z',
  delivery: 'ship',
  lines: [{ variantId: 'v-walnut', title: 'Shelf', variantTitle: 'Walnut', quantity: 2, unitCents: 30_000, lineCents: 60_000, imageSrc: null }],
  subtotalCents: 60_000,
  changes: [{ variantId: 'v-gone', reason: 'gone' }],
  shipping: { mode: 'calculated' },
  shipTo: null,
  options: [],
  selectedId: null,
}
export const ADMIN_START_PICKUP = { ...ADMIN_START_FIRST, delivery: 'pickup', shipping: { mode: 'pickup' }, changes: [] }
export const ADMIN_START_RELOAD = {
  ...ADMIN_START_FIRST,
  shipTo: { name: 'Test Buyer', phone: '512-555-0100', address: { line1: '1 Test St', city: 'Austin', state: 'TX', postal_code: '78701', country: 'US' } },
  options: [{ id: 'shr_1', kind: 'carrier', label: 'Standard shipping (test)', amountCents: 1500 }],
  selectedId: 'shr_1',
}

/** The shipping call's answers: src/store/shipping.test.ts line 239 (key set `options, selectedId, totals`) and lines 255 and 268 (`no_rates`). */
export const ADMIN_SHIPPING_OFFERS = {
  options: [{ id: 'shr_1', kind: 'carrier', label: 'Standard shipping (test)', amountCents: 1500 }],
  selectedId: 'shr_1',
  totals: { subtotalCents: 60_000, shippingCents: 1500, taxCents: 0, totalCents: 61_500 },
}
export const ADMIN_SHIPPING_UNSELECTED = { ...ADMIN_SHIPPING_OFFERS, selectedId: null } // shipping.test.ts line 284
export const ADMIN_SHIPPING_NO_RATES = { options: [], problem: 'no_rates' }
export const ADMIN_SHIPPING_NO_RATES_REPLACED = { options: [], problem: 'no_rates', clientSecret: 'cs_test_FAKEFAKEFAKE_secret_FAKE2' } // shipping.ts line 116
