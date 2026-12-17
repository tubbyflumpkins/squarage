// Checks for the checkout contract (lib/checkout.ts, lib/requestGuards.ts): admin's answers, as
// recorded, for every status the design defines, and what the browser may send.
//
// Usage: npx tsx scripts/verifyCheckoutContract.ts
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  adminStartBody,
  parseShippingAnswer,
  parseStartAnswer,
  parseStatusAnswer,
  shippingRequestSchema,
  shippingWire,
  startRequestSchema,
  startWire,
  statusWire,
  STATUS_TOKEN,
  LINK_TOKEN,
} from '../lib/checkout'
import { isSameOrigin, readJsonBody } from '../lib/requestGuards'
import { catalogSource } from '../lib/catalog'
import * as admin from './fixtures/adminAnswers'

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

const TOKEN = 'abcdefghijklmnopqrstuvwxyz012345' // 32 url-safe characters
const ID = '123e4567-e89b-42d3-a456-426614174000'
const SECRET = 'cs_test_FAKEFAKEFAKE_secret_FAKE'

// --- recorded answers (shapes as admin's start call answers them) ---
const line = { variantId: 'v1', title: 'The Harper', variantTitle: 'Blue', quantity: 2, unitCents: 50000, lineCents: 100000, imageSrc: 'https://admin.example/photo/1' }
const start = {
  checkoutId: ID, statusToken: TOKEN, clientSecret: SECRET, publishableKey: 'pk_test_FAKE',
  expiresAt: '2026-12-16T18:00:00.000Z', delivery: 'ship', lines: [line], subtotalCents: 100000,
  changes: [], shipping: { mode: 'calculated' }, shipTo: null, options: [], selectedId: null, extra: 'dropped',
}
const offer = { id: 'shr_1', kind: 'carrier', label: 'Standard shipping (test)', amountCents: 1500 }

// start: 200
{
  const r = parseStartAnswer(200, start)
  check('start 200 parses', r.kind === 'ok')
  if (r.kind === 'ok') {
    check('start: expiresAt as epoch ms', r.data.expiresAt === Date.parse('2026-12-16T18:00:00.000Z'))
    check('start: unknown keys dropped', !('extra' in r.data))
    check('start: lines carry lineCents', r.data.lines[0].lineCents === 100000)
    check('start: shipTo null stays null', r.data.shipTo === null)
  }
  const noTotal = parseStartAnswer(200, { ...start, lines: [{ ...line, lineCents: undefined }] })
  check('start: a missing lineCents is quantity times unit', noTotal.kind === 'ok' && noTotal.data.lines[0].lineCents === 100000)
  const reload = parseStartAnswer(200, { ...start, shipTo: { name: 'Stripe proof: Test Customer', address: { line1: '1 Test St', city: 'Austin', state: 'TX', postal_code: '78701', country: 'US' } }, options: [offer], selectedId: 'shr_1' })
  check('start: a reload carries shipTo, options, selectedId', reload.kind === 'ok' && reload.data.shipTo?.address.city === 'Austin' && reload.data.options.length === 1 && reload.data.selectedId === 'shr_1')
  const unknownOffers = parseStartAnswer(200, { ...start, shipTo: { name: 'x', address: { line1: 'a', city: 'b', state: 'TX', postal_code: '78701' } }, options: [], selectedId: null })
  check('start: shipTo with no options is allowed', unknownOffers.kind === 'ok' && unknownOffers.data.shipTo !== null && unknownOffers.data.options.length === 0)
  const withChanges = parseStartAnswer(200, { ...start, changes: [{ variantId: 'v9', reason: 'gone' }, { variantId: 'v1', reason: 'price' }, { variantId: 'v1', reason: 'quantity' }] })
  check('start: changes (gone, price, quantity)', withChanges.kind === 'ok' && withChanges.data.changes.length === 3)
  const pickup = parseStartAnswer(200, { ...start, delivery: 'pickup', shipping: { mode: 'pickup' } })
  check('start: pickup', pickup.kind === 'ok' && pickup.data.delivery === 'pickup' && pickup.data.shipping.mode === 'pickup')
  check('start: all four shipping modes', ['calculated', 'fixed', 'free', 'pickup'].every((mode) => parseStartAnswer(200, { ...start, shipping: { mode } }).kind === 'ok'))
  check('start: epoch seconds expiry', (() => { const r = parseStartAnswer(200, { ...start, expiresAt: 1_800_000_000 }); return r.kind === 'ok' && r.data.expiresAt === 1_800_000_000_000 })())
}
// start: refusals
check('start 409 closed with token', same(parseStartAnswer(409, { problem: 'closed', statusToken: TOKEN }), { kind: 'closed', statusToken: TOKEN }))
check('start 409 closed without token', same(parseStartAnswer(409, { problem: 'closed' }), { kind: 'closed', statusToken: null }))
check('start 409 closed with a malformed token has none', same(parseStartAnswer(409, { problem: 'closed', statusToken: 'short' }), { kind: 'closed', statusToken: null }))
check('start 422 empty', same(parseStartAnswer(422, { problem: 'empty' }), { kind: 'empty' }))
check('start 422 invalid', same(parseStartAnswer(422, { problem: 'invalid' }), { kind: 'invalid' }))
check('start 429 retry', parseStartAnswer(429, { problem: 'retry' }).kind === 'retry')
check('start 503 retry', parseStartAnswer(503, { problem: 'retry' }).kind === 'retry')
check('start 500 and 401 are retry', parseStartAnswer(500, null).kind === 'retry' && parseStartAnswer(401, { problem: 'x' }).kind === 'retry')
check('start: 200 that does not parse is retry', parseStartAnswer(200, { ...start, clientSecret: undefined }).kind === 'retry' && parseStartAnswer(200, 'nope').kind === 'retry' && parseStartAnswer(200, null).kind === 'retry')
check('start: bad expiry is retry', parseStartAnswer(200, { ...start, expiresAt: 'soon' }).kind === 'retry')
check('start: never throws', (() => { try { parseStartAnswer(200, { lines: 7 }); parseStartAnswer(409, undefined); return true } catch { return false } })())

