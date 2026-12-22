// Checks for the purchase event (lib/purchaseEvent.ts): what Meta's server event and Google
// Analytics get from admin's order answer, and that no token can be in either.
//
// Usage: npx tsx scripts/verifyPurchaseEvent.ts
import { centsToDollars, buildPurchase, metaAnswer, metaMarkable, purchasePageParams, purchaseMarkKey, purchasePlan, purchaseSourceUrl, consentFromBlob } from '../lib/purchaseEvent'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseStatusAnswer, type Order } from '../lib/checkout'
import * as pagePure from '../lib/checkoutPage'
import { PAID_HERE_KEY, checkoutKindOf, forgetCheckoutKind, leaveForDone, paidHereNote, readPaidHere, rememberCheckoutKind } from '../lib/checkoutPage'
import * as admin from './fixtures/adminAnswers'
import { MOCK_ORDERS } from './fixtures/mockOrders'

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
  placedDay: null,
  payment: null,
  steps: null,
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
for (const state of ['refunded', 'cancelled', 'unpaid'] as const) check(`${state} builds nothing`, buildPurchase(order({ state })) === null)
// an order whose payment says it is not paid is no purchase, whatever word its state keeps (the order Stripe
// took money for that the office later marked not paid: admin answers it as paid to a caller that did not ask)
{
  const notPaid = { status: 'unpaid', day: null, how: null, refundedCents: 500 } as const
  for (const state of ['paid', 'shipped', 'delivered'] as const) check(`${state} with a payment that says unpaid builds nothing`, buildPurchase(order({ state, payment: notPaid })) === null)
  check('a paid payment, a part refund, and an answer with no payment key still build (unchanged)', buildPurchase(order({ payment: { status: 'paid', day: '2026-12-10', how: 'online', refundedCents: 0 } })) !== null && buildPurchase(order({ payment: { status: 'paid', day: '2026-12-10', how: 'cash', refundedCents: 500 } })) !== null && buildPurchase(order({ payment: null })) !== null)
  check('the event itself is the one of before for a paid order (the payment key adds nothing to it)', same(buildPurchase(order({ payment: { status: 'paid', day: '2026-12-10', how: 'online', refundedCents: 0 } })), buildPurchase(order())))
  // as the site reads admin's own answer for such an order, through the parser the route and the done page use
  const held = parseStatusAnswer(200, admin.ADMIN_RECEIPT_HELD_NOT_ASKED)
  check("admin's answer for such an order (state paid, payment unpaid, no header) is read as an order and builds nothing", held.kind === 'order' && held.order.state === 'paid' && buildPurchase(held.order) === null)
  check('the route and the page both build through buildPurchase (source)', /const built = buildPurchase\(status\.order\)\n  if \(!built\) return answer\(200, \{ state: status\.order\.state \}\)/.test(readFileSync(join(__dirname, '..', 'app/api/checkout/purchase/route.ts'), 'utf8')) && /const built = buildPurchase\(order, purchaseKind\(kind, note, token\)\)\n  if \(!built\) return/.test(readFileSync(join(__dirname, '..', 'lib/purchaseClient.ts'), 'utf8')))
}
check('a confirming answer builds nothing', buildPurchase({ kind: 'confirming' } as never) === null)
check('an open answer builds nothing', buildPurchase({ kind: 'open' } as never) === null)
check('null builds nothing', buildPurchase(null as never) === null)

// A cart's order (the done page's mark says so): the lines' names go to Google
const built = buildPurchase(order(), 'cart')!
check('event id is purchase-<number>', built.capi.eventId === 'purchase-1042')
check('event id for a string number', buildPurchase(order({ number: 'SQ-77' }))!.capi.eventId === 'purchase-SQ-77')
check('an unsafe number is refused', buildPurchase(order({ number: 'a b/../c' })) === null)
check('value is the total in dollars', built.capi.customData.value === 515)
check('currency USD', built.capi.customData.currency === 'USD')
check('num_items is the sum of quantities', built.capi.customData.num_items === 3)
check('Meta gets no contents key (no content ids exist)', !('contents' in built.capi.customData) && !JSON.stringify(built.capi).includes('contents'))
check('custom data holds only value, currency, num_items', same(Object.keys(built.capi.customData).sort(), ['currency', 'num_items', 'value']))

