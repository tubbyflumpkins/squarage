// Admin's own answers, as literals, for scripts/verifyCheckoutContract.ts. They are copied from admin's
// code and tests (~/code/admin_rebuild, read only), NOT written by this site, so a key admin never sends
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