// shipping
{
  const totals = { subtotalCents: 100000, shippingCents: 1500, taxCents: 0, totalCents: 101500 }
  const ok = parseShippingAnswer(200, { options: [offer], selectedId: 'shr_1', totals })
  check('shipping 200 one offer', ok.kind === 'offers' && ok.options.length === 1 && ok.selectedId === 'shr_1' && ok.totals.totalCents === 101500)
  const many = parseShippingAnswer(200, {
    options: [
      { id: 'shr_a', kind: 'local_delivery', label: 'Local delivery', amountCents: 0, minDays: 1, maxDays: 2 },
      { id: 'shr_b', kind: 'carrier', label: 'UPS Ground', amountCents: 6200, minDays: 3, maxDays: 5 },
      { id: 'shr_c', kind: 'freight', label: 'Freight', amountCents: 14800 },
    ],
    selectedId: 'shr_a', totals,
  })
  check('shipping 200 several offers keep their order', many.kind === 'offers' && many.options.map((o) => o.id).join() === 'shr_a,shr_b,shr_c')
  check('shipping 200 selectedId null', (() => { const r = parseShippingAnswer(200, { options: [offer], selectedId: null, totals }); return r.kind === 'offers' && r.selectedId === null })())
  check('shipping 200 no_rates without a new secret', same(parseShippingAnswer(200, { options: [], problem: 'no_rates' }), { kind: 'no_rates', clientSecret: null }))
  check('shipping 200 no_rates with a new secret', same(parseShippingAnswer(200, { options: [], problem: 'no_rates', clientSecret: SECRET }), { kind: 'no_rates', clientSecret: SECRET }))
  check('shipping 200 empty options without a problem is retry', parseShippingAnswer(200, { options: [], selectedId: null, totals }).kind === 'retry')
  check('shipping 422 address with fields', same(parseShippingAnswer(422, { problem: 'address', fields: ['state', 'postal_code'] }), { kind: 'address', fields: ['state', 'postal_code'] }))
  check('shipping 422 address, whole block', same(parseShippingAnswer(422, { problem: 'address', fields: ['address'] }), { kind: 'address', fields: ['address'] }))
  check('shipping 422 address with no fields marks the block', same(parseShippingAnswer(422, { problem: 'address' }), { kind: 'address', fields: ['address'] }))
  check('shipping 409 expired', parseShippingAnswer(409, { problem: 'expired' }).kind === 'expired')
  check('shipping 409 closed', parseShippingAnswer(409, { problem: 'closed' }).kind === 'closed')
  check('shipping 409 pickup', parseShippingAnswer(409, { problem: 'pickup' }).kind === 'pickup')
  check('shipping 429 and 503 retry', parseShippingAnswer(429, { problem: 'retry' }).kind === 'retry' && parseShippingAnswer(503, { problem: 'retry' }).kind === 'retry')
  check('shipping 409 of an unknown kind is retry', parseShippingAnswer(409, { problem: 'weird' }).kind === 'retry')
  check('shipping: 200 that does not parse is retry', parseShippingAnswer(200, { options: [{ id: 1 }], totals }).kind === 'retry')
}

