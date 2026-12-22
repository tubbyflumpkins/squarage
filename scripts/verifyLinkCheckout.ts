// Checks for a custom link's checkout on /checkout?link=<token>&option=<n>: what the page reads
// from the address, what it stores (never the token), resume and start-anew, what each answer does
// to the page (each shipping mode, the price notice, the refusals), that a link never reads or
// clears the cart, the analytics address of every link page view, and that the switch unset
// changes nothing.
//
// Usage: npx tsx scripts/verifyLinkCheckout.ts
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseStartAnswer, startRequestSchema, type StartResult } from '../lib/checkout'
import {
  LINK_NOT_AVAILABLE,
  syncStep,
  cleanPrefill,
  prefillFromRead,
  PREFILL_TIMEOUT_MS,
  linkContactDefaults,
  linePictureSrc,
  linePicture,
  photoOriginsFrom,
  LINK_PAID,
  LINK_PRICE_NOTICE,
  LINK_CHANGED_NOTICE,
  PICKUP_WORDS,
  rememberCheckoutKind,
  checkoutKindOf,
  forgetCheckoutKind,
  donePlan,
  doneEmptiesNow,
  storageKeysFor,
  startingDelivery,
  deliveryToKeep,
  CHECKOUT_KINDS_KEY,
  INITIATED_KEY,
  DELIVERY_CHOICE_KEY,
  LINK_INITIATED_KEY,
  designHref,
  initialState,
  linkNotices,
  linkStamp,
  pageReducer,
  parseStoredLinkCheckout,
  parseStoredCheckout,
  payGate,
  readLinkParams,
  sameOrder,
  serializeStoredCheckout,
  serializeStoredLinkCheckout,
  shortStamp,
  LINK_STORAGE_KEY,
  CHECKOUT_STORAGE_KEY,
  type PageState,
  discountBoxShown,
  mayChangeCode,
  settleCode,
  reapplyStep,
  sessionMatchesOrder,
  chargeFacts,
  totalRows,
} from '../lib/checkoutPage'
import { addressHoldsToken, gaPageParams, recordingBlocked, safeAnalyticsAddress, safeReferrer, tokenPageReferrer } from '../lib/analyticsAddress'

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
const read = (file: string) => readFileSync(join(__dirname, '..', file), 'utf8')

const LT = 'AbCdEfGhIjKlMnOpQrStUv' // an invented link token of labs' shape (22 characters)
const ST = 'abcdefghijklmnopqrstuvwxyz012345' // an invented status token (32)
const ID = '123e4567-e89b-42d3-a456-426614174000'

const startJson = (extra: Record<string, unknown> = {}) => ({
  checkoutId: ID, statusToken: ST, clientSecret: 'cs_test_FAKE_secret_FAKE', publishableKey: 'pk_test_FAKE',
  expiresAt: '2026-12-16T18:00:00.000Z', delivery: 'ship',
  lines: [{ variantId: null, productId: null, title: 'Warped Shelf', variantTitle: 'Standard, Walnut', collection: 'warped', quantity: 1, unitCents: 240000, fromStock: false, imageSrc: null }],
  subtotalCents: 240000, changes: [], shipping: { mode: 'calculated' }, shipTo: null, options: [], selectedId: null,
  ...extra,
})
const answer = (extra: Record<string, unknown> = {}) => parseStartAnswer(200, startJson(extra))
const ok = (r: StartResult) => { if (r.kind !== 'ok') throw new Error('not ok'); return r }
const run = (state: PageState, result: StartResult, link = true) => pageReducer(state, { type: 'start', result, titleOf: () => null, link })

const startRequestOk = (option: number) => startRequestSchema.safeParse({ delivery: 'ship', link: { token: 'AbCdEfGhIjKlMnOpQrStUv', option } }).success