// Google Analytics' parameters, built from the same order
check('ga parameters', same(built.ga, {
  transaction_id: '1042', value: 515, currency: 'USD', tax: 2.5, shipping: 15,
  items: [
    { item_name: 'Harper Shelf', item_variant: 'Walnut', quantity: 2, price: 499 },
    { item_name: 'Holly Stool', item_variant: '', quantity: 1, price: 19.99 },
  ],
}))
check('ga for a string number', buildPurchase(order({ number: 'SQ-77' }))!.ga.transaction_id === 'SQ-77')

// one mark per channel, keyed by the number, never the token
check('meta mark key', purchaseMarkKey(1042, 'meta') === 'squarage_purchase_sent_meta_1042')
check('ga mark key', purchaseMarkKey('1042', 'ga') === 'squarage_purchase_sent_ga_1042')
check('the two marks differ', purchaseMarkKey(1, 'meta') !== purchaseMarkKey(1, 'ga'))
check('mark keys hold no token', !purchaseMarkKey('1042', 'ga').includes(T) && !purchaseMarkKey('1042', 'meta').includes(T))

// the plan: each channel needs its consent and no mark of its own
const all = { marketing: true, analytics: true }
const planCases: [string, { marketing: boolean; analytics: boolean }, { meta: boolean; ga: boolean }, { meta: boolean; ga: boolean }][] = [
  ['fresh visit, all consent', all, { meta: false, ga: false }, { meta: true, ga: true }],
  ['both marks set: nothing', all, { meta: true, ga: true }, { meta: false, ga: false }],
  ['Meta failed earlier (only GA marked): Meta retries, GA never repeats', all, { meta: false, ga: true }, { meta: true, ga: false }],
  ['GA failed earlier (only Meta marked): GA retries, Meta never repeats', all, { meta: true, ga: false }, { meta: false, ga: true }],
  ['marketing rejected: GA only', { marketing: false, analytics: true }, { meta: false, ga: false }, { meta: false, ga: true }],
  ['analytics rejected: Meta only', { marketing: true, analytics: false }, { meta: false, ga: false }, { meta: true, ga: false }],
  ['both rejected: nothing', { marketing: false, analytics: false }, { meta: false, ga: false }, { meta: false, ga: false }],
  ['marketing rejected, GA marked: nothing', { marketing: false, analytics: true }, { meta: false, ga: true }, { meta: false, ga: false }],
]
for (const [name, consent, marks, want] of planCases) check(`plan: ${name}`, same(purchasePlan(consent, marks), want))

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

// the purchase event carries its own scrubbed address and referrer (a done page's address holds the token)
for (const href of [`https://www.squarage.com/checkout/done?t=${T}`, `http://127.0.0.1:3000/checkout/done?t=${T}&x=1`, `https://www.squarage.com/order/${T}`]) {
  const p = purchasePageParams(href, `https://www.squarage.com/checkout/done?t=${T}`, true)
  check(`page params for ${href.replace(T, '<token>').slice(0, 50)} hold no token`, !JSON.stringify(p).includes(T) && !JSON.stringify(p).includes('?'), JSON.stringify(p))
}
check('done page location is the scrubbed address', purchasePageParams(`https://www.squarage.com/checkout/done?t=${T}`, '', true).page_location === 'https://www.squarage.com/checkout/done')
check('an order page referrer is scrubbed too', purchasePageParams('https://www.squarage.com/checkout/done?t=' + T, `https://www.squarage.com/order/${T}`, true).page_referrer === 'https://www.squarage.com/order/[order]')
check('an empty referrer is left out', !('page_referrer' in purchasePageParams(`https://www.squarage.com/checkout/done?t=${T}`, '', true)))
check('an outside referrer is kept as given', purchasePageParams('https://www.squarage.com/checkout/done', 'https://www.google.com/', true).page_referrer === 'https://www.google.com/')

// Meta's mark means Meta was really sent to
check('sent true only when handed over and ok', same(metaAnswer(true), { sent: true }) && same(metaAnswer(false), { sent: false }))
check('the page marks Meta only for sent true', metaMarkable({ sent: true }) && !metaMarkable({ sent: false }) && !metaMarkable({ state: 'paid' }) && !metaMarkable(null) && !metaMarkable({ sent: 'true' }) && !metaMarkable('sent'))