// status
{
  const order = {
    state: 'paid', number: 1042, lines: [line], subtotalCents: 100000, discountCents: 0, shippingCents: 1500, taxCents: 0, totalCents: 101500,
    delivery: 'shipping', shipTo: { city: 'Austin', state: 'TX' }, shipments: [], email: 'must-not-travel@example.test',
  }
  check('status open', same(parseStatusAnswer(200, { state: 'open' }), { kind: 'open' }))
  check('status confirming', same(parseStatusAnswer(200, { state: 'confirming' }), { kind: 'confirming' }))
  check('status expired', same(parseStatusAnswer(200, { state: 'expired' }), { kind: 'expired' }))
  check('status 404', same(parseStatusAnswer(404, null), { kind: 'not_found' }))
  const paid = parseStatusAnswer(200, order)
  check('status paid', paid.kind === 'order' && paid.order.number === 1042 && paid.order.shipTo?.city === 'Austin' && paid.order.lines[0].lineCents === 100000)
  check('status paid: no email, name or street travels', paid.kind === 'order' && !('email' in paid.order) && !JSON.stringify(statusWire(paid)).includes('must-not-travel'))
  const shipped = parseStatusAnswer(200, { ...order, state: 'shipped', shipments: [{ carrier: 'UPS', trackingNumber: '1Z999', trackingUrl: 'https://track.example/1Z999', status: 'in_transit' }] })
  check('status shipped with a shipment', shipped.kind === 'order' && shipped.order.shipments[0].carrier === 'UPS' && shipped.order.shipments[0].trackingUrl === 'https://track.example/1Z999')
  for (const state of ['delivered', 'refunded', 'cancelled']) check(`status ${state}`, parseStatusAnswer(200, { ...order, state }).kind === 'order')
  check('status pickup order has no shipTo', (() => { const r = parseStatusAnswer(200, { ...order, delivery: 'pickup', shipTo: null }); return r.kind === 'order' && r.order.shipTo === null })())
  check('status local delivery', parseStatusAnswer(200, { ...order, delivery: 'local_delivery' }).kind === 'order')
  check('status: an unknown state is retry', parseStatusAnswer(200, { ...order, state: 'mystery' }).kind === 'retry')
  check('status 500 and 503 are retry', parseStatusAnswer(500, null).kind === 'retry' && parseStatusAnswer(503, { problem: 'retry' }).kind === 'retry')
}

// what travels on to the browser
{
  const r = parseStartAnswer(200, start)
  check('wire: start 200', startWire(r).status === 200 && (startWire(r).body as { clientSecret?: string }).clientSecret === SECRET)
  check('wire: a failed start is 503 retry and carries nothing', same(startWire({ kind: 'retry' }), { status: 503, body: { problem: 'retry' } }))
  check('wire: closed keeps its token', same(startWire({ kind: 'closed', statusToken: TOKEN }), { status: 409, body: { problem: 'closed', statusToken: TOKEN } }))
  check('wire: the start round trip parses to the same data', same(parseStartAnswer(startWire(r).status, startWire(r).body), r))
  const s = parseShippingAnswer(200, { options: [offer], selectedId: 'shr_1', totals: { subtotalCents: 1, shippingCents: 1, taxCents: 0, totalCents: 2 } })
  check('wire: shipping round trip', same(parseShippingAnswer(shippingWire(s).status, shippingWire(s).body), s))
  const n = { kind: 'no_rates' as const, clientSecret: SECRET }
  check('wire: no_rates round trip keeps the new secret', same(parseShippingAnswer(shippingWire(n).status, shippingWire(n).body), n))
  check('wire: only no_rates and start carry a client secret', !JSON.stringify([shippingWire(s), shippingWire({ kind: 'address', fields: ['state'] }), shippingWire({ kind: 'retry' }), statusWire({ kind: 'confirming' })]).includes(SECRET))
}