async function main() {
  // --- the address ---
  check('params: no link is the cart', same(readLinkParams(''), { kind: 'none' }) && same(readLinkParams('?foo=1'), { kind: 'none' }))
  check('params: a link and its option number', same(readLinkParams(`?link=${LT}&option=2`), { kind: 'link', link: { token: LT, option: 2 } }))
  check('params: option numbers up to 1000 are the same as admin\'s cap', same(readLinkParams(`?link=${LT}&option=100`), { kind: 'link', link: { token: LT, option: 100 } }) && same(readLinkParams(`?link=${LT}&option=1000`), { kind: 'link', link: { token: LT, option: 1000 } }) && startRequestOk(1000) && !startRequestOk(1001))
  check('params: the order of the two does not matter, extra keys are ignored', same(readLinkParams(`?option=12&utm=x&link=${LT}`), { kind: 'link', link: { token: LT, option: 12 } }))
  for (const search of [`?link=${LT}`, `?link=${LT}&option=`, `?link=${LT}&option=0`, `?link=${LT}&option=1001`, `?link=${LT}&option=10000`, `?link=${LT}&option=1.5`, `?link=${LT}&option=-1`, `?link=${LT}&option=x`, `?link=${LT}&option=%202`, '?link=&option=1', '?link=short&option=1', `?link=${LT}x&option=1`, `?link=${LT.slice(1)}&option=1`, `?link=${LT.slice(0, 21)}.&option=1`, `?link=${LT.slice(0, 21)}%20&option=1`, '?link&option=1']) {
    check(`params: ${search.replace(LT, '<token>')} is a bad link (no call)`, same(readLinkParams(search), { kind: 'bad' }))
  }
  check('params: "Back to your design" is the link page on the same option', designHref({ token: LT, option: 3 }) === `/custom/${LT}?option=3`)

  // --- what is stored: never the token ---
  const a = await linkStamp({ token: LT, option: 1 })
  const a2 = await linkStamp({ token: LT, option: 1 })
  const b = await linkStamp({ token: LT, option: 2 })
  const c = await linkStamp({ token: LT.replace('A', 'B'), option: 1 })
  check('stamp: 16 hex digits, steady, and not the token', a !== null && /^[0-9a-f]{16}$/.test(a) && a === a2 && !a.includes(LT))
  check('stamp: another option or another link is another stamp', a !== b && a !== c && b !== c)
  const now = 1_800_000_000_000
  const record = { checkoutId: ID, email: 'proof@example.test', expiresAt: now + 60_000 }
  const raw = serializeStoredLinkCheckout(record, a as string)
  check('stored: four keys, and nothing of the token', same(Object.keys(JSON.parse(raw)).sort(), ['checkoutId', 'email', 'expiresAt', 'link']) && !raw.includes(LT) && !raw.includes(LT.toLowerCase()))
  check('stored: the same link and option resumes', same(parseStoredLinkCheckout(raw, now, a as string), record))
  check('stored: another option of the same link starts anew', same(parseStoredLinkCheckout(raw, now, b as string), { checkoutId: null, email: '', expiresAt: null }))
  check('stored: another link starts anew', same(parseStoredLinkCheckout(raw, now, c as string), { checkoutId: null, email: '', expiresAt: null }))
  check('stored: past its expiry is nothing', same(parseStoredLinkCheckout(raw, now + 120_000, a as string), { checkoutId: null, email: '', expiresAt: null }))
  check('stored: a cart\'s record is not a link\'s, and a link\'s record read as a cart\'s keeps no stamp', same(parseStoredLinkCheckout(serializeStoredCheckout(record), now, a as string), { checkoutId: null, email: '', expiresAt: null }) && !('link' in parseStoredCheckout(raw, now)))
  check('stored: unreadable is nothing, never a throw', same(parseStoredLinkCheckout('{nope', now, a as string), { checkoutId: null, email: '', expiresAt: null }) && same(parseStoredLinkCheckout(null, now, a as string), { checkoutId: null, email: '', expiresAt: null }) && same(parseStoredLinkCheckout('null', now, a as string), { checkoutId: null, email: '', expiresAt: null }))
  check('stored: the link has its own key, apart from the cart\'s', (LINK_STORAGE_KEY as string) !== (CHECKOUT_STORAGE_KEY as string))
  // whose checkout a paid order was: the cart is emptied only when the page positively knows it was a cart's
  const marks = (kind: 'cart' | 'link') => rememberCheckoutKind(null, ST, kind)
  check('kind: a mark holds a stamp of the status token, never the token', !marks('link').includes(ST) && !marks('cart').includes(ST))
  check('kind: each mark reads back as its kind, another token reads as nothing', checkoutKindOf(marks('link'), ST) === 'link' && checkoutKindOf(marks('cart'), ST) === 'cart' && checkoutKindOf(marks('cart'), 'b'.repeat(32)) === null && checkoutKindOf(null, ST) === null && checkoutKindOf('{x', ST) === null && checkoutKindOf('[1,2]', ST) === null)
  check('kind: the last 20 marks are kept (eviction is not everyday), the 21st evicts the first', (() => { let m: string | null = null; for (let i = 0; i < 21; i++) m = rememberCheckoutKind(m, String(i % 10).repeat(31) + String.fromCharCode(97 + Math.floor(i / 10)) + String(i), i % 2 ? 'link' : 'cart'); const first = String(0).repeat(31) + 'a0'; return JSON.parse(m as string).length === 20 && checkoutKindOf(m, first) === null })())
  check('kind: marking the same token twice keeps one, the latest', JSON.parse(rememberCheckoutKind(marks('cart'), ST, 'link')).length === 1 && checkoutKindOf(rememberCheckoutKind(marks('cart'), ST, 'link'), ST) === 'link')
  check('kind: a mark is used once (forgotten), others stay', checkoutKindOf(forgetCheckoutKind(marks('link'), ST), ST) === null && checkoutKindOf(forgetCheckoutKind(rememberCheckoutKind(marks('link'), 'c'.repeat(32), 'cart'), ST), 'c'.repeat(32)) === 'cart')
  check('done: the clearing happens as soon as admin says the order exists or the payment is being confirmed, never on a failed or open answer', doneEmptiesNow('order') && doneEmptiesNow('confirming') && ['open', 'expired', 'not_found', 'retry', null, undefined].every((kind) => !doneEmptiesNow(kind)))
  check('done: the page acts on the answer itself (not on its own waiting view), clears once and reports the purchase once', (() => { const doneSrc = readFileSync(join(__dirname, '..', 'components/checkout/DonePage.tsx'), 'utf8'); return /if \(doneEmptiesNow\(answer\.kind\) && !cleared\.current\) \{\s*cleared\.current = true\s*const plan = donePlan\(kind\)/.test(doneSrc) && /if \(!reported\.current && answer\.kind === 'order' && \['paid', 'shipped', 'delivered'\]\.includes\(answer\.order\.state\)\) \{\s*reported\.current = true\s*void reportPurchase\(token, answer\.order, kind\)/.test(doneSrc) && (doneSrc.match(/clearCart\(\)/g) ?? []).length === 1 && (doneSrc.match(/reportPurchase\(/g) ?? []).length === 1 })())
  check('done: a link\'s order with its mark leaves the cart and the cart\'s checkout, clears the link\'s own', (() => { const p = donePlan(checkoutKindOf(marks('link'), ST)); return !p.clearCart && same(p.local, [LINK_STORAGE_KEY]) && same(p.session, [LINK_INITIATED_KEY]) })())
  check('done: a cart\'s order with its mark empties the cart and the cart\'s checkout', (() => { const p = donePlan(checkoutKindOf(marks('cart'), ST)); return p.clearCart && same(p.local, [CHECKOUT_STORAGE_KEY]) && same(p.session, [INITIATED_KEY, DELIVERY_CHOICE_KEY]) })())
  check('done: a link\'s order whose mark is gone (evicted, cleared) leaves the cart: nothing is cleared', (() => { const p = donePlan(checkoutKindOf(null, ST)); return !p.clearCart && p.local.length === 0 && p.session.length === 0 })())
  check('done: a cart\'s order whose mark is gone leaves the cart too (the lesser harm), clearing nothing', (() => { const evicted = marks('cart'); const gone = forgetCheckoutKind(evicted, ST); const p = donePlan(checkoutKindOf(gone, ST)); return !p.clearCart && p.local.length === 0 })())
  check('keys: a link stores under its own keys and a cart under the cart\'s', same(storageKeysFor(true), { record: LINK_STORAGE_KEY, initiated: LINK_INITIATED_KEY, delivery: null }) && same(storageKeysFor(false), { record: CHECKOUT_STORAGE_KEY, initiated: INITIATED_KEY, delivery: DELIVERY_CHOICE_KEY }) && CHECKOUT_KINDS_KEY.length > 0)
  check('delivery choice: a link\'s checkout never reads or writes the tab\'s Deliver / Pick up word, and its paid order leaves a cart\'s word alone', startingDelivery('pickup', true) === 'ship' && deliveryToKeep({ link: true, delivery: 'pickup' }) === null && storageKeysFor(true).delivery === null && !donePlan('link').session.includes(DELIVERY_CHOICE_KEY) && /const first = await buildStart\('ship'\)\s*const result = await postStart\(first\.request\)\s*if \(alive\) applyStart\(result, first\.sent\)\s*return\s*\}/.test(read('components/checkout/CheckoutPage.tsx')))

  // --- the state for each shipping mode ---
  const fresh = initialState('ship', true)
  const calc = run(fresh, answer())
  check('state: calculated, an address step and no pickup', calc.phase === 'ready' && calc.delivery === 'ship' && calc.link)
  const fixed = run(fresh, answer({ shipping: { mode: 'fixed', amountCents: 9500 } }))
  check('state: fixed ships (address, then one offer)', fixed.phase === 'ready' && fixed.delivery === 'ship')
  const free = run(fresh, answer({ shipping: { mode: 'free' } }))
  check('state: free ships (address, then one offer)', free.phase === 'ready' && free.delivery === 'ship')
  const invoice = run(fresh, answer({ delivery: 'ship', shipping: { mode: 'pickup' } }))
  check('state: pickup mode has no address and no offers, whatever delivery says', invoice.phase === 'ready' && invoice.delivery === 'pickup' && invoice.offers.length === 0)
  check('state: pickup delivery with pickup mode', run(fresh, answer({ delivery: 'pickup', shipping: { mode: 'pickup' } })).delivery === 'pickup')
  check('state: a cart in pickup mode still follows its delivery (the cart\'s page is as it was)', pageReducer(initialState('ship'), { type: 'start', result: answer({ delivery: 'ship', shipping: { mode: 'pickup' } }), titleOf: () => null }).delivery === 'ship')
  check('state: the frozen line stays as admin said, no variant', calc.start?.lines[0].variantId === null && calc.start?.lines[0].title === 'Warped Shelf')
  check('state: a reload brings the offers back', run(fresh, answer({ shipTo: { name: 'N', address: { line1: 'a', city: 'b', state: 'TX', postal_code: '78701' } }, options: [{ id: 'r1', kind: 'fixed', label: 'Shipping', amountCents: 9500 }], selectedId: 'r1' })).shipping === 'offers')

  // --- the notice, the refusals ---
  check('notice: the price moved is one calm notice, in the brief\'s words', same(run(fresh, answer({ changes: [{ variantId: null, reason: 'price' }] })).notices, ['The price of this design changed. Please check the total before you pay.']) && LINK_PRICE_NOTICE === 'The price of this design changed. Please check the total before you pay.')
  check('notice: two price changes are still one notice, and no change is none', linkNotices([{ variantId: null, reason: 'price' }, { variantId: null, reason: 'price' }]).length === 1 && linkNotices([]).length === 0)
  check('notice: any other change is the generic one, with no item name', same(linkNotices([{ variantId: null, reason: 'gone' }]), [LINK_CHANGED_NOTICE]))
  check('notice: no change leaves the notice that was shown', run(run(fresh, answer({ changes: [{ variantId: null, reason: 'price' }] })), answer()).notices.length === 1)
  const nf = run(fresh, parseStartAnswer(404, { problem: 'not_found' }))
  check('404: the page is "not available", no Stripe object', nf.phase === 'notfound' && nf.clientSecret === null && nf.start === null)
  check('404 wording: "This link is not available. Contact us." with the contact link in a new tab', LINK_NOT_AVAILABLE === 'This link is not available.' && /\{payToken \? PAY_LINK_NOT_AVAILABLE : LINK_NOT_AVAILABLE\}[\s\S]{0,200}href="\/contact" target="_blank" rel="noopener"[\s\S]{0,120}Contact us/.test(read('components/checkout/CheckoutPage.tsx')))
  check('404: mid-page (revoked while paying) ends the page too', run(calc, parseStartAnswer(404, { problem: 'not_found' })).phase === 'notfound')
  check('404: Pay\'s start answering not_found stops, says so, and applies it', (() => { const g = payGate({ order: { lines: calc.start!.lines, subtotalCents: 240000 }, secret: 'cs_test_FAKE_secret_FAKE', preTaxCents: 1, optionId: null }, { kind: 'not_found' }, { preTaxCents: 1, optionId: null }); return g.do === 'stop' && g.apply && g.message === LINK_NOT_AVAILABLE })())
  const paid = run(fresh, parseStartAnswer(409, { problem: 'closed' }))
  check('409 without a token: "This link has been paid."', paid.phase === 'closed' && paid.closedToken === null && LINK_PAID === 'This link has been paid.' && /ps\.link \? LINK_PAID/.test(read('components/checkout/CheckoutPage.tsx')))
  check('409 with a token goes to the order, as the cart\'s does', run(fresh, parseStartAnswer(409, { problem: 'closed', statusToken: ST })).closedToken === ST && /result\.kind === 'closed' && result\.statusToken\)[\s\S]{0,300}goDone\(result\.statusToken, /.test(read('components/checkout/CheckoutPage.tsx')) && /i\.go\(`\/checkout\/done\?t=\$\{encodeURIComponent\(i\.statusToken\)\}\$\{i\.kind === 'order' \? '&kind=order' : ''\}`\)/.test(read('lib/checkoutPage.ts')))
  check('retry on a first load is unavailable, as a cart\'s', run(fresh, parseStartAnswer(503, { problem: 'retry' })).phase === 'unavailable')
  check('a link with nothing to pay (422 empty) is not available, never "your cart is empty"', run(fresh, parseStartAnswer(422, { problem: 'empty' })).phase === 'notfound')
  check('a cart with nothing is still empty', pageReducer(initialState('ship'), { type: 'start', result: parseStartAnswer(422, { problem: 'empty' }), titleOf: () => null }).phase === 'empty')

  // --- Pay's gate on a link's lines (no variant): the title tells lines apart ---
  const one = { lines: [{ variantId: null, quantity: 1, unitCents: 240000, title: 'Warped Shelf' }], subtotalCents: 240000 }
  check('sameOrder: a link\'s line is the same line, and another title or price is not', sameOrder(one, one) && !sameOrder(one, { ...one, lines: [{ ...one.lines[0], title: 'Warped Console' }] }) && !sameOrder(one, { ...one, lines: [{ ...one.lines[0], unitCents: 250000 }], subtotalCents: 250000 }))

  // --- the cart is never read, shown or cleared by a link ---
  const page = read('components/checkout/CheckoutPage.tsx')
  const firstLoad = page.slice(page.indexOf('// First load'), page.indexOf('// A page restored from the back/forward cache'))
  check('cart: the first load returns from the link branch before it reads the cart', firstLoad.indexOf("params.kind === 'link'") !== -1 && firstLoad.indexOf('storedLines()') > firstLoad.indexOf("params.kind === 'link'") && /return\s*\n\s*\}\s*\n\s*let raw: string \| null = null/.test(firstLoad))
  check('cart: a link\'s start request is built before the cart or the catalog is read', page.indexOf('if (asLink) {', page.indexOf('const buildStart')) < page.indexOf('const stored = storedLines()', page.indexOf('const buildStart')) && /link: \{ token: asLink\.link\.token, option: asLink\.link\.option \}/.test(page) && !/asLink[^}]*catalogApi/.test(page.slice(page.indexOf('const buildStart'), page.indexOf('const titlesBefore'))))
  check('cart: the cart follows admin\'s lines only when this is not a link', /if \(!asLink\) \{\s*const stored = storedLines\(\)\s*const next = cartAfterStart/.test(page))
  check('cart: the sync with the cart does nothing for a link, whatever the cart holds (the decision itself)', ['no', 'no'].every((want, n) => syncStep({ link: true, force: false, ready: true, syncing: false, paying: false, otherUpdateOut: false, mayUpdate: true, stored: n === 0 ? [{ variantId: 'v1', quantity: 3 }] : [], shown: [{ variantId: null, quantity: 1 }], answeredSig: '' }) === want))
  check('cart: on a link\'s page the stored cart is not even read: the sync, the cart look and the press all test the link first', /const stored = asLink \? \[\] : storedLines\(\)/.test(page) && /stored: asLink \? \[\] : storedLines\(\), frozen \}\)/.test(page) && /const noteCart = useCallback\(\(quiet: number = EDIT_QUIET_MS\) => \{\s*if \(linkRef\.current \|\| paidOut\.current\) return/.test(page) && /const freshOrder = \(\): OrderSettled => \{\s*if \(linkRef\.current\) return 'ok'/.test(page))
  check('cart: nothing in the page clears the cart (the done page alone does)', !/clearCart/.test(page))
  const done = read('components/checkout/DonePage.tsx')
  check('cart: a link\'s page (and an office order\'s) offers no Deliver / Pick up choice', /\{!linkView && !payToken \? \(\s*<Step title="Delivery" id="step-delivery">\s*<Segmented/.test(page) && PICKUP_WORDS === 'Pick up in Los Angeles.')
  check('storage: the page never writes the token (or the address with it) anywhere', !/(setItem|localStorage|sessionStorage)[^\n]*(\.token|linkView|designHref)/.test(page) && !/serializeStoredLinkCheckout\([^)]*token/.test(page))
  check('storage: nothing in the link helpers writes the token', !/token/.test(read('lib/checkoutPage.ts').slice(read('lib/checkoutPage.ts').indexOf('export function serializeStoredLinkCheckout'), read('lib/checkoutPage.ts').indexOf('export type CheckoutKind'))))
  check('tracking: a link\'s InitiateCheckout carries no product ids and has its own once-mark', /\.\.\.\(asLink \? \{\} : \{\s*content_ids/.test(page) && /const markKey = storageKeysFor\(asLink\)\.initiated/.test(page))
  check('no console output anywhere in the link\'s paths adds a token', !/console\.(log|error|warn)\([^)]*(token|link)/i.test(page.replace(/'\[checkout\][^']*'/g, '')))

  // --- the analytics address of every link page view ---
  const views = [`/checkout?link=${LT}&option=1`, `/checkout?link=${LT}&option=12`, `/checkout?option=2&link=${LT}`, `/checkout?link=${LT}`, `/checkout/?link=${LT}&option=2`, `/checkout?link=${LT}&option=2&utm_source=x&fbclid=y`, `/checkout?link=${LT}&option=2#top`, `http://127.0.0.1:3000/checkout?link=${LT}&option=2`, `https://www.squarage.com/checkout?link=${LT}&option=2`]
  for (const v of views) {
    const safe = safeAnalyticsAddress(v, true)
    check(`address: ${v.replace(LT, '<token>')} loses its token`, !safe.includes(LT) && addressHoldsToken(v, true) && recordingBlocked(v, true))
    check(`address: ${v.replace(LT, '<token>')} as a referrer and as GA's page_location`, !safeReferrer(v, true).includes(LT) && !JSON.stringify(gaPageParams(v, v, true)).includes(LT))
  }
  check('address: the scrubbed forms are the placeholders', safeAnalyticsAddress(`/checkout?link=${LT}&option=2`, true) === '/checkout?link=[link]&option=2' && safeAnalyticsAddress(`/checkout?link=${LT}`, true) === '/checkout?link=[link]')
  check('address: the page after a link checkout (done) and the link\'s own page lose theirs', safeAnalyticsAddress(`/checkout/done?t=${ST}`, true) === '/checkout/done' && safeAnalyticsAddress(`/custom/${LT}?option=2`, true) === '/custom/[link]')
  check('address: referrer policy is origin on the checkout in admin mode, nothing otherwise', tokenPageReferrer(true) === 'origin' && tokenPageReferrer(false) === undefined)
  check('meta: the browser pixel is off and the relay scrubbed on a token page (the code that decides is still there)', /if \(recordingBlocked\(window\.location\.href\)\) return false/.test(read('lib/metaPixel.ts')) && /eventSourceUrl: safeAnalyticsAddress\(window\.location\.href\)/.test(read('lib/metaPixel.ts')) && /event_source_url: safeAnalyticsAddress\(eventSourceUrl\)/.test(read('lib/metaCapi.ts')))
  check('clarity and exits: blocked pages get no recording and every exit is a full load', /recordingBlocked\(window\.location\.href\)/.test(read('components/ConsentAwareAnalytics.tsx')) && /window\.location\.assign\(href\)/.test(read('components/FullLoadExits.tsx')))
  check('"Back to your design" is a plain link (a full load), not the router\'s', /<a href=\{designHref\(linkView\)\}/.test(page) && /Back to your design/.test(page))

  // --- the switch unset changes nothing ---
  for (const v of views) check(`switch unset: ${v.replace(LT, '<token>')} is untouched, nothing blocked`, safeAnalyticsAddress(v, false) === v && !addressHoldsToken(v, false) && !recordingBlocked(v, false) && same(gaPageParams(v, v, false), {}))
  check('switch unset: /checkout still redirects to /products and the three routes still 404', /catalogSource\(\) !== 'admin'\) redirect\('\/products'\)/.test(read('app/checkout/page.tsx')) && /catalogSource\(\) !== 'admin'\) return \{ response: notFound\(\) \}/.test(read('lib/checkoutGuard.ts')) && /openAndLimited\(request, 'start'/.test(read('app/api/checkout/route.ts')))
  check('switch unset: the link page\'s buttons still go to Shopify (payAction)', (() => { const src = read('lib/sharedDesign.ts'); return /if \(link\.checkout === 'site'\)[\s\S]{0,300}return option\.checkoutUrl \? \{ kind: 'url', href: option\.checkoutUrl \} : \{ kind: 'none' \}/.test(src) })())
  check('switch unset: a link that says checkout: site has no checkout (both link pages hand payAction the site\'s own mode; nothing fires on "none")', /const target = payAction\(share, option, catalogSource\(\) === 'admin'\)/.test(read('components/shelf/SharedDesignView.tsx')) && /const target = payAction\(share, option, catalogSource\(\) === 'admin'\)/.test(read('components/shelf/SharedInvoiceView.tsx')) && /if \(target\.kind === 'none' \|\| leaving\) return\s*setLeaving\(true\)\s*trackMetaEvent\('InitiateCheckout'/.test(read('components/shelf/sharedViewParts.tsx')))
  check('switch unset: the link page listens for no pageshow (as at ee08c5a: the button stays "Opening checkout..." after Back); admin mode resets it', /useEffect\(\(\) => \{\s*if \(!scrubbingEnabled\(\)\) return\s*const onShow = \(event: PageTransitionEvent\) => \{ if \(event\.persisted\) setLeaving\(false\) \}\s*window\.addEventListener\('pageshow', onShow\)/.test(read('components/shelf/sharedViewParts.tsx')) && (read('components/shelf/sharedViewParts.tsx').match(/addEventListener\(/g) ?? []).length === 1)

  // --- a line with no picture draws no box; the contact fields start from the link's customer ---
  check('picture: a link line with no picture draws none', linePictureSrc({ variantId: null, imageSrc: null }) === null && linePictureSrc({ variantId: null, imageSrc: '' }) === null)
  check('picture: a cart line with one is unchanged, with none draws none', linePictureSrc({ variantId: 'v1', imageSrc: 'https://cdn.shopify.com/a.jpg' }) === 'https://cdn.shopify.com/a.jpg' && linePictureSrc({ variantId: 'v1', imageSrc: null }) === null)
  check('picture: a variantless line draws only https or a site path', linePictureSrc({ variantId: null, imageSrc: 'https://x.test/a.jpg' }) !== null && linePictureSrc({ variantId: null, imageSrc: '/images/a.jpg' }) !== null && linePictureSrc({ variantId: null, imageSrc: 'http://x.test/a.jpg' }) === null && linePictureSrc({ variantId: null, imageSrc: '//x.test/a.jpg' }) === null && linePictureSrc({ variantId: null, imageSrc: 'javascript:1' }) === null)
  const partsSrc = read('components/checkout/parts.tsx')
  check('picture: one component draws the lines in the three places, and the box only when there is a picture (source)', /\{picture && \(\s*<div className="relative h-16/.test(partsSrc) && /const picture = linePicture\(line, photoOrigins\)/.test(partsSrc) && /<OrderLines lines=\{lines\}/.test(partsSrc) && /<OrderLines lines=\{order\.lines\} photoOrigins=\{photoOrigins\}/.test(read('components/checkout/OrderView.tsx')) && !/<li /.test(read('components/checkout/OrderView.tsx').replace(/\nfunction Shipments[\s\S]*?\n}\n/, '\n').replace(/\nfunction Tracker[\s\S]*?\n}\n/, '\n')) && (read('components/checkout/OrderView.tsx').match(/<li /g) ?? []).length === 2)
  // an order's line carries no variant id: its product photo is known by where it is served from
  const origins = photoOriginsFrom(['http://127.0.0.1:3100', 'https://photos.example.test/', undefined, '', 'not an address', 'ftp://x.test'])
  check('photo origins: the two server values as origins, nothing else', same(origins, ['http://127.0.0.1:3100', 'https://photos.example.test']) && same(photoOriginsFrom([undefined, null, '']), []) && same(photoOriginsFrom(['https://a.test/x', 'https://a.test']), ['https://a.test']))
  check('picture: an order line on a product photo origin is a product photo, also over http (the local admin)', same(linePicture({ variantId: null, imageSrc: 'http://127.0.0.1:3100/api/store/photo/abc' }, origins), { src: 'http://127.0.0.1:3100/api/store/photo/abc', how: 'product' }) && linePicture({ variantId: null, imageSrc: 'https://photos.example.test/a.jpg' }, origins)?.how === 'product')
  check('picture: off those origins a variantless line is plain, and only https or a site path', linePicture({ variantId: null, imageSrc: 'https://x.test/a.jpg' }, origins)?.how === 'plain' && linePicture({ variantId: null, imageSrc: '/images/a.jpg' }, origins)?.how === 'plain' && linePicture({ variantId: null, imageSrc: 'http://x.test/a.jpg' }, origins) === null && linePicture({ variantId: null, imageSrc: 'http://127.0.0.1:3100.evil.test/a.jpg' }, origins) === null && linePicture({ variantId: null, imageSrc: 'javascript:1' }, origins) === null && linePicture({ variantId: null, imageSrc: 'http://127.0.0.1:3100/a.jpg' }) === null)
  check('picture: a catalog line is a product photo whatever its origin; no picture is no box', linePicture({ variantId: 'v1', imageSrc: 'https://cdn.shopify.com/a.jpg' })?.how === 'product' && linePicture({ variantId: 'v1', imageSrc: null }, origins) === null && linePicture({ variantId: null, imageSrc: null }, origins) === null)
  check('picture: the done page and the order page hand the server\'s photo origins to the order view (source)', /<DonePage photoOrigins=\{photoOrigins\(\)\} \/>/.test(read('app/checkout/done/page.tsx')) && /photoOrigins=\{photoOrigins\(\)\}/.test(read('app/order/[token]/page.tsx')) && /photoOriginsFrom\(\[process\.env\.ADMIN_STORE_URL, process\.env\.ADMIN_PHOTO_ORIGIN\]\)/.test(read('lib/checkoutServer.ts')))
  const pre = cleanPrefill({ name: '  Ada   Invented ', email: ' ada@example.test ' })
  check('prefill: name and email, tidied', same(pre, { name: 'Ada Invented', email: 'ada@example.test' }))
  check('prefill: nothing, a bad email, a name with control characters are empty', same(cleanPrefill(null), { name: '', email: '' }) && cleanPrefill({ name: 'x', email: 'nope' }).email === '' && cleanPrefill({ name: 'a\u0007b', email: null }).name === '' && cleanPrefill({ name: 'x'.repeat(500) }).name.length === 200)
  check('prefill: it carries only name and email (no phone key)', same(Object.keys(cleanPrefill({ name: 'a', email: 'a@b.co', phone: '555' } as never)).sort(), ['email', 'name']))
  check('contact: the link\'s customer fills both when nothing is stored', same(linkContactDefaults('', pre), pre))
  check('contact: a stored email for the same link wins over the pre-fill', linkContactDefaults('mine@example.test', pre).email === 'mine@example.test' && linkContactDefaults('mine@example.test', pre).name === 'Ada Invented')
  check('contact: an unreadable link pre-fills nothing', same(linkContactDefaults('', cleanPrefill(null)), { name: '', email: '' }))
  const pagePre = read('app/checkout/page.tsx')
  check('contact: the server page reads the link only when the address has one, passes name and email only, and never logs', /link\.kind === 'link'/.test(pagePre) && /prefillFromRead\(await fetchSharedDesign/.test(pagePre) && !/console\./.test(pagePre))
  check('contact: typed values win (the pre-fill is set once, in the first load only)', (page.match(/linkContactDefaults\(/g) ?? []).length === 1)

  const share = { customerName: 'Ada Invented', customerEmail: 'ada@example.test' }
  check('prefill read: a good read in time gives the name and email', same(prefillFromRead({ status: 'ok', share }), { name: 'Ada Invented', email: 'ada@example.test' }))
  check('prefill read: a late or failed read (unavailable), a missing link and nothing at all give none', prefillFromRead({ status: 'unavailable' }) === null && prefillFromRead({ status: 'not_found' }) === null && prefillFromRead(null) === null && prefillFromRead(undefined) === null && prefillFromRead({ status: 'ok' }) === null)
  const labsSrc = read('lib/sharedDesignServer.ts')
  check('prefill read: the checkout page asks with a short limit, the link page keeps its long one', PREFILL_TIMEOUT_MS <= 2500 && /fetchSharedDesign\(link\.link\.token, PREFILL_TIMEOUT_MS\)/.test(read('app/checkout/page.tsx')) && /timeoutMs: number = TIMEOUT_MS/.test(labsSrc) && /AbortSignal\.timeout\(timeoutMs\)/.test(labsSrc) && /const TIMEOUT_MS = 8000/.test(labsSrc) && /fetchSharedDesign\(token\)/.test(read('app/custom/[token]/page.tsx')))
  check('logs: a failed read of a link or a checkout call logs a class name or a status, never the error, message or address', !/console\.error\([^)]*,\s*error\)/.test(labsSrc) && /threw \(\$\{error instanceof Error \? error\.name/.test(labsSrc) && !/console\.error\([^)]*,\s*error\)/.test(read('lib/checkoutServer.ts')) && !/error\.message/.test(read('lib/checkoutServer.ts')))
  // The start script's pins are decided in scripts/devStorefrontEnv.mjs from the shell as it was before .env.local was loaded (behaviour: scripts/verifyDevStorefront.ts)
  const dev = read('scripts/devStorefront.mjs')
  const devEnv = read('scripts/devStorefrontEnv.mjs')
  check('dev script: LABS_API_URL defaults to the local labs, read before .env.local is loaded, and is passed on', /export const LOCAL_LABS = 'http:\/\/127\.0\.0\.1:3200'/.test(devEnv) && /LABS_API_URL: shell\.LABS_API_URL \|\| LOCAL_LABS/.test(devEnv) && dev.indexOf('const shell = { ...process.env }') !== -1 && dev.indexOf('const shell = { ...process.env }') < dev.indexOf('loadEnvConfig(process.cwd()') && /env = devServerEnv\(shell, process\.env\)/.test(dev) && /custom links are read from/.test(devEnv))

  // --- no discount code on a link's checkout: no box, no call, and a discount on its session is never payable ---
  {
    const parts = read('components/checkout/parts.tsx')
    check('discount: the box is not drawn for a link (the decision, and the page asks it for both of its link marks)', !discountBoxShown({ link: true }) && discountBoxShown({ link: false }) && /const codeBox = discountBoxShown\(\{ link: linkView !== null \|\| ps\.link \}\) \? \(/.test(page) && (page.match(/<DiscountBox /g) ?? []).length === 1 && /<DiscountBox [^\n]*\/>\s*<\/div>\s*\) : null/.test(page))
    check('discount: the box is the only thing that draws the field, Apply and Remove', (parts.match(/DISCOUNT_LABEL\}<\/label>/g) ?? []).length === 1 && !/DISCOUNT_(LABEL|APPLY|REMOVE)/.test(page) && !/Discount code/.test(page.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')))
    check('discount: on a link the handler makes no call to Stripe.js: its first line asks the one rule, which refuses a link whatever else holds, and the calls exist nowhere in the page', (() => {
      const from = page.indexOf('const changeCode = async')
      const body = page.slice(from, page.indexOf('const applyCode ='))
      const guard = body.indexOf('if (!mayChangeCode({ link: !!linkRef.current, paying: payingRef.current, codeBusy: codeBusy.current, hasActions: actionsRef.current !== null, out: sessionOut.current > 0, code })) return')
      return from !== -1 && guard !== -1 && guard < body.indexOf('runCodeCall(') && guard < body.indexOf('setCodeWorking(') && !/applyPromotionCode|removePromotionCode/.test(page) && (page.match(/runCodeCall\(/g) ?? []).length === 1
        && ['A1', null].every((code) => [true, false].every((paying) => [true, false].every((codeBusy) => [true, false].every((hasActions) => !mayChangeCode({ link: true, paying, codeBusy, hasActions, out: false, code })))))
    })())
    check('discount: a link\'s first load fills no field: the prefill is in the cart\'s branch, after the link\'s has returned', firstLoad.indexOf('setCodeInput(startingCode(') > firstLoad.indexOf('let raw: string | null = null') && firstLoad.indexOf('let raw: string | null = null') > firstLoad.indexOf("params.kind === 'link'") && (page.match(/setCodeInput\(startingCode\(/g) ?? []).length === 1)
    check('discount: a link\'s start request carries no code, and no request of the page does (the schema refuses an unknown key on a link, and the page builds none)', (() => { const build = page.slice(page.indexOf('const buildStart'), page.indexOf('const titlesBefore')); return build.length > 500 && !/code|discount|promo/i.test(build.replace(/postal_code/g, '')) && !startRequestSchema.safeParse({ delivery: 'ship', link: { token: 'a'.repeat(22), option: 1, discount: 'X' } }).success && startRequestSchema.safeParse({ delivery: 'ship', link: { token: 'a'.repeat(22), option: 1 } }).success })())
    check('discount: a remembered code is never applied again or handed back on a link, whatever else holds', [true, false].every((newSession) => [true, false].every((applied) => [true, false].every((ready) => same(reapplyStep({ newSession, link: true, remembered: 'WELCOME10-ABC123', applied, ready, idle: true }), { do: 'nothing', owed: false })))) && [true, false].every((ready) => [true, false].every((applied) => { const now = settleCode({ code: 'WELCOME10-ABC123', secret: 's1' }, { link: true, ready, discount: { applied, cents: applied ? 100 : 0, amount: null, code: null }, secret: 's2', idle: true, codeBusy: false }); return now.do === 'nothing' && !now.owed })))
    // Stripe would refuse the call on a link's session (it is made without allow_promotion_codes); should one hold a discount all the same, Pay is refused
    const linkSession = { total: { total: { minorUnitsAmount: 90000 + 9500 }, taxExclusive: { minorUnitsAmount: 0 }, discount: { minorUnitsAmount: 10000 }, subtotal: { minorUnitsAmount: 100000 } }, shipping: { shippingOption: { id: 'f' } } }
    const facts = chargeFacts(linkSession)
    const asked = { unread: false, delivery: 'ship' as const, preTaxCents: facts.preTaxCents, discountCents: facts.discountCents, sessionSubtotalCents: facts.sessionSubtotalCents, subtotalCents: 100000, sessionOptionId: 'f', offers: [{ id: 'f', amountCents: 9500 }] }
    check('discount: a link\'s session that holds a discount is never payable, though the same figures on a cart\'s would be', sessionMatchesOrder({ ...asked, link: false }) && !sessionMatchesOrder({ ...asked, link: true }) && !sessionMatchesOrder({ ...asked, link: true, delivery: 'pickup', sessionOptionId: null, offers: [], preTaxCents: 90000 }) && sessionMatchesOrder({ ...asked, link: true, discountCents: 0, preTaxCents: 109500 }))
    check('discount: the page tells the rule it is a link from both of its marks (the view) and from the link itself (a press)', /link: linkView !== null \|\| ps\.link, subtotalCents:/.test(page) && /link: linkRef\.current !== null, subtotalCents:/.test(page))
    check('discount: a link\'s totals are the four rows of before', same(totalRows({ total: { subtotal: { amount: '$1,000.00', minorUnitsAmount: 100000 }, shippingRate: { amount: '$95.00', minorUnitsAmount: 9500 }, taxExclusive: { amount: '$0.00', minorUnitsAmount: 0 }, total: { amount: '$1,095.00', minorUnitsAmount: 109500 } }, tax: { status: 'ready' } }, 'ship', true).map((r) => r.label), ['Subtotal', 'Shipping', 'Tax', 'Total']))
  }

  // --- copy: no em dashes ---
  for (const file of ['lib/checkoutPage.ts', 'lib/discountArrival.ts', 'components/checkout/CheckoutPage.tsx', 'components/checkout/parts.tsx', 'components/checkout/DonePage.tsx']) check(`copy: no em dash in ${file}`, !read(file).includes('—'))

  console.log(failures === 0 ? `OK: ${checks} checks passed` : `${failures} of ${checks} checks failed`)
  process.exit(failures === 0 ? 0 : 1)
}
void main()
