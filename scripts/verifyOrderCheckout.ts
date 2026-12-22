// Checks for an office order paid on the site, /pay/<token> (admin mode only): the contract with admin
// (the start call keyed by the pay token, its refusals, the one-option shipping call), what the page
// stores (nothing of the token), the pay rule with a typed tax, the done page's `kind=order` and the
// bank wait, the receipt's bank line, the purchase event, the analytics address of the page, and that
// the switch unset changes nothing.
//
// Usage: npx tsx scripts/verifyOrderCheckout.ts
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import * as contract from '../lib/checkout'
import { parseShippingAnswer, parseStartAnswer, shippingWire, startWire, type StartResult } from '../lib/checkout'
import * as page from '../lib/checkoutPage'
import {
  CHECKOUT_KINDS_KEY, CHECKOUT_STORAGE_KEY, LINK_STORAGE_KEY, PAID_HERE_KEY, POLL_GIVE_UP_MS,
  checkoutKindOf, donePlan, doneView, forgetCheckoutKind, initialState, leaveForDone, lineMoney, pageReducer, paidHereNote,
  purchaseKind, readPaidHere, rememberCheckoutKind, sessionMatchesOrder, shortStamp, totalRows,
  type CheckoutKind, type TotalRow,
} from '../lib/checkoutPage'
import * as receiptWords from '../lib/orderReceipt'
import { MOCK_ORDERS, MOCK_PLAIN_STATE, mockOrderAnswer, mockOrderToken } from './fixtures/mockOrders'
import { MOCK_PAY, MOCK_TYPED_TAX, mockPayShipping, mockPayStart, mockPayToken } from './fixtures/mockPayLinks'
import { ORDER_VERSION, parseStatusAnswer, statusWire } from '../lib/checkout'
import * as admin from './fixtures/adminAnswers'
import { buildPurchase } from '../lib/purchaseEvent'
import { addressHoldsToken, gaPageParams, recordingBlocked, safeAnalyticsAddress, safeReferrer } from '../lib/analyticsAddress'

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
const root = join(__dirname, '..')
const read = (file: string) => readFileSync(join(root, file), 'utf8')
const there = (file: string) => existsSync(join(root, file))

// Made-up values: a pay token (22 url-safe characters) and a status token (32) of the real shapes, a secret that is no secret
const PAY = 'A1b2'.repeat(5) + 'Zz'
const STATUS = 'st_' + 'k'.repeat(29)
const SECRET = 'cs_test_made_up_secret_made_up'
const line = { variantId: null, title: 'Walnut shelf, 72 in', variantTitle: '', quantity: 2, unitCents: 60_000, lineCents: 120_000, imageSrc: null }
const startAnswer = {
  statusToken: STATUS, clientSecret: SECRET, publishableKey: 'pk_test_made_up', expiresAt: '2030-01-01T00:00:00.000Z',
  number: 102, delivery: 'ship', lines: [line], subtotalCents: 120_000, taxCents: 11_400,
  shipping: { mode: 'fixed', amountCents: 15_000, label: 'Shipping' },
  changes: [], shipTo: null, contact: { name: null, phone: null }, options: [], selectedId: null,
}

// --- the contract: the start call ---
{
  const c = contract as unknown as {
    PAY_TOKEN?: RegExp
    parseOrderStartAnswer?: (status: number, json: unknown) => StartResult
    orderStartRequestSchema?: { safeParse: (v: unknown) => { success: boolean; data?: { token: string } } }
    adminOrderStartBody?: (token: string) => unknown
    orderShippingRequestSchema?: { safeParse: (v: unknown) => { success: boolean; data?: unknown } }
    adminOrderShippingBody?: (request: never) => unknown
    parseOrderShippingAnswer?: (status: number, json: unknown) => ReturnType<typeof parseShippingAnswer>
  }
  check('contract: the steps exist', !!c.PAY_TOKEN && typeof c.parseOrderStartAnswer === 'function' && !!c.orderStartRequestSchema && typeof c.adminOrderStartBody === 'function' && !!c.orderShippingRequestSchema && typeof c.adminOrderShippingBody === 'function' && typeof c.parseOrderShippingAnswer === 'function')
  if (c.PAY_TOKEN && c.parseOrderStartAnswer && c.orderStartRequestSchema && c.adminOrderStartBody && c.orderShippingRequestSchema && c.adminOrderShippingBody && c.parseOrderShippingAnswer) {
    const parse = c.parseOrderStartAnswer
    check('token: 22 url-safe characters, nothing else (a status token is not one)', c.PAY_TOKEN.test(PAY) && PAY.length === 22 && !c.PAY_TOKEN.test(PAY.slice(1)) && !c.PAY_TOKEN.test(PAY + 'a') && !c.PAY_TOKEN.test(PAY.slice(0, 21) + '/') && !c.PAY_TOKEN.test(PAY.slice(0, 21) + '.') && !c.PAY_TOKEN.test('') && !c.PAY_TOKEN.test(STATUS))
    check('start request: the browser sends the token and nothing else', c.orderStartRequestSchema.safeParse({ token: PAY }).success && !c.orderStartRequestSchema.safeParse({ token: 'short' }).success && !c.orderStartRequestSchema.safeParse({}).success && !c.orderStartRequestSchema.safeParse({ token: PAY, delivery: 'pickup' }).success && !c.orderStartRequestSchema.safeParse({ token: PAY, unitCents: 1 }).success)
    check('start request: admin is asked with the order source alone (no checkoutId, no delivery, no contact, no price)', same(c.adminOrderStartBody(PAY), { source: { kind: 'order', token: PAY } }))

    const ok = parse(200, startAnswer)
    check('start 200: the order as the page shows it', ok.kind === 'ok' && ok.data.statusToken === STATUS && ok.data.clientSecret === SECRET && ok.data.delivery === 'ship' && ok.data.subtotalCents === 120_000 && ok.data.lines.length === 1 && ok.data.lines[0].lineCents === 120_000 && ok.data.shipping.mode === 'fixed' && ok.data.shipping.amountCents === 15_000 && ok.data.expiresAt === Date.parse('2030-01-01T00:00:00.000Z'))
    check('start 200: there is no checkout id, and nothing of a customer comes back', ok.kind === 'ok' && ok.data.checkoutId === null && ok.data.shipTo === null && ok.data.options.length === 0 && ok.data.selectedId === null && ok.data.changes.length === 0 && !/name|phone|email/i.test(JSON.stringify(ok.data.contact ?? {})))
    check('start 200: the number, the typed tax and the delivery\'s label', ok.kind === 'ok' && (ok.data as { number?: number }).number === 102 && (ok.data as { taxCents?: number | null }).taxCents === 11_400 && (ok.data.shipping as { label?: string }).label === 'Shipping')
    const stripeTax = parse(200, { ...startAnswer, taxCents: null })
    check('start 200: a null tax is "Stripe works it out", kept as null (never 0)', stripeTax.kind === 'ok' && (stripeTax.data as { taxCents?: number | null }).taxCents === null)
    check('start 200: an answer that does not say which tax it is is no answer', parse(200, { ...startAnswer, taxCents: undefined }).kind === 'retry' && parse(200, { ...startAnswer, taxCents: -1 }).kind === 'retry' && parse(200, { ...startAnswer, taxCents: '0' }).kind === 'retry')
    const pickup = parse(200, { ...startAnswer, delivery: 'pickup', shipping: { mode: 'pickup' } })
    check('start 200: a pickup', pickup.kind === 'ok' && pickup.data.delivery === 'pickup' && pickup.data.shipping.mode === 'pickup')
    check('start 200: a delivery and a shape that disagree are no answer', parse(200, { ...startAnswer, delivery: 'pickup' }).kind === 'retry' && parse(200, { ...startAnswer, shipping: { mode: 'pickup' } }).kind === 'retry')
    check('start 200: only an order\'s two shapes (never calculated or free)', parse(200, { ...startAnswer, shipping: { mode: 'calculated' } }).kind === 'retry' && parse(200, { ...startAnswer, shipping: { mode: 'free' } }).kind === 'retry' && parse(200, { ...startAnswer, shipping: { mode: 'fixed' } }).kind === 'retry')
    check('start 200: a delivery charge of 0 is a charge', (() => { const r = parse(200, { ...startAnswer, shipping: { mode: 'fixed', amountCents: 0, label: 'Local delivery' } }); return r.kind === 'ok' && r.data.shipping.amountCents === 0 && (r.data.shipping as { label?: string }).label === 'Local delivery' })())
    check('start 200: a line is never a cart\'s: no variant and no photo, whatever was sent', (() => { const r = parse(200, { ...startAnswer, lines: [{ ...line, variantId: 'v1', imageSrc: 'https://x.invalid/a.jpg' }] }); return r.kind === 'ok' && r.data.lines[0].variantId === null && r.data.lines[0].imageSrc === null })())
    check('start 200: up to 100 lines, never none', parse(200, { ...startAnswer, lines: Array.from({ length: 100 }, () => line) }).kind === 'ok' && parse(200, { ...startAnswer, lines: Array.from({ length: 101 }, () => line) }).kind === 'retry' && parse(200, { ...startAnswer, lines: [] }).kind === 'retry')
    check('start 200: a status token of another shape, a missing secret or number are no answer', parse(200, { ...startAnswer, statusToken: 'short' }).kind === 'retry' && parse(200, { ...startAnswer, clientSecret: '' }).kind === 'retry' && parse(200, { ...startAnswer, number: undefined }).kind === 'retry' && parse(200, { ...startAnswer, expiresAt: 'never' }).kind === 'retry')
    check('start 404: one answer, "this link pays nothing"', same(parse(404, { problem: 'not_found' }), { kind: 'not_found' }) && parse(404, null).kind === 'retry' && parse(404, '<html>').kind === 'retry')
    check('start 409 closed: always with the order\'s status token (the receipt)', same(parse(409, { problem: 'closed', statusToken: STATUS }), { kind: 'closed', statusToken: STATUS }) && same(parse(409, { problem: 'closed' }), { kind: 'closed', statusToken: null }) && same(parse(409, { problem: 'closed', statusToken: 'x' }), { kind: 'closed', statusToken: null }))
    check('start 409 confirming: a payment is being confirmed (the done page); without a token it is no answer', same(parse(409, { problem: 'confirming', statusToken: STATUS }), { kind: 'confirming', statusToken: STATUS }) && parse(409, { problem: 'confirming' }).kind === 'retry' && parse(409, { problem: 'confirming', statusToken: 'x' }).kind === 'retry')
    check('start 422, 429, 503, 401 and anything else', same(parse(422, { problem: 'invalid' }), { kind: 'invalid' }) && parse(422, { problem: 'empty' }).kind === 'retry' && parse(429, { problem: 'retry' }).kind === 'retry' && parse(503, { problem: 'retry' }).kind === 'retry' && parse(401, { problem: 'unauthorized' }).kind === 'retry' && parse(500, null).kind === 'retry')
    check('start: a cart\'s or a link\'s parser never reads an order\'s answer as a checkout, nor its "confirming"', parseStartAnswer(200, startAnswer).kind === 'retry' && parseStartAnswer(409, { problem: 'confirming', statusToken: STATUS }).kind === 'retry')

    // the wire: what the site's route sends the browser, read there by the same parser
    check('wire: the start round trip parses to the same data', ok.kind === 'ok' && same(parse(startWire(ok).status, startWire(ok).body), ok) && same(parse(startWire(pickup).status, startWire(pickup).body), pickup) && same(parse(startWire(stripeTax).status, startWire(stripeTax).body), stripeTax))
    check('wire: confirming and closed keep their token; not found is one 404', same(startWire({ kind: 'confirming', statusToken: STATUS } as never), { status: 409, body: { problem: 'confirming', statusToken: STATUS } }) && same(startWire({ kind: 'closed', statusToken: STATUS }), { status: 409, body: { problem: 'closed', statusToken: STATUS } }) && same(startWire({ kind: 'not_found' }), { status: 404, body: { problem: 'not_found' } }) && same(parse(409, startWire({ kind: 'confirming', statusToken: STATUS } as never).body), { kind: 'confirming', statusToken: STATUS }))

    // --- the shipping call: the token in the body, exactly one option ---
    const address = { line1: '1 Test St', city: 'Los Angeles', state: 'CA', postal_code: '90012' }
    const sent = c.orderShippingRequestSchema.safeParse({ token: PAY, name: 'Test Person', address })
    check('shipping request: the token, a name and an address; a token of another shape is refused', sent.success && !c.orderShippingRequestSchema.safeParse({ token: 'short', name: 'Test Person', address }).success && !c.orderShippingRequestSchema.safeParse({ name: 'Test Person', address }).success)
    check('shipping request: admin gets the token in the body with the address', sent.success && same(c.adminOrderShippingBody(sent.data as never), { token: PAY, name: 'Test Person', address: { ...address, country: 'US' } }))
    const ship = c.parseOrderShippingAnswer
    const option = { id: 'shr_1', kind: 'fixed', label: 'Shipping', amountCents: 15_000 }
    const totals = { subtotalCents: 120_000, discountCents: 0, shippingCents: 15_000, taxCents: 11_400, totalCents: 146_400 }
    const offers = ship(200, { options: [option], selectedId: 'shr_1', totals })
    check('shipping 200: the one option, selected', offers.kind === 'offers' && offers.options.length === 1 && offers.options[0].id === 'shr_1' && offers.selectedId === 'shr_1' && offers.options[0].amountCents === 15_000)
    check('shipping 200: a local delivery of 0', (() => { const r = ship(200, { options: [{ id: 'shr_2', kind: 'local_delivery', label: 'Local delivery', amountCents: 0 }], selectedId: 'shr_2', totals: { ...totals, shippingCents: 0, totalCents: 131_400 } }); return r.kind === 'offers' && r.options[0].kind === 'local_delivery' && r.options[0].amountCents === 0 })())
    check('shipping 200: never "no rates", never more than one option, never none (each is no answer)', ship(200, { options: [], problem: 'no_rates' }).kind === 'retry' && ship(200, { options: [option, { ...option, id: 'shr_9' }], selectedId: 'shr_1', totals }).kind === 'retry' && ship(200, { options: [], selectedId: null, totals }).kind === 'retry')
    check('shipping 422: the address fields, as a checkout\'s', same(ship(422, { problem: 'address', fields: ['postal_code'] }), { kind: 'address', fields: ['postal_code'] }) && ship(422, { problem: 'invalid' }).kind === 'retry')
    check('shipping 409 expired: start again; 409 pickup: the order takes no address', ship(409, { problem: 'expired' }).kind === 'expired' && ship(409, { problem: 'pickup' }).kind === 'pickup')
    check('shipping 409 closed or confirming: the page asks what became of the order', ship(409, { problem: 'closed', statusToken: STATUS }).kind === 'closed' && ship(409, { problem: 'confirming', statusToken: STATUS }).kind === 'closed')
    check('shipping 404: the link stopped paying: start again, and the start call says so', ship(404, { problem: 'not_found' }).kind === 'expired' && ship(404, '<html>').kind === 'retry')
    check('shipping 429, 503, 401', ship(429, { problem: 'retry' }).kind === 'retry' && ship(503, { problem: 'retry' }).kind === 'retry' && ship(401, { problem: 'unauthorized' }).kind === 'retry')
    check('wire: the shipping answer goes to the browser in a checkout\'s own shape and reads the same there', same(parseShippingAnswer(shippingWire(offers).status, shippingWire(offers).body), offers) && parseShippingAnswer(shippingWire(ship(409, { problem: 'confirming', statusToken: STATUS })).status, shippingWire(ship(409, { problem: 'confirming', statusToken: STATUS })).body).kind === 'closed' && !JSON.stringify(shippingWire(ship(409, { problem: 'closed', statusToken: STATUS })).body).includes(STATUS))
  }
}