// what the browser may send
{
  const ok = startRequestSchema.safeParse({ delivery: 'ship', lines: [{ variantId: 'v1', quantity: 2, unitCents: 50000 }], contact: { email: 'proof@example.test' } })
  check('request: a cart start', ok.success)
  check('request: builds admin\'s source', ok.success && same(adminStartBody(ok.data), { source: { kind: 'cart', lines: [{ variantId: 'v1', quantity: 2, unitCents: 50000 }] }, delivery: 'ship', contact: { email: 'proof@example.test' } }))
  check('request: an existing checkout id travels', (() => { const r = startRequestSchema.parse({ checkoutId: ID, delivery: 'pickup', lines: [] }); return (adminStartBody(r) as { checkoutId?: string }).checkoutId === ID })())
  check('request: no lines and no link is refused (by the schema, so no call)', !startRequestSchema.safeParse({ delivery: 'ship' }).success && !startRequestSchema.safeParse({ delivery: 'ship', contact: {} }).success)
  check('request: an unknown query or key is dropped', (() => { const r = startRequestSchema.safeParse({ delivery: 'ship', lines: [], source: { kind: 'link' }, junk: 1 }); return r.success && !('junk' in r.data) && !('source' in r.data) })())
  check('request: quantity 0, 100 and fractions refused', ![0, 100, 1.5].some((quantity) => startRequestSchema.safeParse({ delivery: 'ship', lines: [{ variantId: 'v', quantity }] }).success))
  check('request: more than 50 lines refused', !startRequestSchema.safeParse({ delivery: 'ship', lines: Array.from({ length: 51 }, (_, i) => ({ variantId: `v${i}`, quantity: 1 })) }).success)
  check('request: a delivery of another kind refused', !startRequestSchema.safeParse({ delivery: 'courier', lines: [] }).success)
  check('shipping request: the Texas test address', shippingRequestSchema.safeParse({ name: 'Stripe proof: Test Customer', address: { line1: '1 Test St', city: 'Austin', state: 'TX', postal_code: '78701', country: 'US' } }).success)
  check('shipping request: a foreign country refused', !shippingRequestSchema.safeParse({ name: 'x', address: { line1: 'a', city: 'b', state: 'TX', postal_code: '78701', country: 'CA' } }).success)
}

// guards
{
  const h = (o: Record<string, string>) => new Headers(o)
  check('origin: same host', isSameOrigin(h({ host: '127.0.0.1:3000', origin: 'http://127.0.0.1:3000' })))
  check('origin: another host refused', !isSameOrigin(h({ host: '127.0.0.1:3000', origin: 'https://evil.example' })))
  check('origin: the apex of another site refused', !isSameOrigin(h({ host: 'www.squarage.com', origin: 'https://squarage.com.evil.example' })))
  check('origin: forwarded host is the host', isSameOrigin(h({ host: 'internal', 'x-forwarded-host': 'www.squarage.com', origin: 'https://www.squarage.com' })))
  check('origin: a garbage origin refused', !isSameOrigin(h({ host: 'a', origin: 'not a url' })))
  check('origin: no origin, same-origin fetch metadata', isSameOrigin(h({ host: 'a', 'sec-fetch-site': 'same-origin' })))
  check('origin: no origin, cross-site fetch metadata refused', !isSameOrigin(h({ host: 'a', 'sec-fetch-site': 'cross-site' })))
  check('origin: neither header (not a browser) passes to the other limits', isSameOrigin(h({ host: 'a' })))
}

async function bodies() {
  const post = (body: string, type = 'application/json') => new Request('http://x.test/', { method: 'POST', headers: { 'content-type': type }, body })
  const good = await readJsonBody(post('{"a":1}'), 100)
  check('body: json read', good.ok && same(good.json, { a: 1 }))
  const big = await readJsonBody(post(JSON.stringify({ a: 'x'.repeat(200) })), 100)
  check('body: over the limit is 413', !big.ok && big.status === 413)
  const text = await readJsonBody(post('{}', 'text/plain'), 100)
  check('body: another content type is 415', !text.ok && text.status === 415)
  const bad = await readJsonBody(post('{nope'), 100)
  check('body: broken json is 400', !bad.ok && bad.status === 400)
}

