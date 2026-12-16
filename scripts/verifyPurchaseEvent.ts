// Checks for the purchase event (lib/purchaseEvent.ts): what Meta's server event and Google
// Analytics get from admin's order answer, and that no token can be in either.
//
// Usage: npx tsx scripts/verifyPurchaseEvent.ts
import { centsToDollars, buildPurchase, purchaseMarkKey, purchaseSourceUrl, parsePurchaseAnswer, consentFromBlob } from '../lib/purchaseEvent'
import type { Order } from '../lib/checkout'

let checks = 0
let failures = 0
function check(name: string, ok: boolean, detail?: string) {
  checks++
  if (!ok) {
    failures++
    console.log(`  FAIL ${name}${detail ? `: ${detail}` : ''}`)
  }
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

const T = 'abcdefghijklmnopqrstuvwxyz012345'

const order = (over: Partial<Order> = {}): Order => ({
  state: 'paid',
  number: 1042,
  lines: [
    { variantId: 'v1', title: 'Harper Shelf', variantTitle: 'Walnut', quantity: 2, unitCents: 49900, lineCents: 99800, imageSrc: null },
    { variantId: null, title: 'Holly Stool', variantTitle: '', quantity: 1, unitCents: 1999, lineCents: 1999, imageSrc: null },
  ],
  subtotalCents: 101799,
  discountCents: 0,
  shippingCents: 1500,
  taxCents: 250,
  totalCents: 51500,
  delivery: 'shipping',
  shipTo: null,
  shipments: [],
  ...over,
})

// cents to dollars is exact
check('51500 -> 515', centsToDollars(51500) === 515)
check('1999 -> 19.99', centsToDollars(1999) === 19.99)
check('1 -> 0.01', centsToDollars(1) === 0.01)
check('0 -> 0', centsToDollars(0) === 0)
check('29 -> 0.29', centsToDollars(29) === 0.29)
check('107 -> 1.07', centsToDollars(107) === 1.07)
check('100000001 -> 1000000.01', centsToDollars(100000001) === 1000000.01)
let allExact = true
for (let c = 0; c <= 200000; c += 7) if (String(centsToDollars(c)) !== (c / 100).toFixed(2).replace(/\.?0+$/, '') && centsToDollars(c) !== Number((c / 100).toFixed(2))) allExact = false
check('every sampled cents value maps to its two-decimal number', allExact)
check('a non-integer is refused', Number.isNaN(centsToDollars(10.5)))
check('a negative is refused', Number.isNaN(centsToDollars(-1)))

// the event is built from paid, shipped, delivered only
for (const state of ['paid', 'shipped', 'delivered'] as const) check(`${state} builds`, buildPurchase(order({ state })) !== null)
for (const state of ['refunded', 'cancelled'] as const) check(`${state} builds nothing`, buildPurchase(order({ state })) === null)
check('a confirming answer builds nothing', buildPurchase({ kind: 'confirming' } as never) === null)
check('an open answer builds nothing', buildPurchase({ kind: 'open' } as never) === null)
check('null builds nothing', buildPurchase(null as never) === null)

const built = buildPurchase(order())!
check('event id is purchase-<number>', built.capi.eventId === 'purchase-1042')
check('event id for a string number', buildPurchase(order({ number: 'SQ-77' }))!.capi.eventId === 'purchase-SQ-77')
check('an unsafe number is refused', buildPurchase(order({ number: 'a b/../c' })) === null)
check('value is the total in dollars', built.capi.customData.value === 515)
check('currency USD', built.capi.customData.currency === 'USD')
check('num_items is the sum of quantities', built.capi.customData.num_items === 3)
check('contents carry quantity and unit price, no id', same(built.capi.customData.contents, [{ quantity: 2, item_price: 499 }, { quantity: 1, item_price: 19.99 }]))
check('contents have no id key', built.capi.customData.contents.every((c) => !('id' in c)))
check('custom data holds only the named keys', same(Object.keys(built.capi.customData).sort(), ['contents', 'currency', 'num_items', 'value']))

// the answer for the browser
check('answer number', built.answer.number === '1042')
check('answer value and currency', built.answer.value === 515 && built.answer.currency === 'USD')
check('answer tax and shipping in dollars', built.answer.tax === 2.5 && built.answer.shipping === 15)
check('answer items', same(built.answer.items, [
  { name: 'Harper Shelf', variant: 'Walnut', quantity: 2, price: 499 },
  { name: 'Holly Stool', variant: '', quantity: 1, price: 19.99 },
]))
check('the answer holds only the named keys', same(Object.keys(built.answer).sort(), ['currency', 'items', 'number', 'shipping', 'tax', 'value']))

// GA parameters
const ga = parsePurchaseAnswer(JSON.parse(JSON.stringify(built.answer))) as { ga: unknown }
check('the answer parses back', ga !== null)
check('ga parameters', same(ga.ga, {
  transaction_id: '1042', value: 515, currency: 'USD', tax: 2.5, shipping: 15,
  items: [
    { item_name: 'Harper Shelf', item_variant: 'Walnut', quantity: 2, price: 499 },
    { item_name: 'Holly Stool', item_variant: '', quantity: 1, price: 19.99 },
  ],
}))
check('a not-yet answer parses to a state', same(parsePurchaseAnswer({ state: 'confirming' }), { state: 'confirming' }))
check('junk parses to null', parsePurchaseAnswer({ x: 1 }) === null && parsePurchaseAnswer(null) === null && parsePurchaseAnswer('a') === null)
check('a negative value in an answer is refused', parsePurchaseAnswer({ ...built.answer, value: -1 }) === null)

// the mark is keyed by the number, never the token
check('mark key from the number', purchaseMarkKey(1042) === 'squarage_purchase_sent_1042')
check('mark key holds no token', !purchaseMarkKey('1042').includes(T))

// no token in the built event, for any input address
const addresses = [
  `https://www.squarage.com/checkout/done?t=${T}`,
  `/checkout/done?t=${T}`,
  `http://127.0.0.1:3000/order/${T}`,
  `https://www.squarage.com/checkout?link=${T}&option=2`,
  `https://www.squarage.com/custom/${T}`,
  `//evil.example/${T}`,
  `javascript:alert('${T}')`,
  `not an address ${T}`,
  `https://user:${T}@www.squarage.com/x?t=${T}#${T}`,
  '',
]
for (const a of addresses) {
  const url = purchaseSourceUrl(a)
  check(`source url for ${a.slice(0, 40)} holds no token`, !url.includes(T) && !url.includes('?') && !url.includes('#') && !url.includes('@'), url)
  check(`source url for ${a.slice(0, 40)} is the done page without query`, /\/checkout\/done$/.test(url), url)
}
check('source url keeps the site origin', purchaseSourceUrl(`https://www.squarage.com/checkout/done?t=${T}`) === 'https://www.squarage.com/checkout/done')
check('source url keeps a local origin', purchaseSourceUrl(`http://127.0.0.1:3000/x?t=${T}`) === 'http://127.0.0.1:3000/checkout/done')
const whole = JSON.stringify(built)
check('the built event has no token-shaped 32 character string', !/[A-Za-z0-9_-]{32}/.test(whole))

// consent: only an explicit rejection stops it
const blob = (m: boolean, a: boolean, version = '1.0') => JSON.stringify({ version, consent: { necessary: true, functional: true, analytics: a, marketing: m } })
check('no blob: allowed', same(consentFromBlob(null), { marketing: true, analytics: true }))
check('marketing rejected', consentFromBlob(blob(false, true)).marketing === false)
check('analytics rejected', consentFromBlob(blob(true, false)).analytics === false)
check('both granted', same(consentFromBlob(blob(true, true)), { marketing: true, analytics: true }))
check('a broken blob: allowed (as the existing helper)', same(consentFromBlob('{{'), { marketing: true, analytics: true }))
check('another version: allowed (as the existing helper)', same(consentFromBlob(blob(false, false, '0.1')), { marketing: true, analytics: true }))

console.log(`${checks} checks, ${failures} failed`)
process.exit(failures === 0 ? 0 : 1)