// --- the site's routes and its server caller ---
{
  check('routes: the two routes exist beside the checkout\'s', there('app/api/checkout/order/route.ts') && there('app/api/checkout/order/shipping/route.ts'))
  if (there('app/api/checkout/order/route.ts') && there('app/api/checkout/order/shipping/route.ts')) {
    const start = read('app/api/checkout/order/route.ts')
    const shipping = read('app/api/checkout/order/shipping/route.ts')
    check('routes: each is behind the switch and the rate limit, same site only, a small JSON body', [start, shipping].every((src) => /const gate = openAndLimited\(request, '[a-z-]+', \d+\)\s*if \('response' in gate\) return gate\.response\s*const posted = await postedJson\(request\)\s*if \('response' in posted\) return posted\.response/.test(src)))
    check('routes: the token is checked by its shape before admin is called, and the answer is the parsed one', /orderStartRequestSchema\.safeParse\(posted\.json\)/.test(start) && /if \(!parsed\.success\) return answer\(422, \{ problem: 'invalid' \}\)/.test(start) && /startWire\(await adminOrderStart\(parsed\.data\.token, gate\.ip\)\)/.test(start) && /orderShippingRequestSchema\.safeParse\(posted\.json\)/.test(shipping) && /shippingWire\(await adminOrderShipping\(parsed\.data, gate\.ip\)\)/.test(shipping))
    check('routes: nothing is logged in either, and no token goes into an address', [start, shipping].every((src) => !/console\./.test(src) && !/\$\{[^}]*token/i.test(src)))
    const server = read('lib/checkoutServer.ts')
    check('server: the start call is admin\'s one start address with the order source; the shipping call is the order\'s own address, the token in the body', /export async function adminOrderStart\(token: string, clientIp: string \| null\): Promise<StartResult> \{\s*if \(!PAY_TOKEN\.test\(token\)\) return \{ kind: 'not_found' \}\s*const called = await call\('\/api\/store\/checkout', \{ method: 'POST', body: adminOrderStartBody\(token\), clientIp, timeoutMs: START_TIMEOUT_MS \}, 'order start'\)/.test(server) && /const called = await call\('\/api\/store\/checkout\/order\/shipping', \{ method: 'POST', body: adminOrderShippingBody\(request\), clientIp, timeoutMs: SHIPPING_TIMEOUT_MS \}, 'order shipping'\)/.test(server))
    const client = read('lib/checkoutClient.ts')
    check('browser: the start goes to the order\'s route and is read by the order\'s parser; the shipping call carries the token in its body, never in an address', /'order' in request \? '\/api\/checkout\/order' : '\/api\/checkout'/.test(client) && /parseOrderStartAnswer\(answered\.status, answered\.json\)/.test(client) && /export async function postOrderShipping\(token: string, body: ShippingRequest\): Promise<ShippingResult> \{\s*const answered = await send\('\/api\/checkout\/order\/shipping', \{/.test(client) && /body: JSON\.stringify\(\{ token, \.\.\.body \}\)/.test(client))
  }
}

// --- the page's own steps -------------------------------------------------------------------------
const ORDER = 'order' as CheckoutKind
{
  const p = page as unknown as {
    startLeaves?: (result: StartResult, kind: CheckoutKind) => { to: 'done' | 'receipt'; statusToken: string } | null
    receiptHref?: (statusToken: string) => string
    contactFieldsShown?: (i: { order: boolean; delivery: 'ship' | 'pickup' }) => { name: boolean; phone: boolean }
    rowsWithTypedTax?: (rows: readonly TotalRow[], i: { subtotalCents: number | null; taxCents: number | null | undefined }) => TotalRow[]
    doneKind?: (mark: CheckoutKind | null, search: string) => CheckoutKind | null
    storesRecord?: (kind: CheckoutKind) => boolean
    PAY_LINK_NOT_AVAILABLE?: string
    ORDER_ALREADY_PAID?: string
    ORDER_WAIT_MS?: number
    payTokenOf?: (value: string | null | undefined) => string | null
  }
  check('page: the steps exist', typeof p.startLeaves === 'function' && typeof p.receiptHref === 'function' && typeof p.contactFieldsShown === 'function' && typeof p.rowsWithTypedTax === 'function' && typeof p.doneKind === 'function' && typeof p.storesRecord === 'function' && typeof p.PAY_LINK_NOT_AVAILABLE === 'string' && typeof p.ORDER_ALREADY_PAID === 'string' && typeof p.ORDER_WAIT_MS === 'number' && typeof p.payTokenOf === 'function')
  if (p.startLeaves && p.receiptHref && p.contactFieldsShown && p.rowsWithTypedTax && p.doneKind && p.storesRecord && p.PAY_LINK_NOT_AVAILABLE && p.ORDER_ALREADY_PAID && p.ORDER_WAIT_MS && p.payTokenOf) {
    const c = contract as unknown as { parseOrderStartAnswer: (status: number, json: unknown) => StartResult }
    const ok = c.parseOrderStartAnswer(200, startAnswer)
    const pickup = c.parseOrderStartAnswer(200, { ...startAnswer, delivery: 'pickup', shipping: { mode: 'pickup' } })

    // the token the page is given
    check('token: a pay token is one of the right shape and nothing else', p.payTokenOf(PAY) === PAY && p.payTokenOf(STATUS) === null && p.payTokenOf('') === null && p.payTokenOf(null) === null && p.payTokenOf(`${PAY}?x=1`) === null)

    // where a start answer sends the page
    check('start: a paid order goes to its receipt, a full address of this site', same(p.startLeaves({ kind: 'closed', statusToken: STATUS }, ORDER), { to: 'receipt', statusToken: STATUS }) && p.receiptHref(STATUS) === `/order/${STATUS}`)
    check('start: a payment being confirmed goes to the done page', same(p.startLeaves({ kind: 'confirming', statusToken: STATUS } as StartResult, ORDER), { to: 'done', statusToken: STATUS }))
    check('start: a cart\'s and a link\'s "closed" still go to the done page, and "closed" with no token goes nowhere', same(p.startLeaves({ kind: 'closed', statusToken: STATUS }, 'cart'), { to: 'done', statusToken: STATUS }) && same(p.startLeaves({ kind: 'closed', statusToken: STATUS }, 'link'), { to: 'done', statusToken: STATUS }) && p.startLeaves({ kind: 'closed', statusToken: null }, ORDER) === null && p.startLeaves({ kind: 'closed', statusToken: null }, 'cart') === null)
    check('start: every other answer stays on the page', ok.kind === 'ok' && p.startLeaves(ok, ORDER) === null && p.startLeaves({ kind: 'not_found' }, ORDER) === null && p.startLeaves({ kind: 'retry' }, ORDER) === null && p.startLeaves({ kind: 'invalid' }, ORDER) === null)

    // what the answer does to the page (a link's shape: no cart, no choice)
    const titleOf = () => null
    const first = pageReducer(initialState('ship', true), { type: 'start', result: ok, link: true, titleOf })
    check('page: the order shows, to be delivered, with no offers yet (the address is typed)', first.phase === 'ready' && first.link && first.delivery === 'ship' && first.shipping === 'idle' && first.offers.length === 0 && first.start?.lines.length === 1 && first.notices.length === 0)
    const asPickup = pageReducer(initialState('ship', true), { type: 'start', result: pickup, link: true, titleOf })
    check('page: a pickup order is a pickup, with no address step', asPickup.phase === 'ready' && asPickup.delivery === 'pickup')
    check('page: a link that pays nothing is "not available"; a first load that cannot reach the shop is unavailable', pageReducer(initialState('ship', true), { type: 'start', result: { kind: 'not_found' }, link: true, titleOf }).phase === 'notfound' && pageReducer(initialState('ship', true), { type: 'start', result: { kind: 'retry' }, link: true, titleOf }).phase === 'unavailable')
    check('page: "confirming" never draws a checkout (the page is leaving): no order, no client secret', (() => { const st = pageReducer(first, { type: 'start', result: { kind: 'confirming', statusToken: STATUS } as StartResult, link: true, titleOf }); return st.phase === 'closed' && st.closedToken === STATUS })())
    check('page: the one option of the shipping answer is drawn selected', (() => { const st = pageReducer(first, { type: 'shipping', result: { kind: 'offers', options: [{ id: 'shr_1', kind: 'fixed', label: 'Shipping', amountCents: 15_000 }] as never, selectedId: 'shr_1', totals: { subtotalCents: 120_000, shippingCents: 15_000, taxCents: 11_400, totalCents: 146_400 } } }); return st.shipping === 'offers' && st.offers.length === 1 && st.selectedId === 'shr_1' })())
    check('words: short, no dash, and never a place for a pickup', [p.PAY_LINK_NOT_AVAILABLE, p.ORDER_ALREADY_PAID].every((w) => w.length > 0 && w.length < 60 && !/[—–]/.test(w)) && !/admin/i.test(p.PAY_LINK_NOT_AVAILABLE + p.ORDER_ALREADY_PAID))

    // the fields
    check('fields: a delivered order asks for a name and no phone; a pickup asks for neither', same(p.contactFieldsShown({ order: true, delivery: 'ship' }), { name: true, phone: false }) && same(p.contactFieldsShown({ order: true, delivery: 'pickup' }), { name: false, phone: false }))
    check('fields: a cart\'s and a link\'s checkout keep both, delivered or picked up', same(p.contactFieldsShown({ order: false, delivery: 'ship' }), { name: true, phone: true }) && same(p.contactFieldsShown({ order: false, delivery: 'pickup' }), { name: true, phone: true }))

    // storage: nothing of an order's checkout is kept
    check('storage: an order\'s checkout has no stored record (a cart\'s and a link\'s have)', p.storesRecord(ORDER) === false && p.storesRecord('cart') === true && p.storesRecord('link') === true)
    const marks = rememberCheckoutKind(null, STATUS, ORDER)
    check('storage: the mark is a stamp and the word "order", never the status token, never the pay token', checkoutKindOf(marks, STATUS) === ORDER && !marks.includes(STATUS) && !marks.includes(PAY) && marks === JSON.stringify([[shortStamp(STATUS), 'order']]) && checkoutKindOf(forgetCheckoutKind(marks, STATUS), STATUS) === null)
    check('storage: a paid order empties nothing: not the cart, not a cart\'s or a link\'s record', same(donePlan(ORDER), { clearCart: false, local: [], session: [] }) && !JSON.stringify(donePlan(ORDER)).includes(CHECKOUT_STORAGE_KEY) && !JSON.stringify(donePlan(ORDER)).includes(LINK_STORAGE_KEY) && donePlan('cart').clearCart === true && CHECKOUT_KINDS_KEY.length > 0)

    // the pay rule with the office's typed tax
    const rule = (over: Record<string, unknown>) => sessionMatchesOrder({ unread: false, delivery: 'ship', link: true, subtotalCents: 120_000, sessionOptionId: 'shr_1', offers: [{ id: 'shr_1', amountCents: 15_000 }], currency: 'usd', discountCents: 0, preTaxCents: 146_400, sessionSubtotalCents: 131_400, typedTaxCents: 11_400, ...over } as never)
    check('pay rule: a typed tax is in Stripe\'s subtotal: pre-tax = subtotal + typed tax + the option drawn', rule({}) === true)
    check('pay rule: without the typed tax counted the same session is refused (the rule as it was)', rule({ typedTaxCents: undefined }) === false && rule({ typedTaxCents: null }) === false)
    check('pay rule: a session that lacks the tax line, or holds another amount, is refused', rule({ preTaxCents: 135_000, sessionSubtotalCents: 120_000 }) === false && rule({ preTaxCents: 146_401 }) === false && rule({ sessionSubtotalCents: 131_399 }) === false)
    check('pay rule: before the address there is no option: subtotal + typed tax alone', rule({ sessionOptionId: null, offers: [], preTaxCents: 131_400 }) === true && rule({ sessionOptionId: null, offers: [], preTaxCents: 120_000, sessionSubtotalCents: 120_000 }) === false)
    check('pay rule: a pickup with a typed tax', rule({ delivery: 'pickup', sessionOptionId: null, offers: [], preTaxCents: 131_400 }) === true && rule({ delivery: 'pickup', sessionOptionId: null, offers: [], preTaxCents: 146_400 }) === false)
    check('pay rule: a typed tax of 0 adds nothing', rule({ typedTaxCents: 0, preTaxCents: 135_000, sessionSubtotalCents: 120_000 }) === true)
    check('pay rule: Stripe\'s own tax (null) is as a link\'s: pre-tax = subtotal + the option', rule({ typedTaxCents: null, preTaxCents: 135_000, sessionSubtotalCents: 120_000 }) === true)
    check('pay rule: an order takes no discount, and an unread session is refused whatever else', rule({ discountCents: 100, preTaxCents: 146_300 }) === false && rule({ unread: true }) === false)
    check('pay rule: a cart\'s and a link\'s sessions are judged as before (no typed tax given)', sessionMatchesOrder({ unread: false, delivery: 'ship', subtotalCents: 50_000, sessionOptionId: 'a', offers: [{ id: 'a', amountCents: 2_500 }], preTaxCents: 52_500, sessionSubtotalCents: 50_000 }) === true && sessionMatchesOrder({ unread: false, delivery: 'ship', subtotalCents: 50_000, sessionOptionId: 'a', offers: [{ id: 'a', amountCents: 2_500 }], preTaxCents: 52_501, sessionSubtotalCents: 50_000 }) === false)

    // the rows beside the order
    const money = (cents: number) => ({ amount: lineMoney(cents), minorUnitsAmount: cents })
    const session = { total: { subtotal: money(131_400), shippingRate: money(15_000), taxExclusive: money(0), total: money(146_400) }, tax: { status: 'ready' } }
    const rows = totalRows(session, 'ship', true, 'ok', true)
    const typed = p.rowsWithTypedTax(rows, { subtotalCents: 120_000, taxCents: 11_400 })
    const value = (list: readonly TotalRow[], label: string) => list.find((r) => r.label === label)?.value
    check('rows: Stripe counts the typed tax in its subtotal; the page shows the lines as Subtotal and the typed amount as Tax', value(rows, 'Subtotal') === '$1,314.00' && value(typed, 'Subtotal') === '$1,200.00' && value(typed, 'Tax') === '$114.00' && value(typed, 'Shipping') === '$150.00' && value(typed, 'Total') === '$1,464.00' && typed.length === rows.length)
    check('rows: the typed tax shows before the address is typed (it does not depend on one)', (() => { const before = p.rowsWithTypedTax(totalRows({ total: { subtotal: money(131_400), shippingRate: money(0), taxExclusive: money(0), total: money(131_400) } }, 'ship', false, 'ok', false), { subtotalCents: 120_000, taxCents: 11_400 }); return value(before, 'Tax') === '$114.00' && value(before, 'Shipping') === 'Enter your address' && value(before, 'Subtotal') === '$1,200.00' })())
    check('rows: Stripe\'s own tax (null), and a cart\'s or link\'s rows (none given), are left exactly as they are', same(p.rowsWithTypedTax(rows, { subtotalCents: 120_000, taxCents: null }), rows) && same(p.rowsWithTypedTax(rows, { subtotalCents: 120_000, taxCents: undefined }), rows) && same(p.rowsWithTypedTax(rows, { subtotalCents: null, taxCents: 11_400 }), rows))

    // --- the way to the done page, and what it shows ---
    const stored: Record<string, string> = {}
    let went = ''
    leaveForDone({ statusToken: STATUS, lines: 1, kind: ORDER, store: (k, v) => { stored[k] = v }, go: (a) => { went = a } })
    check('done: an order leaves for the done page with the plain word kind=order', went === `/checkout/done?t=${STATUS}&kind=order`)
    check('done: its note is a stamp, a number and the word "order": never a token', stored[PAID_HERE_KEY] === JSON.stringify([shortStamp(STATUS), 1, 'order']) && !stored[PAID_HERE_KEY].includes(STATUS) && same(readPaidHere(stored[PAID_HERE_KEY], STATUS), { lines: 1, kind: 'order', bank: false }))
    went = ''
    leaveForDone({ statusToken: STATUS, lines: 2, kind: 'cart', store: () => {}, go: (a) => { went = a } })
    const cartWent = went
    leaveForDone({ statusToken: STATUS, lines: 2, kind: 'link', store: () => {}, go: (a) => { went = a } })
    check('done: a cart\'s and a link\'s exits are the addresses they were', cartWent === `/checkout/done?t=${STATUS}` && went === `/checkout/done?t=${STATUS}` && paidHereNote(STATUS, 2, 'cart') === JSON.stringify([shortStamp(STATUS), 2, 'cart']) && paidHereNote(STATUS, 2) === JSON.stringify([shortStamp(STATUS), 2]))
    leaveForDone({ statusToken: STATUS, lines: 1, kind: ORDER, bank: true, store: (k: string, v: string) => { stored[k] = v }, go: () => {} })
    check('done: a bank payment made on the page says so in the note, as one word', stored[PAID_HERE_KEY] === JSON.stringify([shortStamp(STATUS), 1, 'order', 'bank']) && same(readPaidHere(stored[PAID_HERE_KEY], STATUS), { lines: 1, kind: 'order', bank: true }) && same(readPaidHere(JSON.stringify([shortStamp(STATUS), 1, 'cart', 'bank']), STATUS), { lines: 1, kind: 'cart', bank: false }))
    check('done: the address word alone makes it an order\'s (no mark is needed); any other word is nothing', p.doneKind(null, `?t=${STATUS}&kind=order`) === ORDER && p.doneKind(null, `?t=${STATUS}`) === null && p.doneKind(null, `?t=${STATUS}&kind=cart`) === null && p.doneKind(null, `?t=${STATUS}&kind=link`) === null && p.doneKind(null, `?t=${STATUS}&kind=ORDER`) === null)
    check('done: the word never makes a cart\'s order of anything, and "order" wins over a mark (the cart is then left alone)', p.doneKind('cart', `?t=${STATUS}`) === 'cart' && p.doneKind('link', `?t=${STATUS}`) === 'link' && p.doneKind('cart', `?t=${STATUS}&kind=order`) === ORDER && p.doneKind(ORDER, `?t=${STATUS}`) === ORDER)
    check('done: the purchase of an order paid here is an order\'s by its note too', purchaseKind(null, JSON.stringify([shortStamp(STATUS), 1, 'order']), STATUS) === ORDER)

    const view = (kind: string | null, ms: number, paidHere = false, o: { order?: boolean; bank?: boolean } = { order: true }) => (doneView as unknown as (a: { kind: string } | null, ms: number, paidHere: boolean, o: { order?: boolean; bank?: boolean }) => { kind: string; known?: boolean })(kind === null ? null : { kind }, ms, paidHere, o)
    check('done: an order that is paid shows as paid at once', view('order', 0).kind === 'paid')
    check('done: "confirming" waits a short while, then says the bank may take days (never the cart\'s two minutes of silence)', view('confirming', 0).kind === 'confirming' && view('confirming', p.ORDER_WAIT_MS - 1).kind === 'confirming' && same(view('confirming', p.ORDER_WAIT_MS), { kind: 'bank', known: false }) && same(view('confirming', POLL_GIVE_UP_MS + 1), { kind: 'bank', known: false }) && p.ORDER_WAIT_MS <= 15_000 && p.ORDER_WAIT_MS >= 5_000)
    check('done: a bank payment this tab made says so at once, also when the ask fails or admin still says "open"', same(view('confirming', 0, true, { order: true, bank: true }), { kind: 'bank', known: true }) && same(view('retry', 0, true, { order: true, bank: true }), { kind: 'bank', known: true }) && same(view('open', 0, true, { order: true, bank: true }), { kind: 'bank', known: true }) && same(view(null, 0, true, { order: true, bank: true }), { kind: 'bank', known: true }))
    check('done: a bank payment that cleared, or an order that is gone, is what admin says', view('order', 0, true, { order: true, bank: true }).kind === 'paid' && view('not_found', 0, true, { order: true, bank: true }).kind === 'missing' && view('expired', 0, true, { order: true, bank: true }).kind === 'expired')
    check('done: an order not paid (no payment seen here) says so; one paid here is not believed "open"', view('open', 0).kind === 'open' && view('open', 0, true).kind === 'confirming' && view('not_found', 0).kind === 'missing' && view('expired', 0).kind === 'expired')
    check('done: a cart\'s and a link\'s waits are as they were', same(doneView({ kind: 'confirming' }, POLL_GIVE_UP_MS - 1), { kind: 'confirming' }) && same(doneView({ kind: 'confirming' }, POLL_GIVE_UP_MS), { kind: 'slow' }) && same(doneView({ kind: 'confirming' }, 60_000, true), { kind: 'confirming' }) && same(doneView({ kind: 'open' }, 0), { kind: 'open' }))
  }
}

// --- the words for a payment that is clearing, the receipt, the purchase ---
{
  const w = receiptWords as unknown as {
    BANK_WAIT?: string
    PAYMENT_CLEARING?: string
    receiptOf: (order: never) => { totalLabel: string; payment: string[]; questions: string | null } | null
    NOT_PAID_YET: string
  }
  check('words: the two sentences exist, and the receipt no longer works a clearing payment out from a second call', typeof w.BANK_WAIT === 'string' && typeof w.PAYMENT_CLEARING === 'string' && !('receiptClearing' in w))
  if (w.BANK_WAIT && w.PAYMENT_CLEARING) {
    check('words: short sentences, no dash, never "confirmed", "paid" or "thank you"', [w.BANK_WAIT, w.PAYMENT_CLEARING].every((t) => !/[—–;]/.test(t) && !/is confirmed|\bpaid\b|thank you/i.test(t) && t.split('. ').every((sentence) => sentence.split(' ').length <= 12)) && /bank/i.test(w.BANK_WAIT) && /bank/i.test(w.PAYMENT_CLEARING) && /email/i.test(w.BANK_WAIT) && /email/i.test(w.PAYMENT_CLEARING))
    {
      // admin's own word, in the answer the receipt already holds (asked the new way): `clearing: true`, additive
      const sent = { ...admin.ADMIN_RECEIPT_UNPAID }
      const read1 = (body: unknown, asks = true) => parseStatusAnswer(200, body, asks)
      const yes = read1({ ...sent, clearing: true })
      check('contract: an order not paid that says `clearing: true` is read as clearing', yes.kind === 'order' && yes.order.state === 'unpaid' && (yes.order as { clearing?: unknown }).clearing === true)
      check('contract: without the key (an older admin) the order reads exactly as before', same(read1(sent), read1({ ...sent, clearing: undefined })) && (() => { const r = read1(sent); return r.kind === 'order' && !('clearing' in r.order) })())
      check('contract: only `true` is clearing: false, null, a word or a number is not, and never refuses the order', [false, null, 'true', 1, {}].every((v) => same(read1({ ...sent, clearing: v }), read1(sent))))
      check('contract: an order that is paid is never clearing, whatever the key says, asked either way', [admin.ADMIN_RECEIPT_ONLINE, admin.ADMIN_RECEIPT_CASH].every((body) => [true, false].every((asks) => { const r = parseStatusAnswer(200, { ...body, clearing: true }, asks); return r.kind === 'order' && !('clearing' in r.order) && same(r, parseStatusAnswer(200, body, asks)) })) && same(parseStatusAnswer(200, { ...admin.ADMIN_RECEIPT_HELD_NOT_ASKED, clearing: true }), parseStatusAnswer(200, admin.ADMIN_RECEIPT_HELD_NOT_ASKED)))
      check('contract: a caller that did not ask still reads such an order as not found, and the browser\'s wire never carries the key', same(read1({ ...sent, clearing: true }, false), { kind: 'not_found' }) && !JSON.stringify(statusWire(parseStatusAnswer(200, { ...admin.ADMIN_RECEIPT_HELD_NOT_ASKED, clearing: true })).body).includes('clearing'))
    }
    const unpaid = { state: 'unpaid', number: 102, lines: [], subtotalCents: 120_000, discountCents: 0, shippingCents: 15_000, taxCents: 11_400, totalCents: 146_400, delivery: 'shipping', shipTo: null, shipments: [], placedDay: '2026-12-20', payment: { status: 'unpaid', day: null, how: null, refundedCents: 0 }, steps: null }
    const plain = w.receiptOf(unpaid as never)
    const clearing = w.receiptOf({ ...unpaid, clearing: true } as never)
    check('receipt: not paid reads "Not paid yet." and "Total due", as before', plain !== null && same(plain.payment, [w.NOT_PAID_YET]) && plain.totalLabel === 'Total due')
    check('receipt: a clearing payment says so in the payment\'s place, is never "Not paid yet.", never "Paid", and nothing is "due"', clearing !== null && clearing.payment.length === 3 && clearing.payment.join(' ') === w.PAYMENT_CLEARING && clearing.payment.every((line) => line.length <= 40 && line.endsWith('.')) && clearing.totalLabel === 'Total' && !clearing.payment.join(' ').includes(w.NOT_PAID_YET) && !/\bPaid\b/.test(clearing.payment.join(' ')))
    check('receipt: "clearing" changes nothing for an order that is paid', same(w.receiptOf({ ...unpaid, clearing: true, state: 'paid', payment: { status: 'paid', day: '2026-12-20', how: 'online', refundedCents: 0 } } as never), w.receiptOf({ ...unpaid, state: 'paid', payment: { status: 'paid', day: '2026-12-20', how: 'online', refundedCents: 0 } } as never)))
    const orderPage = read('app/order/[token]/page.tsx')
    check('receipt page: one call to admin, the receipt\'s own, and the view reads the order it is given', !/adminStatus|receiptClearing|clearing/.test(orderPage) && /const result = await adminReceipt\(token, trustedClientIp\(await headers\(\)\)\)/.test(orderPage) && /const drawn = receipt \? receiptOf\(order\) : null/.test(read('components/checkout/OrderView.tsx')) && !/clearing/.test(read('components/checkout/OrderView.tsx')))

    const paid = { state: 'paid', number: 102, lines: [{ variantId: null, title: 'Walnut shelf, 72 in', variantTitle: '', quantity: 2, unitCents: 60_000, lineCents: 120_000, imageSrc: null }], subtotalCents: 120_000, discountCents: 0, shippingCents: 15_000, taxCents: 11_400, totalCents: 146_400, delivery: 'shipping', shipTo: null, shipments: [], placedDay: null, payment: null, steps: null }
    const built = buildPurchase(paid as never, ORDER as never)
    check('purchase: an order\'s is one item, "Custom order", never its typed lines', built !== null && built.ga.items.length === 1 && built.ga.items[0].item_name === 'Custom order' && !JSON.stringify(built).includes('Walnut'))
    check('purchase: an order that is not paid is no purchase', buildPurchase({ ...paid, state: 'unpaid', payment: { status: 'unpaid', day: null, how: null, refundedCents: 0 } } as never, ORDER as never) === null)
  }
}

// --- the done page and the checkout page, as written ---
{
  const done = read('components/checkout/DonePage.tsx')
  check('done page: the kind is the mark or the address word (doneKind), read once', /kind = doneKind\(kind, window\.location\.search\)/.test(done))
  check('done page: a Purchase only for an order admin says is paid, shipped or delivered', /if \(!reported\.current && answer\.kind === 'order' && \['paid', 'shipped', 'delivered'\]\.includes\(answer\.order\.state\)\)/.test(done))
  check('done page: the bank words are drawn for the bank view, and an order\'s unfinished payment sends no one to /checkout', /view\.kind === 'bank'/.test(done) && /view\.known \? BANK_WAIT : PAYMENT_CLEARING/.test(done) && /if \(ownLink\) return/.test(done))
  // A card's payment that is slow to be recorded shows the bank view too, and until admin has it the receipt reads "Not paid yet."
  check('done page: "View your order" is offered only for a bank payment this tab saw made, never from the words a slow card payment also reads', (done.match(/View your order/g) ?? []).length === 1 && /\{view\.known && <p className="mt-3"><a href=\{`\/order\/\$\{token\}`\}[^\n]*>View your order<\/a><\/p>\}/.test(done))
  check('done page: it keeps asking while the bank view shows', /next\.kind === 'confirming' \|\| next\.kind === 'slow' \|\| next\.kind === 'bank'/.test(done))
  const pageSrc = read('components/checkout/CheckoutPage.tsx')
  check('checkout page: the pay token is a prop, never read from or written to storage, never logged', /payToken = null/.test(pageSrc) && !/setItem\([^)]*payToken/.test(pageSrc) && !/console\.[a-z]+\([^)]*payToken/.test(pageSrc))
  check('checkout page: an order stores no record and removes none (a link\'s record is not its)', (pageSrc.match(/if \(!storesRecord\(kindOfSource\(linkRef\.current\)\)\) return/g) ?? []).length === 2 && /const linkRef = useRef<Source>\(payToken \? \{ order: payToken \} : null\)/.test(pageSrc))
  check('checkout page: an order never asks for the cart, the catalog or the link in the address, and a token of another shape calls nothing', /if \(source && 'order' in source\) \{\s*(?:\/\/[^\n]*\n\s*)*if \(payTokenOf\(source\.order\) === null\) \{ dispatch\(\{ type: 'start', result: \{ kind: 'not_found' \}, titleOf: \(\) => null, link: true \}\); return \}\s*const first = await buildStart\('ship'\)[\s\S]{0,200}?return\s*\}\s*try \{\s*if \(window\.sessionStorage\.getItem\(CHECKOUT_NOTICE_KEY\)/.test(pageSrc))
  check('checkout page: the address goes to the order\'s own route with the token in the body', /postOrderShipping\(order, shippingBody\(f\)\)/.test(pageSrc))
  check('checkout page: the pay rule is given the typed tax, live and drawn', (pageSrc.match(/typedTaxCents: /g) ?? []).length >= 2)
}

// --- the route /pay/<token>, its privacy, and the switch ---
{
  check('route: /pay/[token] has a page and a layout', there('app/pay/[token]/page.tsx') && there('app/pay/[token]/layout.tsx'))
  // A render failure there must not show the framework's bare screen over a payment that may still complete
  check('route: a render failure on /pay/[token] draws the checkout\'s own error page (the same file, not a copy)', there('app/pay/[token]/error.tsx') && /^'use client'\n/.test(read('app/pay/[token]/error.tsx')) && /^export \{ default \} from '\.\.\/\.\.\/checkout\/error'$/m.test(read('app/pay/[token]/error.tsx')) && /^'use client'\n/.test(read('app/checkout/error.tsx')) && /window\.location\.reload\(\)/.test(read('app/checkout/error.tsx')))
  if (there('app/pay/[token]/page.tsx') && there('app/pay/[token]/layout.tsx')) {
    const payPage = read('app/pay/[token]/page.tsx')
    const layout = read('app/pay/[token]/layout.tsx')
    check('route: with the switch unset the page is what /checkout is: a redirect to /products, before anything else', /export default async function Page\([^)]*\)[^{]*\{\s*if \(catalogSource\(\) !== 'admin'\) redirect\('\/products'\)/.test(payPage))
    check('route: the page reads the token, calls nothing itself and hands it to the checkout page in memory', /<CheckoutPage payToken=\{token\} linkPage \/>/.test(payPage) && !/fetch\(|adminOrderStart|console\./.test(payPage))
    check('route: noindex, the token page\'s referrer, no canonical with a token', /robots: \{ index: false, follow: false \}/.test(layout) && /referrer: tokenPageReferrer\(\)/.test(layout) && !/canonical/.test(layout))
  }
  check('sitemap: no /pay address', !/\/pay/.test(read('app/sitemap.ts')))
  const config = read('next.config.js')
  check('headers: /pay/<token> has the token pages\' Referrer-Policy and X-Robots-Tag, and Stripe\'s payment permission, admin mode only', /\['\/checkout\/:path\*', '\/order\/:path\*', '\/custom\/:token', '\/pay\/:token'\]\.map/.test(config) && /\['\/checkout\/:path\*', '\/pay\/:token'\]\.map\(\(source\) => \(\{\s*source,\s*headers: \[\{\s*key: 'Permissions-Policy'/.test(config))
  check('headers: both lists are inside the admin-mode branch', config.indexOf("process.env.NEXT_PUBLIC_CATALOG_SOURCE === 'admin'") < config.indexOf("'/pay/:token'") && config.lastIndexOf("'/pay/:token'") < config.indexOf(': []),'))

  // the analytics address
  const here = `https://www.squarage.com/pay/${PAY}`
  check('analytics: /pay/<token> leaves as /pay/[link], path or full address', safeAnalyticsAddress(`/pay/${PAY}`, true) === '/pay/[link]' && safeAnalyticsAddress(here, true) === 'https://www.squarage.com/pay/[link]' && safeAnalyticsAddress(`${here}?utm_source=x`, true) === 'https://www.squarage.com/pay/[link]' && safeAnalyticsAddress(`${here}/`, true) === 'https://www.squarage.com/pay/[link]' && safeAnalyticsAddress(`${here}#x`, true) === 'https://www.squarage.com/pay/[link]')
  check('analytics: the token is in nothing a tool receives: the page view, the referrer, Google\'s parameters', addressHoldsToken(here, true) && safeReferrer(here, true) === 'https://www.squarage.com/pay/[link]' && !JSON.stringify(gaPageParams(here, here, true)).includes(PAY) && gaPageParams(here, '', true).page_path === '/pay/[link]')
  check('analytics: the done page\'s address loses its token and its word', safeAnalyticsAddress(`/checkout/done?t=${STATUS}&kind=order`, true) === '/checkout/done')
  check('analytics: no recording and no browser pixel on /pay, token or not', recordingBlocked(here, true) && recordingBlocked('/pay', true) && recordingBlocked('/pay/', true) && !recordingBlocked('/payment-plans', true) && !recordingBlocked('/products/pay', true))
  check('switch unset: the address, the referrer and the recording rule are untouched', safeAnalyticsAddress(here, false) === here && safeReferrer(here, false) === here && recordingBlocked(here, false) === false && same(gaPageParams(here, here, false), {}))
  check('popup: no newsletter over a payment page', /\^\\\/\(checkout\|order\|pay\)\(\\\/\|\$\)/.test(read('context/EmailCaptureContext.tsx')))
}

// --- the dev mock answers as the contract says, and the site reads every shape of it ---
{
  const c = contract as unknown as {
    PAY_TOKEN: RegExp
    parseOrderStartAnswer: (status: number, json: unknown) => StartResult
    parseOrderShippingAnswer: (status: number, json: unknown) => ReturnType<typeof parseShippingAnswer>
  }
  const w = receiptWords as unknown as { PAYMENT_CLEARING: string; NOT_PAID_YET: string; receiptOf: (order: never) => { totalLabel: string; payment: string[] } | null }
  const names = Object.keys(MOCK_PAY)
  check('mock: every pay token is of the real shape and its own', names.every((n) => c.PAY_TOKEN.test(mockPayToken(n))) && new Set(names.map(mockPayToken)).size === names.length && names.length >= 6)
  const address = { line1: '1 Test St', city: 'Los Angeles', state: 'CA', postal_code: '90012', country: 'US' }
  for (const name of names) {
    const shape = MOCK_PAY[name]
    const start = mockPayStart(mockPayToken(name))
    const read1 = c.parseOrderStartAnswer(start.status, start.body)
    const shipping = mockPayShipping({ token: mockPayToken(name), name: 'Test Person', address })
    const read2 = c.parseOrderShippingAnswer(shipping.status, shipping.body)
    if (!shape.open) {
      check(`mock: ${name} is refused with the order's status token, and its address the same way`, read1.kind === shape.problem && read1.statusToken === mockOrderToken(shape.order) && shape.order in MOCK_ORDERS && read2.kind === 'closed')
      continue
    }
    check(`mock: ${name} starts and is read`, read1.kind === 'ok' && read1.data.number === shape.number && read1.data.checkoutId === null && read1.data.lines.length === 2 && read1.data.taxCents === shape.taxCents)
    if (read1.kind !== 'ok') continue
    const d = read1.data
    // the order behind it: not paid with the header, `open` without (the contract's addition), never the 404
    const asked = mockOrderAnswer(d.statusToken, ORDER_VERSION)
    const plain = mockOrderAnswer(d.statusToken, undefined)
    const order = parseStatusAnswer(asked.status, asked.body, true)
    check(`mock: ${name}: its status token is the order's own: unpaid when asked the new way, "open" otherwise`, order.kind === 'order' && order.order.state === 'unpaid' && order.order.number === shape.number && order.order.subtotalCents === d.subtotalCents && parseStatusAnswer(plain.status, plain.body).kind === 'open')
    if (shape.delivery === 'pickup') {
      check(`mock: ${name} takes no address`, read2.kind === 'pickup' && d.shipping.mode === 'pickup' && d.delivery === 'pickup')
      continue
    }
    check(`mock: ${name}: the address answers its one option, the typed amount`, read2.kind === 'offers' && read2.options.length === 1 && read2.options[0].amountCents === shape.amountCents && read2.options[0].amountCents === d.shipping.amountCents && read2.options[0].label === shape.label && read2.totals.subtotalCents === d.subtotalCents)
    if (read2.kind !== 'offers') continue
    // Stripe's figures for such a session, and the page's rule on them
    const typedTax = typeof d.taxCents === 'number' ? d.taxCents : 0
    const facts = { unread: false, delivery: 'ship' as const, link: true, subtotalCents: d.subtotalCents, typedTaxCents: d.taxCents, sessionOptionId: read2.options[0].id, offers: read2.options, currency: 'usd', discountCents: 0, sessionSubtotalCents: d.subtotalCents + typedTax, preTaxCents: d.subtotalCents + typedTax + read2.options[0].amountCents }
    check(`mock: ${name}: a session of that shape is payable by the page's rule, and one a cent off is not`, sessionMatchesOrder(facts as never) === true && sessionMatchesOrder({ ...facts, preTaxCents: facts.preTaxCents + 1 } as never) === false && read2.totals.totalCents === facts.preTaxCents + (d.taxCents === null ? read2.totals.taxCents : 0))
  }
  check('mock: an unknown token, and one of another shape, pay nothing (one 404), start and address alike', [mockPayStart('z'.repeat(22)), mockPayStart('short'), mockPayStart(undefined), mockPayShipping({ token: 'z'.repeat(22), name: 'Test Person', address }), mockPayShipping(null)].every((a) => same(a, { status: 404, body: { problem: 'not_found' } })) && c.parseOrderStartAnswer(404, { problem: 'not_found' }).kind === 'not_found')
  check('mock: a bad address is refused by field, as a checkout\'s', (() => { const a = mockPayShipping({ token: mockPayToken('ship'), name: 'Test Person', address: { ...address, postal_code: '9001' } }); const r = c.parseOrderShippingAnswer(a.status, a.body); return r.kind === 'address' && same(r.fields, ['postal_code']) })())
  check('mock: the option\'s id changes with each call', (mockPayShipping({ token: mockPayToken('ship'), name: 'Test Person', address }).body as { selectedId: string }).selectedId.startsWith('shr_'))
  check('mock: nothing of a customer in a start answer, whatever was sent before', names.filter((n) => MOCK_PAY[n].open).every((n) => { const b = mockPayStart(mockPayToken(n)).body as { shipTo: unknown; contact: { name: unknown; phone: unknown }; options: unknown[]; selectedId: unknown }; return b.shipTo === null && b.contact.name === null && b.contact.phone === null && b.options.length === 0 && b.selectedId === null }))
  {
    // the clearing order: the receipt's one read says so, and a caller that did not ask is told "confirming"
    const token = mockOrderToken('pay-clearing')
    const asked = mockOrderAnswer(token, ORDER_VERSION)
    const plain = mockOrderAnswer(token, undefined)
    const order = parseStatusAnswer(asked.status, asked.body, true)
    const plainRead = parseStatusAnswer(plain.status, plain.body)
    const drawn = order.kind === 'order' ? w.receiptOf(order.order as never) : null
    check('mock: a clearing bank payment is "unpaid" with `clearing: true` asked the new way and "confirming" otherwise, and the receipt says it is clearing', order.kind === 'order' && order.order.state === 'unpaid' && (asked.body as { clearing?: unknown }).clearing === true && plainRead.kind === 'confirming' && drawn !== null && drawn.payment.join(' ') === w.PAYMENT_CLEARING && drawn.totalLabel === 'Total' && MOCK_PLAIN_STATE['pay-clearing'] === 'confirming')
    check('mock: an order with an open link is not "clearing", and no other mock order says the word', (() => { const t = mockOrderToken('pay-ship'); const a = mockOrderAnswer(t, ORDER_VERSION); const o = parseStatusAnswer(a.status, a.body, true); const d = o.kind === 'order' ? w.receiptOf(o.order as never) : null; return d !== null && same(d.payment, [w.NOT_PAID_YET]) && d.totalLabel === 'Total due' })() && same(Object.keys(MOCK_ORDERS).filter((n) => 'clearing' in MOCK_ORDERS[n]), ['pay-clearing']))
    check('mock: the typed tax is the fixture\'s, and the start route of the mock reads the source, never logs a token', MOCK_TYPED_TAX === 25_175 && /source\?\.kind === 'order' \? mockPayStart\(source\.token\)/.test(read('scripts/mockStoreFeed.ts')) && !/console\.log\([^)]*token\b(?!>)/.test(read('scripts/mockStoreFeed.ts').replace(/<token>/g, '')))
  }
}

// --- the contract as admin built it (its amendment of 2026-12-21): five points ---
{
  const c = contract as unknown as { parseOrderStartAnswer: (status: number, json: unknown) => StartResult; parseOrderShippingAnswer: (status: number, json: unknown) => ReturnType<typeof parseShippingAnswer> }
  const p = page as unknown as {
    payView: (i: Record<string, unknown>) => { enabled: boolean; reason: string | null }
    afterShipping: (r: { kind: string }) => { do: string }
    pickupChargeCents?: (start: unknown, kind: CheckoutKind) => number
    rowsWithPickupCharge?: (rows: readonly TotalRow[], cents: number) => TotalRow[]
  }
  const w = receiptWords as unknown as { amountRows: (order: Record<string, unknown>) => [string, string][] }
  const pickupAnswer = (shipping: unknown) => c.parseOrderStartAnswer(200, { ...startAnswer, delivery: 'pickup', shipping })
  const titleOf = () => null

  // (1) a pickup's answer carries the order's typed amount
  const charged = pickupAnswer({ mode: 'pickup', amountCents: 2_500 })
  check('pickup: the answer\'s amount is read (the order\'s typed delivery amount)', charged.kind === 'ok' && same(charged.data.shipping, { mode: 'pickup', amountCents: 2_500 }))
  check('pickup: 0, and an answer without the key, are a pickup at no charge', [{ mode: 'pickup', amountCents: 0 }, { mode: 'pickup' }].every((sh) => { const r = pickupAnswer(sh); return r.kind === 'ok' && same(r.data.shipping, { mode: 'pickup', amountCents: 0 }) }))
  check('pickup: an amount that is no amount refuses the answer', [-1, 12.5, '2500', null].every((v) => pickupAnswer({ mode: 'pickup', amountCents: v }).kind === 'retry'))
  check('pickup: the page\'s steps for a charged pickup exist', typeof p.pickupChargeCents === 'function' && typeof p.rowsWithPickupCharge === 'function')
  if (p.pickupChargeCents && p.rowsWithPickupCharge && charged.kind === 'ok') {
    const free = pickupAnswer({ mode: 'pickup', amountCents: 0 })
    const ship = c.parseOrderStartAnswer(200, startAnswer)
    check('pickup: the charge is an office order\'s pickup\'s alone: never a cart\'s or a link\'s, never a delivery\'s', p.pickupChargeCents(charged.data, 'order') === 2_500 && p.pickupChargeCents(charged.data, 'cart') === 0 && p.pickupChargeCents(charged.data, 'link') === 0 && free.kind === 'ok' && p.pickupChargeCents(free.data, 'order') === 0 && ship.kind === 'ok' && p.pickupChargeCents(ship.data, 'order') === 0 && p.pickupChargeCents(null, 'order') === 0)
    // Stripe's figures for such a session: the lines, the typed tax line, and the "Pickup" option at its amount
    const facts = { unread: false, delivery: 'pickup' as const, link: true, subtotalCents: 120_000, typedTaxCents: 11_400, pickupCents: 2_500, sessionOptionId: 'shr_pickup', offers: [], currency: 'usd', discountCents: 0, sessionSubtotalCents: 131_400, preTaxCents: 133_900 }
    check('pay rule: a charged pickup is payable when the card form holds subtotal + typed tax + the pickup\'s amount', sessionMatchesOrder(facts as never) === true)
    check('pay rule: and not when the form holds the order without the charge, or a cent more', sessionMatchesOrder({ ...facts, preTaxCents: 131_400 } as never) === false && sessionMatchesOrder({ ...facts, preTaxCents: 133_901 } as never) === false)
    check('pay rule: a pickup at no charge, a cart\'s pickup and a link\'s are judged as before', sessionMatchesOrder({ ...facts, pickupCents: 0, preTaxCents: 131_400 } as never) === true && sessionMatchesOrder({ ...facts, pickupCents: undefined, preTaxCents: 131_400 } as never) === true && sessionMatchesOrder({ ...facts, pickupCents: undefined, preTaxCents: 133_900 } as never) === false)
    const money = (cents: number) => ({ amount: lineMoney(cents), minorUnitsAmount: cents })
    const rows = totalRows({ total: { subtotal: money(131_400), shippingRate: money(2_500), taxExclusive: money(0), total: money(133_900) }, tax: { status: 'ready' } } as never, 'pickup', false, 'ok', true)
    const value = (list: readonly TotalRow[], label: string) => list.find((r) => r.label === label)?.value
    check('rows: a charged pickup shows its amount, never "Free pickup"; a pickup at no charge reads as before', value(rows, 'Shipping') === 'Free pickup' && value(p.rowsWithPickupCharge(rows, 2_500), 'Shipping') === '$25.00' && same(p.rowsWithPickupCharge(rows, 0), rows) && same(p.rowsWithPickupCharge(rows, 2_500).filter((r) => r.label !== 'Shipping'), rows.filter((r) => r.label !== 'Shipping')))
    const pageSrc = read('components/checkout/CheckoutPage.tsx')
    check('checkout page: the pay rule is given the pickup\'s charge, live and drawn, and the rows show it', (pageSrc.match(/pickupCents: pickupChargeCents\(/g) ?? []).length === 2 && /rowsWithPickupCharge\(/.test(pageSrc))
  }
  const receiptRow = (order: Record<string, unknown>) => w.amountRows({ state: 'unpaid', subtotalCents: 120_000, discountCents: 0, taxCents: 0, ...order }).find(([label]) => label === 'Shipping')?.[1]
  check('receipt: a pickup with a typed amount shows the amount; "Free pickup" only when it is free', receiptRow({ delivery: 'pickup', shippingCents: 2_500 }) === '$25.00' && receiptRow({ delivery: 'pickup', shippingCents: 2_500, state: 'paid' }) === '$25.00' && receiptRow({ delivery: 'pickup', shippingCents: 0 }) === 'Free pickup' && receiptRow({ delivery: 'pickup', shippingCents: 0, state: 'paid' }) === 'Free pickup')
  check('mock: a pickup\'s answer carries its amount, and one mock order is a pickup with a charge', (() => { const a = mockPayStart(mockPayToken('pickup')).body as { shipping: unknown }; const b = c.parseOrderStartAnswer(200, mockPayStart(mockPayToken('pickup-fee')).body); return same(a.shipping, { mode: 'pickup', amountCents: 0 }) && b.kind === 'ok' && b.data.shipping.mode === 'pickup' && (b.data.shipping.amountCents ?? 0) > 0 })())

  // (2) Pay only after the page's own shipping call answered 200 in this page load
  const started = pageReducer(initialState('ship', true), { type: 'start', result: c.parseOrderStartAnswer(200, startAnswer), link: true, titleOf })
  const ready = { delivery: 'ship', ready: true, canConfirm: true, shippingChosen: true, contactOk: true, emailOnSession: true, addressOk: true, offersStale: false, busy: false, total: '$1,464.00', settled: 'ok', order: 'ok', sessionMatches: true }
  check('reload: a start answer never brings offers, whatever admin sent (the page asks for the address again)', started.shipping === 'idle' && started.offers.length === 0 && (() => { const r = c.parseOrderStartAnswer(200, { ...startAnswer, options: [{ id: 'shr_old', kind: 'fixed', label: 'Shipping', amountCents: 15_000 }], selectedId: 'shr_old', shipTo: { city: 'Austin', state: 'TX' } }); return r.kind === 'ok' && r.data.options.length === 0 && r.data.selectedId === null && r.data.shipTo === null })())
  check('reload: Pay is off while this page load has no answer of its own, even when the card form says it can confirm', p.payView({ ...ready, shipping: started.shipping }).enabled === false && ['idle', 'working', 'failed', 'refused'].every((sh) => p.payView({ ...ready, shipping: sh }).enabled === false))
  const offered = pageReducer(started, { type: 'shipping', result: c.parseOrderShippingAnswer(200, { options: [{ id: 'shr_now', kind: 'fixed', label: 'Shipping', amountCents: 15_000 }], selectedId: 'shr_now', totals: { subtotalCents: 120_000, discountCents: 0, shippingCents: 15_000, taxCents: 11_400, totalCents: 146_400 } }) as never })
  check('reload: the page\'s own call answered: its one option shows, and Pay can come on', offered.shipping === 'offers' && offered.offers.length === 1 && p.payView({ ...ready, shipping: offered.shipping }).enabled === true)
  check('reload: an option the session holds from an earlier load (or another tab) is not one the page drew: nothing is chosen', (() => { const src = read('components/checkout/CheckoutPage.tsx'); return /const drawnId = drawnOptionId\(session\?\.shipping\?\.shippingOption\.id, ps\.offers\)\n\s*const shippingChosen = drawnId !== null/.test(src) })() && p.payView({ ...ready, shipping: 'offers', shippingChosen: false }).enabled === false)

  // (3) and (4) the site's /pay/<anything> is the site's own page: never sent on to admin
  const config = read('next.config.js')
  const payPage = read('app/pay/[token]/page.tsx')
  check('own page: no rewrite or redirect of the site names /pay (the only rewrite is the policies\')', (config.match(/destination:/g) ?? []).length === 1 && /\{ source: '\/policies\/:file', destination: '\/api\/policy\/:file' \}/.test(config) && !/redirects/.test(config) && !existsSync(join(root, 'middleware.ts')) && !existsSync(join(root, 'middleware.js')) && !existsSync(join(root, 'vercel.json')))
  check('own page: the page file redirects nowhere but /products (switch unset), names no host, and calls nothing on the server', (payPage.match(/redirect\(/g) ?? []).length === 1 && /redirect\('\/products'\)/.test(payPage) && !/https?:\/\/|ADMIN_STORE_URL|NEXT_PUBLIC_ADMIN_API_URL|fetch\(|rewrite/.test(payPage))
  check('own page: a token of another shape is never sent to admin: the page calls nothing, and the route refuses it', /payTokenOf\(source\.order\) === null/.test(read('components/checkout/CheckoutPage.tsx')) && (contract as unknown as { orderStartRequestSchema: { safeParse: (v: unknown) => { success: boolean } } }).orderStartRequestSchema.safeParse({ token: '../../admin' }).success === false && /bad shape|not_found/.test(read('lib/checkoutServer.ts')))

  // (5) the shipping call's "expired" (the session ran out, or the office changed the order): start again, show the order anew
  check('expired: the address call\'s 409 "expired" starts again', c.parseOrderShippingAnswer(409, { problem: 'expired' }).kind === 'expired' && p.afterShipping({ kind: 'expired' }).do === 'restart')
  const changedAnswer = c.parseOrderStartAnswer(200, { ...startAnswer, clientSecret: 'cs_test_madeup_secret_other', lines: [{ ...line, title: 'Shelf, 80 in', unitCents: 150_000, lineCents: 150_000 }], subtotalCents: 150_000, taxCents: 14_250, shipping: { mode: 'fixed', amountCents: 20_000, label: 'Shipping' } })
  const afterExpired = pageReducer(pageReducer(offered, { type: 'shipping', result: { kind: 'expired' } as never }), { type: 'start', result: changedAnswer, link: true, titleOf })
  check('expired: the new start shows the order as it is now (lines, subtotal, tax, delivery amount), with no offer of before, and Pay off until the address is sent again', afterExpired.phase === 'ready' && afterExpired.start?.lines[0].title === 'Shelf, 80 in' && afterExpired.start?.subtotalCents === 150_000 && afterExpired.start?.taxCents === 14_250 && afterExpired.start?.shipping.amountCents === 20_000 && afterExpired.clientSecret === 'cs_test_madeup_secret_other' && afterExpired.offers.length === 0 && afterExpired.shipping === 'idle' && p.payView({ ...ready, shipping: afterExpired.shipping }).enabled === false)
  check('expired: the page forgets the address it posted, so the new session gets it again', /if \(act\.do === 'restart' \|\| stale\) \{[\s\S]{0,700}?const ok = applyStart\(again, built\.sent\)\n\s*postedKeyRef\.current = null\n\s*setPostedKey\(null\)/.test(read('components/checkout/CheckoutPage.tsx')))
  // The order the office changed is not drawn anew without a word. A session that only ran out brings the same order: nothing is said
  {
    const notice = (page as unknown as { orderRestartNotice?: (kind: string, drawn: unknown, again: StartResult) => string | null }).orderRestartNotice
    const data = (r: StartResult) => (r.kind === 'ok' ? r.data : null)
    const first = c.parseOrderStartAnswer(200, startAnswer)
    const again = (over: Record<string, unknown>) => c.parseOrderStartAnswer(200, { ...startAnswer, clientSecret: 'cs_test_madeup_secret_other', ...over })
    check('expired: the step exists', typeof notice === 'function')
    if (notice) {
      check('expired: an order the office changed is said to have changed, in the words Pay uses', notice('order', data(first), changedAnswer) === page.ORDER_CHANGED && !/card/.test(page.ORDER_CHANGED))
      check('expired: each thing the office can change is seen alone: a line, the typed tax, the delivery amount, a pickup made of a delivery', [
        again({ lines: [{ ...line, quantity: 3, lineCents: 180_000 }], subtotalCents: 180_000 }),
        again({ lines: [{ ...line, title: 'Shelf, 80 in' }] }),
        again({ taxCents: 12_000 }),
        again({ taxCents: null }),
        again({ shipping: { mode: 'fixed', amountCents: 20_000, label: 'Shipping' } }),
        again({ shipping: { mode: 'fixed', amountCents: 15_000, label: 'Local delivery' } }),
        again({ delivery: 'pickup', shipping: { mode: 'pickup', amountCents: 15_000 } }),
      ].every((r) => r.kind === 'ok' && notice('order', data(first), r) === page.ORDER_CHANGED))
      check('expired: a session that only ran out (the same order on a new session) says nothing', again({}).kind === 'ok' && notice('order', data(first), again({})) === null && notice('order', data(first), again({ expiresAt: '2031-01-01T00:00:00.000Z', statusToken: STATUS })) === null)
      check('expired: never for a cart or a link, never with nothing drawn, never for an answer that is not an order to draw', notice('cart', data(first), changedAnswer) === null && notice('link', data(first), changedAnswer) === null && notice('order', null, changedAnswer) === null && ([{ kind: 'retry' }, { kind: 'not_found' }, { kind: 'closed', statusToken: STATUS }, { kind: 'confirming', statusToken: STATUS }] as StartResult[]).every((r) => notice('order', data(first), r) === null))
    }
    const src = read('components/checkout/CheckoutPage.tsx')
    check('expired: the page reads what it drew before the start, and says so once the new order is on the page', /if \(act\.do === 'restart' \|\| stale\) \{[\s\S]{0,500}?const drawn = psRef\.current\.start\n[\s\S]{0,400}?const ok = applyStart\(again, built\.sent\)\n[\s\S]{0,300}?if \(!ok\) \{ dispatch\(\{ type: 'shipping', result: \{ kind: 'retry' \} \}\); return asked \}\n\s*(?:\/\/[^\n]*\n\s*)*const changed = orderRestartNotice\(kindOfSource\(linkRef\.current\), drawn, again\)\n\s*if \(changed\) setPayError\(changed\)\n\s*if \(secretChanged\(/.test(src))
  }
}

// --- words: a pickup's page asks for the email alone, and a changed order is said one way ---
{
  const p = page as unknown as {
    payView: (i: Record<string, unknown>) => { enabled: boolean; reason: string | null }
    contactFieldsShown: (i: { order: boolean; delivery: string }) => { name: boolean; phone: boolean }
    CONTACT_REASON?: string
    EMAIL_REASON?: string
    payGate: (captured: unknown, result: StartResult, after: unknown) => { do: string; message?: string; apply?: boolean }
    pressStopMessage?: (kind: string, message: string, drawn: unknown, result: StartResult) => string
    orderRestartNotice: (kind: string, drawn: unknown, again: StartResult) => string | null
    CHECKOUT_UPDATED: string
    ORDER_CHANGED: string
  }
  const c = contract as unknown as { parseOrderStartAnswer: (status: number, json: unknown) => StartResult }
  const src = read('components/checkout/CheckoutPage.tsx')
  const lib = read('lib/checkoutPage.ts')

  // (1) the prompt beside Pay names only the fields the page shows
  const base = { delivery: 'pickup', settled: 'ok', order: 'ok', sessionMatches: true, ready: true, canConfirm: true, shippingChosen: true, contactOk: false, emailOnSession: true, emailSpent: false, addressOk: true, shipping: 'idle', busy: false, paying: false }
  check('prompt: the two sentences exist, short, and only one names a name', typeof p.CONTACT_REASON === 'string' && typeof p.EMAIL_REASON === 'string' && p.CONTACT_REASON === 'Enter your name and email to continue.' && p.EMAIL_REASON === 'Enter your email to continue.' && !/name/i.test(p.EMAIL_REASON))
  check('prompt: a page that shows no name field never asks for a name', p.payView({ ...base, nameAsked: false }).reason === 'Enter your email to continue.' && p.payView({ ...base, nameAsked: false }).enabled === false)
  check('prompt: a page that shows the name field says what it said (a cart, a link, a delivered order; also when nothing is said about the field)', p.payView({ ...base, nameAsked: true }).reason === 'Enter your name and email to continue.' && p.payView(base).reason === 'Enter your name and email to continue.' && p.payView({ ...base, delivery: 'ship', nameAsked: true }).reason === 'Enter your name and email to continue.')
  check('prompt: the fields rule and the page agree: only an office order\'s pickup has no name field, and the page hands the rule\'s own answer to the pay view', p.contactFieldsShown({ order: true, delivery: 'pickup' }).name === false && p.contactFieldsShown({ order: true, delivery: 'ship' }).name === true && p.contactFieldsShown({ order: false, delivery: 'pickup' }).name === true && /nameAsked: contactFields\.name,/.test(src))
  check('prompt: the words are written once', (lib.match(/Enter your name and email to continue\./g) ?? []).length === 1 && (lib.match(/Enter your email to continue\./g) ?? []).length === 1 && !/Enter your (name and )?email to continue/.test(src))

  // (2) an order the office changed reads the same at the address call and at the Pay press
  const first = c.parseOrderStartAnswer(200, startAnswer)
  const drawn = first.kind === 'ok' ? first.data : null
  const again = (over: Record<string, unknown>) => c.parseOrderStartAnswer(200, { ...startAnswer, clientSecret: 'cs_test_madeup_secret_other', ...over })
  const changed = again({ lines: [{ ...line, quantity: 3, lineCents: 180_000 }], subtotalCents: 180_000 })
  const captured = { order: drawn ? { lines: drawn.lines, subtotalCents: drawn.subtotalCents } : null, secret: SECRET, preTaxCents: 146_400, optionId: 'shr_1', discountCents: 0, sessionSubtotalCents: 131_400 }
  const facts = { preTaxCents: 146_400, optionId: 'shr_1', discountCents: 0, sessionSubtotalCents: 131_400 }
  check('one wording: the step exists', typeof p.pressStopMessage === 'function')
  if (p.pressStopMessage && drawn) {
    const press = (kind: string, result: StartResult) => { const g = p.payGate(captured, result, facts); return g.do === 'stop' ? p.pressStopMessage!(kind, g.message as string, drawn, result) : null }
    check('one wording: the gate alone would say the checkout was updated (a new session is seen first)', p.payGate(captured, changed, facts).message === p.CHECKOUT_UPDATED)
    check('one wording: an office order the office changed reads the same at the Pay press as at the address call', press('order', changed) === p.ORDER_CHANGED && p.orderRestartNotice('order', drawn, changed) === p.ORDER_CHANGED)
    check('one wording: each thing the office can change (a line, the tax, the delivery amount)', [changed, again({ taxCents: 12_000 }), again({ shipping: { mode: 'fixed', amountCents: 20_000, label: 'Shipping' } })].every((r) => press('order', r) === p.ORDER_CHANGED))
    check('one wording: a session that was only replaced (the same order) keeps the gate\'s words: the card is asked for again', press('order', again({})) === p.CHECKOUT_UPDATED)
    check('one wording: a cart\'s and a link\'s words are the gate\'s, as before', press('cart', changed) === p.CHECKOUT_UPDATED && press('link', changed) === p.CHECKOUT_UPDATED)
    check('one wording: any other message of the gate is passed on untouched', p.pressStopMessage('order', 'We could not reach the shop. Try again.', drawn, changed) === 'We could not reach the shop. Try again.' && p.pressStopMessage('order', p.ORDER_CHANGED, drawn, changed) === p.ORDER_CHANGED && p.pressStopMessage('order', p.CHECKOUT_UPDATED, null, changed) === p.CHECKOUT_UPDATED && p.pressStopMessage('order', p.CHECKOUT_UPDATED, drawn, { kind: 'retry' }) === p.CHECKOUT_UPDATED)
  }
  check('one wording: the Pay press says the gate\'s message through that step, with the order it captured before the call', /setPayError\(pressStopMessage\(kindOfSource\(linkRef\.current\), gate\.message, shownNow, done\.value\)\)/.test(src) && (src.match(/setPayError\(gate\.message\)/g) ?? []).length === 0)
}

// --- a pickup's typed amount as a line of the session (admin: Stripe works the tax out, so the amount is taxed at the studio) ---
{
  const c = contract as unknown as { parseOrderStartAnswer: (status: number, json: unknown) => StartResult }
  const p = page as unknown as {
    pickupChargeCents: (start: unknown, kind: string) => number
    pickupIsLine?: (start: unknown, kind: string) => boolean
    rowsWithPickupCharge: (rows: readonly TotalRow[], cents: number, lineOfSubtotalCents?: number | null) => TotalRow[]
  }
  // Stripe works the tax out (taxCents null); the amount is the session's last line, and there is no option
  const pickupAnswer = (shipping: unknown, over: Record<string, unknown> = {}) => c.parseOrderStartAnswer(200, { ...startAnswer, taxCents: null, delivery: 'pickup', shipping, ...over })
  const asLine = pickupAnswer({ mode: 'pickup', amountCents: 2_500, asLine: true })
  const asOption = pickupAnswer({ mode: 'pickup', amountCents: 2_500 })

  // the contract
  check('as a line: the answer\'s key is kept, as `true` and nothing else', asLine.kind === 'ok' && same(asLine.data.shipping, { mode: 'pickup', amountCents: 2_500, asLine: true }))
  check('as a line: an answer without the key is today\'s, key for key', asOption.kind === 'ok' && same(asOption.data.shipping, { mode: 'pickup', amountCents: 2_500 }) && !('asLine' in (asOption.kind === 'ok' ? asOption.data.shipping : {})))
  check('as a line: anything but `true` is no key at all, and never refuses the answer', [false, null, 'true', 1, 0, {}].every((v) => { const r = pickupAnswer({ mode: 'pickup', amountCents: 2_500, asLine: v }); return r.kind === 'ok' && same(r.data.shipping, { mode: 'pickup', amountCents: 2_500 }) }))
  check('as a line: a delivery never carries the key, whatever admin sent', (() => { const r = c.parseOrderStartAnswer(200, { ...startAnswer, shipping: { mode: 'fixed', amountCents: 15_000, label: 'Shipping', asLine: true } }); return r.kind === 'ok' && same(r.data.shipping, { mode: 'fixed', amountCents: 15_000, label: 'Shipping' }) })())
  check('as a line: the key reaches the browser: what the site\'s route sends is read again as the same answer', asLine.kind === 'ok' && (() => { const wire = startWire(asLine); const again = c.parseOrderStartAnswer(wire.status, JSON.parse(JSON.stringify(wire.body))); return again.kind === 'ok' && same(again.data.shipping, { mode: 'pickup', amountCents: 2_500, asLine: true }) })())
  check('as a line: a cart\'s and a link\'s start answers never carry it', (() => { const r = parseStartAnswer(200, { ...startAnswer, checkoutId: 'co_1', taxCents: undefined, delivery: 'pickup', shipping: { mode: 'pickup', amountCents: 2_500, asLine: true } }); return r.kind === 'ok' && !('asLine' in r.data.shipping) })())

  // which pickups are a line
  check('as a line: the step exists', typeof p.pickupIsLine === 'function')
  if (p.pickupIsLine && asLine.kind === 'ok' && asOption.kind === 'ok') {
    const free = pickupAnswer({ mode: 'pickup', amountCents: 0, asLine: true })
    const ship = c.parseOrderStartAnswer(200, startAnswer)
    check('as a line: only an office order\'s pickup with an amount and the key; never a cart\'s or a link\'s, never an amount of 0, never a delivery', p.pickupIsLine(asLine.data, 'order') === true && p.pickupIsLine(asOption.data, 'order') === false && p.pickupIsLine(asLine.data, 'cart') === false && p.pickupIsLine(asLine.data, 'link') === false && free.kind === 'ok' && p.pickupIsLine(free.data, 'order') === false && ship.kind === 'ok' && p.pickupIsLine(ship.data, 'order') === false && p.pickupIsLine(null, 'order') === false)
    check('as a line: the charge itself is read as before', p.pickupChargeCents(asLine.data, 'order') === 2_500 && p.pickupChargeCents(asOption.data, 'order') === 2_500)
  }

  // the pay rule. Stripe's figures: the lines 120,000 and the "Pickup" line 2,500 make its subtotal; no option; its own tax on top
  const line_ = { unread: false, delivery: 'pickup' as const, link: true, subtotalCents: 120_000, typedTaxCents: null, pickupCents: 2_500, pickupAsLine: true, sessionOptionId: null, offers: [], currency: 'usd', discountCents: 0, sessionSubtotalCents: 122_500, preTaxCents: 122_500 }
  check('pay rule: as a line, the order is payable when Stripe\'s subtotal is the lines plus the amount, and so is its amount before tax', sessionMatchesOrder(line_ as never) === true)
  check('pay rule: as a line with a wrong subtotal refuses: the lines alone (the amount missing), a cent off, the amount twice', [120_000, 122_499, 122_501, 125_000].every((sub) => sessionMatchesOrder({ ...line_, sessionSubtotalCents: sub } as never) === false))
  check('pay rule: as a line with a wrong amount before tax refuses: the amount missing, the amount also as an option (both), a cent off', [120_000, 125_000, 122_501].every((pre) => sessionMatchesOrder({ ...line_, preTaxCents: pre } as never) === false))
  check('pay rule: as a line with the office\'s typed tax as well, both are lines of the subtotal', sessionMatchesOrder({ ...line_, typedTaxCents: 11_400, sessionSubtotalCents: 133_900, preTaxCents: 133_900 } as never) === true && sessionMatchesOrder({ ...line_, typedTaxCents: 11_400, sessionSubtotalCents: 131_400, preTaxCents: 133_900 } as never) === false)
  check('pay rule: as a line, a discount still refuses (an order takes no code) and an unread form still refuses', sessionMatchesOrder({ ...line_, discountCents: 100 } as never) === false && sessionMatchesOrder({ ...line_, unread: true } as never) === false)
  check('pay rule: a session that holds the amount as a line is refused when the answer did not say so (today\'s rule, safe)', sessionMatchesOrder({ ...line_, pickupAsLine: false } as never) === false && sessionMatchesOrder({ ...line_, pickupAsLine: undefined } as never) === false)
  // without the key the rule is today's: every answer below is the same with the key left out, false, or true on what is not a pickup
  {
    const option = { unread: false, delivery: 'pickup' as const, link: true, subtotalCents: 120_000, typedTaxCents: 11_400, pickupCents: 2_500, sessionOptionId: 'shr_pickup', offers: [], currency: 'usd', discountCents: 0, sessionSubtotalCents: 131_400, preTaxCents: 133_900 }
    const cases: [Record<string, unknown>, boolean][] = [
      [option, true], [{ ...option, preTaxCents: 131_400 }, false], [{ ...option, sessionSubtotalCents: 133_900 }, false],
      [{ ...option, pickupCents: 0, preTaxCents: 131_400 }, true], [{ ...option, pickupCents: undefined, preTaxCents: 131_400 }, true], [{ ...option, typedTaxCents: null, sessionSubtotalCents: 120_000, preTaxCents: 122_500 }, true],
      [{ ...option, link: false, typedTaxCents: null, pickupCents: undefined, sessionSubtotalCents: 120_000, preTaxCents: 120_000 }, true], [{ ...option, link: false, typedTaxCents: null, pickupCents: undefined, discountCents: 2_000, sessionSubtotalCents: 120_000, preTaxCents: 118_000 }, true],
    ]
    check('pay rule: with no key every answer is today\'s (the key left out, and `false`)', cases.every(([input, want]) => sessionMatchesOrder(input as never) === want && sessionMatchesOrder({ ...input, pickupAsLine: false } as never) === want))
    const delivery = { unread: false, delivery: 'ship' as const, link: true, subtotalCents: 120_000, typedTaxCents: 11_400, pickupCents: 0, sessionOptionId: 'shr_1', offers: [{ id: 'shr_1', amountCents: 15_000 }], currency: 'usd', discountCents: 0, sessionSubtotalCents: 131_400, preTaxCents: 146_400 }
    check('pay rule: the key changes nothing for a delivery, or for a pickup at no charge', sessionMatchesOrder(delivery as never) === true && sessionMatchesOrder({ ...delivery, pickupAsLine: true } as never) === true && sessionMatchesOrder({ ...delivery, pickupAsLine: true, sessionSubtotalCents: 133_900 } as never) === false && sessionMatchesOrder({ ...option, pickupCents: 0, pickupAsLine: true, preTaxCents: 131_400 } as never) === true)
  }

  // the rows: Subtotal is admin's, the amount is its own row, Tax and Total are Stripe's
  {
    const money = (cents: number) => ({ amount: lineMoney(cents), minorUnitsAmount: cents })
    const rows = totalRows({ total: { subtotal: money(122_500), shippingRate: money(0), taxExclusive: money(11_637), total: money(134_137) }, tax: { status: 'ready' } } as never, 'pickup', false, 'ok', false)
    const value = (list: readonly TotalRow[], label: string) => list.find((r) => r.label === label)?.value
    const drawn = p.rowsWithPickupCharge(rows, 2_500, 120_000)
    check('rows: as a line, Subtotal is the order\'s own and the amount is the Shipping row: never in both, never an item', value(rows, 'Subtotal') === '$1,225.00' && value(drawn, 'Subtotal') === '$1,200.00' && value(drawn, 'Shipping') === '$25.00' && drawn.length === rows.length)
    check('rows: as a line, Tax and Total are Stripe\'s, untouched, and the rows add up to the total', value(drawn, 'Tax') === '$116.37' && value(drawn, 'Total') === '$1,341.37' && 120_000 + 2_500 + 11_637 === 134_137)
    check('rows: without the key the rows are today\'s (two arguments, or a null third)', same(p.rowsWithPickupCharge(rows, 2_500), p.rowsWithPickupCharge(rows, 2_500, null)) && value(p.rowsWithPickupCharge(rows, 2_500), 'Subtotal') === '$1,225.00' && same(p.rowsWithPickupCharge(rows, 0, 120_000), rows) && same(p.rowsWithPickupCharge(rows, 0), rows))
  }

  // the page
  const src = read('components/checkout/CheckoutPage.tsx')
  check('checkout page: the pay rule is told when the pickup\'s amount is a line, live and drawn, each time from the answer on the page', (src.match(/pickupAsLine: pickupIsLine\(/g) ?? []).length === 2 && /pickupAsLine: pickupIsLine\(ps\.start, /.test(src) && /pickupAsLine: pickupIsLine\(current\.start, kindOfSource\(linkRef\.current\)\)/.test(src))
  check('checkout page: the rows are given the order\'s own subtotal only for such a pickup', /pickupIsLine\(ps\.start, payToken !== null \? 'order' : 'cart'\) \? ps\.start\.subtotalCents : null\)/.test(src))
  check('checkout page: the lines it draws are admin\'s, never the card form\'s own list (a "Pickup" line is never an item)', !/lineItems/.test(src.replace(/cartState\.lineItems/g, '')) && !/session\??\.lineItems|getSession\(\)\.lineItems/.test(read('lib/checkoutPage.ts')))

  // the mock
  check('mock: one made-up order is a pickup whose amount is a line, with Stripe working the tax out', (() => { const r = c.parseOrderStartAnswer(200, mockPayStart(mockPayToken('pickup-line')).body); return /^[A-Za-z0-9_-]{22}$/.test(mockPayToken('pickup-line')) && mockPayToken('pickup-line') !== mockPayToken('pickup') && mockPayToken('pickup-line') !== mockPayToken('pickup-fee') && r.kind === 'ok' && r.data.delivery === 'pickup' && r.data.taxCents === null && same(r.data.shipping, { mode: 'pickup', amountCents: 2_500, asLine: true }) && mockPayShipping({ token: mockPayToken('pickup-line') }).status === 409 })())
  check('mock: its receipt is an order of the mock, a pickup with that amount', (() => { const o = MOCK_ORDERS['pay-pickup-line'] as { delivery?: string; shippingCents?: number; number?: number } | undefined; return !!o && o.delivery === 'pickup' && o.shippingCents === 2_500 && MOCK_PLAIN_STATE['pay-pickup-line'] === 'open' })())
  check('mock: the other pickups say nothing of a line', ['pickup', 'pickup-fee'].every((name) => !('asLine' in ((mockPayStart(mockPayToken(name)).body as { shipping: object }).shipping))))
}

console.log(failures === 0 ? `OK: ${checks} checks passed` : `${failures} of ${checks} checks failed`)
process.exit(failures === 0 ? 0 : 1)