// admin's own answers (scripts/fixtures/adminAnswers.ts: literals copied from admin's code and tests,
// plus one recorded from the running admin), read by the site's parsers. A key admin never sends that a
// parser requires, or a null it sends that a parser refuses, fails here.
{
  const orders: [string, unknown][] = [
    ['paid', admin.ADMIN_ORDER_PAID], ['shipped', admin.ADMIN_ORDER_SHIPPED], ['pickup', admin.ADMIN_ORDER_PICKUP],
    ['shipment with nulls', admin.ADMIN_ORDER_SHIPMENT_NULLS], ['recorded from the running admin (order #64)', JSON.parse(readFileSync(join(__dirname, 'fixtures/adminOrderRecorded.json'), 'utf8'))],
  ]
  for (const [name, body] of orders) {
    const r = parseStatusAnswer(200, body)
    check(`admin's ${name} order parses`, r.kind === 'order')
    if (r.kind === 'order') {
      const lines = (body as { lines: { title: string; lineCents: number }[] }).lines
      check(`admin's ${name} order: lines, totals and state survive`, r.order.lines.length === lines.length && r.order.lines.every((l, i) => l.title === lines[i].title && l.lineCents === lines[i].lineCents && l.variantId === null) && r.order.totalCents === (body as { totalCents: number }).totalCents && r.order.state === (body as { state: string }).state)
    }
  }
  const rec = JSON.parse(readFileSync(join(__dirname, 'fixtures/adminOrderRecorded.json'), 'utf8'))
  check('the recorded order holds no email, name, street, token or secret', !/@|bearer|cs_|[A-Za-z0-9_-]{32}/i.test(JSON.stringify(rec).replace(/https?:\/\/[^"]*/g, '')) && Object.keys(rec).sort().join() === 'delivery,discountCents,lines,number,shipTo,shipments,shippingCents,state,subtotalCents,taxCents,totalCents')
  const pickup = parseStatusAnswer(200, admin.ADMIN_ORDER_PICKUP)
  check("admin's pickup order has no shipTo", pickup.kind === 'order' && pickup.order.shipTo === null)
  check("admin's shipment with nulls reads as empty words", (() => { const r = parseStatusAnswer(200, admin.ADMIN_ORDER_SHIPMENT_NULLS); return r.kind === 'order' && r.order.shipments[0].carrier === '' && r.order.shipments[0].trackingUrl === null })())
  for (const [name, body, kind] of [['open', admin.ADMIN_STATUS_OPEN, 'open'], ['confirming', admin.ADMIN_STATUS_CONFIRMING, 'confirming'], ['expired', admin.ADMIN_STATUS_EXPIRED, 'expired']] as const) {
    check(`admin's ${name} answer`, parseStatusAnswer(200, body).kind === kind)
  }
  check("admin's JSON not_found is a 404 not_found", parseStatusAnswer(404, admin.ADMIN_NOT_FOUND).kind === 'not_found')

  for (const [name, body] of [['first', admin.ADMIN_START_FIRST], ['pickup', admin.ADMIN_START_PICKUP], ['reload', admin.ADMIN_START_RELOAD]] as const) {
    const r = parseStartAnswer(200, body)
    check(`admin's ${name} start answer parses`, r.kind === 'ok')
    if (r.kind === 'ok') check(`admin's ${name} start: lines keep their variantId and total`, r.data.lines[0].variantId === 'v-walnut' && r.data.lines[0].lineCents === 60_000 && r.data.changes.length === body.changes.length)
  }
  const reload = parseStartAnswer(200, admin.ADMIN_START_RELOAD)
  check("admin's reload start carries the address and the offer", reload.kind === 'ok' && reload.data.shipTo?.address.city === 'Austin' && reload.data.options[0].id === 'shr_1' && reload.data.selectedId === 'shr_1')

  const offers = parseShippingAnswer(200, admin.ADMIN_SHIPPING_OFFERS)
  check("admin's shipping offers parse", offers.kind === 'offers' && offers.options.length === 1 && offers.selectedId === 'shr_1' && offers.totals.totalCents === 61_500)
  const unselected = parseShippingAnswer(200, admin.ADMIN_SHIPPING_UNSELECTED)
  check("admin's unselected shipping offers parse", unselected.kind === 'offers' && unselected.selectedId === null)
  check("admin's no_rates parses", parseShippingAnswer(200, admin.ADMIN_SHIPPING_NO_RATES).kind === 'no_rates')
  const replaced = parseShippingAnswer(200, admin.ADMIN_SHIPPING_NO_RATES_REPLACED)
  check("admin's no_rates with a replaced secret parses", replaced.kind === 'no_rates' && replaced.clientSecret !== null)
}

// Shopify mode (the switch unset): every route answers 404 and every page sends the visitor away
{
  const read = (f: string) => readFileSync(join(__dirname, '..', f), 'utf8')
  const saved = process.env.NEXT_PUBLIC_CATALOG_SOURCE
  delete process.env.NEXT_PUBLIC_CATALOG_SOURCE
  const unset = catalogSource()
  process.env.NEXT_PUBLIC_CATALOG_SOURCE = 'shopify'
  const shopify = catalogSource()
  if (saved === undefined) delete process.env.NEXT_PUBLIC_CATALOG_SOURCE
  else process.env.NEXT_PUBLIC_CATALOG_SOURCE = saved
  check('the switch unset or shopify is shopify', unset === 'shopify' && shopify === 'shopify')
  check('the guard answers 404 unless the switch is admin, before any other work', /catalogSource\(\) !== 'admin'\) return \{ response: notFound\(\) \}/.test(read('lib/checkoutGuard.ts')))
  for (const route of ['app/api/checkout/route.ts', 'app/api/checkout/[id]/shipping/route.ts', 'app/api/checkout/status/[token]/route.ts', 'app/api/checkout/purchase/route.ts']) {
    const src = read(route)
    check(`${route} opens with the guard, before it reads anything`, /openAndLimited/.test(src) && src.indexOf('openAndLimited') < Math.min(...['postedJson', 'params', 'adminStart(', 'adminShipping(', 'adminStatus('].map((w) => (src.indexOf(w, src.indexOf('openAndLimited') + 1) === -1 ? 1e9 : src.indexOf(w, src.indexOf('openAndLimited') + 1)))))
  }
  // A malformed status token is "not found" with no call to admin: on the done page, the order page and the status/purchase routes
  for (const bad of ['..', 't=..', '', 'short', `${'a'.repeat(31)}.`, `${'a'.repeat(33)}`, `${'a'.repeat(31)}/`, `${'a'.repeat(31)}\n`, ` ${'a'.repeat(31)}`]) {
    check(`"${bad}" is not a status token`, !STATUS_TOKEN.test(bad))
  }
  check('adminStatus refuses a malformed token before it calls', /if \(!STATUS_TOKEN\.test\(token\)\) return \{ kind: 'not_found' \}[\s\S]*call\(`\/api\/store\/order/.test(read('lib/checkoutServer.ts')))
  check('the status route tests the token before asking', /STATUS_TOKEN\.test\(token\)\) return notFound\(\)[\s\S]*adminStatus\(/.test(read('app/api/checkout/status/[token]/route.ts')))
  check('the purchase route tests the token before asking', /STATUS_TOKEN\.test\([^)]*\)\) return notFound\(\)[\s\S]*adminStatus\(/.test(read('app/api/checkout/purchase/route.ts')))
  check('the done page reads a token only when it matches, else asks nothing', /t && STATUS_TOKEN\.test\(t\) \? t : null/.test(read('components/checkout/DonePage.tsx')) && /if \(!token\) return/.test(read('components/checkout/DonePage.tsx')))
  check('the order page gets its token checked inside adminStatus (not_found is a 404)', /adminStatus\(token, /.test(read('app/order/[token]/page.tsx')) && /notFound\(\)/.test(read('app/order/[token]/page.tsx')))
  // The visitor's address goes to admin on the status call too (admin limits that route per visitor), by the same trust rule
  check('status: adminStatus takes the visitor address and sends it as the start and shipping calls do', /export async function adminStatus\(token: string, clientIp: string \| null\)/.test(read('lib/checkoutServer.ts')) && /call\(`\/api\/store\/order\/\$\{token\}`, \{ method: 'GET', clientIp \}/.test(read('lib/checkoutServer.ts')) && /\.\.\.\(init\.clientIp \? \{ 'x-store-client-ip': init\.clientIp \} : \{\}\)/.test(read('lib/checkoutServer.ts')))
  check('status: the done page\'s route and the purchase route pass the guard\'s trusted address', /adminStatus\(token, gate\.ip\)/.test(read('app/api/checkout/status/[token]/route.ts')) && /adminStatus\(parsed\.data\.token, gate\.ip\)/.test(read('app/api/checkout/purchase/route.ts')))
  check('status: the order page passes the address by the same rule (the platform header only, nothing a visitor can set)', /adminStatus\(token, trustedClientIp\(await headers\(\)\)\)/.test(read('app/order/[token]/page.tsx')) && /if \(!process\.env\.VERCEL\) return null/.test(read('lib/checkoutGuard.ts')))
  check('status: no caller leaves the address out', [...read('app/order/[token]/page.tsx').matchAll(/adminStatus\(([^)]*)/g), ...read('app/api/checkout/status/[token]/route.ts').matchAll(/adminStatus\(([^)]*)/g), ...read('app/api/checkout/purchase/route.ts').matchAll(/adminStatus\(([^)]*)/g)].every((m) => m[1].includes(',')))
  check('the purchase route checks the origin before the rate limit (sameSiteOnly)', /openAndLimited\(request, 'purchase', \d+, true\)/.test(read('app/api/checkout/purchase/route.ts')))
  for (const page of ['app/checkout/page.tsx', 'app/checkout/done/page.tsx', 'app/order/[token]/page.tsx']) {
    check(`${page} redirects to /products unless admin`, /catalogSource\(\) !== 'admin'\) redirect\('\/products'\)/.test(read(page)))
  }
}


// a custom link's start (the contract for a link: assumptions listed in the B4b report)
{
  const LT = 'AbCdEfGhIjKlMnOpQrStUv' // 22 characters, labs' shape; invented
  const linkReq = { delivery: 'ship', link: { token: LT, option: 2 }, contact: { email: 'proof@example.test' } }
  const ok = startRequestSchema.safeParse(linkReq)
  check('link: a link start parses', ok.success)
  check('link: admin gets source kind link with the token and the option NUMBER, delivery ship, no lines', ok.success && same(adminStartBody(ok.data), { source: { kind: 'link', token: LT, option: 2 }, delivery: 'ship', contact: { email: 'proof@example.test' } }))
  check('link: delivery is ship even when the browser says pickup', (() => { const r = startRequestSchema.parse({ ...linkReq, delivery: 'pickup' }); return (adminStartBody(r) as { delivery: string }).delivery === 'ship' })())
  check('link: an existing checkout id travels', (() => { const r = startRequestSchema.parse({ ...linkReq, checkoutId: ID }); return (adminStartBody(r) as { checkoutId?: string }).checkoutId === ID })())
  check('link: the cart body is unchanged by the link branch', (() => { const r = startRequestSchema.parse({ delivery: 'pickup', lines: [{ variantId: 'v1', quantity: 1 }] }); return same(adminStartBody(r), { source: { kind: 'cart', lines: [{ variantId: 'v1', quantity: 1 }] }, delivery: 'pickup' }) })())
  check('link: both lines and a link are refused', !startRequestSchema.safeParse({ ...linkReq, lines: [{ variantId: 'v1', quantity: 1 }] }).success && !startRequestSchema.safeParse({ ...linkReq, lines: [] }).success)
  check('link: neither is refused', !startRequestSchema.safeParse({ delivery: 'ship' }).success)
  // a malformed token or option never reaches admin: the schema refuses it, and the route calls adminStart only for a parsed body
  const bad = ['', 'short', `${LT}x`, LT.slice(1), `${LT.slice(0, 21)}.`, `${LT.slice(0, 21)} `, `${LT.slice(0, 21)}\n`, '../..' + 'a'.repeat(18), 'é'.repeat(22)]
  for (const token of bad) check(`link: token ${JSON.stringify(token)} is refused with no call`, !startRequestSchema.safeParse({ ...linkReq, link: { token, option: 1 } }).success && !LINK_TOKEN.test(token))
  for (const option of [0, -1, 1.5, 1001, '2', null]) check(`link: option ${JSON.stringify(option)} is refused`, !startRequestSchema.safeParse({ ...linkReq, link: { token: LT, option } }).success)
  check('link: an unknown key inside the link is refused', !startRequestSchema.safeParse({ ...linkReq, link: { token: LT, option: 1, extra: 1 } }).success)
  const route = readFileSync(join(__dirname, '..', 'app/api/checkout/route.ts'), 'utf8')
  check('link: the route calls admin only with a parsed body', /parsed\.success \? adminStartBody\(parsed\.data\) : null[\s\S]*if \(!body\) return answer\(422[\s\S]*adminStart\(body/.test(route))
  check('link: the route never logs the body or the token', !/console\./.test(route))

  // admin's answers for a link: frozen lines with no variant, the four shapes, the refusals
  const linkLine = { variantId: null, productId: null, title: 'Warped Shelf', variantTitle: 'Standard, Walnut', collection: 'warped', quantity: 1, unitCents: 240000, fromStock: false, imageSrc: null }
  const linkStart = { ...start, lines: [linkLine], subtotalCents: 240000, extra: 'dropped' }
  for (const mode of ['calculated', 'fixed', 'free', 'pickup']) {
    const r = parseStartAnswer(200, { ...linkStart, delivery: mode === 'pickup' ? 'pickup' : 'ship', shipping: { mode, ...(mode === 'fixed' ? { amountCents: 9500 } : {}) } })
    check(`link answer: shipping mode ${mode} parses, a line with no variant or product`, r.kind === 'ok' && r.data.shipping.mode === mode && r.data.lines[0].variantId === null && !('productId' in r.data.lines[0]) && r.data.lines[0].lineCents === 240000)
  }
  check('link answer: a price change names the line with no variant', (() => { const r = parseStartAnswer(200, { ...linkStart, changes: [{ variantId: null, reason: 'price' }] }); return r.kind === 'ok' && r.data.changes[0].variantId === null && r.data.changes[0].reason === 'price' })())
  check('link answer: a change with no variantId key is tolerated as null', (() => { const r = parseStartAnswer(200, { ...linkStart, changes: [{ reason: 'price' }] }); return r.kind === 'ok' })())
  check('link answer: 404 not_found is its own answer', same(parseStartAnswer(404, { problem: 'not_found' }), { kind: 'not_found' }))
  check('link answer: a 404 that is not admin\'s JSON (a missing route) is retry', parseStartAnswer(404, null).kind === 'retry' && parseStartAnswer(404, { problem: 'other' }).kind === 'retry')
  check('link answer: 409 closed with and without the token', same(parseStartAnswer(409, { problem: 'closed' }), { kind: 'closed', statusToken: null }) && same(parseStartAnswer(409, { problem: 'closed', statusToken: TOKEN }), { kind: 'closed', statusToken: TOKEN }))
  check('link answer: 422 and 429 and 503 as for a cart', parseStartAnswer(422, { problem: 'invalid' }).kind === 'invalid' && parseStartAnswer(429, { problem: 'retry' }).kind === 'retry' && parseStartAnswer(503, { problem: 'retry' }).kind === 'retry')
  check('link answer: not_found goes to the browser as one 404 body', same(startWire({ kind: 'not_found' }), { status: 404, body: { problem: 'not_found' } }))
  check('link answer: the wire carries no link token', !JSON.stringify([startWire({ kind: 'not_found' }), startWire({ kind: 'closed', statusToken: null })]).includes(LT))
}

// the pure files stay pure
for (const file of ['lib/checkout.ts', 'lib/requestGuards.ts']) {
  const src = readFileSync(join(__dirname, '..', file), 'utf8').replace(/\/\/.*$/gm, '')
  check(`${file} uses no window, localStorage, React or server-only code`, !/\bwindow\b|localStorage|from 'react'|server-only|process\.env/.test(src))
}

bodies().then(() => {
  console.log(failures === 0 ? `OK: ${checks} checks passed` : `${failures} of ${checks} checks failed`)
  process.exit(failures === 0 ? 0 : 1)
})
