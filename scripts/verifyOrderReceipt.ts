// Checks for the customer's receipt (lib/orderReceipt.ts): the words /order/<token> prints for each
// shape of admin's order answer, the tracker's row, the number's form, and the done page's one line.
// The shapes are admin's own (scripts/fixtures/adminAnswers.ts), read through the site's parser first.
//
// Usage: npx tsx scripts/verifyOrderReceipt.ts
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseStatusAnswer, type Order } from '../lib/checkout'
import { doneView, orderStateWords } from '../lib/checkoutPage'
import {
  NOT_PAID, NOT_PAID_YET, ORDER_CANCELLED, ORDER_REFUNDED, REFUNDED_IN_FULL, TRACKER_SAID, UNPAID_QUESTIONS,
  amountRows, doneHeading, doneTitle, orderNumberText, paymentLines, receiptDay, receiptOf, startLine, trackerOf, underHeading, whereWords,
} from '../lib/orderReceipt'
import { buildPurchase, purchaseMarkKey } from '../lib/purchaseEvent'
import * as admin from './fixtures/adminAnswers'
import { MOCK_ORDERS } from './fixtures/mockOrders'

let checks = 0
let failures = 0
// A check that could not be made here (it needs this repository's history). Never a silent pass: it is
// printed where it would have run and again in the last line.
const skipped: string[] = []
function check(name: string, ok: boolean, detail?: string) {
  checks++
  if (!ok) {
    failures++
    console.log(`  FAIL ${name}${detail ? `: ${detail}` : ''}`)
  }
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const read = (f: string) => readFileSync(join(__dirname, '..', f), 'utf8')

/** Admin's answer as the order page holds it (its read asks for orders that are not paid). */
function order(body: unknown): Order {
  const r = parseStatusAnswer(200, body, true)
  if (r.kind !== 'order') throw new Error('fixture does not parse')
  return r.order
}
const receipt = (body: unknown) => {
  const r = receiptOf(order(body))
  if (!r) throw new Error('no receipt')
  return r
}

// --- the number ---
check('number: at least four digits', orderNumberText(102) === '#0102' && orderNumberText(7) === '#0007' && orderNumberText(0) === '#0000' && orderNumberText(1042) === '#1042')
check('number: more when the number is longer', orderNumberText(12345) === '#12345' && orderNumberText(1234567) === '#1234567')
check('number: a number sent as text reads the same; text that is no number is left as it is', orderNumberText('102') === '#0102' && orderNumberText(' 64 ') === '#0064' && orderNumberText('A-17') === '#A-17')
check('number: analytics keep the plain number (the purchase ids and their stored marks)', (() => {
  const built = buildPurchase(order({ ...admin.ADMIN_RECEIPT_CASH, number: 102 }))
  return !!built && built.ga.transaction_id === '102' && built.capi.eventId === 'purchase-102' && !purchaseMarkKey('102', 'meta').includes('0102') && !/orderNumberText/.test(read('lib/purchaseEvent.ts') + read('lib/purchaseClient.ts') + read('app/api/checkout/purchase/route.ts') + read('lib/analyticsAddress.ts'))
})())
check('number: both pages print it through the one helper, and nothing prints "#" + the number by hand', /heading=\{`Order \$\{orderNumberText\(result\.order\.number\)\}`\}/.test(read('app/order/[token]/page.tsx')) && /heading=\{doneHeading\(order\)\}/.test(read('components/checkout/DonePage.tsx')) && doneHeading({ state: 'paid', number: 102 }) === 'Thank you. Your order #0102 is confirmed.' && ['app/order/[token]/page.tsx', 'components/checkout/DonePage.tsx', 'components/checkout/OrderView.tsx', 'components/checkout/CheckoutPage.tsx', 'components/checkout/parts.tsx'].every((f) => !/#\$\{[^}]*number/.test(read(f))))

// --- days ---
check('day: "Dec 5, 2026", always with the year, no leading zero', receiptDay('2026-12-05') === 'Dec 5, 2026' && receiptDay('2027-01-31') === 'Jan 31, 2027' && receiptDay('2026-02-09') === 'Feb 9, 2026')
check('day: what is no day is nothing', receiptDay(null) === '' && receiptDay(undefined) === '' && receiptDay('') === '' && receiptDay('2026-13-05') === '' && receiptDay('Dec 5') === '')
check('day: read from the text, never through a Date (a reader west of the studio must not see the day before)', !/new Date|Date\.parse|toLocale|Intl\.DateTimeFormat/.test(read('lib/orderReceipt.ts').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')))

// --- the payment, a line at a time ---
const pay = (payment: Record<string, unknown>, cancelled = false) => paymentLines({ status: 'paid', day: '2026-12-05', how: null, refundedCents: 0, ...payment } as Parameters<typeof paymentLines>[0], cancelled)
check('payment: paid in cash', same(pay({ how: 'cash' }), ['Paid Dec 5, 2026 in cash']))
check('payment: paid by bank transfer', same(pay({ how: 'transfer' }), ['Paid Dec 5, 2026 by bank transfer']))
check('payment: paid online', same(pay({ how: 'online' }), ['Paid Dec 5, 2026 online']))
check('payment: how not said', same(pay({ how: null }), ['Paid Dec 5, 2026']))
check('payment: paid on a day nobody wrote down', same(pay({ day: null, how: 'cash' }), ['Paid in cash']) && same(pay({ day: null }), ['Paid']))
check('payment: a part refund is a second line, "Refunded $X"', same(pay({ how: 'online', refundedCents: 42_500 }), ['Paid Dec 5, 2026 online', 'Refunded $425.00']) && same(pay({ refundedCents: 500 }), ['Paid Dec 5, 2026', 'Refunded $5.00']))
check('payment: refunded in full says so plainly, under the day it was paid', same(pay({ status: 'refunded', how: 'online', refundedCents: 200_578 }), ['Paid Dec 5, 2026 online', REFUNDED_IN_FULL]) && REFUNDED_IN_FULL === 'Refunded in full')
check('payment: not paid', same(pay({ status: 'unpaid', day: null }), [NOT_PAID_YET]) && NOT_PAID_YET === 'Not paid yet.')
check('payment: not paid and cancelled: nothing is due, so no "yet"', same(pay({ status: 'unpaid', day: null }, true), [NOT_PAID]) && NOT_PAID === 'Not paid')
check('payment: an order that is not paid has no line that starts "Paid" or says "Refunded"', [false, true].every((c) => pay({ status: 'unpaid', day: '2026-12-05', how: 'cash', refundedCents: 500 }, c).every((line) => !/^Paid|Refunded/.test(line))))
check('payment: never a company', !/stripe|shopify|klarna|visa|paypal/i.test(read('lib/orderReceipt.ts')))

// --- where it goes ---
check('where: a delivery, a local delivery, a pickup', whereWords('shipping', { city: 'Austin', state: 'TX' }) === 'Delivery to Austin, TX' && whereWords('local_delivery', { city: 'Pasadena', state: 'CA' }) === 'Local delivery to Pasadena, CA' && whereWords('pickup', null) === 'Pickup')
check('where: a pickup is one word whatever came with it: never a place, an address or a phone number', whereWords('pickup', { city: 'Los Angeles', state: 'CA' }) === 'Pickup' && !/\d{3}[-. )]\d{3}|Los Angeles|\bSt\b|Ave|Blvd|Street/.test(read('lib/orderReceipt.ts')))
check('where: no city sent: the kind alone', whereWords('shipping', null) === 'Delivery' && whereWords('local_delivery', null) === 'Local delivery' && whereWords('shipping', { city: '', state: 'TX' }) === 'Delivery')

// --- the tracker ---
const shippedRow = trackerOf(order(admin.ADMIN_RECEIPT_ONLINE).steps)
check('tracker: admin\'s steps, in admin\'s order, with admin\'s labels', shippedRow.map((s) => s.label).join('|') === 'Order placed|In production|Built|Shipped|Delivered' && shippedRow.map((s) => s.key).join() === 'placed,in_production,built,shipped,delivered')
check('tracker: the current step is the last one reached; before it done, after it not yet', shippedRow.map((s) => s.at).join() === 'done,done,done,current,next')
check('tracker: a reached step has its day; a step to come never has one', shippedRow.map((s) => s.day).join('|') === 'Dec 10, 2026|Dec 11, 2026|Dec 14, 2026|Dec 15, 2026|')
check('tracker: what a screen reader is told', shippedRow.map((s) => s.said).join('|') === 'Done|Done|Done|Current step|Not yet' && same(TRACKER_SAID, { done: 'Done', current: 'Current step', next: 'Not yet' }))
check('tracker: a new order is at its first step', trackerOf(order(admin.ADMIN_RECEIPT_CASH).steps).map((s) => s.at).join() === 'current,next,next,next,next')
check('tracker: everything reached: the last step is the current one', trackerOf(order(MOCK_ORDERS.delivered).steps).map((s) => s.at).join() === 'done,done,done,done,current')
check('tracker: a pickup and a local delivery draw their own rows as sent', trackerOf(order(admin.ADMIN_RECEIPT_PICKUP_READY).steps).map((s) => `${s.label}:${s.at}`).join('|') === 'Order placed:done|In production:done|Built:done|Ready for pickup:current|Picked up:next' && trackerOf(order(admin.ADMIN_RECEIPT_LOCAL).steps).length === 4)
check('tracker: a reached step whose day was not recorded has no day', trackerOf(order(MOCK_ORDERS['hand-shipped']).steps)[1].day === '' && trackerOf(order(MOCK_ORDERS['hand-shipped']).steps)[1].at === 'done')
check('tracker: no row for [], for "not sent", or when nothing was reached', trackerOf([]).length === 0 && trackerOf(null).length === 0 && trackerOf([{ key: 'placed', label: 'Order placed', reached: false, day: null }]).length === 0)
check('tracker: never worked out from the delivery (a pickup sent a shipping row draws the shipping row)', receipt({ ...admin.ADMIN_RECEIPT_ONLINE, delivery: 'pickup', shipTo: null }).tracker.map((s) => s.key).join() === 'placed,in_production,built,shipped,delivered' && !/delivery/.test(trackerOf.toString()))

// --- the receipt, shape by shape ---
const online = receipt(admin.ADMIN_RECEIPT_ONLINE)
check('receipt: paid online and shipped', same({ ...online, tracker: online.tracker.length }, { placed: 'Placed Dec 10, 2026', tracker: 5, notice: null, totalLabel: 'Total', payment: ['Paid Dec 10, 2026 online'], where: 'Delivery to Austin, TX', questions: null }))
check('receipt: paid in cash / by transfer / how not said', same(receipt(admin.ADMIN_RECEIPT_CASH).payment, ['Paid Dec 10, 2026 in cash']) && same(receipt(admin.ADMIN_RECEIPT_TRANSFER).payment, ['Paid Dec 10, 2026 by bank transfer']) && same(receipt(admin.ADMIN_RECEIPT_HOW_NULL).payment, ['Paid Dec 10, 2026']))
check('receipt: a part refund', same(receipt(admin.ADMIN_RECEIPT_PART_REFUND).payment, ['Paid Dec 10, 2026 online', 'Refunded $5.00']) && receipt(admin.ADMIN_RECEIPT_PART_REFUND).tracker.length === 5 && receipt(admin.ADMIN_RECEIPT_PART_REFUND).notice === null)
const refunded = receipt(admin.ADMIN_RECEIPT_REFUNDED)
check('receipt: refunded in full: said plainly, no tracker', refunded.notice === ORDER_REFUNDED && ORDER_REFUNDED === 'This order was refunded.' && refunded.tracker.length === 0 && same(refunded.payment, ['Paid Dec 10, 2026 online', 'Refunded in full']) && refunded.totalLabel === 'Total')
const cancelled = receipt(admin.ADMIN_RECEIPT_CANCELLED)
check('receipt: cancelled: said so, no tracker, the payment as it was', cancelled.notice === ORDER_CANCELLED && ORDER_CANCELLED === 'This order was cancelled.' && cancelled.tracker.length === 0 && same(cancelled.payment, ['Paid Dec 10, 2026 online']) && cancelled.questions === null)
const cancelledUnpaid = receipt(admin.ADMIN_RECEIPT_CANCELLED_UNPAID)
check('receipt: cancelled, never paid: "Not paid", a plain Total, nothing due, no question line', cancelledUnpaid.notice === ORDER_CANCELLED && same(cancelledUnpaid.payment, ['Not paid']) && cancelledUnpaid.totalLabel === 'Total' && cancelledUnpaid.questions === null)
check('receipt: a cancelled or refunded order has no tracker even if a row came with it', receipt({ ...admin.ADMIN_RECEIPT_CANCELLED, steps: admin.ADMIN_STEPS_SHIPPED }).tracker.length === 0 && receipt({ ...admin.ADMIN_RECEIPT_REFUNDED, steps: admin.ADMIN_STEPS_SHIPPED }).tracker.length === 0)
const unpaid = receipt(admin.ADMIN_RECEIPT_UNPAID)
check('receipt: not paid: "Not paid yet.", "Total due", the question line, and its steps like any order', same(unpaid.payment, ['Not paid yet.']) && unpaid.totalLabel === 'Total due' && unpaid.questions === UNPAID_QUESTIONS && UNPAID_QUESTIONS === 'Questions? Reply to your order email.' && unpaid.tracker.length === 5 && unpaid.notice === null)
check('receipt: an order Stripe was paid for that the office marked not paid reads as not paid, whatever was refunded on it', (() => { const r = receipt(admin.ADMIN_RECEIPT_HELD_ASKED); return same(r.payment, ['Not paid yet.']) && r.totalLabel === 'Total due' && r.questions === UNPAID_QUESTIONS })())
check('receipt: not paid: no word on the page says paid', !/\bpaid\b/i.test(JSON.stringify({ ...unpaid, payment: unpaid.payment.map((l) => l.replace('Not paid yet.', '')) })))
check('receipt: not paid and no row to draw: still never the state words of a paid order', (() => { const r = receipt({ ...admin.ADMIN_RECEIPT_UNPAID, steps: undefined }); return r.notice === null && r.tracker.length === 0 && same(r.payment, ['Not paid yet.']) && r.totalLabel === 'Total due' })())
check('receipt: a step set by hand: the tracker says shipped (the page draws no tracking: there is no shipment)', (() => { const o = order(admin.ADMIN_RECEIPT_HAND_SHIPPED); return o.shipments.length === 0 && receiptOf(o)?.tracker[3].at === 'current' && receiptOf(o)?.tracker[3].label === 'Shipped' })())
check('receipt: a pickup: "Pickup", its own row', (() => { const r = receipt(admin.ADMIN_RECEIPT_PICKUP_READY); return r.where === 'Pickup' && r.tracker[3].label === 'Ready for pickup' && r.tracker[3].at === 'current' })())
check('receipt: a local delivery', receipt(admin.ADMIN_RECEIPT_LOCAL).where === 'Local delivery to Austin, TX' && receipt(admin.ADMIN_RECEIPT_LOCAL).tracker.length === 4)
check('receipt: an office order (no variant, no photo) is a receipt like any other', (() => { const r = receipt(admin.ADMIN_RECEIPT_OFFICE); return same(r.payment, ['Paid Dec 10, 2026 in cash']) && r.tracker.length === 5 })())
check('receipt: no day placed sent: no "Placed" line', receipt({ ...admin.ADMIN_RECEIPT_ONLINE, placedDay: undefined }).placed === null)
check('receipt: a row the page could not trust: the state in words in its place, as before the row existed', (() => { const r = receipt({ ...admin.ADMIN_RECEIPT_ONLINE, steps: [{ key: 'mystery', label: 'Mystery', reached: true, day: null }] }); return r.tracker.length === 0 && r.notice === orderStateWords('shipped') })())
check('receipt: every mock order with a payment has a receipt whose lines are short and carry no dash', Object.entries(MOCK_ORDERS).filter(([, body]) => 'payment' in body).every(([, body]) => { const r = receipt(body); return [r.placed, r.notice, r.questions, r.where, ...r.payment, ...r.tracker.map((s) => s.label)].every((line) => line === null || (line.length <= 40 && !/[—–]/.test(line))) }))

// --- an answer from before the redesign draws as it always did ---
check('old answer: no receipt at all (the page keeps its old drawing)', receiptOf(order(admin.ADMIN_ORDER_PAID)) === null && receiptOf(order(admin.ADMIN_ORDER_SHIPPED)) === null && receiptOf(order(admin.ADMIN_ORDER_PICKUP)) === null && startLine(order(admin.ADMIN_ORDER_PAID)) === null)
check('old answer: its state line is the one of before', orderStateWords('paid') === 'Paid. We are building it.' && orderStateWords('shipped') === 'Shipped' && orderStateWords('delivered') === 'Delivered')
check('where it goes is said one way on every page: no pickup place and no "Shipping to" anywhere a customer reads an order', ['lib/orderReceipt.ts', 'components/checkout/OrderView.tsx', 'components/checkout/DonePage.tsx', 'app/order/[token]/page.tsx'].every((f) => !/Pick up in|Shipping\$\{|Shipping to|deliveryWords/.test(read(f))) && !/deliveryWords|`Shipping\$\{/.test(read('lib/checkoutPage.ts')))
{
  // The old drawing, element for element, is the page's at 6872618 (the base of this work) but for the number's form and the one line's source
  const view = read('components/checkout/OrderView.tsx')
  check('the short drawing (the done page, and an old answer on the order page) is whole, in its order: heading, one line, lines, amounts, where it goes in the receipt\'s words, tracking, the link', /<h2 className="font-neue-haas text-2xl font-bold text-squarage-black md:text-3xl">\{heading\}<\/h2>\s*\{\/\*[^*]*\*\/\}\s*<p className="mt-2 font-neue-haas text-lg text-squarage-black\/80">\{underHeading\(order\)\}<\/p>[\s\S]*<OrderLines lines=\{order\.lines\} photoOrigins=\{photoOrigins\} className="mt-8" \/>\s*<Amounts order=\{order\} totalLabel="Total" \/>\s*\{\/\*[^*]*\*\/\}\s*<p className="mt-6 font-neue-haas text-base text-squarage-black\/80">\{whereWords\(order\.delivery, order\.shipTo\)\}<\/p>\s*<Shipments shipments=\{order\.shipments\} className="mt-4" \/>[\s\S]*View this order any time/.test(view))
  check('the receipt is drawn only when asked for AND the answer has its keys', /const drawn = receipt \? receiptOf\(order\) : null\n  if \(drawn\) return <ReceiptView/.test(view) && /receipt \/>/.test(read('app/order/[token]/page.tsx')) && !/\breceipt\b/.test(read('components/checkout/DonePage.tsx').replace(/\/\/.*$/gm, '')))
}

// --- the done page ---
check('done: one calm line from admin\'s row: where it is and what comes next', startLine(order(admin.ADMIN_RECEIPT_CASH)) === 'Order placed. Next: In production.' && startLine(order(admin.ADMIN_RECEIPT_ONLINE)) === 'Shipped. Next: Delivered.' && startLine(order(admin.ADMIN_RECEIPT_PICKUP_READY)) === 'Ready for pickup. Next: Picked up.')
check('done: the last step has no next', startLine(order(MOCK_ORDERS.delivered)) === 'Delivered.' && startLine(order(MOCK_ORDERS['picked-up'])) === 'Picked up.')
check('done: no row, a cancelled or a refunded order: no line (the state in words, as before)', startLine(order(admin.ADMIN_RECEIPT_CANCELLED)) === null && startLine(order(admin.ADMIN_RECEIPT_REFUNDED)) === null && startLine(order({ ...admin.ADMIN_RECEIPT_ONLINE, steps: undefined })) === null)
check('done: the line under the heading: cancelled and refunded in the receipt\'s own sentences, else where it starts, else the state in words', underHeading(order(admin.ADMIN_RECEIPT_CANCELLED)) === ORDER_CANCELLED && underHeading(order(admin.ADMIN_RECEIPT_CANCELLED_UNPAID)) === ORDER_CANCELLED && underHeading(order(admin.ADMIN_RECEIPT_REFUNDED)) === ORDER_REFUNDED && underHeading(order(admin.ADMIN_RECEIPT_CASH)) === 'Order placed. Next: In production.' && underHeading(order(admin.ADMIN_ORDER_PAID)) === 'Paid. We are building it.' && underHeading(order(admin.ADMIN_ORDER_SHIPPED)) === 'Shipped' && underHeading(order({ ...admin.ADMIN_ORDER_PAID, state: 'cancelled' })) === ORDER_CANCELLED && underHeading(order({ ...admin.ADMIN_ORDER_PAID, state: 'refunded' })) === ORDER_REFUNDED)
check('done: the heading says "is confirmed." only of an order that stands', (['paid', 'shipped', 'delivered'] as const).every((state) => doneHeading({ state, number: 102 }) === 'Thank you. Your order #0102 is confirmed.') && (['cancelled', 'refunded', 'unpaid'] as const).every((state) => doneHeading({ state, number: 102 }) === 'Order #0102') && doneHeading({ state: 'cancelled', number: 12345 }) === 'Order #12345')
check('done: a cancelled or refunded order is still no purchase and empties only by the mark, as before (the rules did not move)', buildPurchase(order(admin.ADMIN_RECEIPT_CANCELLED)) === null && buildPurchase(order(admin.ADMIN_RECEIPT_REFUNDED)) === null && buildPurchase(order(admin.ADMIN_RECEIPT_CANCELLED_UNPAID)) === null)
check('done: an order that is not paid has no such line, and its state in words is never "Paid" or "Confirmed"', startLine(order(admin.ADMIN_RECEIPT_UNPAID)) === null && orderStateWords('unpaid') === 'Not paid yet.')
{
  // The done page cannot hold an order that is not paid: its status call does not ask for one, and both parsers on its path refuse one
  const viaRoute = parseStatusAnswer(200, admin.ADMIN_RECEIPT_UNPAID)
  check('done: an order that is not paid never reaches the page as an order: it is "not found", the page\'s missing view', viaRoute.kind === 'not_found' && doneView(viaRoute, 0).kind === 'missing' && doneView(viaRoute, 0, true).kind === 'missing')
  check('done: and no purchase is built for one', buildPurchase({ ...order(admin.ADMIN_RECEIPT_UNPAID) }) === null)
  const done = read('components/checkout/DonePage.tsx')
  check('done: the purchase is reported only for a paid, shipped or delivered order (unchanged)', /\['paid', 'shipped', 'delivered'\]\.includes\(answer\.order\.state\)/.test(done))
  // The done page against the page at 6872618, read from this repository's history. Where there is no history
  // (a copy without .git, a shallow clone) the comparison cannot be made, and says so: SKIPPED, never a pass.
  {
    const name = 'done: its asking, emptying and notes are the lines of before (only the title\'s line, the heading\'s line, the imports, the purchase call\'s kind, and an office order\'s lines: its kind, its bank wait)'
    let base: string | null = null
    try { base = execFileSync('git', ['show', '6872618:components/checkout/DonePage.tsx'], { cwd: join(__dirname, '..'), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }) } catch { base = null }
    if (base === null) {
      skipped.push(name)
      console.log(`  SKIPPED (commit 6872618 cannot be read here: no git history) ${name}`)
    } else {
      // The lines that may differ: the import, the title (the h1), the heading handed to the order view, and the
      // purchase call (it now hands over the kind the page's mark says: a link's order sends no typed line names)
      // An office order paid on the site (/pay) added, and only these: the kind read from the address (`doneKind`), a link
      // of its own that is not the cart's (`ownLink`, the old `linkOrder`), the note's bank word, the view's two new
      // inputs, the asking that goes on while the bank view shows, two lines of the head comment, and the bank view's own block.
      const bankBlock = /  if \(view\.kind === 'bank'\) \{\n    return \(\n      <div aria-live="polite" className="font-neue-haas text-lg text-squarage-black">\n        <p>\{view\.known \? BANK_WAIT : PAYMENT_CLEARING\}<\/p>\n        \{\/\* [^\n]* \*\/\}\n        \{view\.known && <p className="mt-3"><a href=\{`\/order\/\$\{token\}`\} className="text-squarage-green underline">View your order<\/a><\/p>\}\n      <\/div>\n    \)\n  \}\n/
      const moved = /doneHeading|Your order #\$\{order\.number\}|<h1 className="mb-8 |void reportPurchase\(|from '@\/lib\/checkoutPage'|const (linkOrder|ownLink) = |^\s*setFromLink\(|PAID_HERE_KEY\), token\)|const next = doneView\(|if \((linkOrder|ownLink)\) return|next\.kind === 'confirming' \|\| next\.kind === 'slow'|^\/\/ An office order's payment \(|^\/\/ the page then says so in plain words|^\s*kind = doneKind\(kind, window\.location\.search\)|^\s*let bankPaid = false/
      const strip = (src: string) => src.replace(bankBlock, '').split('\n').filter((l) => !moved.test(l)).join('\n')
      const dropped = (src: string) => src.replace(bankBlock, '').split('\n').length - strip(src).split('\n').length
      check(name, base.length > 1000 && bankBlock.test(done) && !bankBlock.test(base) && strip(base) === strip(done) && dropped(base) === 10 && dropped(done) === 15 && /^\s*void reportPurchase\(token, answer\.order\)$/m.test(base) && /^\s*void reportPurchase\(token, answer\.order, kind\)$/m.test(done))
    }
  }
  check('done: the title is "Thank you" while the page waits and for an order that stands, "Your order" for any other order', doneTitle(undefined) === 'Thank you' && doneTitle(null) === 'Thank you' && (['paid', 'shipped', 'delivered'] as const).every((state) => doneTitle({ state }) === 'Thank you') && (['cancelled', 'refunded', 'unpaid'] as const).every((state) => doneTitle({ state }) === 'Your order'))
  check('done: the title and the heading agree: "is confirmed." is never under "Your order", and a bare number never under "Thank you"', (['paid', 'shipped', 'delivered', 'cancelled', 'refunded', 'unpaid'] as const).every((state) => (doneTitle({ state }) === 'Thank you') === /is confirmed\.$/.test(doneHeading({ state, number: 102 }))))
  check('done: the page draws its one title through doneTitle, from the order it holds (source)', (done.match(/<h1 /g) ?? []).length === 1 && /<h1 className="mb-8 font-neue-haas text-3xl font-bold text-squarage-black md:text-4xl">\{doneTitle\(seen\?\.order\)\}<\/h1>/.test(done))
}

// --- an office order is larger than a cart's: up to 300 lines, and a state typed in full ---
// Admin's office form saves up to 300 lines and a state of up to 20 characters ("North Carolina"). The receipt is sent
// for such an order too; a parser that keeps the cart's limits (50 lines, 10 characters) reads it as "could not load".
{
  const fixtures = (Object.values(admin) as unknown[]).filter((v): v is Record<string, unknown> => typeof v === 'object' && v !== null && 'lines' in v && 'state' in v)
  const base = fixtures.find((f) => Array.isArray(f.lines) && (f.lines as unknown[]).length > 0 && (f.shipTo as { state?: string } | null)?.state) ?? null
  const read1 = (body: unknown) => parseStatusAnswer(200, body, true)
  check('limits: a fixture with lines and a ship-to exists and parses', base !== null && read1(base).kind === 'order')
  if (base) {
    const line = (base.lines as unknown[])[0]
    const withLines = (n: number) => ({ ...base, lines: Array.from({ length: n }, () => line) })
    const withState = (state: string) => ({ ...base, shipTo: { ...(base.shipTo as object), state } })
    const kindOf = (body: unknown) => read1(body).kind
    check('limits: an order of 51, 100 and 300 lines is read (it was "could not load" above 50)', [51, 100, 300].every((n) => { const r = read1(withLines(n)); return r.kind === 'order' && r.order.lines.length === n }), [51, 100, 300].map((n) => kindOf(withLines(n))).join())
    check('limits: 301 lines is still refused', kindOf(withLines(301)) === 'retry')
    check('limits: a state typed in full is read ("Massachusetts", "North Carolina", 20 characters)', ['Massachusetts', 'North Carolina', 'x'.repeat(20)].every((state) => { const r = read1(withState(state)); return r.kind === 'order' && r.order.shipTo?.state === state }), ['Massachusetts', 'North Carolina', 'x'.repeat(20)].map((state) => kindOf(withState(state))).join())
    check('limits: 21 characters is still refused', kindOf(withState('x'.repeat(21))) === 'retry')
    check('limits: the same answer through the done page\'s read (no header) obeys the same limits', parseStatusAnswer(200, withLines(300)).kind === parseStatusAnswer(200, base).kind && parseStatusAnswer(200, withState('North Carolina')).kind === parseStatusAnswer(200, base).kind)
  }
  const src = read('lib/checkout.ts')
  check('limits: only the order\'s parser changed: a cart\'s start answer, its changes and the start request keep 50 lines', (src.match(/\.max\(MAX_CART_LINES\)/g) ?? []).length === 3 && /export const MAX_CART_LINES = 50/.test(src) && /\.max\(MAX_ORDER_LINES\)\.default\(\[\]\)/.test(src) && /export const MAX_ORDER_LINES = 300/.test(src))
}

// --- the page around the receipt ---
{
  const page = read('app/order/[token]/page.tsx')
  const view = read('components/checkout/OrderView.tsx')
  check('page: still noindex, its own canonical, the token page referrer, per request', /robots: \{ index: false, follow: false \}/.test(page) && /referrer: tokenPageReferrer\(\)/.test(page) && /canonical: `https:\/\/www\.squarage\.com\/order\/\$\{token\}`/.test(page) && /export const dynamic = 'force-dynamic'/.test(page))
  check('page: not in the sitemap', !/order\//.test(read('app/sitemap.ts')))
  check('page: redirects unless admin, before it reads anything', /if \(catalogSource\(\) !== 'admin'\) redirect\('\/products'\)\n  const \{ token \} = await params/.test(page))
  check('page: no pay button, no form, no purchase event, no script of its own', !/<button|<form|onClick|reportPurchase|fbq|gtag|'use client'/.test(page + view))
  check('page: the token goes nowhere but admin (never logged, never in a link the receipt draws)', !/console\./.test(page + view) && !/token/.test(view.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')))
  check('tracker: an ordered list with a name (and its role said, which Safari needs for a list with no markers), the current item marked, words for a screen reader', /<ol role="list" aria-label="Order progress"/.test(view) && /aria-current=\{step\.at === 'current' \? 'step' : undefined\}/.test(view) && /<span className="sr-only">\{step\.said\}: <\/span>/.test(view))
  check('tracker: nothing animates', (() => { const a = view.indexOf('function Tracker'); const tracker = view.slice(a, view.indexOf('\n}\n', a)); return tracker.length > 200 && !/animate|transition|duration-|motion-/.test(tracker.replace(/\/\*[\s\S]*?\*\//g, '')) })())
  check('tracker: the dots and lines are decoration, hidden from a screen reader', (view.match(/aria-hidden="true"/g) ?? []).length >= 2)
  check('tracking: nothing at all when there is no shipment', /if \(shipments\.length === 0\) return null/.test(view))
  check('lines: the one component the checkout and the done page use', /<OrderLines lines=\{order\.lines\} photoOrigins=\{photoOrigins\} className="mt-9" \/>/.test(view) && /from '\.\/parts'/.test(view))
  check('the receipt\'s words are all in lib/orderReceipt.ts (the view writes none of its own but the amounts\' labels)', (() => { const a = view.indexOf('function ReceiptView'); const body = view.slice(a).replace(/\{[^{}]*\}/g, ''); return !/>\s*[A-Z][a-z]+[^<{]*</.test(body) })())
}

// the pure file stays pure
check('lib/orderReceipt.ts uses no window, storage, React or server-only code', !/\bwindow\b|localStorage|sessionStorage|from 'react'|server-only|process\.env/.test(read('lib/orderReceipt.ts').replace(/\/\/.*$/gm, '')))

// --- the amounts, and an order paid with a discount code ---
{
  const paid = order(MOCK_ORDERS['paid-discount'])
  const view = read('components/checkout/OrderView.tsx')
  check('amounts: a discounted order has a Discount row, a negative amount, between Subtotal and Shipping', same(amountRows(paid), [['Subtotal', '$1,745.00'], ['Discount', '-$174.50'], ['Shipping', '$95.00'], ['Tax', '$149.20']]))
  check('amounts: the rows and the total add up (subtotal - discount + shipping + tax)', paid.subtotalCents - paid.discountCents + paid.shippingCents + paid.taxCents === paid.totalCents && paid.totalCents === 181_470 && paid.lines.reduce((sum, l) => sum + l.lineCents, 0) === paid.subtotalCents)
  check('amounts: the discount is on the lines only: the shipping is the full price, and the tax is on the discounted lines', paid.shippingCents === order(MOCK_ORDERS['paid-online']).shippingCents && paid.taxCents < order(MOCK_ORDERS['paid-online']).taxCents && Math.round((paid.subtotalCents - paid.discountCents) * 0.095) === paid.taxCents)
  check('amounts: no discount, no row (as before); a pickup and a free delivery read as before', same(amountRows(order(MOCK_ORDERS['paid-online'])).map(([label]) => label), ['Subtotal', 'Shipping', 'Tax']) && same(amountRows(order(MOCK_ORDERS['pickup-ready']))[1], ['Shipping', 'Free pickup']) && same(amountRows({ state: 'paid', subtotalCents: 100, discountCents: 0, shippingCents: 0, taxCents: 0, delivery: 'shipping' })[1], ['Shipping', 'Free']))
  // "Free" is a promise: an office order shown before it is paid may not have its shipping typed yet (money:M7)
  {
    const rows = (state: Order['state'], delivery: Order['delivery'], shippingCents: number) => amountRows({ state, subtotalCents: 10_000, discountCents: 0, shippingCents, taxCents: 950, delivery })
    check('amounts: an order not paid yet with no shipping amount has NO Shipping row (never "Free" above "Total due")', same(rows('unpaid', 'shipping', 0), [['Subtotal', '$100.00'], ['Tax', '$9.50']]) && same(rows('unpaid', 'local_delivery', 0), [['Subtotal', '$100.00'], ['Tax', '$9.50']]))
    check('amounts: an order not paid yet with a shipping amount prints it; a pickup still reads "Free pickup"', same(rows('unpaid', 'shipping', 2_500)[1], ['Shipping', '$25.00']) && same(rows('unpaid', 'pickup', 0)[1], ['Shipping', 'Free pickup']))
    check('amounts: a paid, shipped or delivered order with no shipping amount still reads "Free", and so does a cancelled or refunded one (as before)', (['paid', 'shipped', 'delivered', 'cancelled', 'refunded'] as const).every((state) => same(rows(state, 'shipping', 0)[1], ['Shipping', 'Free']) && same(rows(state, 'local_delivery', 0)[1], ['Shipping', 'Free'])))
    const unpaid = order({ ...admin.ADMIN_RECEIPT_UNPAID, shippingCents: 0, totalCents: (admin.ADMIN_RECEIPT_UNPAID as { totalCents: number; shippingCents: number }).totalCents - (admin.ADMIN_RECEIPT_UNPAID as { shippingCents: number }).shippingCents })
    check('amounts: admin\'s own unpaid answer, its shipping not typed: no row says Free', unpaid.delivery === 'pickup' || !amountRows(unpaid).some(([label, value]) => label === 'Shipping' || value === 'Free'))
  }
  check('amounts: an office order with a discount reads the same way', same(amountRows(order(MOCK_ORDERS.office))[1], ['Discount', '-$150.00']))
  check('amounts: both drawings of an order (the done page\'s and the receipt\'s) use the one set of rows, and the total is admin\'s', /const rows = amountRows\(order\)/.test(view) && (view.match(/<Amounts order=\{order\}/g) ?? []).length === 2 && /<dd className="tabular-nums">\{lineMoney\(order\.totalCents\)\}<\/dd>/.test(view) && !/discountCents/.test(view))
  check('a discounted order: its receipt and its done page read like any paid order (no word about a code)', (() => { const r = receiptOf(paid); return r !== null && same(r.payment, receiptOf(order({ ...MOCK_ORDERS['paid-discount'], ...{ discountCents: 0, taxCents: 16_578, totalCents: 200_578 } }))!.payment) && !/code|discount|coupon|promo/i.test(JSON.stringify(r)) && !/code|discount|coupon|promo/i.test(startLine(paid) + doneHeading(paid) + doneTitle(paid)) })())
  check('a discounted order: admin\'s answer names no code, and nothing the site reads from it could hold one', !/code|coupon|promo/i.test(Object.keys(MOCK_ORDERS['paid-discount']).join()) && !/code|coupon|promo/i.test(Object.keys(paid).join()))
}

const notMade = skipped.length > 0 ? `, ${skipped.length} SKIPPED (no git history: the done page was NOT compared with 6872618)` : ''
console.log(failures === 0 ? `OK: ${checks} checks passed${notMade}` : `${failures} of ${checks} checks failed${notMade}`)
process.exit(failures === 0 ? 0 : 1)