// consent: only an explicit rejection stops it
const blob = (m: boolean, a: boolean, version = '1.0') => JSON.stringify({ version, consent: { necessary: true, functional: true, analytics: a, marketing: m } })
check('no blob: allowed', same(consentFromBlob(null), { marketing: true, analytics: true }))
check('marketing rejected', consentFromBlob(blob(false, true)).marketing === false)
check('analytics rejected', consentFromBlob(blob(true, false)).analytics === false)
check('both granted', same(consentFromBlob(blob(true, true)), { marketing: true, analytics: true }))
check('a broken blob: allowed (as the existing helper)', same(consentFromBlob('{{'), { marketing: true, analytics: true }))
check('another version: allowed (as the existing helper)', same(consentFromBlob(blob(false, false, '0.1')), { marketing: true, analytics: true }))

// --- an order paid with a discount code: the value is what was paid (admin's total), and no code goes anywhere ---
{
  const answer = parseStatusAnswer(200, MOCK_ORDERS['paid-discount'], false)
  const paid = answer.kind === 'order' ? answer.order : null
  const event = paid ? buildPurchase(paid) : null
  check('discount: admin\'s answer for a discounted, paid order is read as an order and builds a Purchase', paid !== null && paid.discountCents === 17_450 && event !== null)
  check('discount: the value is admin\'s total, the amount actually paid, on both channels', event !== null && event.capi.customData.value === 1814.7 && event.ga.value === 1814.7 && centsToDollars(paid!.totalCents) === 1814.7)
  check('discount: the value is not the price before the discount', event !== null && event.capi.customData.value !== centsToDollars(paid!.subtotalCents + paid!.shippingCents + paid!.taxCents) && paid!.subtotalCents - paid!.discountCents + paid!.shippingCents + paid!.taxCents === paid!.totalCents)
  check('discount: tax and shipping are admin\'s too (the shipping in full, the tax on the discounted lines)', event !== null && event.ga.tax === 149.2 && event.ga.shipping === 95)
  check('discount: Meta\'s event holds only value, currency and num_items, as for any order', event !== null && same(Object.keys(event.capi.customData).sort(), ['currency', 'num_items', 'value']) && same(Object.keys(event.capi).sort(), ['customData', 'eventId']))
  check('discount: Google\'s event has the keys of before: no coupon, no discount, no code', event !== null && same(Object.keys(event.ga).sort(), ['currency', 'items', 'shipping', 'tax', 'transaction_id', 'value']) && event.ga.items.every((item) => same(Object.keys(item).sort(), ['item_name', 'item_variant', 'price', 'quantity'])))
  check('discount: the same order without its discount builds the same event but for the amounts (nothing else tells them apart)', (() => { const plain = buildPurchase({ ...paid!, discountCents: 0 }); return plain !== null && same(plain, event) })())
  check('discount: the id and the marks are the order number\'s, as for any order', event !== null && event.capi.eventId === 'purchase-119' && purchaseMarkKey(119, 'meta') === 'squarage_purchase_sent_meta_119' && purchaseMarkKey(119, 'ga') === 'squarage_purchase_sent_ga_119')
  const sources = ['lib/purchaseEvent.ts', 'app/api/checkout/purchase/route.ts', 'components/checkout/DonePage.tsx', 'lib/metaCapi.ts', 'lib/metaPixel.ts']
  check('discount: nothing that builds or sends a Purchase names a discount, a coupon or a code, or reads the code\'s storage', sources.every((f) => { const text = readFileSync(join(__dirname, '..', f), 'utf8'); return !/coupon|promo|discount|email_popup_discount_code|squarage_discount_arrival/i.test(text) && !/\bcode\b(?!\s*[:=]\s*(META_TEST|testEventCode))/.test(text.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/test_event_code|testEventCode|status code|\.code\b|error_code|postal_code|zip_code/gi, '')) }))
}

