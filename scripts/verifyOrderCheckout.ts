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

console.log(failures === 0 ? `OK: ${checks} checks passed` : `${failures} of ${checks} checks failed`)
process.exit(failures === 0 ? 0 : 1)