// --- Google's purchase for an order that did not come from a cart: one fixed item name, never the lines' text ---
// A link's lines are typed by the studio in labs (an invoice's descriptions can hold a customer's name). Only an order this
// browser knows to be a cart's sends its lines' names; a link's order, and one with no mark, sends "Custom order".
{
  type Kind = 'cart' | 'link' | null
  const build = buildPurchase as unknown as (o: unknown, kind?: Kind) => ReturnType<typeof buildPurchase>
  const typed = order({ lines: [
    { variantId: null, title: 'Oak sheets for Jane Roe', variantTitle: 'Jane\'s kitchen', quantity: 3, unitCents: 12_000, image: null },
    { variantId: null, title: 'Delivery to 12 Elm St', variantTitle: null, quantity: 1, unitCents: 4_000, image: null },
  ] as never, subtotalCents: 40_000, shippingCents: 0, taxCents: 0, totalCents: 40_000 })
  const link = build(typed, 'link')
  const unknown = build(typed, null)
  const cart = build(typed, 'cart')
  const fixed = [{ item_name: 'Custom order', item_variant: '', quantity: 1, price: 400 }]
  check('link: Google\'s items are one line named "Custom order", at the order\'s subtotal', link !== null && same(link.ga.items, fixed), JSON.stringify(link?.ga.items))
  check('link: no typed word leaves in Google\'s event', link !== null && !/Jane|Oak|Elm|kitchen|Delivery/.test(JSON.stringify(link.ga)))
  check('link: the rest of Google\'s event is the order\'s (number, value, tax, shipping), and Meta\'s is as for any order', link !== null && cart !== null && same({ ...link.ga, items: 0 }, { ...cart.ga, items: 0 }) && same(link.capi, cart.capi) && link.capi.customData.num_items === 4)
  check('an order with no mark in this browser is treated as a link\'s (nothing typed leaves unless it is known to be a cart\'s)', unknown !== null && same(unknown.ga.items, fixed) && same(build(typed)?.ga.items, fixed))
  check('a cart\'s order still sends its lines\' names, as before', cart !== null && same(cart.ga.items.map((i) => i.item_name), ['Oak sheets for Jane Roe', 'Delivery to 12 Elm St']) && same(buildPurchase(order(), 'cart' as never)?.ga.items.map((i) => i.item_name), ['Harper Shelf', 'Holly Stool']))
  const done = readFileSync(join(__dirname, '..', 'components/checkout/DonePage.tsx'), 'utf8')
  const client = readFileSync(join(__dirname, '..', 'lib/purchaseClient.ts'), 'utf8')
  check('the done page hands the purchase the kind its mark says (cart, link or none), and the sender builds with it, or with the kind the checkout page\'s note says (R1)', /void reportPurchase\(token, answer\.order, kind\)/.test(done) && /export async function reportPurchase\(token: string, order: Order, kind: CheckoutKind \| null\): Promise<void>/.test(client) && /const built = buildPurchase\(order, purchaseKind\(kind, note, token\)\)/.test(client))
}

// --- R1: a cart's order paid by card on the checkout page. The page takes the paid lines out of the cart and the kind
// mark with them before it leaves, so the done page finds no mark. The one exit's note says the kind in so many words,
// and the purchase is built with the mark, else with the note's kind. "Paid here" alone is never read as a cart's ---
{
  type Kind = 'cart' | 'link' | 'order' | null
  const purchaseKind = (pagePure as unknown as { purchaseKind?: (mark: Kind, note: string | null | undefined, token: string) => Kind }).purchaseKind
  const exit = leaveForDone as unknown as (i: { statusToken: string; lines: number; kind: Kind; store: (k: string, v: string) => void; go: (a: string) => void }) => void
  const TOKEN = 'st_' + 'r'.repeat(40)
  const typed = order({ lines: [{ variantId: null, title: 'Oak sheets for Jane Roe', variantTitle: 'Jane\'s kitchen', quantity: 3, unitCents: 12_000, image: null }] as never, subtotalCents: 36_000, shippingCents: 0, taxCents: 0, totalCents: 36_000 })
  check('paid here (R1): there is one pure step that says the kind a purchase is built with', typeof purchaseKind === 'function')
  if (purchaseKind) {
    // the exit, in the page's order: the start answer marked the token a cart's; the card is paid on the page, so the mark is
    // taken away (paidLeavesCart); then the one exit writes its note and goes
    const leave = (kind: Kind) => {
      const session = new Map<string, string>()
      let marks = rememberCheckoutKind(null, TOKEN, kind === 'link' ? 'link' : 'cart')
      if (kind !== 'link') marks = forgetCheckoutKind(marks, TOKEN)
      const went: string[] = []
      exit({ statusToken: TOKEN, lines: 2, kind, store: (k, v) => { session.set(k, v) }, go: (a) => { went.push(a) } })
      return { marks, note: session.get(PAID_HERE_KEY) ?? null, went }
    }
    // then the done page's read: its mark, and the kind the purchase is built with
    const cartExit = leave('cart')
    const mark = checkoutKindOf(cartExit.marks, TOKEN)
    const kind = purchaseKind(mark, cartExit.note, TOKEN)
    const built = buildPurchase(order(), kind)
    check('paid here (R1): the exit, then the done page\'s read: the mark is gone, the note says "cart", and Google\'s purchase carries the lines\' names', mark === null && kind === 'cart' && built !== null && same(built.ga.items.map((i) => i.item_name), ['Harper Shelf', 'Holly Stool']), JSON.stringify(built?.ga.items))
    check('paid here (R1): the note still holds a stamp, the number of lines and the one word: never the token, and the page still goes', cartExit.note !== null && !cartExit.note.includes(TOKEN) && cartExit.note.length < 50 && same(JSON.parse(cartExit.note).slice(1), [2, 'cart']) && same(cartExit.went, [`/checkout/done?t=${TOKEN}`]) && same(readPaidHere(cartExit.note, TOKEN), { lines: 2, kind: 'cart', bank: false }))
    const linkExit = leave('link')
    const linkKind = purchaseKind(checkoutKindOf(linkExit.marks, TOKEN), linkExit.note, TOKEN)
    const fixed = [{ item_name: 'Custom order', item_variant: '', quantity: 1, price: 360 }]
    check('paid here (R1): a link\'s order: the mark says link, the note says link, and the typed text goes out on no path', linkKind === 'link' && purchaseKind(null, linkExit.note, TOKEN) === 'link' && same(buildPurchase(typed, linkKind)?.ga.items, fixed) && same(buildPurchase(typed, purchaseKind(null, linkExit.note, TOKEN))?.ga.items, fixed) && !/Jane|Oak|kitchen/.test(JSON.stringify(buildPurchase(typed, linkKind)?.ga)))
    check('paid here (R1): the mark wins over the note', purchaseKind('link', cartExit.note, TOKEN) === 'link' && purchaseKind('cart', linkExit.note, TOKEN) === 'cart')
    // a note that names no kind (the old form, an exit that knew none), a note of another token, no note, a broken one: no kind
    const old = paidHereNote(TOKEN, 2)
    check('paid here (R1): "paid here" with no kind in the note is never read as a cart\'s: the purchase is "Custom order"', [old, JSON.stringify([JSON.parse(old)[0], 2, 'CART']), JSON.stringify([JSON.parse(old)[0], 2, 1]), JSON.stringify([JSON.parse(old)[0], 2, null]), leave(null).note, null, undefined, '', '{', '[]'].every((note) => purchaseKind(null, note, TOKEN) === null) && same(buildPurchase(typed, purchaseKind(null, old, TOKEN))?.ga.items, fixed) && same(readPaidHere(old, TOKEN), { lines: 2, kind: null, bank: false }))
    check('paid here (R1): a note is for its own token only', purchaseKind(null, cartExit.note, 'st_' + 's'.repeat(40)) === null)
  }
  const client = readFileSync(join(__dirname, '..', 'lib/purchaseClient.ts'), 'utf8')
  const page = readFileSync(join(__dirname, '..', 'components/checkout/CheckoutPage.tsx'), 'utf8')
  check('paid here (R1): the sender builds with that step: the kind handed over, else the note\'s, read from this tab\'s storage (a blocked storage is no note)', /let note: string \| null = null\s*try \{ note = window\.sessionStorage\.getItem\(PAID_HERE_KEY\) \} catch \{[^}]*\}\s*const built = buildPurchase\(order, purchaseKind\(kind, note, token\)\)/.test(client) && (client.match(/buildPurchase\(/g) ?? []).length === 1)
  check('paid here (R1): every exit of the checkout page says its kind: the confirm\'s, a start answer of closed, an office order\'s "confirming", the recovery', /function goDone\(statusToken: string, lines: number, kind: CheckoutKind, bank = false\) \{\s*leaveForDone\(\{ statusToken, lines, kind, bank, store:/.test(page) && /const kindOfSource = \(source: Source\): CheckoutKind => \(source === null \? 'cart' : 'order' in source \? 'order' : 'link'\)/.test(page) && (page.match(/goDone\(/g) ?? []).length === 5 && /goDone\(result\.statusToken, psRef\.current\.start\?\.lines\.length \?\? 0, asLink \? 'link' : 'cart'\)/.test(page) && /goDone\(leaves\.statusToken, psRef\.current\.start\?\.lines\.length \?\? 0, kind\)/.test(page) && /goDone\(token, psRef\.current\.start\?\.lines\.length \?\? 0, kindOfSource\(linkRef\.current\)\)/.test(page) && /goDone\(token, paid\.length, kind, kind === 'order' && methodRef\.current === BANK_METHOD\)/.test(page))
}

console.log(`${checks} checks, ${failures} failed`)
process.exit(failures === 0 ? 0 : 1)
