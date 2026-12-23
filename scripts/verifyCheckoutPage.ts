// Checks for the checkout page's own logic (lib/checkoutPage.ts): address rules, stored record,
// what answers do to the page, when Pay is enabled and why not, the totals' words, the done
// page's asking. Includes a recorded answer with several delivery offers.
//
// Usage: npx tsx scripts/verifyCheckoutPage.ts
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseStartAnswer, parseShippingAnswer, type StartData } from '../lib/checkout'
import * as checkoutClient from '../lib/checkoutClient'
import * as pagePure from '../lib/checkoutPage'
import { send, START_SEND_LIMIT_MS, SEND_LIMIT_MS } from '../lib/checkoutClient'
import {
  POLL_GIVE_UP_MS,
  confirmErrorNote, CONFIRM_FALLBACK, nextPollDelayMs, SLOW_POLL_EVERY_MS, POLL_STOP_MS, STILL_WORKING_MS, STILL_WORKING, TOTAL_CHANGED, DELIVERY_CHANGED, drawnOptionId, pressGate, afterLoadPost, UPDATING_TOTAL, ADDRESS_CHANGED, priceHints, shownPrices, settledState, autoPickId, ORDER_CHANGED, CHECKOUT_UPDATED, canPostAddress, cardPressMessage, CARD_PRESS_MESSAGE,
  chargeFacts, shortStamp, PRESS_WINDOW_MS, swallowedPressNotice, cartDiffers, offersStale, payGate, sameOrder, addressComplete, addressKey, addressProblems, afterShipping, cartAfterStart, changeNotices, doneView,
  emptyAddress, fieldsFromAdmin, formFromShipTo, initialState, offerDays, offerPrice, orderStateWords, pageReducer,
  parseStoredCheckout, payView, pollDelayMs, secretChanged, serializeStoredCheckout, shippingBody, totalRows, emailValid,
  mayUpdateOrder, repriceAfterEdit, sessionMatchesOrder, rereadAfterUpdate, rereadSession, sessionUpdate, createTurns, confirmOrAsk, confirmErrorAsks, choiceNoticeAfterPick, cartAfterPaid, paidHereNote, readPaidHere, leaveForDone, PAID_HERE_KEY, sessionComparable, fieldToFix, pressMessageStands, sessionEmailIs, emailStep, pickMoved, EMAIL_UPDATING, EMAIL_NOT_SAVED, EMAIL_RESEND_LIMIT, DELIVERY_CHECK, TURN_LIMIT_MS, type ServerUpdate, healStep, failureOver, retryOnReturn, syncStep, syncOutcome, SDK_UPDATE_LIMIT_MS, HEAL_WAIT_MS, HEAL_SLOW_MS, HEAL_SLOW_TRIES, chargeFacts as factsOf, orderSettled, cartSignature, steppedQuantity, summaryLines, rowsWhileOrderUpdates, afterSyncFailure, cartPutBack, choiceAfterEdit, DELIVERY_KEPT, cardLineAfterEdit, editMayLoseRates, afterConfirmThrew, CONFIRM_THREW, CARD_AGAIN, NO_RATES_FOR_QUANTITY, EDIT_QUIET_MS, EDIT_RETRY_MS, ORDER_UPDATING, ORDER_UPDATE_FAILED, DELIVERY_REPRICED, MAX_LINE_QUANTITY,
  type ShippingStatus, type AddressForm, type PayInput, type PageState, type ChargeFacts,
  DISCOUNT_LABEL, DISCOUNT_APPLY, DISCOUNT_REMOVE, DISCOUNT_APPLIED, DISCOUNT_REFUSED, DISCOUNT_NOT_CHECKED, DISCOUNT_NOT_REMOVED, DISCOUNT_ROW, MAX_CODE_LENGTH, POPUP_CODE_KEY, CODE_LOST_AT_PAY, codeLostAtConfirm, pressHadDiscount,
  discountBoxShown, thrownDiscountAnswer, typedCode, prefillCode, PROMOTION_CODES_PARAM, mayChangeCode, afterCodeCall, runCodeCall, learnCode, settleCode, codeLostStep, type CodeStep, type CodeMemory, type CodeActions, type SessionDiscount, startingCode, sessionDiscount, discountAmountText, afterDiscountCall, discountLine, reapplyStep,
} from '../lib/checkoutPage'
import { ARRIVED_CODE_KEY } from '../lib/discountArrival'
import { ADDRESS_PAUSE_MS, addressWait, askAfterAnswer, createAddressAsks, noRatesFace } from '../lib/checkoutPage'
import type { ShippingResult } from '../lib/checkout'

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

const TOKEN = 'abcdefghijklmnopqrstuvwxyz012345'
const texas: AddressForm = { name: 'Stripe proof: Test Customer', phone: '', line1: '1 Test St', line2: '', city: 'Austin', state: 'TX', postal_code: '78701' }

// address
check('the Texas test address is complete', addressComplete(texas))
check('empty form: name, line1, city, state, zip are missing', same(addressProblems(emptyAddress()), ['name', 'line1', 'city', 'state', 'postal_code']))
check('state: a territory is refused', addressProblems({ ...texas, state: 'PR' }).includes('state'))
check('state: a military code is refused', addressProblems({ ...texas, state: 'AE' }).includes('state'))
check('state: DC is allowed', addressComplete({ ...texas, state: 'DC' }))
check('state: lower case is fine', addressComplete({ ...texas, state: 'tx' }))
for (const zip of ['7870', '787011', 'abcde', '78701-12']) check(`zip ${zip} refused`, addressProblems({ ...texas, postal_code: zip }).includes('postal_code'))
for (const zip of ['78701', '78701-1234', '787011234']) check(`zip ${zip} accepted`, !addressProblems({ ...texas, postal_code: zip }).includes('postal_code'))
check('phone: optional', addressComplete({ ...texas, phone: '' }))
check('phone: 7+ digits with marks', addressComplete({ ...texas, phone: '(512) 555-0100' }))
check('phone: too short refused', addressProblems({ ...texas, phone: '555' }).includes('phone'))
check('line2 may be empty', addressComplete({ ...texas, line2: '' }))
check('control characters refused', addressProblems({ ...texas, line1: 'a\u0007b' }).includes('line1') && addressProblems({ ...texas, city: 'Au​stin' }).includes('city'))
check('spaces only is empty', addressProblems({ ...texas, city: '   ' }).includes('city'))
check('body: tidy, upper-case state, country US', same(shippingBody({ ...texas, name: '  Stripe   proof ', state: 'tx' }), { name: 'Stripe proof', address: { line1: '1 Test St', city: 'Austin', state: 'TX', postal_code: '78701', country: 'US' } }))
check('body: optional parts appear when typed', (() => { const b = shippingBody({ ...texas, phone: '5125550100', line2: 'Apt 2' }); return b.phone === '5125550100' && b.address.line2 === 'Apt 2' })())
check('key: the same address with other spacing is the same', addressKey(texas) === addressKey({ ...texas, city: ' Austin ', line1: '1  Test St', postal_code: '78701' }))
check('key: another ZIP is another address', addressKey(texas) !== addressKey({ ...texas, postal_code: '78702' }))
check('email: valid and not', emailValid('proof@example.test') && !emailValid('proof@') && !emailValid('') && !emailValid('a b@c.de'))
check('form from a stored shipTo', same(formFromShipTo({ name: 'N', phone: undefined, address: { line1: 'L', line2: undefined, city: 'C', state: 'ca', postal_code: '90012' } }), { ...emptyAddress(), name: 'N', line1: 'L', city: 'C', state: 'CA', postal_code: '90012' }))
check('admin field names map to the page', same(fieldsFromAdmin(['state', 'postal_code', 'line1']), ['state', 'postal_code', 'line1']) && same(fieldsFromAdmin(['address']), ['address']) && same(fieldsFromAdmin(['weird']), ['address']))

// stored record
{
  const now = 1_800_000_000_000
  const raw = serializeStoredCheckout({ checkoutId: 'abc', email: 'proof@example.test', expiresAt: now + 1000 })
  check('stored: only three keys are written', same(Object.keys(JSON.parse(raw)).sort(), ['checkoutId', 'email', 'expiresAt']))
  check('stored: round trip', same(parseStoredCheckout(raw, now), { checkoutId: 'abc', email: 'proof@example.test', expiresAt: now + 1000 }))
  check('stored: past its expiry is nothing', same(parseStoredCheckout(raw, now + 2000), { checkoutId: null, email: '', expiresAt: null }))
  for (const bad of [null, undefined, '', '{', '[]', 'null', '7', '{"checkoutId":5,"email":9}']) check(`stored: ${JSON.stringify(bad)} gives an empty record`, (() => { const r = parseStoredCheckout(bad as string, now); return r.checkoutId === null && r.email === '' })())
  check('stored: stray keys are not kept', !('clientSecret' in (parseStoredCheckout(JSON.stringify({ checkoutId: 'a', email: '', expiresAt: now + 5, clientSecret: 'x' }), now) as object)))
}

// answers to page state
const startJson = (extra: Record<string, unknown> = {}) => ({
  checkoutId: '123e4567-e89b-42d3-a456-426614174000', statusToken: TOKEN, clientSecret: 'cs_test_A_secret_A', publishableKey: 'pk_test_x',
  expiresAt: '2026-12-16T18:00:00Z', delivery: 'ship', subtotalCents: 100000, changes: [], shipping: { mode: 'calculated' }, shipTo: null, options: [], selectedId: null,
  lines: [{ variantId: 'v1', title: 'The Harper', variantTitle: 'Blue', quantity: 2, unitCents: 50000, lineCents: 100000, imageSrc: null }],
  ...extra,
})
const titleOf = (id: string | null) => ({ v9: 'The Holly', v1: 'The Harper' } as Record<string, string>)[id ?? ''] ?? null
const started = (extra?: Record<string, unknown>): PageState => pageReducer(initialState(), { type: 'start', result: parseStartAnswer(200, startJson(extra)), titleOf })
{
  const s = started()
  check('start ok: ready, lines frozen, secret held', s.phase === 'ready' && s.start?.lines.length === 1 && s.clientSecret === 'cs_test_A_secret_A' && s.shipping === 'idle')
  const gone = started({ changes: [{ variantId: 'v9', reason: 'gone' }, { variantId: 'v1', reason: 'price' }] })
  check('notices: gone and price', same(gone.notices, ['The Holly is no longer available. We removed it.', 'The price of The Harper changed.']))
  check('notices: quantity', same(changeNotices([{ variantId: 'v1', reason: 'quantity' }], titleOf), ['We changed the quantity of The Harper.']))
  check('notices: an unknown item is named plainly', changeNotices([{ variantId: 'zz', reason: 'gone' }], titleOf)[0] === 'An item is no longer available. We removed it.')
  check('start with no lines left is empty', started({ lines: [], subtotalCents: 0 }).phase === 'empty')
  check('start 422 empty: the cart is empty', pageReducer(initialState(), { type: 'start', result: parseStartAnswer(422, { problem: 'empty' }), titleOf }).phase === 'empty')
  const closed = pageReducer(initialState(), { type: 'start', result: parseStartAnswer(409, { problem: 'closed', statusToken: TOKEN }), titleOf })
  check('start closed: the order is shown by its token', closed.phase === 'closed' && closed.closedToken === TOKEN)
  check('start retry: unavailable', pageReducer(initialState(), { type: 'start', result: parseStartAnswer(503, {}), titleOf }).phase === 'unavailable')
  const reload = started({ shipTo: { name: 'N', address: { line1: 'a', city: 'b', state: 'TX', postal_code: '78701' } }, options: [{ id: 'shr_1', kind: 'carrier', label: 'Standard shipping (test)', amountCents: 1500 }], selectedId: 'shr_1' })
  check('reload: offers and the chosen one come back', reload.shipping === 'offers' && reload.offers.length === 1 && reload.selectedId === 'shr_1')
  const shipTo = (reload.start as StartData).shipTo
  check('reload: the form is filled from shipTo', shipTo !== null && addressComplete({ ...formFromShipTo(shipTo), name: 'N' }))
  const pickup = started({ delivery: 'pickup', shipping: { mode: 'pickup' } })
  check('pickup start sets the delivery', pickup.delivery === 'pickup')

  // --- the Deliver / Pick up choice is kept for the tab, so a reload of a Pick up checkout keeps its session (site:I1) ---
  // The page used to start every load with 'ship'. Admin compares the request with the row: another delivery is another
  // order, so it replaced the session, and a new session holds no discount. The choice is kept in sessionStorage (the word
  // only), the page starts with it, and admin then sees the same request and keeps the session. Never for a link.
  {
    type Pure = {
      DELIVERY_CHOICE_KEY?: string
      startingDelivery?: (stored: string | null | undefined, link: boolean) => 'ship' | 'pickup'
      deliveryToKeep?: (i: { link: boolean; delivery: 'ship' | 'pickup' }) => string | null
    }
    const pure = pagePure as unknown as Pure
    const KEY = pure.DELIVERY_CHOICE_KEY ?? ''
    const startWith = pure.startingDelivery ?? (() => 'ship' as const)
    const keep = pure.deliveryToKeep ?? (() => null)
    check('delivery kept: the steps exist, under one sessionStorage key', typeof pure.startingDelivery === 'function' && typeof pure.deliveryToKeep === 'function' && KEY === 'squarage_checkout_delivery')
    check('delivery kept: a cart\'s page starts with the kept word; nothing kept, or anything that is not the word, is Deliver', startWith('pickup', false) === 'pickup' && startWith('ship', false) === 'ship' && startWith(null, false) === 'ship' && startWith(undefined, false) === 'ship' && ['', 'PICKUP', ' pickup', '"pickup"', 'true', '{"delivery":"pickup"}'].every((raw) => startWith(raw, false) === 'ship'))
    check('delivery kept: what is kept is the word and nothing else, the one admin answered with', keep({ link: false, delivery: 'pickup' }) === 'pickup' && keep({ link: false, delivery: 'ship' }) === 'ship')
    check('delivery kept: never read and never written for a link', startWith('pickup', true) === 'ship' && keep({ link: true, delivery: 'pickup' }) === null && keep({ link: true, delivery: 'ship' }) === null)

    // Admin, as far as this matters: one row per checkout id; the same lines and delivery keep the session, anything else replaces it.
    // A code lives on the session it was applied on, so a replaced session has none.
    const admin = (() => {
      let row: { id: string; print: string; session: number; code: string | null } | null = null
      let made = 0
      const start = (request: { checkoutId: string | null; delivery: 'ship' | 'pickup'; lines: unknown }) => {
        const print = JSON.stringify([request.delivery, request.lines])
        if (!row || row.id !== request.checkoutId) row = { id: `ck_${made + 1}`, print, session: ++made, code: null }
        else if (row.print !== print) row = { ...row, print, session: ++made, code: null }
        return { checkoutId: row.id, delivery: request.delivery, clientSecret: `cs_${row.session}`, code: row.code }
      }
      const applyCode = (code: string) => { if (row) row.code = code }
      return { start, applyCode, sessions: () => made }
    })()
    // One tab: its sessionStorage (lives through a reload) and the stored checkout id (localStorage, lives through it too)
    const tab = new Map<string, string>()
    let storedId: string | null = null
    const lines = [{ variantId: 'v1', quantity: 2 }]
    /** One page load of a cart's checkout: what it starts with, the state before any answer, the first call, what it keeps. */
    const load = (startingAs?: 'ship') => {
      const first = startingAs ?? startWith(tab.get(KEY) ?? null, false)
      const before = pageReducer(initialState(), { type: 'kept', delivery: first } as never)
      const answer = admin.start({ checkoutId: storedId, delivery: first, lines })
      storedId = answer.checkoutId
      const kept = keep({ link: false, delivery: answer.delivery })
      if (kept !== null) tab.set(KEY, kept)
      return { first, before, answer }
    }
    const choose = (delivery: 'ship' | 'pickup') => {
      const answer = admin.start({ checkoutId: storedId, delivery, lines })
      const kept = keep({ link: false, delivery: answer.delivery })
      if (kept !== null) tab.set(KEY, kept)
      return answer
    }
    const one = load()
    const picked = choose('pickup')
    admin.applyCode('WELCOME10-ABC123')
    check('delivery kept: a first load starts with Deliver; choosing Pick up is a new session, and the tab now keeps the word "pickup" and nothing else', one.first === 'ship' && one.answer.clientSecret === 'cs_1' && picked.clientSecret === 'cs_2' && same([...tab.entries()], [[KEY, 'pickup']]))
    const again = load()
    check('delivery kept: a RELOAD of that Pick up checkout asks with the same checkout id and delivery "pickup"', again.first === 'pickup' && again.answer.checkoutId === one.answer.checkoutId && again.answer.delivery === 'pickup')
    check('delivery kept: so admin keeps the session, and the discount on it is still there', again.answer.clientSecret === picked.clientSecret && again.answer.code === 'WELCOME10-ABC123' && admin.sessions() === 2)
    check('delivery kept: the page holds "pickup" before the first answer too (a failed first start, tried again, asks the same way)', again.before.delivery === 'pickup' && again.before.phase === 'loading' && pageReducer(again.before, { type: 'start', result: parseStartAnswer(503, {}), titleOf }).delivery === 'pickup')
    const old = load('ship')
    check('delivery kept: the same reload the old way (always "ship") is what lost them: a third session with no code', old.answer.clientSecret === 'cs_3' && old.answer.code === null && admin.sessions() === 3)
    check('delivery kept: a reload of a Deliver checkout is as before (the same session)', (() => { tab.clear(); storedId = null; const a = load(); const b = load(); return a.first === 'ship' && b.first === 'ship' && a.answer.clientSecret === b.answer.clientSecret && tab.get(KEY) === 'ship' })())
    check('delivery kept: the kept word only moves the page before its first answer; after one, and on a link, the event does nothing', pageReducer(started(), { type: 'kept', delivery: 'pickup' } as never).delivery === 'ship' && pageReducer(initialState('ship', true), { type: 'kept', delivery: 'pickup' } as never).delivery === 'ship')

    // site:M1: a Deliver / Pick up switch that failed (the shop not reached) leaves the page on the delivery it had, with
    // its offers. What the offers were priced for is forgotten only when the switch was applied: forgetting it anyway left
    // "Finding delivery options." with nothing in flight.
    {
      const whole = readFileSync(join(__dirname, '..', 'components/checkout/CheckoutPage.tsx'), 'utf8')
      const switched = whole.slice(whole.indexOf('const changeDelivery = async'), whole.indexOf('// --- the delivery choice ---'))
      check('switch (M1): the priced address is forgotten only when the start answer was applied', /const applied = applyStart\(done\.value, built\.sent\)\s*if \(!applied && done\.value\.kind === 'retry'\) setPayError\(SHOP_UNREACHABLE\)\s*(?:\/\/[^\n]*\s*)*if \(applied\) \{\s*postedKeyRef\.current = null\s*setPostedKey\(null\)\s*\}/.test(switched) && (switched.match(/postedKeyRef\.current = null/g) ?? []).length === 1)
      // The state it left: offers showing for the address typed, and a failed start changes none of it
      const priced = pageReducer(started({ shipTo: { name: 'N', address: { line1: 'a', city: 'b', state: 'TX', postal_code: '78701' } }, options: [{ id: 'shr_1', kind: 'carrier', label: 'Standard shipping (test)', amountCents: 1500 }], selectedId: 'shr_1' }), { type: 'start', result: parseStartAnswer(503, {}), titleOf })
      check('switch (M1): a failed start keeps the page, its delivery and its offers (so the kept priced address still describes them)', priced.phase === 'ready' && priced.delivery === 'ship' && priced.shipping === 'offers' && priced.offers.length === 1 && priced.selectedId === 'shr_1')
    }

    // site:M6: admin answers "closed" with the order's token whenever the caller named the checkout. Should one ever come
    // without it, the page says "already paid" and must not keep the stored record: every reload would repeat the
    // dead end and no new order could be started in that browser.
    {
      const forgets = (pagePure as unknown as { startForgets?: (r: { kind: string; statusToken?: string | null }) => boolean }).startForgets
      check('closed (M6): a start answer forgets the stored checkout when it is empty, not found, or closed WITHOUT a token', typeof forgets === 'function' && forgets({ kind: 'empty' }) && forgets({ kind: 'not_found' }) && forgets({ kind: 'closed', statusToken: null }) && forgets({ kind: 'closed' }) && forgets({ kind: 'closed', statusToken: '' }))
      check('closed (M6): closed WITH a token is not forgotten here (the page leaves for the done page, which clears by its mark); ok, retry and invalid keep the record', typeof forgets === 'function' && !forgets({ kind: 'closed', statusToken: TOKEN }) && !forgets({ kind: 'ok' }) && !forgets({ kind: 'retry' }) && !forgets({ kind: 'invalid' }))
      check('closed (M6): admin\'s own answers read that way', typeof forgets === 'function' && forgets(parseStartAnswer(409, { problem: 'closed' })) && !forgets(parseStartAnswer(409, { problem: 'closed', statusToken: TOKEN })) && forgets(parseStartAnswer(422, { problem: 'empty' })) && !forgets(parseStartAnswer(503, {})))
      const whole = readFileSync(join(__dirname, '..', 'components/checkout/CheckoutPage.tsx'), 'utf8')
      check('closed (M6): the page asks that one rule when a start answer is applied', /if \(startForgets\(result\)\) forgetCheckout\(\)/.test(whole) && !/if \(result\.kind === 'empty' \|\| result\.kind === 'not_found'\) forgetCheckout\(\)/.test(whole))
    }

    // cleared when the order is paid and when the checkout is forgotten; a link's checkout has no such key
    const keys = (link: boolean) => pagePure.storageKeysFor(link) as unknown as { delivery?: string | null }
    const donePlan = pagePure.donePlan
    check('delivery kept: a cart\'s keys name it and a link\'s do not; the done page clears it for a cart\'s paid order only', keys(false).delivery === KEY && keys(true).delivery === null && donePlan('cart').session.includes(KEY) && !donePlan('link').session.includes(KEY) && !donePlan(null).session.includes(KEY))
    const page = readFileSync(join(__dirname, '..', 'components/checkout/CheckoutPage.tsx'), 'utf8')
    check('delivery kept (page): the first start of a cart\'s checkout reads it, tells the page, and asks with it; a link\'s and an office order\'s still ask to ship', /const choice = keptChoice\(\{ stored: keptDelivery, checkoutId: stored\.checkoutId \}\)\s*if \(choice\.forget\) dropKeptWord\(\)\s*const startWith = choice\.delivery\s*dispatch\(\{ type: 'kept', delivery: startWith \}\)/.test(page) && /const first = await buildStart\(startWith\)/.test(page) && (page.match(/await buildStart\('ship'\)/g) ?? []).length === 2 && page.lastIndexOf("await buildStart('ship')") < page.indexOf('const first = await buildStart(startWith)'))
    check('delivery kept (page): every ok answer of a cart\'s start writes the word admin answered with; forgetting the checkout removes it (and so does a card payment, which forgets it)', /const keep = deliveryToKeep\(\{ link: asLink, delivery: d\.delivery \}\)\s*if \(keep !== null\) try \{ window\.sessionStorage\.setItem\(DELIVERY_CHOICE_KEY, keep\) \}/.test(page) && /if \(keys\.delivery\) window\.sessionStorage\.removeItem\(keys\.delivery\)/.test(page) && /void replaceLines\(cartAfterPaid\(storedLines\(\), paid\)\)\s*forgetCheckout\(\)/.test(page) && (page.match(/DELIVERY_CHOICE_KEY/g) ?? []).length === 4)
  }

  // shipping answers, with several offers
  const many = parseShippingAnswer(200, {
    options: [
      { id: 'shr_a', kind: 'local_delivery', label: 'Local delivery', amountCents: 0, minDays: 1, maxDays: 2 },
      { id: 'shr_b', kind: 'carrier', label: 'UPS Ground', amountCents: 6200, minDays: 3, maxDays: 5 },
      { id: 'shr_c', kind: 'freight', label: 'Freight', amountCents: 14800 },
    ],
    selectedId: 'shr_a', totals: { subtotalCents: 100000, shippingCents: 0, taxCents: 0, totalCents: 100000 },
  })
  const withOffers = pageReducer(pageReducer(s, { type: 'working' }), { type: 'shipping', result: many })
  check('several offers: all shown, the first selected', withOffers.shipping === 'offers' && withOffers.offers.length === 3 && withOffers.selectedId === 'shr_a')
  check('picking an offer changes the selection only', pageReducer(withOffers, { type: 'picked', id: 'shr_b' }).selectedId === 'shr_b' && pageReducer(withOffers, { type: 'picked', id: 'shr_b' }).offers.length === 3)
  check('an address edit keeps the offers and the choice (staleness is derived, so an undone edit brings them back)', (() => { const r = pageReducer(pageReducer(withOffers, { type: 'picked', id: 'shr_b' }), { type: 'addressEdited' }); return r.shipping === 'offers' && r.offers.length === 3 && r.selectedId === 'shr_b' })())
  check('a shipping retry is a failure the page shows, not silence', pageReducer(withOffers, { type: 'shipping', result: { kind: 'retry' } }).shipping === 'failed')
  check('a new answer re-selects the first', pageReducer(pageReducer(withOffers, { type: 'picked', id: 'shr_c' }), { type: 'shipping', result: many }).selectedId === 'shr_a')
  check('offer labels: free and priced', offerPrice(0) === 'Free' && offerPrice(1500) === '$15.00' && offerPrice(14800) === '$148.00')
  check('offer days: range, one day, none, upper only', offerDays({ minDays: 3, maxDays: 5 }) === '3 to 5 business days' && offerDays({ minDays: 1, maxDays: 1 }) === '1 business day' && offerDays({}) === null && offerDays({ maxDays: 4 }) === '4 business days')

  const noRates = pageReducer(s, { type: 'shipping', result: parseShippingAnswer(200, { options: [], problem: 'no_rates' }) })
  check('no_rates: no offers, the secret is kept', noRates.shipping === 'no_rates' && noRates.clientSecret === 'cs_test_A_secret_A')
  const newSecret = pageReducer(s, { type: 'shipping', result: parseShippingAnswer(200, { options: [], problem: 'no_rates', clientSecret: 'cs_test_B_secret_B' }) })
  check('no_rates with a new secret: held, and the page sees it changed', newSecret.clientSecret === 'cs_test_B_secret_B' && secretChanged(s.clientSecret, newSecret.clientSecret) && !secretChanged(s.clientSecret, s.clientSecret) && !secretChanged('a', null))
  const refused = pageReducer(s, { type: 'shipping', result: parseShippingAnswer(422, { problem: 'address', fields: ['state'] }) })
  check('address 422 marks the fields', refused.shipping === 'refused' && same(refused.refused, ['state']))
  const block = pageReducer(s, { type: 'shipping', result: parseShippingAnswer(422, { problem: 'address', fields: ['address'] }) })
  check('address 422 on the whole block', same(block.refused, ['address']))
  check('after a refusal, the next pricing clears the marks', pageReducer(block, { type: 'working' }).refused.length === 0)
  check('afterShipping: each answer', afterShipping(many).do === 'show' && afterShipping({ kind: 'expired' }).do === 'restart' && afterShipping({ kind: 'closed' }).do === 'closed' && afterShipping({ kind: 'pickup' }).do === 'startAgain' && afterShipping({ kind: 'retry' }).do === 'retry' && afterShipping({ kind: 'no_rates', clientSecret: null }).do === 'show' && afterShipping({ kind: 'address', fields: [] }).do === 'show')
  check('expired shipping leaves the state for the page to restart', pageReducer(withOffers, { type: 'shipping', result: { kind: 'expired' } }).shipping === 'idle')
  const noticeFirst = started({ changes: [{ variantId: 'v9', reason: 'gone' }] })
  check('notices are kept by a later answer with no changes, and replaced by one with changes', pageReducer(noticeFirst, { type: 'start', result: parseStartAnswer(200, startJson()), titleOf }).notices.length === 1 && pageReducer(noticeFirst, { type: 'start', result: parseStartAnswer(200, startJson({ changes: [{ variantId: 'v1', reason: 'price' }] })), titleOf }).notices[0] === 'The price of The Harper changed.')

  // the browser cart after admin froze the lines
  const data = (started({ changes: [{ variantId: 'v9', reason: 'gone' }, { variantId: 'v1', reason: 'quantity' }], lines: [{ variantId: 'v1', title: 't', variantTitle: '', quantity: 99, unitCents: 1, lineCents: 99, imageSrc: null }] }).start) as StartData
  check('cart: gone removed, a clamped quantity follows', same(cartAfterStart([{ variantId: 'v9', quantity: 1 }, { variantId: 'v1', quantity: 150 }], data), [{ variantId: 'v1', quantity: 99 }]))
  const noChange = (started().start) as StartData
  check('cart: unchanged lines stay', same(cartAfterStart([{ variantId: 'v1', quantity: 2 }], noChange), [{ variantId: 'v1', quantity: 2 }]))
  // a press made while the call was out is not undone by that call's answer (the answer is about what was sent)
  const answered5 = (started({ lines: [{ variantId: 'v1', title: 't', variantTitle: '', quantity: 5, unitCents: 1, lineCents: 5, imageSrc: null }] }).start) as StartData
  check('cart: a count pressed again while the call was out stays (sent 5, now 6, answered 5)', same(cartAfterStart([{ variantId: 'v1', quantity: 6 }], answered5, [{ variantId: 'v1', quantity: 5 }]), [{ variantId: 'v1', quantity: 6 }]))
  check('cart: without what was sent the old rule holds (the answer wins), and with it an untouched line still follows', same(cartAfterStart([{ variantId: 'v1', quantity: 6 }], answered5), [{ variantId: 'v1', quantity: 5 }]) && same(cartAfterStart([{ variantId: 'v1', quantity: 150 }], data, [{ variantId: 'v9', quantity: 1 }, { variantId: 'v1', quantity: 150 }]), [{ variantId: 'v1', quantity: 99 }]))
  check('cart: a line added while the call was out stays, also when the answer names a change; a gone variant goes whatever was pressed', same(cartAfterStart([{ variantId: 'v1', quantity: 150 }, { variantId: 'v7', quantity: 1 }, { variantId: 'v9', quantity: 3 }], data, [{ variantId: 'v9', quantity: 1 }, { variantId: 'v1', quantity: 150 }]), [{ variantId: 'v1', quantity: 99 }, { variantId: 'v7', quantity: 1 }]))
  check('cart: a clamped line the customer changed meanwhile keeps the newer count (it is sent, and clamped, next)', same(cartAfterStart([{ variantId: 'v1', quantity: 3 }], data, [{ variantId: 'v1', quantity: 150 }]), [{ variantId: 'v1', quantity: 3 }]))
  // two start calls queued (the review's A4): each answer is judged with the lines of its OWN request
  check('cart: two calls out (5, then 6): the first answer with its own request keeps the 6; with the second request\'s lines it would put 5 back', same(cartAfterStart([{ variantId: 'v1', quantity: 6 }], answered5, [{ variantId: 'v1', quantity: 5 }]), [{ variantId: 'v1', quantity: 6 }]) && same(cartAfterStart([{ variantId: 'v1', quantity: 6 }], answered5, [{ variantId: 'v1', quantity: 6 }]), [{ variantId: 'v1', quantity: 5 }]))
  check('cart: what a request carried travels with it as an argument, no shared ref (source)', (() => { const page = readFileSync(join(__dirname, '../components/checkout/CheckoutPage.tsx'), 'utf8'); return !/sentLines/.test(page) && /const applyStart = useCallback\(\(result: StartResult, sent: CartRef\[\] \| null\): boolean/.test(page) && /cartAfterStart\(stored, d, sent \?\? undefined\)/.test(page) })())
}

// busy is a count: the first update to finish does not turn Pay back on while another runs
{
  let b = initialState()
  b = pageReducer(b, { type: 'busy', on: true }); b = pageReducer(b, { type: 'busy', on: true })
  check('busy: two updates in flight', b.busy === 2)
  b = pageReducer(b, { type: 'busy', on: false })
  check('busy: one finished, one still running: still busy', b.busy === 1)
  b = pageReducer(b, { type: 'busy', on: false })
  check('busy: all finished', b.busy === 0)
  check('busy: a stray finish never goes below zero', pageReducer(b, { type: 'busy', on: false }).busy === 0)
}

// The InitiateCheckout mark is per checkout
{
  const a = shortStamp('123e4567-e89b-42d3-a456-426614174000'), b = shortStamp('123e4567-e89b-42d3-a456-426614174001')
  check('mark: stable for one checkout, different for another, and never the id itself', a === shortStamp('123e4567-e89b-42d3-a456-426614174000') && a !== b && !a.includes('123e4567') && a.length <= 8)
}

// Pay
{
  const base: PayInput = { delivery: 'ship', ready: true, canConfirm: true, shippingChosen: true, contactOk: true, addressOk: true, shipping: 'offers', offersStale: false, busy: false, total: '$1,015.00' }
  const v = (o: Partial<PayInput>) => payView({ ...base, ...o })
  check('pay: everything ready is enabled with the total', v({}).enabled && v({}).label === 'Pay $1,015.00' && v({}).reason === null)
  check('pay: no total yet says only Pay', v({ total: null }).label === 'Pay')
  check('pay: not loaded', !v({ ready: false }).enabled)
  check('pay: no contact', !v({ contactOk: false }).enabled && /name and email/.test(v({ contactOk: false }).reason ?? ''))
  check('pay: no address says why, in the brief\'s words', !v({ addressOk: false }).enabled && v({ addressOk: false }).reason === 'Enter your address to see delivery options.')
  check('pay: pricing in flight', !v({ shipping: 'working' }).enabled)
  check('pay: offers stale', !v({ offersStale: true }).enabled)
  check('pay: no option chosen (session.shipping null)', !v({ shippingChosen: false }).enabled)
  check('pay: canConfirm false', !v({ canConfirm: false }).enabled)
  check('pay: after a decline the reason says to change the card', v({ canConfirm: false, declined: true }).reason === 'Change your card details to try again.')
  check('pay: a delivery needs offers shown (not idle or failed)', !v({ shipping: 'idle' }).enabled && v({ shipping: 'idle' }).reason === 'Choose a delivery option.' && !v({ shipping: 'failed' }).enabled && v({ shipping: 'failed' }).reason === 'We could not get delivery options. Try again.')
  check('pay: busy', !v({ busy: true }).enabled)
  check('pay: no_rates hides the button', !v({ shipping: 'no_rates' }).show)
  check('pay: a refused address gives the reason', !v({ shipping: 'refused' }).enabled && /verify this address/.test(v({ shipping: 'refused' }).reason ?? ''))
  check('pay: pickup needs no address or option', v({ delivery: 'pickup', addressOk: false, shippingChosen: false, shipping: 'idle' }).enabled)
  check('pay: pickup still needs contact and canConfirm', !v({ delivery: 'pickup', contactOk: false }).enabled && !v({ delivery: 'pickup', canConfirm: false }).enabled)
  check('pay: every disabled state has a reason', ([{ ready: false }, { contactOk: false }, { addressOk: false }, { shipping: 'working' }, { offersStale: true }, { shippingChosen: false }, { canConfirm: false }, { busy: true }] as Partial<PayInput>[]).every((o) => v(o).reason))
}

// totals
{
  const m = (amount: string, minor: number) => ({ amount, minorUnitsAmount: minor })
  const session = (shipMinor: number, taxStatus = 'ready') => ({ total: { subtotal: m('$1,000.00', 100000), shippingRate: m(`$${(shipMinor / 100).toFixed(2)}`, shipMinor), taxExclusive: m('$0.00', 0), total: m('$1,015.00', 101500) }, tax: { status: taxStatus } })
  check('totals: before an address', same(totalRows(session(0, 'requires_shipping_address'), 'ship', false).map((r) => r.value), ['$1,000.00', 'Enter your address', 'Calculated at the next step', '$1,015.00']))
  check('totals: with a chosen offer, Stripe\'s own strings', same(totalRows(session(1500), 'ship', true).map((r) => r.value), ['$1,000.00', '$15.00', '$0.00', '$1,015.00']))
  check('totals: a free offer says Free', totalRows(session(0), 'ship', true)[1].value === 'Free')
  check('totals: pickup', totalRows(session(0), 'pickup', false)[1].value === 'Free pickup')
  check('totals: pickup tax waits for the card ZIP', totalRows(session(0, 'requires_billing_address'), 'pickup', false)[2].value === 'Calculated at the next step' && totalRows(session(0, 'ready'), 'pickup', false)[2].value === '$0.00')
  check('totals: the last row is strong', totalRows(session(0), 'pickup', false)[3].strong === true)
  check('totals: no session, no rows', totalRows(null, 'ship', false).length === 0)
}

// done page
{
  check('poll: 1 s first, growing, capped at 5 s', pollDelayMs(0) === 1000 && pollDelayMs(1) > 1000 && pollDelayMs(100) === 5000 && [...Array(30).keys()].every((n) => pollDelayMs(n) >= pollDelayMs(n - 1 < 0 ? 0 : n - 1) && pollDelayMs(n) <= 5000))
  check('done: no answer yet is confirming', doneView(null, 0).kind === 'confirming')
  check('done: confirming stays confirming for two minutes', doneView({ kind: 'confirming' }, POLL_GIVE_UP_MS - 1).kind === 'confirming')
  check('done: then the "taking longer" line', doneView({ kind: 'confirming' }, POLL_GIVE_UP_MS).kind === 'slow')
  check('done: a failed ask (retry) does not end the loop', doneView({ kind: 'retry' }, 5000).kind === 'confirming' && doneView(null, 5000).kind === 'confirming')
  check('done: paid, open, expired, missing', doneView({ kind: 'order' }, 0).kind === 'paid' && doneView({ kind: 'open' }, 0).kind === 'open' && doneView({ kind: 'expired' }, 0).kind === 'expired' && doneView({ kind: 'not_found' }, 0).kind === 'missing')
  // This tab saw the payment made: admin's "open" can only be an answer kept from a moment before (it keeps Stripe's word about five seconds)
  check('done: after a payment this tab saw made, "open" is not believed: the page keeps asking, then says it is taking longer', doneView({ kind: 'open' }, 0, true).kind === 'confirming' && doneView({ kind: 'open' }, POLL_GIVE_UP_MS, true).kind === 'slow' && doneView({ kind: 'open' }, 0, false).kind === 'open' && doneView({ kind: 'open' }, 0).kind === 'open')
  check('done: every other answer is as before with that note (the order, expired, missing, confirming)', doneView({ kind: 'order' }, 0, true).kind === 'paid' && doneView({ kind: 'expired' }, 0, true).kind === 'expired' && doneView({ kind: 'not_found' }, 0, true).kind === 'missing' && doneView({ kind: 'confirming' }, 0, true).kind === 'confirming')
  check('done: the note is for one status token, holds a stamp and a number of lines (never the token), and anything else reads as no note', (() => { const T = 'st_' + 'a'.repeat(40); const note = paidHereNote(T, 2); return same(readPaidHere(note, T), { lines: 2, kind: null, bank: false }) && same(readPaidHere(paidHereNote(T, 2, 'cart'), T), { lines: 2, kind: 'cart', bank: false }) && same(readPaidHere(paidHereNote(T, 2, 'link'), T), { lines: 2, kind: 'link', bank: false }) && !paidHereNote(T, 2, 'cart').includes(T) && readPaidHere(note, 'st_' + 'b'.repeat(40)) === null && !note.includes(T) && note.length < 40 && readPaidHere(null, T) === null && readPaidHere('', T) === null && readPaidHere('{', T) === null && readPaidHere('[1,2]', T) === null && same(readPaidHere(paidHereNote(T, 0), T), { lines: 0, kind: null, bank: false }) && same(readPaidHere(JSON.stringify([JSON.parse(note)[0], 9999]), T), { lines: 0, kind: null, bank: false }) })())
  // N14: one exit for every way to the done page after a payment, and it writes the note before it goes
  check('done: the exit writes the note for its token, then goes to the done page; the done page then reads "open" as not yet', (() => { const T = 'st_' + 'c'.repeat(40); const did: string[] = []; const kept = new Map<string, string>(); leaveForDone({ statusToken: T, lines: 3, kind: 'cart', store: (k, v) => { did.push('store'); kept.set(k, v) }, go: (a) => { did.push(a) } }); const note = readPaidHere(kept.get(PAID_HERE_KEY), T); return same(did, ['store', `/checkout/done?t=${T}`]) && same(note, { lines: 3, kind: 'cart', bank: false }) && !kept.get(PAID_HERE_KEY)!.includes(T) && doneView({ kind: 'open' }, 0, note !== null).kind === 'confirming' })())
  check('done: with storage blocked the exit still goes (the done page then asks as it did before the note)', (() => { const went: string[] = []; leaveForDone({ statusToken: 'st_x', lines: 1, store: () => { throw new Error('blocked') }, go: (a) => { went.push(a) } }); return same(went, ['/checkout/done?t=st_x']) })())
  check('done: an order beats a long wait', doneView({ kind: 'order' }, POLL_GIVE_UP_MS * 2).kind === 'paid')
  check('order words', orderStateWords('paid') === 'Paid. We are building it.' && orderStateWords('shipped') === 'Shipped' && orderStateWords('delivered') === 'Delivered' && orderStateWords('refunded') === 'Refunded' && orderStateWords('cancelled') === 'Cancelled')
}

// Pay never confirms an order the customer has not seen
{
  const line = (variantId: string, quantity: number, unitCents: number) => ({ variantId, title: 't', variantTitle: '', quantity, unitCents, lineCents: quantity * unitCents, imageSrc: null })
  const shown = { lines: [line('v1', 2, 50000), line('v2', 1, 10000)], subtotalCents: 110000 }
  const answer = (extra: Record<string, unknown> = {}) => parseStartAnswer(200, startJson({ lines: [line('v1', 2, 50000), line('v2', 1, 10000)], subtotalCents: 110000, ...extra }))
  const secret = 'cs_test_A_secret_A'
  // The captured facts at the press: the order, the secret, the session's total and the chosen option; `after` is the session read once the start call has gone through it
  const gate = (order: typeof shown | null, result: ReturnType<typeof parseStartAnswer>, secretNow: string | null, charge: ChargeFacts = { preTaxCents: 111500, optionId: 'shr_1' }, after: ChargeFacts = charge) => payGate({ order, secret: secretNow, ...charge }, result, after)
  check('gate: unchanged order confirms', same(gate(shown, answer(), secret), { do: 'confirm' }))
  check('gate: the same lines in another order confirm', gate(shown, answer({ lines: [line('v2', 1, 10000), line('v1', 2, 50000)] }), secret).do === 'confirm')
  check('gate: a price change stops (named in changes)', (() => { const g = gate(shown, answer({ changes: [{ variantId: 'v1', reason: 'price' }] }), secret); return g.do === 'stop' && g.apply && g.message === ORDER_CHANGED })())
  check('gate: a changed unit price with no change named still stops', gate(shown, answer({ lines: [line('v1', 2, 51000), line('v2', 1, 10000)], subtotalCents: 112000 }), secret).do === 'stop')
  check('gate: an item gone stops', gate(shown, answer({ lines: [line('v1', 2, 50000)], subtotalCents: 100000, changes: [{ variantId: 'v2', reason: 'gone' }] }), secret).do === 'stop')
  check('gate: lines that differ stop', gate(shown, answer({ lines: [line('v1', 3, 50000), line('v2', 1, 10000)], subtotalCents: 160000 }), secret).do === 'stop')
  check('gate: a different subtotal stops', gate(shown, answer({ subtotalCents: 1 }), secret).do === 'stop')
  check('gate: a new client secret stops with its own words', (() => { const g = gate(shown, answer({ clientSecret: 'cs_test_B_secret_B' }), secret); return g.do === 'stop' && g.message === CHECKOUT_UPDATED })())
  check('gate: retry stops and applies nothing', (() => { const g = gate(shown, parseStartAnswer(503, {}), secret); return g.do === 'stop' && !g.apply && g.message === 'We could not reach the shop. Try again.' })())
  check('gate: invalid stops too', gate(shown, parseStartAnswer(422, { problem: 'invalid' }), secret).do === 'stop')
  check('gate: closed goes to the closed view with its token', same(gate(shown, parseStartAnswer(409, { problem: 'closed', statusToken: TOKEN }), secret), { do: 'closed', statusToken: TOKEN }))
  check('gate: empty ends the checkout', gate(shown, parseStartAnswer(422, { problem: 'empty' }), secret).do === 'empty')
  check('gate: the pre-tax amount moved with the lines unchanged (a repaired session) stops', (() => { const g = gate(shown, answer(), secret, { preTaxCents: 111500, optionId: 'shr_1' }, { preTaxCents: 121500, optionId: 'shr_1' }); return g.do === 'stop' && g.message === ORDER_CHANGED })())
  check('gate: only tax moved (a pickup\'s tax appearing at the card ZIP) confirms: pre-tax is compared, not the total', (() => { const before = chargeFacts({ total: { total: { minorUnitsAmount: 110000 }, taxExclusive: { minorUnitsAmount: 0 } }, shipping: { shippingOption: { id: 'p' } } }); const after = chargeFacts({ total: { total: { minorUnitsAmount: 112153 }, taxExclusive: { minorUnitsAmount: 2153 } }, shipping: { shippingOption: { id: 'p' } } }); return gate(shown, answer(), secret, before, after).do === 'confirm' })())
  check('gate: pre-tax moved with tax unchanged stops', (() => { const before = chargeFacts({ total: { total: { minorUnitsAmount: 112153 }, taxExclusive: { minorUnitsAmount: 2153 } } }); const after = chargeFacts({ total: { total: { minorUnitsAmount: 122153 }, taxExclusive: { minorUnitsAmount: 2153 } } }); return gate(shown, answer(), secret, before, after).do === 'stop' })())
  check('gate: a session with no tax field is no tax, and a missing total is unknown, never NaN', chargeFacts({ total: { total: { minorUnitsAmount: 5000 } } }).preTaxCents === 5000 && chargeFacts({ total: {} }).preTaxCents === null && chargeFacts(null).preTaxCents === null && chargeFacts(undefined).optionId === null && chargeFacts({ total: { total: { minorUnitsAmount: NaN } } }).preTaxCents === null && gate(shown, answer(), secret, chargeFacts({ total: { total: { minorUnitsAmount: 5000 } } }), chargeFacts({ total: { total: { minorUnitsAmount: 5000 } } })).do === 'confirm')
  check('gate: the chosen delivery option moved with the total the same stops', gate(shown, answer(), secret, { preTaxCents: 111500, optionId: 'shr_1' }, { preTaxCents: 111500, optionId: 'shr_2' }).do === 'stop')
  check('gate: an option appearing or vanishing stops (delivery to pickup shape, or the reverse)', gate(shown, answer(), secret, { preTaxCents: 111500, optionId: null }, { preTaxCents: 111500, optionId: 'shr_1' }).do === 'stop' && gate(shown, answer(), secret, { preTaxCents: 111500, optionId: 'shr_1' }, { preTaxCents: 111500, optionId: null }).do === 'stop')
  check('gate: a pickup (no option) unchanged confirms', gate(shown, answer(), secret, { preTaxCents: 110000, optionId: null }, { preTaxCents: 110000, optionId: null }).do === 'confirm')
  check('gate: an unreadable total before or after never confirms', gate(shown, answer(), secret, { preTaxCents: null, optionId: 'shr_1' }, { preTaxCents: null, optionId: 'shr_1' }).do === 'stop' && gate(shown, answer(), secret, { preTaxCents: 111500, optionId: 'shr_1' }, { preTaxCents: null, optionId: 'shr_1' }).do === 'stop')
  // a discount code: the discount at the press against the discount once the start call has gone through the session
  const F = (discountCents: number | null | undefined, preTaxCents = 111500): ChargeFacts => ({ preTaxCents, optionId: 'shr_1', sessionSubtotalCents: 110000, ...(discountCents === undefined ? {} : { discountCents }) })
  check('gate (discount): the same discount at the press and after the start call confirms', gate(shown, answer(), secret, F(11000, 100500), F(11000, 100500)).do === 'confirm' && gate(shown, answer(), secret, F(0), F(0)).do === 'confirm')
  check('gate (discount): a code added while the start call was out stops, with the words of a changed total, and the answer is applied', same(gate(shown, answer(), secret, F(0), F(11000, 100500)), { do: 'stop', message: TOTAL_CHANGED, apply: true }))
  check('gate (discount): a code taken off while the start call was out stops the same way', same(gate(shown, answer(), secret, F(11000, 100500), F(0)), { do: 'stop', message: TOTAL_CHANGED, apply: true }))
  check('gate (discount): another code (another amount) stops, also when the amount before tax came out the same', gate(shown, answer(), secret, F(11000, 100500), F(5500, 106000)).do === 'stop' && gate(shown, answer(), secret, F(11000), F(5500)).do === 'stop' && gate(shown, answer(), secret, F(0), F(1)).do === 'stop')
  check('gate (discount): it stops once: the next press captures the new discount and confirms', gate(shown, answer(), secret, F(0), F(11000, 100500)).do === 'stop' && gate(shown, answer(), secret, F(11000, 100500), F(11000, 100500)).do === 'confirm')
  check('gate (discount): a discount that cannot be read, at the press or after, never confirms', gate(shown, answer(), secret, F(null), F(null)).do === 'stop' && gate(shown, answer(), secret, F(0), F(null)).do === 'stop' && gate(shown, answer(), secret, F(null), F(0)).do === 'stop')
  check('gate (discount): facts that name no discount count as none', gate(shown, answer(), secret, F(undefined), F(0)).do === 'confirm' && gate(shown, answer(), secret, F(0), F(undefined)).do === 'confirm' && gate(shown, answer(), secret, F(undefined), F(1)).do === 'stop')
  check('gate (discount): the order, the secret and the shop come first (a changed order keeps its own words)', (() => { const g = gate(shown, answer({ subtotalCents: 1 }), secret, F(0), F(11000, 100500)); const s = gate(shown, answer({ clientSecret: 'cs_test_B_secret_B' }), secret, F(0), F(11000, 100500)); return g.do === 'stop' && g.message === ORDER_CHANGED && s.do === 'stop' && s.message === CHECKOUT_UPDATED && same(gate(shown, parseStartAnswer(503, {}), secret, F(0), F(11000, 100500)), { do: 'stop', message: 'We could not reach the shop. Try again.', apply: false }) })())
  check('facts: the discount and the subtotal are the session\'s own total.discount and total.subtotal', same(chargeFacts({ total: { total: { minorUnitsAmount: 78853 }, taxExclusive: { minorUnitsAmount: 6336 }, discount: { minorUnitsAmount: 4500 }, subtotal: { minorUnitsAmount: 45000 } }, shipping: { shippingOption: { id: 'r1' } } }), { preTaxCents: 72517, optionId: 'r1', discountCents: 4500, sessionSubtotalCents: 45000 }))
  check('facts: no discount field is no discount (0); one that holds no whole number is unknown (null), never 0', chargeFacts({ total: { total: { minorUnitsAmount: 5000 } } }).discountCents === 0 && chargeFacts(null).discountCents === 0 && chargeFacts({ total: { discount: { minorUnitsAmount: 0 } } }).discountCents === 0 && [{}, { minorUnitsAmount: NaN }, { minorUnitsAmount: 45.5 }, { minorUnitsAmount: '4500' as unknown as number }, { minorUnitsAmount: Infinity }].every((discount) => chargeFacts({ total: { total: { minorUnitsAmount: 5000 }, discount } }).discountCents === null) && chargeFacts({ total: { discount: { minorUnitsAmount: -5 } } }).discountCents === -5)
  check('facts: a subtotal that is missing or no whole number is unknown (null)', chargeFacts(null).sessionSubtotalCents === null && chargeFacts({ total: {} }).sessionSubtotalCents === null && chargeFacts({ total: { subtotal: { minorUnitsAmount: NaN } } }).sessionSubtotalCents === null && chargeFacts({ total: { subtotal: { minorUnitsAmount: 0 } } }).sessionSubtotalCents === 0)
  check('gate: a cart sync that landed while Pay\'s start was in flight (answer newer than the captured order) stops', gate(shown, answer({ lines: [line('v1', 3, 50000), line('v2', 1, 10000)], subtotalCents: 160000 }), secret).do === 'stop')
  check('gate: only the captured order counts, never a later one: an answer equal to a LATER order but not the captured one stops', gate({ lines: [line('v1', 2, 50000)], subtotalCents: 100000 }, answer(), secret).do === 'stop')
  check('gate: nothing shown yet never confirms', gate(null, answer(), secret).do === 'stop')
  check('only an unchanged answer confirms', (['ok-changed', 'retry', 'closed', 'empty'] as const).every((k) => gate(shown, k === 'ok-changed' ? answer({ subtotalCents: 5 }) : k === 'retry' ? parseStartAnswer(500, null) : k === 'closed' ? parseStartAnswer(409, { problem: 'closed' }) : parseStartAnswer(422, { problem: 'empty' }), secret).do !== 'confirm'))
  check('swallowed press: a changed order after a press in the window is announced', swallowedPressNotice(shown, { lines: [line('v1', 3, 50000), line('v2', 1, 10000)], subtotalCents: 160000 }, 1000, 5000) === ORDER_CHANGED)
  check('swallowed press: no press, an old press, an unchanged order or a missing order say nothing', swallowedPressNotice(shown, { ...shown, subtotalCents: 1 }, null, 5000) === null && swallowedPressNotice(shown, { ...shown, subtotalCents: 1 }, 1000, 1000 + PRESS_WINDOW_MS + 1) === null && swallowedPressNotice(shown, shown, 1000, 2000) === null && swallowedPressNotice(null, shown, 1000, 2000) === null)
  check('cart vs shown: equal, quantity, added, removed', !cartDiffers([{ variantId: 'v1', quantity: 2 }], [{ variantId: 'v1', quantity: 2 }]) && cartDiffers([{ variantId: 'v1', quantity: 3 }], [{ variantId: 'v1', quantity: 2 }]) && cartDiffers([{ variantId: 'v1', quantity: 2 }, { variantId: 'v2', quantity: 1 }], [{ variantId: 'v1', quantity: 2 }]) && cartDiffers([], [{ variantId: 'v1', quantity: 2 }]))
  const posted = addressKey(texas)
  check('offers stale: same address is fresh; an edit, an incomplete form or no posting is stale', !offersStale(texas, posted) && offersStale({ ...texas, postal_code: '78702' }, posted) && offersStale({ ...texas, city: '' }, posted) && offersStale(texas, null))
  check('offers stale: a typed character that is deleted again is fresh again', offersStale({ ...texas, line1: '1 Test Stx' }, posted) && !offersStale({ ...texas, line1: '1 Test St' }, posted))
}

// the next address edit is posted from every state (no rates with a new session, refusal, expired, failure)
{
  const base = { hasActions: true, hasCheckoutId: true, delivery: 'ship' as 'ship' | 'pickup', shipping: 'idle' as ShippingStatus, paymentFailed: false, phase: 'ready' as 'ready' | 'closed' | 'notfound' | 'unavailable' | 'loading' }
  const can = (o: Partial<typeof base>) => canPostAddress({ ...base, ...o })
  const ok = parseStartAnswer(200, startJson())
  let st = pageReducer(initialState('ship'), { type: 'start', result: ok, titleOf: () => null })
  check('post: a fresh ready page with its form object may post', can({}))
  // good address, offers showing
  st = pageReducer(st, { type: 'shipping', result: { kind: 'offers', options: [{ id: 'r1', kind: 'carrier', label: 'x', amountCents: 100 }], selectedId: 'r1', totals: { subtotalCents: 1, shippingCents: 1, taxCents: 0, totalCents: 2 } } })
  check('post: with offers showing, an edit posts', can({ shipping: st.shipping }))
  // bad address: no rates and a new client secret: the page drops the form object itself
  st = pageReducer(st, { type: 'shipping', result: { kind: 'no_rates', clientSecret: 'cs_test_NEW_secret_NEW' } })
  check('post: after no_rates the secret is the new one and the page shows no payment form', st.shipping === 'no_rates' && st.clientSecret === 'cs_test_NEW_secret_NEW')
  check('post: STUCK BEFORE THE FIX: after no_rates with the form object dropped, the next edit must still post', can({ hasActions: false, shipping: st.shipping }))
  // corrected address prices again
  st = pageReducer(st, { type: 'shipping', result: { kind: 'offers', options: [{ id: 'r2', kind: 'carrier', label: 'x', amountCents: 100 }], selectedId: 'r2', totals: { subtotalCents: 1, shippingCents: 1, taxCents: 0, totalCents: 2 } } })
  check('post: the corrected address brings the offers back, so the page shows the payment form again', st.shipping === 'offers' && st.phase === 'ready' && st.offers.length === 1)
  check('post: no_rates a second time still posts the next edit', can({ hasActions: false, shipping: 'no_rates' }))
  check('post: a 422 address refusal keeps the form object and the next edit posts', can({ shipping: pageReducer(st, { type: 'shipping', result: { kind: 'address', fields: ['state'] } }).shipping }))
  check('post: after a network failure (failed) the next edit posts', can({ shipping: pageReducer(st, { type: 'shipping', result: { kind: 'retry' } }).shipping }))
  check('post: after expired or closed (idle) the page restarts and an edit posts', can({ shipping: pageReducer(st, { type: 'shipping', result: { kind: 'expired' } }).shipping }))
  check('post: a card form that failed to load (no object) still lets an address be priced', can({ hasActions: false, paymentFailed: true }))
  check('post: a form object that is merely loading waits (the load posts the address after)', !can({ hasActions: false }))
  check('post: no checkout, a pickup or a page that is not ready never posts', !can({ hasCheckoutId: false }) && !can({ delivery: 'pickup' }) && !can({ phase: 'closed' }) && !can({ phase: 'notfound' }) && !can({ phase: 'unavailable' }) && !can({ phase: 'loading' }))
  // the notices tell the customer to enter the card again; a press with only the card missing says so
  check('notices: only the one that rebuilds the form (a new client secret) asks for the card again; both name the total', /card details again/.test(CHECKOUT_UPDATED) && !/card/.test(ORDER_CHANGED) && /total is updated/.test(ORDER_CHANGED) && /total is updated/.test(CHECKOUT_UPDATED) && !ORDER_CHANGED.includes('\u2014') && !CHECKOUT_UPDATED.includes('\u2014'))
  check('press: Pay off for the card alone says to complete it, also after a decline', cardPressMessage(payView({ delivery: 'pickup', ready: true, canConfirm: false, shippingChosen: false, contactOk: true, addressOk: true, shipping: 'idle', offersStale: false, busy: false, total: '$1.00' })) === CARD_PRESS_MESSAGE && cardPressMessage(payView({ delivery: 'pickup', ready: true, canConfirm: false, shippingChosen: false, contactOk: true, addressOk: true, shipping: 'idle', offersStale: false, busy: false, total: '$1.00', declined: true })) === CARD_PRESS_MESSAGE)
  check('press: any other reason (contact, address, loading, busy) and an enabled Pay give no card message', cardPressMessage({ enabled: true, reason: null }) === null && cardPressMessage({ enabled: false, reason: 'Enter your name and email to continue.' }) === null && cardPressMessage({ enabled: false, reason: 'Loading the payment form.' }) === null && cardPressMessage({ enabled: false, reason: 'One moment.' }) === null)
}

// A: Pay is off and refused while what is shown does not belong to the address in the form
{
  const key = addressKey(texas)
  const base = { delivery: 'ship' as 'ship' | 'pickup', formKey: key as string | null, postedKey: key as string | null, posting: false, shipping: 'offers' as ShippingStatus }
  const st = (o: Partial<typeof base>) => settledState({ ...base, ...o })
  check('settled: the address posted and its offers showing is ok', st({}) === 'ok')
  check('settled: an edited address (form key differs from the last posted) is updating', st({ formKey: addressKey({ ...texas, postal_code: '78702' }) }) === 'updating')
  check('settled: a post in flight is updating, whatever the keys say', st({ posting: true }) === 'updating' && st({ shipping: 'working' }) === 'updating')
  check('settled: no complete address, or the last post failed, was refused or had no rates, is unknown', st({ formKey: null }) === 'unknown' && st({ shipping: 'failed' }) === 'unknown' && st({ shipping: 'refused' }) === 'unknown' && st({ shipping: 'no_rates' }) === 'unknown' && st({ shipping: 'idle' }) === 'unknown')
  check('settled: a pickup has nothing to settle', st({ delivery: 'pickup', formKey: null, shipping: 'idle' }) === 'ok')
  const pay = (settled: 'ok' | 'updating' | 'unknown') => payView({ delivery: 'ship', ready: true, canConfirm: true, shippingChosen: true, contactOk: true, addressOk: true, shipping: 'offers', offersStale: false, busy: false, total: '$760.17', settled })
  check('pay: settled ok pays with the total; updating is off with no amount; unknown is off with no amount', pay('ok').enabled && pay('ok').label === 'Pay $760.17' && !pay('updating').enabled && pay('updating').label === 'Pay' && pay('updating').reason === 'Finding delivery options.' && pay('unknown').label === 'Pay')
  const m = (a: string, n: number) => ({ amount: a, minorUnitsAmount: n })
  const sess = { total: { subtotal: m('$450.00', 45000), shippingRate: m('$310.17', 31017), taxExclusive: m('$0.00', 0), total: m('$760.17', 76017) }, tax: { status: 'ready' } }
  check('totals: while updating no stale shipping, tax or total', same(totalRows(sess, 'ship', true, 'updating').map((r) => r.value), ['$450.00', 'Updating', 'Calculated at the next step', 'Updating']))
  check('totals: after a failed post with an old shipping on the session, no stale figure either', same(totalRows(sess, 'ship', true, 'unknown').map((r) => r.value), ['$450.00', 'Enter your address', 'Calculated at the next step', 'Not priced yet']))
  check('totals: with nothing chosen the session\'s own total shows as before', totalRows({ ...sess, total: { ...sess.total, shippingRate: m('$0.00', 0), total: m('$450.00', 45000) } }, 'ship', false, 'unknown')[3].value === '$450.00' && totalRows(sess, 'ship', true, 'ok')[3].value === '$760.17' && totalRows(sess, 'pickup', false, 'unknown')[1].value === 'Free pickup')
  const press = readFileSync(join(__dirname, '../components/checkout/CheckoutPage.tsx'), 'utf8')
  check('press: the page\'s own press message never turns the reason beside Pay into the decline wording', /declined: cardError !== null/.test(press) && !/setCardError\(first/.test(press) && !/setCardError\(press\)/.test(press) && /setPressMessage\(first\.message\)/.test(press))
}

// B: the price a start sends is the price the page last showed; a change is announced once
{
  const catalog = new Map([['v1', 45000]])
  const shown = new Map<string, number>()
  const stored = [{ variantId: 'v1' }]
  // admin: the price is now 45100; it announces a change when the hint differs
  const current = 45100
  const answerFor = (hint: number | undefined) => ({ changes: hint !== undefined && hint !== current ? [{ variantId: 'v1', reason: 'price' }] : [], unit: current })
  const first = answerFor(priceHints(stored, shown, catalog).get('v1'))
  check('hints: before any answer the cached catalog price is the hint, so the first start announces the change', first.changes.length === 1)
  shownPrices({ lines: [{ variantId: 'v1', unitCents: first.unit }] } as never, shown)
  const second = answerFor(priceHints(stored, shown, catalog).get('v1'))
  check('hints: after an answer the hint is the price shown, so the next start (Pay\'s) announces nothing and the press pays', second.changes.length === 0 && priceHints(stored, shown, catalog).get('v1') === 45100)
  const stale = answerFor(priceHints(stored, shown, new Map([['v1', 40000]])).get('v1'))
  check('hints: a stale catalog cache no longer matters once a line is priced; another change announces once more', stale.changes.length === 0 && answerFor(45100 - 0).changes.length === 0 && (() => { const c2 = { current: 45200 }; return (priceHints(stored, shown, catalog).get('v1') as number) !== c2.current })())
  check('hints: a line no answer priced yet falls back to the catalog, and with neither has no hint', priceHints([{ variantId: 'v2' }], new Map(), new Map([['v2', 5]])).get('v2') === 5 && !priceHints([{ variantId: 'v3' }], new Map(), new Map()).has('v3'))
  check('hints: a link\'s line (no variant) records no shown price', (() => { const into = new Map<string, number>(); shownPrices({ lines: [{ variantId: null, unitCents: 5 }] } as never, into); return into.size === 0 })())
}

// C: messages are true; D: the drawn option is the session's own
{
  const offers = [{ id: 'r1', kind: 'carrier' as const, label: 'a', amountCents: 1 }, { id: 'r2', kind: 'carrier' as const, label: 'b', amountCents: 2 }]
  const pick = (o: Partial<Parameters<typeof autoPickId>[0]>) => autoPickId({ settled: 'ok', sessionOptionId: null, offers, selectedId: 'r2', tried: null, ...o })
  check('pick: offers showing, the session holds none: apply the one admin named', pick({})?.id === 'r2')
  check('pick: admin named none or one not offered: the first', pick({ selectedId: null })?.id === 'r1' && pick({ selectedId: 'zzz' })?.id === 'r1')
  check('pick: the session already has an option, nothing to apply (a click always applies its own)', pick({ sessionOptionId: 'r1' }) === null)
  check('pick: not while updating, unknown or with no offers', pick({ settled: 'updating' }) === null && pick({ settled: 'unknown' }) === null && pick({ offers: [] }) === null)
  check('pick: once per set of offers (a failed apply does not loop)', pick({ tried: 'r1,r2' }) === null && pick({ tried: 'r9' })?.key === 'r1,r2')
  const shownSrc = readFileSync(join(__dirname, '../components/checkout/CheckoutPage.tsx'), 'utf8')
  check('swallowed press: the notice asks for the card only when the form was rebuilt', swallowedPressNotice({ lines: [], subtotalCents: 1 }, { lines: [], subtotalCents: 2 }, 1000, 2000, true) === CHECKOUT_UPDATED && swallowedPressNotice({ lines: [], subtotalCents: 1 }, { lines: [], subtotalCents: 2 }, 1000, 2000, false) === ORDER_CHANGED)
  check('gate: a new client secret says the card again; the same secret does not', (() => { const sh = { lines: [], subtotalCents: 0 }; const res = parseStartAnswer(200, startJson({ lines: [], subtotalCents: 0, clientSecret: 'cs_test_B_secret_B' })); const g = payGate({ order: sh, secret: 'cs_test_A_secret_A', preTaxCents: 1, optionId: null }, res, { preTaxCents: 1, optionId: null }); return g.do === 'stop' && g.message === CHECKOUT_UPDATED })())
}

// R1: an edit made while the rebuilt form loads is posted after the load

// S1 to S3: the gate compares what is drawn with the live session, and looks again before confirm
{
  const key = addressKey(texas)
  const view = (enabled: boolean, reason: string | null = null) => ({ enabled, reason })
  const D = { totalMinor: 76017, optionId: 'r1' as string | null }
  const gate = (o: Partial<Parameters<typeof pressGate>[0]>) => pressGate({ view: view(true), settled: 'ok', drawn: D, live: D, formKey: key, ...o })
  check('gate: everything equal pays (cart, and each link shape reads the same: option present or none for a pickup)', gate({}).ok && gate({ drawn: { totalMinor: 45000, optionId: null }, live: { totalMinor: 45000, optionId: null } }).ok)
  check('gate: the drawn total differs from the live session\'s: refused, "Updating the total."', (() => { const g = gate({ live: { ...D, totalMinor: 45000 } }); return !g.ok && g.message === UPDATING_TOTAL })())
  check('gate: the drawn option differs from the live session\'s: refused the same way', (() => { const g = gate({ live: { ...D, optionId: 'r2' } }); return !g.ok && g.message === UPDATING_TOTAL })() && !gate({ live: { ...D, optionId: null } }).ok)
  check('gate: the address changed after the first look (second look): refused with its own words', (() => { const g = gate({ expectKey: key, formKey: addressKey({ ...texas, postal_code: '78702' }) }); return !g.ok && g.message === ADDRESS_CHANGED })() && gate({ expectKey: key }).ok)
  check('gate: the second look also refuses when pricing started or failed meanwhile', !gate({ expectKey: key, settled: 'updating' }).ok && !gate({ expectKey: key, settled: 'unknown' }).ok)
  check('gate: Pay off for its own reason is refused with that reason; the card alone says the card', (() => { const a = gate({ view: view(false, 'Enter your name and email to continue.') }); const b = gate({ view: view(false, 'Enter your card details to pay.') }); return !a.ok && a.message === 'Enter your name and email to continue.' && !b.ok && b.message === 'Please complete your card details.' })())
  check('gate: updating says finding options; unknown says to enter the address', (() => { const a = gate({ settled: 'updating' }); const b = gate({ settled: 'unknown' }); return !a.ok && a.message === 'Finding delivery options.' && !b.ok && /address/.test(b.message) })())
  check('gate: every refusal has words', ([{ view: view(false) }, { settled: 'updating' }, { settled: 'unknown' }, { live: { ...D, totalMinor: 1 } }, { expectKey: 'x' }] as Partial<Parameters<typeof pressGate>[0]>[]).every((o) => { const g = gate(o as never); return !g.ok && g.message.length > 0 }))
  const offers = [{ id: 'r1' }, { id: 'r2' }]
  check('S2: a session option that is one of the offers is drawn; one that is not, or none, draws nothing', drawnOptionId('r2', offers) === 'r2' && drawnOptionId('zzz', offers) === null && drawnOptionId(null, offers) === null && drawnOptionId(undefined, offers) === null && drawnOptionId('r1', []) === null)
  check('S2: with none drawn (an option not among the offers) the auto-pick may apply one of the page\'s own', autoPickId({ settled: 'ok', sessionOptionId: drawnOptionId('zzz', offers), offers: offers.map((o) => ({ ...o, kind: 'carrier' as const, label: 'x', amountCents: 1 })), selectedId: 'r2', tried: null })?.id === 'r2')
  check('failed: the address whose pricing failed reads unknown (Not priced yet), not updating; a later edit is updating again', settledState({ delivery: 'ship', formKey: key, postedKey: null, posting: false, shipping: 'failed', failedKey: key }) === 'unknown' && settledState({ delivery: 'ship', formKey: addressKey({ ...texas, postal_code: '78702' }), postedKey: null, posting: false, shipping: 'failed', failedKey: key }) === 'updating' && settledState({ delivery: 'ship', formKey: key, postedKey: null, posting: true, shipping: 'failed', failedKey: key }) === 'updating')
  check('R1: after the form loads, post a stored or typed address when the session has none (force); post a typed one that differs from the posted one; else nothing', afterLoadPost({ lacksAddress: true, hasStoredOrCompleteAddress: true, complete: true, formKey: key, postedKey: key }) === 'force' && afterLoadPost({ lacksAddress: false, hasStoredOrCompleteAddress: true, complete: true, formKey: key, postedKey: 'other' }) === 'post' && afterLoadPost({ lacksAddress: false, hasStoredOrCompleteAddress: true, complete: true, formKey: key, postedKey: key }) === null && afterLoadPost({ lacksAddress: false, hasStoredOrCompleteAddress: false, complete: false, formKey: null, postedKey: null }) === null)
  const src = readFileSync(join(__dirname, '../components/checkout/CheckoutPage.tsx'), 'utf8')
  const parts = readFileSync(join(__dirname, '../components/checkout/parts.tsx'), 'utf8')
  const fieldsSrc = readFileSync(join(__dirname, '../components/checkout/fields.tsx'), 'utf8')
  check('lock: every contact and address field and the delivery options are locked while paying (source, nine places)', (src.match(/locked=\{paying\}/g) ?? []).length === 9 && /readOnly=\{locked\}/.test(fieldsSrc) && /disabled=\{locked\}/.test(fieldsSrc) && /disabled=\{locked\}/.test(parts))
  check('S3: the press message clears on any edit of the form or email (source)', /useEffect\(\(\) => \{ setPressMessage\(null\) \}, \[form, email\]\)/.test(src))
}

// N1 to N3 and the fourth pass
{
  const key = addressKey(texas)
  const D = { totalMinor: 76017, optionId: 'r1' as string | null }
  const second = (o: Partial<Parameters<typeof pressGate>[0]>) => pressGate({ view: { enabled: true, reason: null }, settled: 'ok', drawn: D, live: D, formKey: key, expectKey: key, delivery: 'ship', expect: { delivery: 'ship', facts: D }, ...o })
  check('second look: everything as the first look saw it pays', second({}).ok)
  check('second look: the live total moved during the awaited start (tax included): refused, "The total changed."', (() => { const live = { ...D, totalMinor: 77000 }; const g = second({ live, drawn: live }); return !g.ok && g.message === TOTAL_CHANGED })())
  check('second look: the live option moved: refused the same way', (() => { const live = { ...D, optionId: 'r2' }; const g = second({ live, drawn: live }); return !g.ok && g.message === TOTAL_CHANGED })())
  check('second look: the delivery kind changed (a switch to pickup mid-payment): refused', (() => { const g = second({ delivery: 'pickup' }); return !g.ok && g.message === DELIVERY_CHANGED })())
  check('second look: the address key changed: refused (as before)', !second({ formKey: 'x' }).ok)
  check('second look: a pickup that was a pickup pays', second({ delivery: 'pickup', expect: { delivery: 'pickup', facts: D } }).ok)
  check('second look: the first look alone (no expectation) does not compare with the first look', pressGate({ view: { enabled: true, reason: null }, settled: 'ok', drawn: D, live: D, formKey: key }).ok)
  const m = (a: string, n: number) => ({ amount: a, minorUnitsAmount: n })
  const sess = { total: { subtotal: m('$450.00', 45000), shippingRate: m('$310.17', 31017), taxExclusive: m('$0.00', 0), total: m('$760.17', 76017) }, tax: { status: 'ready' } }
  check('N2: after a failed, refused or no-rates post the offers are gone (nothing drawn) but the session still holds shipping: no stale total', same(totalRows(sess, 'ship', false, 'unknown', true).map((r) => r.value), ['$450.00', 'Enter your address', 'Calculated at the next step', 'Not priced yet']))
  check('N2: the session holding no shipping still shows its own total with no shipping; the old call shape is unchanged', totalRows({ ...sess, total: { ...sess.total, shippingRate: m('$0.00', 0), total: m('$450.00', 45000) } }, 'ship', false, 'unknown', false)[3].value === '$450.00' && same(totalRows(sess, 'ship', true, 'unknown').map((r) => r.value), ['$450.00', 'Enter your address', 'Calculated at the next step', 'Not priced yet']))
  check('N2: a pickup is never touched', totalRows(sess, 'pickup', false, 'unknown', true)[1].value === 'Free pickup')
  const src = readFileSync(join(__dirname, '../components/checkout/CheckoutPage.tsx'), 'utf8')
  const controls = readFileSync(join(__dirname, '../components/shelf/designer/controls.tsx'), 'utf8')
  check('N1: the delivery handler returns while paying, and the Deliver / Pick up choice is disabled while paying (source)', /if \(next === psRef\.current\.delivery \|\| busy \|\| updateOut\(\) \|\| payingRef\.current\) return/.test(src) && /disabled=\{paying\}/.test(src) && /disabled=\{disabled\}/.test(controls))
  check('second look: the page captures the first look and passes it to the second (source)', /const seen = \{ key: freshAddressKey\(\), delivery: psRef\.current\.delivery, facts: liveFacts\(\) \}/.test(src) && /expect: \{ delivery: seen\.delivery, facts: seen\.facts \}/.test(src))
  check('press message: it stands only while a press would still say the same thing: it goes when the gate passes, and when the gate would say something else', pressMessageStands('Enter your name and email to continue.', { ok: false, message: 'Enter your name and email to continue.' }) && !pressMessageStands('Enter your name and email to continue.', { ok: true }) && !pressMessageStands('Enter your name and email to continue.', { ok: false, message: 'Enter your card details to pay.' }) && !pressMessageStands(null, { ok: false, message: 'One moment.' }))
  check('press message: the page clears it by that rule, not only on an edit (source)', /if \(pressMessage !== null && !pressMessageStands\(pressMessage, firstLook\(\)\)\) setPressMessage\(null\)/.test(src))
}

// the follow-up after the fifth pass
{
  check('confirm error: Stripe\'s own message is what the page shows; ours only when it carries none', confirmErrorNote({ message: 'Your card has been declined.' }) === 'Your card has been declined.' && confirmErrorNote({ message: '' }) === CONFIRM_FALLBACK && confirmErrorNote({ message: '  ' }) === CONFIRM_FALLBACK && confirmErrorNote(null) === CONFIRM_FALLBACK && confirmErrorNote(undefined) === CONFIRM_FALLBACK && !CONFIRM_FALLBACK.includes('\u2014'))
  check('poll: gentle back-off for two minutes as before', nextPollDelayMs(0, 0) === 1000 && nextPollDelayMs(60_000, 20) === 5000 && nextPollDelayMs(POLL_GIVE_UP_MS - 1, 50) === 5000)
  check('poll: after two minutes every 30 seconds, until 30 minutes, then it stops', nextPollDelayMs(POLL_GIVE_UP_MS, 60) === SLOW_POLL_EVERY_MS && SLOW_POLL_EVERY_MS === 30_000 && nextPollDelayMs(POLL_STOP_MS - 1, 100) === 30_000 && nextPollDelayMs(POLL_STOP_MS, 100) === null && nextPollDelayMs(POLL_STOP_MS * 2, 100) === null && POLL_STOP_MS === 1_800_000)
  check('poll: the longest the page asks is about 30 minutes, about 64 asks after the first two minutes', (() => { let t = 0; let n = 0; for (;;) { const d = nextPollDelayMs(t, n++); if (d === null) break; t += d; if (n > 500) return false } return t >= POLL_STOP_MS && n < 100 })())
  check('poll: after the slow sentence an order that exists turns the page into the confirmed one', doneView({ kind: 'order' }, POLL_GIVE_UP_MS * 5).kind === 'paid' && doneView({ kind: 'confirming' }, POLL_GIVE_UP_MS * 5).kind === 'slow')
  check('still working: the line shows after about 4 seconds, in plain words', STILL_WORKING_MS === 4000 && STILL_WORKING === 'Still working.')
  const m = (a: string, n: number) => ({ amount: a, minorUnitsAmount: n })
  const sess = { total: { subtotal: m('$450.00', 45000), shippingRate: m('$310.17', 31017), taxExclusive: m('$0.00', 0), total: m('$760.17', 76017) }, tax: { status: 'ready' } }
  check('P5: the session holds shipping, offers show, nothing drawn yet (settled ok): no total that includes that shipping', same(totalRows(sess, 'ship', false, 'ok', true).map((r) => r.value), ['$450.00', 'Choose a delivery option', 'Calculated at the next step', 'Not priced yet']))
  check('P5: a drawn option and an ok page still show the session\'s figures; no shipping on the session shows its own total', same(totalRows(sess, 'ship', true, 'ok', true).map((r) => r.value), ['$450.00', '$310.17', '$0.00', '$760.17']) && totalRows({ ...sess, total: { ...sess.total, shippingRate: m('$0.00', 0), total: m('$450.00', 45000) } }, 'ship', false, 'ok', false)[3].value === '$450.00')
  const read = (f: string) => readFileSync(join(__dirname, '..', f), 'utf8')
  const server = read('lib/checkoutServer.ts')
  check('timeouts: the start call has 15 seconds, the shipping call 12, the status read keeps 8, and the two routes that wait on admin\'s Stripe work may run 30 (source)', /START_TIMEOUT_MS = 15_000/.test(server) && /const TIMEOUT_MS = 8_000/.test(server) && /timeoutMs: START_TIMEOUT_MS/.test(server) && /init\.timeoutMs \?\? TIMEOUT_MS/.test(server) && /export const maxDuration = 30/.test(read('app/api/checkout/route.ts')) && /export const SHIPPING_TIMEOUT_MS = 12_000/.test(server) && /call\(`\/api\/store\/checkout\/\$\{checkoutId\}\/shipping`, \{ method: 'POST', body, clientIp, timeoutMs: SHIPPING_TIMEOUT_MS \}, 'shipping'\)/.test(server) && /export const maxDuration = 30/.test(read('app/api/checkout/[id]/shipping/route.ts')) && !/timeoutMs/.test(server.slice(server.indexOf('export async function adminStatus'))))
  check('pageshow: a page restored from the back/forward cache reloads and leaves the lock as it is (source)', /if \(!event\.persisted\) return\s*window\.location\.reload\(\)/.test(read('components/checkout/CheckoutPage.tsx')))
  const startFn = server.slice(server.indexOf('export async function adminStart('), server.indexOf('export async function adminShipping'))
  const num = (re: RegExp) => Number((server.match(re)?.[1] ?? 'NaN').replace(/_/g, ''))
  const startMs = num(/START_TIMEOUT_MS = ([0-9_]+)/); const otherMs = num(/const TIMEOUT_MS = ([0-9_]+)/)
  const maxS = Number(read('app/api/checkout/route.ts').match(/export const maxDuration = (\d+)/)?.[1] ?? 'NaN')
  check('timeouts: adminStart passes START_TIMEOUT_MS, it exceeds the other calls\' limit, and the route may run longer than it', /timeoutMs: START_TIMEOUT_MS/.test(startFn) && startMs > otherMs && otherMs > 0 && maxS * 1000 > startMs)
  check('timeouts: the browser gives its own calls up after the server would have answered and before the turn chain gives the link up (N1)', startMs < START_SEND_LIMIT_MS && otherMs < SEND_LIMIT_MS && START_SEND_LIMIT_MS < TURN_LIMIT_MS && SEND_LIMIT_MS < TURN_LIMIT_MS && TURN_LIMIT_MS === 25_000)
  check('timeouts: the browser\'s own start call ends before the SDK gives up on our function, so ours is always the first to end (N10)', START_SEND_LIMIT_MS < SDK_UPDATE_LIMIT_MS && SEND_LIMIT_MS < SDK_UPDATE_LIMIT_MS && START_SEND_LIMIT_MS - startMs >= 3000)
  check('timeouts: every call the page makes inside Stripe\'s wrapper answers well before the SDK gives up on it (start 15 s, the rest 8 s, the SDK 20 s)', SDK_UPDATE_LIMIT_MS === 20_000 && startMs + 3000 <= SDK_UPDATE_LIMIT_MS && otherMs + 3000 <= SDK_UPDATE_LIMIT_MS)
  // The shipping call (contracts:M2): admin's own carrier budget is 8 s, then a Stripe read and a Stripe update, so the site
  // waits 12 s for it and the browser 15 s. Only this call changed: the start call keeps 15 s / 18 s, the status read 8 s / 12 s.
  {
    const shipMs = num(/SHIPPING_TIMEOUT_MS = ([0-9_]+)/)
    const shipSend = (checkoutClient as unknown as { SHIPPING_SEND_LIMIT_MS?: number }).SHIPPING_SEND_LIMIT_MS ?? NaN
    const client = read('lib/checkoutClient.ts')
    check('timeouts, shipping: the site waits 12 s for admin (above admin\'s 8 s carrier budget) and the browser 15 s for the site', shipMs === 12_000 && shipSend === 15_000 && shipMs > 8_000 && shipSend - shipMs >= 3000)
    check('timeouts, shipping: the browser\'s 15 s ends before the SDK gives up on our function (20 s) and before the turn chain gives the link up (25 s)', shipSend < SDK_UPDATE_LIMIT_MS && shipSend + 3000 <= SDK_UPDATE_LIMIT_MS && shipSend < TURN_LIMIT_MS && shipSend <= START_SEND_LIMIT_MS)
    check('timeouts, shipping: only the shipping call uses the new limits; the start call keeps 15 s below the SDK\'s 20 s and its 18 s in the browser, the status read its 8 s and 12 s', startMs === 15_000 && START_SEND_LIMIT_MS === 18_000 && startMs < SDK_UPDATE_LIMIT_MS && otherMs === 8_000 && SEND_LIMIT_MS === 12_000 && /\}, SHIPPING_SEND_LIMIT_MS\)\s*return answered \? parseShippingAnswer/.test(client) && /\{ method: 'GET' \}, SEND_LIMIT_MS\)/.test(client) && /\}, START_SEND_LIMIT_MS\)/.test(client))
  }
  const pageSrc = read('components/checkout/CheckoutPage.tsx')
  check('still working: the line stays while Processing... shows (kept when the page leaves), and the loading line says it after about 4 s (source)', /if \(!leaving\) setStillWorking\(false\)/.test(pageSrc) && /\{paying && stillWorking \? STILL_WORKING : ''\}/.test(pageSrc) && /\{loadSlow && <p[^>]*>\{STILL_WORKING\}<\/p>\}/.test(pageSrc) && /setTimeout\(\(\) => setLoadSlow\(true\), STILL_WORKING_MS\)/.test(pageSrc))
}

// the order is edited on the page (quantity, remove): the gate's new reason, what shows meanwhile, the put-back
{
  const shown = [{ variantId: 'a', quantity: 1 }, { variantId: 'b', quantity: 2 }]
  const cart = (a: number | null, b: number | null) => [...(a === null ? [] : [{ variantId: 'a', quantity: a }]), ...(b === null ? [] : [{ variantId: 'b', quantity: b }])]
  const settled = (o: Partial<Parameters<typeof orderSettled>[0]>) => orderSettled({ link: false, stored: cart(1, 2), shown, syncing: false, answeredSig: '', failed: false, ...o })
  check('order: the cart is what the checkout holds: ok', settled({}) === 'ok' && settled({ stored: [...cart(1, 2)].reverse() }) === 'ok')
  check('order: a changed count, a removed line, an added line, an emptied cart: updating until admin has priced it', settled({ stored: cart(2, 2) }) === 'updating' && settled({ stored: cart(1, null) }) === 'updating' && settled({ stored: [...cart(1, 2), { variantId: 'c', quantity: 1 }] }) === 'updating' && settled({ stored: [] }) === 'updating')
  check('order: a start call in flight is updating, whatever the cart reads', settled({ syncing: true }) === 'updating' && settled({ syncing: true, stored: cart(3, 2), failed: true }) === 'updating')
  check('order: the cart differs and the last update failed: failed (the page says so), not updating for ever', settled({ stored: cart(2, 2), failed: true }) === 'failed' && settled({ failed: true }) === 'ok')
  check('order: admin answered for exactly this cart and the lines still differ: ok, nothing more to ask (no endless asking, no Pay locked for good)', settled({ stored: cart(2, 2), answeredSig: cartSignature(cart(2, 2)) }) === 'ok' && settled({ stored: cart(3, 2), answeredSig: cartSignature(cart(2, 2)) }) === 'updating')
  check('order: a link\'s checkout is never the cart; a page with no order showing has nothing to compare', settled({ link: true, stored: cart(9, 9) }) === 'ok' && settled({ shown: null, stored: cart(9, 9) }) === 'ok')
  check('order: the signature is the lines and counts in order, nothing else', cartSignature(cart(1, 2)) === '[["a",1],["b",2]]' && cartSignature([]) === '[]' && cartSignature(cart(1, 2)) !== cartSignature(cart(2, 1)))

  // the gate: Pay is refused while the lines drawn are not the session's, at the first look and at the second
  const D = { totalMinor: 76017, optionId: 'r1' as string | null }
  const key = addressKey(texas)
  const gate = (o: Partial<Parameters<typeof pressGate>[0]>) => pressGate({ view: { enabled: true, reason: null }, settled: 'ok', drawn: D, live: D, formKey: key, ...o })
  check('gate: an edit not yet priced refuses the press with "Updating your order."', (() => { const g = gate({ order: 'updating' }); return !g.ok && g.message === ORDER_UPDATING && ORDER_UPDATING === 'Updating your order.' })())
  check('gate: a failed update refuses the press with its own words', (() => { const g = gate({ order: 'failed' }); return !g.ok && g.message === ORDER_UPDATE_FAILED })())
  check('gate: the order comes first: it wins over an off Pay, an address being priced and a drawn total that differs', [{ view: { enabled: false, reason: 'Enter your card details to pay.' } }, { settled: 'updating' as const }, { live: { ...D, totalMinor: 1 } }].every((o) => { const g = gate({ ...o, order: 'updating' }); return !g.ok && g.message === ORDER_UPDATING }))
  check('gate: the second look refuses too when the cart changed during the awaited start', (() => { const g = gate({ order: 'updating', expectKey: key, delivery: 'ship', expect: { delivery: 'ship', facts: D } }); return !g.ok && g.message === ORDER_UPDATING })())
  check('gate: an order that is the cart\'s changes nothing (and the default is ok: a link, older callers)', gate({ order: 'ok' }).ok && gate({}).ok)
  const base: PayInput = { delivery: 'ship', ready: true, canConfirm: true, shippingChosen: true, contactOk: true, addressOk: true, shipping: 'offers', offersStale: false, busy: false, total: '$760.17', settled: 'ok' }
  check('pay view: while the order updates Pay is off, says why, and wears no amount', (() => { const v = payView({ ...base, order: 'updating' }); return v.show && !v.enabled && v.reason === ORDER_UPDATING && v.label === 'Pay' })())
  check('pay view: a failed update keeps Pay off with its words and no amount', (() => { const v = payView({ ...base, order: 'failed' }); return !v.enabled && v.reason === ORDER_UPDATE_FAILED && v.label === 'Pay' })())
  check('pay view: the reason is the order\'s even when the card or the address is missing too, and also for a pickup', payView({ ...base, order: 'updating', canConfirm: false, addressOk: false }).reason === ORDER_UPDATING && payView({ ...base, delivery: 'pickup', order: 'updating', busy: true }).reason === ORDER_UPDATING)
  check('pay view: with the order settled nothing changed (enabled, the amount beside Pay)', (() => { const v = payView({ ...base, order: 'ok' }); const w = payView(base); return v.enabled && v.label === 'Pay $760.17' && same(v, w) })())
  check('pay view: the form still loading says that first', payView({ ...base, ready: false, order: 'updating' }).reason === 'Loading the payment form.')

  // what the panel and the rows read meanwhile
  type L = { variantId: string | null; quantity: number; title: string; lineCents: number }
  const frozen: L[] = [{ variantId: 'a', quantity: 1, title: 'A', lineCents: 500 }, { variantId: 'b', quantity: 2, title: 'B', lineCents: 900 }]
  check('panel: nothing waiting draws the checkout\'s own lines', same(summaryLines(frozen, null), frozen.map((l) => ({ ...l, pending: false }))))
  check('panel: a pressed count shows at once and its line has no figure until priced; the other line is untouched', same(summaryLines(frozen, cart(3, 2)), [{ ...frozen[0], quantity: 3, pending: true }, { ...frozen[1], pending: false }]))
  check('panel: a line taken out of the cart is not drawn; an emptied cart draws none', same(summaryLines(frozen, cart(1, null)).map((l) => l.variantId), ['a']) && summaryLines(frozen, []).length === 0)
  check('panel: a line the checkout does not hold yet (added elsewhere) is not drawn before admin has priced it', summaryLines(frozen, [...cart(1, 2), { variantId: 'c', quantity: 1 }]).length === 2)
  check('panel: a line with no variant (a link\'s) is never touched', same(summaryLines([{ variantId: null, quantity: 1, title: 'Shelf', lineCents: 1 }], []), [{ variantId: null, quantity: 1, title: 'Shelf', lineCents: 1, pending: false }]))
  const rows = (v: string[]) => ['Subtotal', 'Shipping', 'Tax', 'Total'].map((label, i) => ({ label, value: v[i], ...(i === 3 ? { strong: true } : {}) }))
  check('rows: while the order updates no figure of the old lines shows (a delivery with its option chosen)', same(rowsWhileOrderUpdates(rows(['$450.00', '$310.17', '$0.00', '$760.17'])).map((r) => r.value), ['Updating', 'Updating', 'Updating', 'Updating']))
  check('rows: words that ask for something else stay (no address yet; a pickup; nothing chosen)', same(rowsWhileOrderUpdates(rows(['$450.00', 'Enter your address', 'Calculated at the next step', '$450.00'])).map((r) => r.value), ['Updating', 'Enter your address', 'Calculated at the next step', 'Updating']) && same(rowsWhileOrderUpdates(rows(['$450.00', 'Free pickup', '$0.00', '$450.00'])).map((r) => r.value), ['Updating', 'Free pickup', 'Updating', 'Updating']) && same(rowsWhileOrderUpdates(rows(['$450.00', 'Choose a delivery option', 'Calculated at the next step', 'Not priced yet'])).map((r) => r.value), ['Updating', 'Choose a delivery option', 'Calculated at the next step', 'Not priced yet']))
  check('rows: free shipping is a price too, and the labels and the strong total are kept', rowsWhileOrderUpdates(rows(['$450.00', 'Free', '$0.00', '$450.00']))[1].value === 'Updating' && same(rowsWhileOrderUpdates(rows(['1', '2', '3', '4'])).map((r) => r.label), ['Subtotal', 'Shipping', 'Tax', 'Total']) && rowsWhileOrderUpdates(rows(['1', '2', '3', '4']))[3].strong === true && rowsWhileOrderUpdates([]).length === 0)

  // the presses
  check('step: plus and minus move by one; minus at 1 removes (0); never above 99', steppedQuantity(1, 1) === 2 && steppedQuantity(3, -1) === 2 && steppedQuantity(1, -1) === 0 && steppedQuantity(99, 1) === 99 && steppedQuantity(98, 1) === 99 && MAX_LINE_QUANTITY === 99)
  check('quiet: presses are gathered for about 400 ms, and a failed update waits 3 s for its own second try', EDIT_QUIET_MS === 400 && EDIT_RETRY_MS === 3000)
  check('failure: a call that did not get through is tried once more on its own, then given up; a refused cart is not asked again', afterSyncFailure('retry', 0) === 'again' && afterSyncFailure('retry', 1) === 'give_up' && afterSyncFailure('invalid', 0) === 'give_up')
  check('put back: the count goes back and a removed line returns, in the checkout\'s order', same(cartPutBack(cart(5, null), shown), cart(1, 2)) && same(cartPutBack([], shown), cart(1, 2)) && same(cartPutBack([...cart(1, 2)].reverse(), shown), cart(1, 2)))
  check('put back: a line the checkout does not hold (added elsewhere) is kept, after the checkout\'s own', same(cartPutBack([{ variantId: 'c', quantity: 4 }, ...cart(9, 2)], shown), [...cart(1, 2), { variantId: 'c', quantity: 4 }]))
  check('put back: after it the cart is what the checkout holds (the order is settled again), unless such a line remains', orderSettled({ link: false, stored: cartPutBack(cart(5, null), shown), shown, syncing: false, answeredSig: '', failed: true }) === 'ok' && orderSettled({ link: false, stored: cartPutBack([{ variantId: 'c', quantity: 4 }], shown), shown, syncing: false, answeredSig: '', failed: true }) === 'failed')
  check('put back: a link\'s line (no variant) is never put in the cart', same(cartPutBack(cart(1, null), [{ variantId: null, quantity: 1 }]), cart(1, null)))
  const offers = [{ id: 'n1', label: 'Ground' }, { id: 'n2', label: 'Two day' }]
  // the customer's delivery choice after an edit of the order (the lead's ruling on the review's A2)
  const ground = { id: 'n1', kind: 'carrier', label: 'Ground' }
  const twoDay = { id: 'n2', kind: 'carrier', label: 'Two day' }
  const after = (before: { kind: string; label: string } | null, offers: { id: string; kind: string; label: string }[], selectedId: string | null, link = false) => choiceAfterEdit({ link, before, offers, selectedId })
  check('choice: the second offer was chosen and is still offered: it is selected again, at its new price, and the page says the delivery was priced again', same(after({ kind: 'carrier', label: 'Two day' }, [ground, twoDay], 'n1'), { pickId: 'n2', notice: DELIVERY_KEPT }))
  check('choice: the choice is already the selected one: nothing to select, the same words', same(after({ kind: 'carrier', label: 'Ground' }, [ground, twoDay], 'n1'), { pickId: null, notice: DELIVERY_KEPT }) && same(after({ kind: 'carrier', label: 'Two day' }, [ground, twoDay], 'n2'), { pickId: null, notice: DELIVERY_KEPT }))
  check('choice: no longer offered: the first stays selected and the customer is asked to check', same(after({ kind: 'carrier', label: 'Overnight' }, [ground, twoDay], 'n1'), { pickId: null, notice: DELIVERY_REPRICED }))
  check('choice: the same name under another kind is not the same choice', same(after({ kind: 'freight', label: 'Two day' }, [ground, twoDay], 'n1'), { pickId: null, notice: DELIVERY_REPRICED }) && same(after({ kind: 'local_delivery', label: 'Ground' }, [ground, twoDay], 'n1'), { pickId: null, notice: DELIVERY_REPRICED }))
  check('choice: the same name twice: the selected one if it is among them, else the first of them', same(after({ kind: 'carrier', label: 'Ground' }, [twoDay, { ...ground, id: 'a' }, { ...ground, id: 'b' }], 'n2'), { pickId: 'a', notice: DELIVERY_KEPT }) && same(after({ kind: 'carrier', label: 'Ground' }, [{ ...ground, id: 'a' }, { ...ground, id: 'b' }], 'b'), { pickId: null, notice: DELIVERY_KEPT }))
  check('choice: no earlier choice (a pickup, nothing chosen yet): nothing selected, nothing said', same(after(null, [ground, twoDay], 'n1'), { pickId: null, notice: null }))
  check('choice: a link: nothing, whatever it held', same(after({ kind: 'fixed', label: 'Delivery' }, [{ id: 'f', kind: 'fixed', label: 'Delivery' }], 'f', true), { pickId: null, notice: null }) && same(after({ kind: 'carrier', label: 'Two day' }, [ground, twoDay], 'n1', true), { pickId: null, notice: null }))
  check('choice: no offers yet (they come with the address post): nothing yet', same(after({ kind: 'carrier', label: 'Two day' }, [], null), { pickId: null, notice: null }))
  // N8: the session's own email is the truth (admin takes the order's email from it)
  check('email: the session holds the one in the form, case and outer spaces aside; anything else, or none, does not', sessionEmailIs('a@b.co', 'a@b.co') && sessionEmailIs('a@b.co', '  A@B.co ') && sessionEmailIs('A@B.CO', 'a@b.co') && !sessionEmailIs('slip@b.co', 'a@b.co') && !sessionEmailIs(null, 'a@b.co') && !sessionEmailIs(undefined, 'a@b.co') && !sessionEmailIs('', '') && !sessionEmailIs('a@b.co', ''))
  check('email: the review\'s N8: the page synced the corrected email and the session holds the earlier slip: Pay is off at the view and refused at both looks', (() => { const on = sessionEmailIs('slip@b.co', 'right@b.co'); const v = payView({ ...base, emailOnSession: on }); const first = gate({ emailOnSession: on }); const second = gate({ emailOnSession: on, expectKey: key, delivery: 'ship', expect: { delivery: 'ship', facts: D } }); return !v.enabled && v.reason === EMAIL_UPDATING && !first.ok && first.message === EMAIL_UPDATING && !second.ok && second.message === EMAIL_UPDATING })())
  check('email: with the session holding the email on screen Pay is as before, and a missing contact is still said first', payView({ ...base, emailOnSession: sessionEmailIs('right@b.co', 'right@b.co') }).enabled && gate({ emailOnSession: true }).ok && payView({ ...base, contactOk: false, emailOnSession: false }).reason === 'Enter your name and email to continue.')
  // The proof's item 22: a refused press moved focus nowhere when the email was valid but not the form's
  const fields = ['email', 'name', 'phone', 'line1', 'city', 'state', 'postal_code'] as const
  check('focus: a refused press goes to the first field with a problem, in the form\'s order, and nowhere when there is none', fieldToFix({ order: fields, bad: ['city', 'name'], emailOff: false }) === 'name' && fieldToFix({ order: fields, bad: ['postal_code'], emailOff: false }) === 'postal_code' && fieldToFix({ order: fields, bad: [], emailOff: false }) === null)
  check('focus: an email that is valid but not the card form\'s is something to fix too: the press points at it', fieldToFix({ order: fields, bad: [], emailOff: true }) === 'email' && fieldToFix({ order: fields, bad: ['name', 'city'], emailOff: true }) === 'email')
  // N11: a press on an off Pay says the view's own reason; the email line only when the view had nothing against it
  check('email: a refused press says the view\'s reason first (nothing typed, a form still loading), never "Updating your email." there', (() => { const off = (reason: string) => gate({ view: { enabled: false, reason }, emailOnSession: false }); const a = off('Enter your name and email to continue.'); const b = off('Loading the payment form.'); return !a.ok && a.message === 'Enter your name and email to continue.' && !b.ok && b.message === 'Loading the payment form.' })())
  check('email: with an enabled view the live email is still asked, after the order and a call that is out', (() => { const live = gate({ emailOnSession: false }); const out = gate({ emailOnSession: false, updateOut: true }); const order = gate({ emailOnSession: false, order: 'updating' }); return !live.ok && live.message === EMAIL_UPDATING && !out.ok && out.message === 'One moment.' && !order.ok && order.message === ORDER_UPDATING })())
  // What the form holds can differ from the field only for a moment (Stripe's object keeps the email itself, no request
  // is made): while typing, on a new form, or when the email reached the field without a blur (autofill, N12)
  const mail = (o: Partial<Parameters<typeof emailStep>[0]>) => emailStep({ typed: 'right@b.co', valid: true, refused: false, sessionEmail: 'slip@b.co', idle: true, focused: false, sent: 0, ...o })
  check('email: valid, not the form\'s, nothing out, the field not focused: the page hands it to the form (N12: no blur needed)', mail({}) === 'send' && mail({ sessionEmail: null }) === 'send' && mail({ sessionEmail: undefined }) === 'send')
  check('email: not while it is the form\'s, not while something is out, not an invalid one, not one Stripe refused', mail({ sessionEmail: 'Right@b.co' }) === 'nothing' && mail({ idle: false }) === 'nothing' && mail({ valid: false }) === 'nothing' && mail({ refused: true }) === 'nothing')
  check('email: not while the customer is in the field (it is handed over when they leave it, never per keystroke)', mail({ focused: true }) === 'nothing')
  check('email: not without end: after the limit the page says so (N13), whatever else is going on, and a count started again sends again', mail({ sent: EMAIL_RESEND_LIMIT - 1 }) === 'send' && mail({ sent: EMAIL_RESEND_LIMIT }) === 'spent' && mail({ sent: EMAIL_RESEND_LIMIT, focused: true }) === 'spent' && mail({ sent: EMAIL_RESEND_LIMIT, idle: false }) === 'spent' && mail({ sent: EMAIL_RESEND_LIMIT, sessionEmail: 'right@b.co' }) === 'nothing' && mail({ sent: 0 }) === 'send' && EMAIL_RESEND_LIMIT >= 2)
  check('email: once the sends are spent Pay is off with what to do, said before the contact line; with a field still missing the contact line stands', (() => { const v = payView({ ...base, contactOk: false, emailSpent: true }); const p = gate({ view: { enabled: v.enabled, reason: v.reason } }); return !v.enabled && v.reason === EMAIL_NOT_SAVED && !p.ok && p.message === EMAIL_NOT_SAVED && payView({ ...base, contactOk: false, emailSpent: false }).reason === 'Enter your name and email to continue.' && payView({ ...base, emailSpent: false }).enabled })())
  // an older delivery pick that landed over a newer one
  const moved = (o: Partial<Parameters<typeof pickMoved>[0]>) => pickMoved({ lastPickedId: 'n2', drawnId: 'n1', offers: [ground, twoDay], idle: true, ...o })
  check('pick: the option drawn is not the one last picked, with nothing out: the customer is asked to check', moved({}) && DELIVERY_CHECK === 'Check your delivery choice.')
  check('pick: not while a call is out, not when it is the one picked, not with nothing picked or nothing drawn', !moved({ idle: false }) && !moved({ drawnId: 'n2' }) && !moved({ lastPickedId: null }) && !moved({ drawnId: null }))
  check('pick: not judged once the offers are new ones (the pick\'s id is no longer shown: the kept-choice rule speaks then)', !moved({ lastPickedId: 'old2' }))
  // Paid at the checkout page itself: only what was paid for leaves the cart, at once (a done tab closed early leaves no bought cart)
  const cartLine = (variantId: string, quantity: number) => ({ variantId, quantity })
  check('paid: the lines that were paid for leave the cart, all of it when that is all it held', same(cartAfterPaid([cartLine('a', 2), cartLine('b', 1)], [cartLine('a', 2), cartLine('b', 1)]), []))
  check('paid: a line added since (another tab, during a bank\'s challenge) stays, and so does what was added to a paid line', same(cartAfterPaid([cartLine('a', 2), cartLine('c', 1), cartLine('b', 1)], [cartLine('a', 2), cartLine('b', 1)]), [cartLine('c', 1)]) && same(cartAfterPaid([cartLine('a', 3)], [cartLine('a', 2)]), [cartLine('a', 1)]))
  check('paid: a count lowered since is simply gone, nothing paid leaves the cart as it is, and a line with no id takes nothing', same(cartAfterPaid([cartLine('a', 1)], [cartLine('a', 2)]), []) && same(cartAfterPaid([cartLine('a', 1), cartLine('b', 2)], []), [cartLine('a', 1), cartLine('b', 2)]) && same(cartAfterPaid([cartLine('a', 1)], [{ variantId: null, quantity: 5 }]), [cartLine('a', 1)]))
  // N4: said only when something was priced, and never as "kept" when the kept offer could not be selected
  check('choice: the same offers back (the same ids: a resend that priced nothing) says nothing and selects nothing', same(choiceAfterEdit({ link: false, before: { kind: 'carrier', label: 'Two day' }, offers: [ground, twoDay], selectedId: 'n2', idsBefore: ['n2', 'n1'] }), { pickId: null, notice: null }) && same(choiceAfterEdit({ link: false, before: { kind: 'carrier', label: 'Two day' }, offers: [ground, twoDay], selectedId: 'n1', idsBefore: ['o1', 'o2'] }), { pickId: 'n2', notice: DELIVERY_KEPT }) && same(choiceAfterEdit({ link: false, before: { kind: 'carrier', label: 'Two day' }, offers: [ground, twoDay], selectedId: 'n1', idsBefore: ['n1'] }), { pickId: 'n2', notice: DELIVERY_KEPT }))
  check('choice: the kept offer could not be selected again (Stripe refused it): the customer is asked to check, not told it was kept', choiceNoticeAfterPick({ pickId: 'n2', notice: DELIVERY_KEPT }, false) === DELIVERY_REPRICED && choiceNoticeAfterPick({ pickId: 'n2', notice: DELIVERY_KEPT }, true) === DELIVERY_KEPT && choiceNoticeAfterPick({ pickId: null, notice: DELIVERY_KEPT }, true) === DELIVERY_KEPT && choiceNoticeAfterPick({ pickId: null, notice: null }, true) === null && choiceNoticeAfterPick({ pickId: null, notice: DELIVERY_REPRICED }, true) === DELIVERY_REPRICED)
  check('choice: with no option named by admin, or one that is not offered, the first offer is the selected one', same(after({ kind: 'carrier', label: 'Two day' }, [ground, twoDay], null), { pickId: 'n2', notice: DELIVERY_KEPT }) && same(after({ kind: 'carrier', label: 'Ground' }, [ground, twoDay], 'gone'), { pickId: null, notice: DELIVERY_KEPT }))
  // a render that fails (the review's B4)
  {
    const boundary = readFileSync(join(__dirname, '..', 'app/checkout/error.tsx'), 'utf8')
    const pageSrc = readFileSync(join(__dirname, '..', 'components/checkout/CheckoutPage.tsx'), 'utf8')
    check('error page: the checkout and its done page have their own, with one heading and a full reload', /^'use client'/.test(boundary) && (boundary.match(/<h1 /g) ?? []).length === 1 && /onClick=\{\(\) => window\.location\.reload\(\)\}/.test(boundary) && !/reset\(/.test(boundary))
    check('error page: only the error\'s class is logged, never its message, its stack or its digest', (boundary.match(/console\.\w+\(/g) ?? []).length === 1 && /console\.error\('\[checkout\] the page failed', error instanceof Error \? error\.name : 'unknown'\)/.test(boundary) && !/error\.(message|stack|digest)/.test(boundary) && !boundary.includes('—'))
    check('error page: the total the button draws is read with guards, like the charge facts', /const total = session\?\.total\?\.total\?\.amount \?\? null/.test(pageSrc) && !/session\?\.total\.total/.test(pageSrc))
  }
  // a confirm that throws (the review's B3)
  check('confirm threw: an order or a payment being confirmed goes to the done page; anything else is said', afterConfirmThrew('order') === 'done' && afterConfirmThrew('confirming') === 'done' && (['open', 'expired', 'not_found', 'retry'] as const).every((kind) => afterConfirmThrew(kind) === 'say') && !CONFIRM_THREW.includes('—'))
  // an edit that makes admin replace the session (the review's A3)
  check('card line: said when the session was replaced and the customer had typed a card; never to one who had not, never when the form survived', cardLineAfterEdit({ formRebuilt: true, cardTyped: true }) && !cardLineAfterEdit({ formRebuilt: true, cardTyped: false }) && !cardLineAfterEdit({ formRebuilt: false, cardTyped: true }))
  check('card line: the words', CARD_AGAIN === 'Enter your card again. Your order changed.')
  check('no rate after an edit: watched only for a cart\'s delivery that was priced and came back with no offers', editMayLoseRates({ link: false, delivery: 'ship', shippingBefore: 'offers', offersInAnswer: 0 }) && !editMayLoseRates({ link: false, delivery: 'ship', shippingBefore: 'offers', offersInAnswer: 2 }) && !editMayLoseRates({ link: false, delivery: 'ship', shippingBefore: 'idle', offersInAnswer: 0 }) && !editMayLoseRates({ link: false, delivery: 'ship', shippingBefore: 'no_rates', offersInAnswer: 0 }) && !editMayLoseRates({ link: false, delivery: 'pickup', shippingBefore: 'offers', offersInAnswer: 0 }) && !editMayLoseRates({ link: true, delivery: 'ship', shippingBefore: 'offers', offersInAnswer: 0 }))
  check('no rate after an edit: the words name the quantity and end in the contact link', NO_RATES_FOR_QUANTITY.join('') === 'We could not price delivery for this many. Change the quantity or contact us.')
  check('copy: the new words are short sentences and have no em dash', [ORDER_UPDATING, ORDER_UPDATE_FAILED, DELIVERY_REPRICED, DELIVERY_KEPT, DELIVERY_CHECK, EMAIL_UPDATING, EMAIL_NOT_SAVED, CARD_AGAIN, NO_RATES_FOR_QUANTITY.join('')].every((w) => !w.includes('—') && w.split(/(?<=\.) /).every((sentence) => sentence.length < 60)))

  check('update: the new lines go through the card form\'s object; while it is loading the update waits', mayUpdateOrder({ hasActions: true, delivery: 'ship', shipping: 'offers', paymentFailed: false }) && !mayUpdateOrder({ hasActions: false, delivery: 'ship', shipping: 'offers', paymentFailed: false }) && !mayUpdateOrder({ hasActions: false, delivery: 'pickup', shipping: 'idle', paymentFailed: false }) && !mayUpdateOrder({ hasActions: false, delivery: 'ship', shipping: 'idle', paymentFailed: false }))
  check('update: with no form on the page (no rates, or it failed to load twice) the call goes straight to admin', mayUpdateOrder({ hasActions: false, delivery: 'ship', shipping: 'no_rates', paymentFailed: false }) && mayUpdateOrder({ hasActions: false, delivery: 'pickup', shipping: 'idle', paymentFailed: true }) && !mayUpdateOrder({ hasActions: false, delivery: 'pickup', shipping: 'no_rates', paymentFailed: false }))
  check('reprice: offers that came with the answer are the new price (admin held the address); a delivery with none has its address posted again; a pickup has nothing to price', !repriceAfterEdit({ delivery: 'ship', options: [{ id: 'n1' }] }) && repriceAfterEdit({ delivery: 'ship', options: [] }) && !repriceAfterEdit({ delivery: 'pickup', options: [] }))
  // the wiring (source: which state feeds which call; no function to extract)
  const src = readFileSync(join(__dirname, '../components/checkout/CheckoutPage.tsx'), 'utf8')
  const parts = readFileSync(join(__dirname, '../components/checkout/parts.tsx'), 'utf8')
  check('wiring: both looks of the press read the order fresh from the stored cart', /const firstLook = \(\) => pressGate\(\{ order: freshOrder\(\), /.test(src) && /const second = pressGate\(\{ order: freshOrder\(\), /.test(src) && /const freshOrder = \(\): OrderSettled => \{[\s\S]{0,300}stored: storedLines\(\)/.test(src))
  check('wiring: an edit on the page is refused while paying and for a link, by the handler itself', /if \(payingRef\.current \|\| linkRef\.current \|\| !current\.start \|\| current\.phase !== 'ready'\) return/.test(src) && /locked: paying \}/.test(src))
  check('wiring: a link\'s checkout gets no controls', /edit=\{linkView \|\| ps\.link \? undefined : \{ step: stepLine, remove: removeLine, locked: paying \}\}/.test(src) && /quantity=\{edit \? \(line\) => \(line\.variantId \? <QuantityControls/.test(parts))
  check('wiring: presses are gathered by one timer that calls the cart sync (no second path)', /syncTimer\.current = setTimeout\(\(\) => void syncCartRef\.current\(\), Math\.max\(quiet, syncRetryAt\.current - Date\.now\(\)\)\)/.test(src) && /const step = syncStep\(\{/.test(src) && /const judge = \(kind: StartResult\['kind'\], retries: number\) => syncOutcome\(\{/.test(src) && /const left = judge\(done\.value\.kind, force \? 1 : syncRetries\.current\)/.test(src))
  check('wiring: while the order updates, or the form holds another total, the rows read Updating; no offer is shown and none is applied on its own', /orderState === 'updating' \|\| !matches \? rowsWhileOrderUpdates\(sessionRows\) : sessionRows/.test(src) && /ps\.shipping === 'working' \|\| offersStale \|\| orderState === 'updating' \? \(/.test(src) && /if \(!actionsReady \|\| busy \|\| paying \|\| orderState !== 'ok'\) return/.test(src))
  check('wiring: a failed update says so in the order panel', /problem=\{editFailed \? ORDER_UPDATE_FAILED : null\}/.test(src) && /\{problem && <p role="alert"/.test(parts))

  // the cart sync's decision, as a function (what the page then only carries out)
  const step = (o: Partial<Parameters<typeof syncStep>[0]>) => syncStep({ link: false, force: false, ready: true, syncing: false, paying: false, otherUpdateOut: false, mayUpdate: true, stored: cart(2, 2), shown, answeredSig: '', ...o })
  check('sync: a cart that differs from the checkout is sent', step({}) === 'send')
  check('sync: never while a payment is being made, never while its own call is out, never before the page is ready', step({ paying: true }) === 'no' && step({ syncing: true }) === 'no' && step({ ready: false }) === 'no')
  check('sync: one update of the session at a time: it waits for an address being priced, an email, a delivery choice, a start', step({ otherUpdateOut: true }) === 'wait')
  check('sync: it waits for a card form that is still loading', step({ mayUpdate: false }) === 'wait')
  check('sync: paying wins over waiting (a waiting sync asks again every 400 ms; a payment must not be polled through)', step({ paying: true, otherUpdateOut: true }) === 'no')
  check('sync: the cart is what the checkout holds: nothing to send', step({ stored: cart(1, 2) }) === 'same')
  check('sync: a cart admin already answered for is not sent again', step({ answeredSig: cartSignature(cart(2, 2)) }) === 'no' && step({ answeredSig: cartSignature(cart(3, 2)) }) === 'send')
  check('sync: a link\'s checkout is never the cart, whatever the cart holds', step({ link: true }) === 'no' && step({ link: true, stored: [] }) === 'no')
  check('sync: a forced send (the repair, its Try again) goes out with the cart unchanged, also for a link, but still waits its turn and never during a payment', step({ force: true, stored: cart(1, 2) }) === 'send' && step({ force: true, link: true, stored: [] }) === 'send' && step({ force: true, otherUpdateOut: true }) === 'wait' && step({ force: true, paying: true }) === 'no')

  // what a sync's answer leaves to do
  const left = (o: Partial<Parameters<typeof syncOutcome>[0]>) => syncOutcome({ kind: 'retry', retries: 0, link: false, force: false, canPutBack: true, stored: cart(5, null), frozen: shown, ...o })
  check('sync answer: ok, empty, closed: nothing left to do', ['ok', 'empty', 'closed', 'not_found'].every((kind) => same(left({ kind: kind as never }), { again: false, putBack: null, failed: false })))
  check('sync answer: a call that did not get through is tried once more, with nothing put back yet', same(left({}), { again: 'timer', putBack: null, failed: false }))
  check('sync answer: the second failure puts the counts back and needs no button (the cart is the checkout\'s again)', same(left({ retries: 1 }), { again: false, putBack: cart(1, 2), failed: false }))
  check('sync answer: a refused cart is put back at once', same(left({ kind: 'invalid' }), { again: false, putBack: cart(1, 2), failed: false }))
  check('sync answer: a line the checkout does not hold stays in the cart, and the page says so with its button', same(left({ retries: 1, stored: [...cart(5, 2), { variantId: 'c', quantity: 1 }] }), { again: false, putBack: [...cart(1, 2), { variantId: 'c', quantity: 1 }], failed: true }))
  check('sync answer: a cart that cannot be written (the Shopify cart) is left alone, with the button', same(left({ retries: 1, canPutBack: false }), { again: false, putBack: null, failed: true }))
  check('sync answer: a forced send that failed says so (nothing to put back: the cart was never the problem)', same(left({ retries: 1, force: true, stored: cart(1, 2) }), { again: false, putBack: null, failed: true }))
  // N3: a forced send has no changed cart to arm its second try
  check('sync answer: a forced send that fails once is tried again by the page itself (`now`), a link\'s too', same(left({ force: true, stored: cart(1, 2) }), { again: 'now', putBack: null, failed: false }) && same(left({ force: true, link: true, stored: [], frozen: [{ variantId: null, quantity: 1 }] }), { again: 'now', putBack: null, failed: false }))
  check('sync answer: the timer is named only when the cart still differs (it is what arms it); a press undone meanwhile leaves nothing to send and nothing said', same(left({ stored: cart(1, 2) }), { again: false, putBack: null, failed: false }) && left({ stored: cart(5, 2) }).again === 'timer')
  check('sync answer: a refused cart is never tried again, forced or not', left({ kind: 'invalid', force: true, stored: cart(1, 2) }).again === false && left({ kind: 'invalid' }).again === false)
  check('sync answer: a link\'s failed send never reads or writes the cart', same(left({ retries: 1, link: true, force: true, stored: [], frozen: [{ variantId: null, quantity: 1 }] }), { again: false, putBack: null, failed: true }))
  // the review's A4 walked through the two functions: the first answer (5) lands while the cart holds 6
  check('sync (A4): after the first answer the cart still holds the later press, and the sync sends it', (() => { const after = cartAfterStart([{ variantId: 'a', quantity: 6 }], { lines: [{ variantId: 'a', quantity: 5 }], changes: [] } as never, [{ variantId: 'a', quantity: 5 }]); return same(after, [{ variantId: 'a', quantity: 6 }]) && step({ stored: after, shown: [{ variantId: 'a', quantity: 5 }], answeredSig: cartSignature([{ variantId: 'a', quantity: 5 }]) }) === 'send' })())

  // the card form's total is the total of what the page shows
  const match = (o: Partial<Parameters<typeof sessionMatchesOrder>[0]>) => sessionMatchesOrder({ unread: false, delivery: 'ship', preTaxCents: 76017, subtotalCents: 45000, sessionOptionId: 'r1', offers: [{ id: 'r1', amountCents: 31017 }, { id: 'r2', amountCents: 9900 }], ...o })
  check('session: a delivery: the pre-tax amount is the subtotal plus the offer drawn selected', match({}) && match({ sessionOptionId: 'r2', preTaxCents: 54900 }) && !match({ sessionOptionId: 'r2' }) && !match({ preTaxCents: 76018 }))
  check('session: a pickup is the subtotal alone, whatever option the session still names', match({ delivery: 'pickup', preTaxCents: 45000, sessionOptionId: null }) && !match({ delivery: 'pickup', preTaxCents: 76017 }) && !match({ delivery: 'pickup', preTaxCents: 76017, sessionOptionId: null }))
  check('session: a delivery before its address (no option on the session) is the subtotal alone', match({ preTaxCents: 45000, sessionOptionId: null, offers: [] }) && !match({ preTaxCents: 90000, sessionOptionId: null, offers: [] }))
  check('session: the review\'s A1: a pickup shows 2 (subtotal $900) and the form still holds the total for 1: never payable', !match({ delivery: 'pickup', preTaxCents: 45000, subtotalCents: 90000, sessionOptionId: null, offers: [] }))
  check('session: the late landing: the page shows 1 and the session holds 2 with its delivery: never payable', !match({ preTaxCents: 90000 + 31017, subtotalCents: 45000 }))
  check('session: a link: fixed shipping is an offer like any other, free shipping adds nothing, an invoice with no delivery is its subtotal', match({ preTaxCents: 100000 + 9500, subtotalCents: 100000, sessionOptionId: 'f', offers: [{ id: 'f', amountCents: 9500 }] }) && match({ preTaxCents: 100000, subtotalCents: 100000, sessionOptionId: 'free', offers: [{ id: 'free', amountCents: 0 }] }) && match({ delivery: 'pickup', preTaxCents: 69216, subtotalCents: 69216, sessionOptionId: null, offers: [] }) && !match({ preTaxCents: 100000, subtotalCents: 100000, sessionOptionId: 'f', offers: [{ id: 'f', amountCents: 9500 }] }))
  check('session: not judged while there is nothing to compare, or the session names an option the page does not show (Pay is off for that already)', match({ preTaxCents: null }) && match({ subtotalCents: null }) && match({ sessionOptionId: 'old', preTaxCents: 1 }))
  check('session: a session presented in another currency is not judged (its amounts are not admin\'s cents)', match({ currency: 'eur', preTaxCents: 1 }) && !match({ currency: 'usd', preTaxCents: 1 }) && !match({ currency: 'USD', preTaxCents: 1 }))
  check('session: tax is not part of the comparison (the pre-tax amount is the total minus exclusive tax)', match({ preTaxCents: factsOf({ total: { total: { minorUnitsAmount: 76017 + 6272 }, taxExclusive: { minorUnitsAmount: 6272 } } }).preTaxCents }))
  // a discount code: Stripe's own figure, by the rule admin checks a paid session with: pre-tax = subtotal - discount + the offer drawn
  const disc = (o: Partial<Parameters<typeof sessionMatchesOrder>[0]>) => match({ preTaxCents: 45000 - 4500 + 31017, discountCents: 4500, sessionSubtotalCents: 45000, ...o })
  check('discount: the right amount passes: a delivery, another offer, a pickup, a delivery before its address', disc({}) && disc({ sessionOptionId: 'r2', preTaxCents: 45000 - 4500 + 9900 }) && disc({ delivery: 'pickup', sessionOptionId: null, preTaxCents: 40500 }) && disc({ sessionOptionId: null, offers: [], preTaxCents: 40500 }))
  check('discount: an amount before tax that is not subtotal - discount + offer is refused (the full price, a cent off, the discount taken twice)', !disc({ preTaxCents: 76017 }) && !disc({ preTaxCents: 71518 }) && !disc({ preTaxCents: 71516 }) && !disc({ preTaxCents: 45000 - 9000 + 31017 }) && !disc({ delivery: 'pickup', sessionOptionId: null, preTaxCents: 45000 }))
  check('discount: with none the rule is the one of before, and a session that takes money off while naming no discount is refused', match({ discountCents: 0, sessionSubtotalCents: 45000 }) && !match({ discountCents: 0, sessionSubtotalCents: 45000, preTaxCents: 71517 }) && !match({ preTaxCents: 71517 }))
  check('discount: from 0 to the subtotal: above the subtotal and below 0 are refused, the whole subtotal passes', !disc({ discountCents: 45001, preTaxCents: 45000 - 45001 + 31017 }) && !disc({ discountCents: -1, preTaxCents: 45000 + 1 + 31017 }) && disc({ discountCents: 45000, preTaxCents: 31017 }))
  check('discount: the session\'s subtotal is the page\'s: another one is refused with or without a discount, and with a discount it must be known', !disc({ sessionSubtotalCents: 40500 }) && !disc({ sessionSubtotalCents: null }) && !disc({ sessionSubtotalCents: undefined }) && !match({ sessionSubtotalCents: 44999 }) && match({ sessionSubtotalCents: null }) && match({ sessionSubtotalCents: 45000 }))
  check('discount: one that cannot be read refuses Pay whatever else is known', [{}, { preTaxCents: null }, { subtotalCents: null }, { currency: 'eur' }, { sessionOptionId: 'old' }, { delivery: 'pickup' as const }].every((shape) => !match({ ...shape, discountCents: null })))
  check('discount: none on a link: any discount on a link\'s checkout refuses Pay, whatever else is known; a link without one is as before', !disc({ link: true }) && [{ preTaxCents: null }, { subtotalCents: null }, { currency: 'eur' }, { sessionOptionId: 'old' }, { discountCents: 1 }, { discountCents: -1 }].every((shape) => !disc({ ...shape, link: true })) && match({ link: true }) && match({ link: true, discountCents: 0, sessionSubtotalCents: 45000 }) && match({ link: true, delivery: 'pickup', preTaxCents: 69216, subtotalCents: 69216, sessionOptionId: null, offers: [] }))
  check('discount: the rule does not need shipping left alone: money Stripe took off shipping too is in its own figure', match({ discountCents: 4500 + 3102, sessionSubtotalCents: 45000, preTaxCents: 45000 + 31017 - 7602 }) && !match({ discountCents: 4500, sessionSubtotalCents: 45000, preTaxCents: 45000 + 31017 - 7602 }))
  check('discount: a wrong amount keeps Pay off at the view and is refused at both looks; the right one pays', (() => { const off = disc({ preTaxCents: 76017 }); const on = disc({}); const second = gate({ sessionMatches: off, expectKey: key, delivery: 'ship', expect: { delivery: 'ship', facts: D } }); return !off && on && payView({ ...base, sessionMatches: off }).reason === ORDER_UPDATING && !gate({ sessionMatches: off }).ok && !second.ok && payView({ ...base, sessionMatches: on }).enabled && gate({ sessionMatches: on }).ok })())
  check('discount: a session in another currency is not judged, as before (but a link or an unread discount still refuses)', disc({ currency: 'eur', preTaxCents: 1 }) && !disc({ currency: 'eur', link: true }) && !disc({ currency: 'eur', discountCents: null }))
  check('wiring: the view and both looks hand the match rule the session\'s own discount and subtotal, and whether this is a link', /const charge = chargeFacts\(session\)\s*const sessionFacts = \{ delivery, preTaxCents: charge\.preTaxCents, discountCents: charge\.discountCents, sessionSubtotalCents: charge\.sessionSubtotalCents, link: linkView !== null \|\| ps\.link, /.test(src) && /const liveCharge = chargeFacts\(live\)[\s\S]{0,200}return sessionMatchesOrder\(\{ unread: unreadRef\.current, delivery: current\.delivery, preTaxCents: liveCharge\.preTaxCents, discountCents: liveCharge\.discountCents, sessionSubtotalCents: liveCharge\.sessionSubtotalCents, link: linkRef\.current !== null, /.test(src))
  check('wiring: the press captures the live session\'s facts (the discount with them) before any await, and the gate reads them again after the start call', /const captured: Captured = \{[\s\S]{0,400}\.\.\.chargeFacts\(actions\.getSession\(\)\),\s*\}\s*const built = await buildStart\(delivery\)\s*const done = await throughSession\(\(\) => postStart\(built\.request\), START_RETRY\)[\s\S]{0,200}const gate = payGate\(captured, done\.value, chargeFacts\(actions\.getSession\(\)\)\)/.test(src))
  // the form could not read the session (a reread that failed, a call that never came back): nothing it shows is payable
  check('session unread: false in every shape, also where nothing else can be judged', [{}, { delivery: 'pickup' as const, preTaxCents: 45000, sessionOptionId: null }, { preTaxCents: null }, { subtotalCents: null }, { sessionOptionId: 'old' }, { currency: 'eur' }, { preTaxCents: 45000, sessionOptionId: null, offers: [] }].every((shape) => !match({ ...shape, unread: true })) && match({ unread: false }))
  check('session unread: Pay is off at the view and refused at both looks, and back when the form has read the session', (() => { const off = match({ unread: true }); const on = match({ unread: false }); const v = payView({ ...base, sessionMatches: off }); const first = gate({ sessionMatches: off }); const second = gate({ sessionMatches: off, expectKey: key, delivery: 'ship', expect: { delivery: 'ship', facts: D } }); return !v.enabled && v.reason === ORDER_UPDATING && !first.ok && !second.ok && payView({ ...base, sessionMatches: on }).enabled && gate({ sessionMatches: on }).ok })())
  check('pay view: a form that holds another total keeps Pay off with "Updating your order." and no amount, whatever else is ready', (() => { const v = payView({ ...base, sessionMatches: false }); return v.show && !v.enabled && v.reason === ORDER_UPDATING && v.label === 'Pay' })() && payView({ ...base, delivery: 'pickup', sessionMatches: false }).reason === ORDER_UPDATING && payView({ ...base, sessionMatches: true }).enabled)
  check('pay view: after the page\'s repairs failed the words are the failure\'s', payView({ ...base, sessionMatches: false, order: 'failed' }).reason === ORDER_UPDATE_FAILED)
  check('gate: both looks refuse a live session whose total is not the page\'s, before anything else', (() => { const g = gate({ sessionMatches: false }); const second = gate({ sessionMatches: false, expectKey: key, delivery: 'ship', expect: { delivery: 'ship', facts: D } }); return !g.ok && g.message === ORDER_UPDATING && !second.ok && second.message === ORDER_UPDATING })() && gate({ sessionMatches: true }).ok)
  check('gate: the first look refuses while any call that changes the session is out (an email, a delivery choice, a start)', (() => { const g = gate({ updateOut: true }); return !g.ok && g.message === 'One moment.' })() && gate({ updateOut: false }).ok)

  // a call that ran outside Stripe's wrapper: the form is made to read the session again
  check('reread: our call ran inside the wrapper and it answered success: nothing more', !rereadAfterUpdate({ ran: true, outcome: 'success' }))
  check('reread: the wrapper refused to run our call (it threw, or another update was out) and the page asked directly: read again', rereadAfterUpdate({ ran: false, outcome: 'threw' }) && rereadAfterUpdate({ ran: false, outcome: 'error' }) && rereadAfterUpdate({ ran: false, outcome: 'success' }))
  check('reread: the wrapper answered an error after our call ran (it gave up waiting): read again', rereadAfterUpdate({ ran: true, outcome: 'error' }) && rereadAfterUpdate({ ran: true, outcome: 'threw' }))
  check('reread: "no longer active" is not read again (the page starts over)', !rereadAfterUpdate({ ran: true, outcome: 'inactive' }) && !rereadAfterUpdate({ ran: false, outcome: 'inactive' }))
  check('repair: a total that disagrees with nothing in flight: read again, then send the order again', same([0, 1].map((tried) => healStep({ mismatch: true, idle: true, tried })), [{ do: 'reread', waitMs: HEAL_WAIT_MS, failed: false }, { do: 'resend', waitMs: HEAL_WAIT_MS, failed: false }]) && HEAL_WAIT_MS >= 1000)
  check('repair: after those two the page says so, and still reads again slowly a limited number of times (a connection that comes back)', same(healStep({ mismatch: true, idle: true, tried: 2 }), { do: 'reread', waitMs: HEAL_SLOW_MS, failed: true }) && same(healStep({ mismatch: true, idle: true, tried: 1 + HEAL_SLOW_TRIES }), { do: 'reread', waitMs: HEAL_SLOW_MS, failed: true }) && same(healStep({ mismatch: true, idle: true, tried: 2 + HEAL_SLOW_TRIES }), { do: 'nothing', waitMs: 0, failed: true }) && HEAL_SLOW_MS > HEAL_WAIT_MS)
  check('repair: never while something is out or a payment is being made (and the failure is not said while the resend is still trying), and nothing once they agree', healStep({ mismatch: true, idle: false, tried: 0 }).do === 'nothing' && same(healStep({ mismatch: true, idle: false, tried: 5 }), { do: 'nothing', waitMs: 0, failed: false }) && same(healStep({ mismatch: true, idle: false, tried: 2 }), { do: 'nothing', waitMs: 0, failed: false }) && same(healStep({ mismatch: false, idle: true, tried: 5 }), { do: 'nothing', waitMs: 0, failed: false }))
  // The failure line with its button goes when there is nothing left to repair (the proof's "Other 4": it stood beside an enabled Pay)
  const over = (o: Partial<Parameters<typeof failureOver>[0]>) => failureOver({ failed: true, sessionMatches: true, comparable: true, order: 'ok', idle: true, ...o })
  check('repair: the failure line goes once the card form\'s total is the page\'s again, the cart is the checkout\'s and nothing is out', over({}) && !over({ failed: false }))
  check('repair: it stays while the form still disagrees (or is unread), while the cart holds what the checkout does not, and while a call is out', !over({ sessionMatches: false }) && !over({ order: 'failed' }) && !over({ order: 'updating' }) && !over({ idle: false }))
  // N16: the match rule answers yes when it cannot judge (no session, no total, an option the page does not show): that is not agreement
  check('repair: the failure line stays while the page cannot compare the form with the order at all', !over({ comparable: false }) && over({ comparable: true }))
  const cmp = (o: Partial<Parameters<typeof sessionComparable>[0]>) => sessionComparable({ delivery: 'ship', preTaxCents: 101500, subtotalCents: 100000, sessionOptionId: 'n1', offers: [{ id: 'n1' }], currency: 'usd', ...o })
  check('repair: comparable means a total, a subtotal, dollars, and a chosen option that is one of the offers shown (or none chosen, or a pickup)', cmp({}) && cmp({ sessionOptionId: null }) && cmp({ delivery: 'pickup', sessionOptionId: 'gone' }) && cmp({ currency: null }) && !cmp({ preTaxCents: null }) && !cmp({ subtotalCents: null }) && !cmp({ currency: 'eur' }) && !cmp({ sessionOptionId: 'gone' }))
  check('repair: wherever the match rule only says yes because it cannot judge, the page is not comparable (the two rules agree)', ([{ preTaxCents: null }, { subtotalCents: null }, { currency: 'eur' }, { sessionOptionId: 'gone' }] as { preTaxCents?: null; subtotalCents?: null; currency?: string; sessionOptionId?: string }[]).every((o) => { const input = { delivery: 'ship' as const, preTaxCents: 999 as number | null, subtotalCents: 100000 as number | null, sessionOptionId: 'n1' as string | null, offers: [{ id: 'n1', amountCents: 1500 }], currency: 'usd' as string | null, ...o }; return sessionMatchesOrder({ ...input, unread: false }) && !sessionComparable(input) }))
  // Item 5's tail: the failure line stood until Try again was pressed, though the route was back
  check('repair: a return to the tab while the line stands sends the order again: as before while an edit waits (not forced), forced once the page\'s own repair has given up, and not in quick succession', retryOnReturn({ failed: true, gaveUp: false, sinceLastMs: 0 }) === 'send' && retryOnReturn({ failed: true, gaveUp: true, sinceLastMs: HEAL_SLOW_MS }) === 'force' && retryOnReturn({ failed: true, gaveUp: true, sinceLastMs: HEAL_SLOW_MS - 1 }) === 'no' && retryOnReturn({ failed: false, gaveUp: true, sinceLastMs: 1e9 }) === 'no' && retryOnReturn({ failed: false, gaveUp: false, sinceLastMs: 1e9 }) === 'no')
  check('wiring: the page\'s chain is the tested one, with the count, the idle hook and the stall marking the session unread', /turns\.current = createTurns\(\{\s*limitMs: TURN_LIMIT_MS,\s*onCount: \(delta\) => \{ sessionOut\.current \+= delta; dispatch\(\{ type: 'busy', on: delta === 1 \}\) \},\s*onIdle: \(\) => afterTurns\.current\(\),\s*onStalled: \(\) => markUnreadRef\.current\(true\),/.test(src) && /return turns\.current\.run\(link, onStall\)/.test(src))
  check('wiring: every line that calls admin or changes the session does it in a turn (each occurrence, not a count)', (() => {
    // (the page's very first start, before any session or card form exists, is the load effect's own: everything after it is in a turn)
    const lines = src.slice(src.indexOf('const recover = useCallback')).split('\n')
    const inTurn = (text: string) => /inTurn\(|throughSession\(/.test(text)
    const starts = lines.filter((l) => /postStart\(/.test(l) && !/^import|^\s*\/\//.test(l))
    const sdk = lines.filter((l) => /actions\.(updateEmail|updateShippingOption)\(/.test(l))
    const wrapper = lines.filter((l) => /runServerUpdate\(/.test(l) && !/^\s*(\/\/|\*)/.test(l))
    return starts.length >= 5 && starts.every(inTurn) && sdk.length === 2 && sdk.every(inTurn)
      // (an office order's address goes to its own route, by the same line and in the same turn)
      && /throughSession\(async \(\) => \{\s*got\.result = order \? await postOrderShipping\(order, shippingBody\(f\)\) : await postShipping\(id as string, shippingBody\(f\)\)/.test(src) && (src.match(/postShipping\(/g) ?? []).length === 1 && (src.match(/postOrderShipping\(/g) ?? []).length === 1
      // the wrapper itself is handed to the tested functions, and called directly only for the kept object's first read at load
      && wrapper.every((l) => /\(run\) => actions\.runServerUpdate\(run\)/.test(l) || /await loaded\.actions\.runServerUpdate\(async \(\) => null\)/.test(l))
  })())
  check('wiring: the form\'s reading of the session after an update is the tested function\'s answer, and reaches Pay through the tested check', /const update = sessionUpdate\(\{\s*runServerUpdate: actions \? \(run\) => actions\.runServerUpdate\(run\) : null,/.test(src) && /const done = await inTurn\(update\.run, update\.stalled\)/.test(src) && /if \(done\.unread !== null\) markUnread\(done\.unread\)/.test(src) && /const matches = sessionMatchesOrder\(\{ unread,/.test(src) && /return sessionMatchesOrder\(\{ unread: unreadRef\.current,/.test(src) && !/rereadAfterUpdate/.test(src))
  check('wiring: the session\'s email reaches the view from the session drawn and both looks from the live session', /emailOnSession: sessionEmailIs\(session\?\.email, email\),/.test(src) && /const freshEmail = \(\) => sessionEmailIs\(actionsRef\.current\?\.getSession\(\)\?\.email, emailRef\.current\)/.test(src) && /const firstLook = \(\) => pressGate\(\{[^\n]*emailOnSession: freshEmail\(\), /.test(src) && /const second = pressGate\(\{[^\n]*emailOnSession: freshEmail\(\), /.test(src) && /const step = emailStep\(\{ typed, valid: isEmail\(typed\), refused: emailRefused, sessionEmail, idle: !busy && !paying, focused: document\.activeElement === fieldRefs\.current\.email, sent: emailSent\.current\.n \}\)\s*setEmailSpent\(step === 'spent'\)\s*if \(step !== 'send'\) return\s*emailSent\.current\.n \+= 1\s*void syncEmail\(\)/.test(src) && /emailSpent: emailSpent && contactProblems\.length === 0,/.test(src) && /if \(emailSpent\) \{ emailSent\.current\.n = 0; setEmailTick\(\(t\) => t \+ 1\) \}/.test(src))
  check('wiring: a pick\'s error line goes when the drawn option changes (N9), and the moved-pick line follows the tested rule', /useEffect\(\(\) => \{ setPickError\(null\) \}, \[drawnId\]\)/.test(src) && /const pickHasMoved = pickMoved\(\{ lastPickedId: lastPicked\.current, drawnId, offers: ps\.offers, idle: !busy && !paying \}\)/.test(src) && /lastPicked\.current = id\s*const result = await inTurn\(\(\) => actions\.updateShippingOption\(id\)/.test(src) && !/const turn = useRef/.test(src))
  check('paid: the page does it before it leaves for the done page, for a cart only, with the stored checkout and the done page\'s mark (so the done page empties nothing more)', /const paidLeavesCart = \(paid: readonly \{ variantId: string \| null; quantity: number \}\[\], token: string\) => \{\s*if \(linkRef\.current \|\| !replaceLines\) return\s*paidOut\.current = true/.test(src) && /if \(linkRef\.current \|\| paidOut\.current\) return/.test(src) && /void replaceLines\(cartAfterPaid\(storedLines\(\), paid\)\)\s*forgetCheckout\(\)\s*window\.localStorage\.setItem\(CHECKOUT_KINDS_KEY, forgetCheckoutKind\(window\.localStorage\.getItem\(CHECKOUT_KINDS_KEY\), token\)\)/.test(src) && (src.match(/paidLeavesCart\(/g) ?? []).length === 1 && !/paidLeavesCart\(captured/.test(src))
  check('wiring: the page clears the line by that rule (and, after a Try again press, the order panel\'s line with it), and the return to the tab follows its rule', /const failureDone = failureOver\(\{ failed: syncFailed, sessionMatches: matches, comparable: actionsReady && session !== null && sessionComparable\(sessionFacts\), order: orderState, idle: !busy && !paying \}\)/.test(src) && /const matches = sessionMatchesOrder\(\{ unread, \.\.\.sessionFacts \}\)/.test(src) && /if \(!failureDone\) return\s*healGaveUp\.current = false\s*markSyncFailed\(false\)\s*if \(retryAsked\.current\) \{ retryAsked\.current = false; setEditFailed\(false\) \}/.test(src) && /const todo = retryOnReturn\(\{ failed: syncFailedRef\.current, gaveUp: healGaveUp\.current, sinceLastMs: Date\.now\(\) - returnRetryAt\.current \}\)/.test(src))
  check('wiring: every way from the page to the done page is the one tested exit (the note first): the confirm\'s two, a start answer of closed, an office order\'s "confirming", and the recovery', !/checkout\/done\?t=/.test(src) && !/PAID_HERE_KEY|paidHereNote/.test(src) && (src.match(/goDone\(/g) ?? []).length === 5 && /function goDone\(statusToken: string, lines: number, kind: CheckoutKind, bank = false\) \{\s*leaveForDone\(\{ statusToken, lines, kind, bank, store: \(key, value\) => window\.sessionStorage\.setItem\(key, value\), go: \(address\) => window\.location\.replace\(address\) \}\)/.test(src) && /paidLeavesCart\(paid, token\)\s*const kind = kindOfSource\(linkRef\.current\)\s*(?:\/\/[^\n]*\n\s*)?goDone\(token, paid\.length, kind, kind === 'order' && methodRef\.current === BANK_METHOD\)/.test(src) && /const leaves = kind === 'order' \? startLeaves\(result, kind\) : null\s*if \(leaves\) \{\s*if \(leaves\.to === 'receipt'\) \{ window\.location\.replace\(receiptHref\(leaves\.statusToken\)\); return false \}\s*rememberKind\(leaves\.statusToken, kind\)\s*goDone\(leaves\.statusToken, psRef\.current\.start\?\.lines\.length \?\? 0, kind\)\s*return false/.test(src) && (src.match(/leaveAsPaid\(captured\.order\?\.lines \?\? \[\], token, paidWith\)/g) ?? []).length === 2 && /if \(result\.kind === 'closed' && result\.statusToken\) \{\s*rememberKind\(result\.statusToken, asLink \? 'link' : 'cart'\)\s*(?:\/\/[^\n]*\n\s*)?goDone\(result\.statusToken, psRef\.current\.start\?\.lines\.length \?\? 0, asLink \? 'link' : 'cart'\)/.test(src) && /if \(status\.kind === 'order' \|\| status\.kind === 'confirming'\) \{\s*goDone\(token, psRef\.current\.start\?\.lines\.length \?\? 0, kindOfSource\(linkRef\.current\)\)/.test(src))
  check('wiring: a refused press finds its field by the tested rule', /const first = fieldToFix\(\{ order, bad: \[\.\.\.contactProblems, \.\.\.addressProblemsNow\], emailOff: isEmail\(emailRef\.current\.trim\(\)\) && !freshEmail\(\) && \(emailSpent \|\| !updateOut\(\)\) \}\)/.test(src))
  check('wiring: the done page reads the note for its own token and hands it to the view', (() => { const doneSrc = readFileSync(join(__dirname, '../components/checkout/DonePage.tsx'), 'utf8'); return /const note = readPaidHere\(window\.sessionStorage\.getItem\(PAID_HERE_KEY\), token\); paidHere = note !== null; bankPaid = note\?\.bank === true/.test(doneSrc) && /const next = doneView\(answer, elapsed, paidHere, \{ order: kind === 'order', bank: bankPaid \}\)/.test(doneSrc) })())
  check('wiring: the confirm is made through the tested function (admin is asked before a throw is told)', /const confirmed = await confirmOrAsk\(\{\s*confirm: \(\) => actions\.confirm\(\{ redirect: 'if_required' \}\),\s*status: \(\) => getStatus\(token\),/.test(src) && /if \(confirmed\.threw\) \{ setPayError\(CONFIRM_THREW\); return \}/.test(src) && /if \(confirmed\.then === 'done'\) \{\s*leaving = true\s*leaveAsPaid\(/.test(src) && (src.match(/actions\.confirm\(/g) ?? []).length === 1)
  check('wiring: only an edit\'s own timer retry raises the retry count; a forced send makes its second try in the same call (N3)', /if \(judge\(done\.value\.kind, 0\)\.again === 'now'\) \{\s*await new Promise\(\(resolve\) => setTimeout\(resolve, EDIT_RETRY_MS\)\)/.test(src) && /if \(left\.again === 'timer'\) \{[^}]*syncRetries\.current \+= 1/.test(src) && (src.match(/syncRetries\.current \+= 1/g) ?? []).length === 1)
  check('wiring: the count is read by the cart sync, the address post and the first look', /otherUpdateOut: shippingBusy\.current \|\| current\.busy > 0 \|\| sessionOut\.current > 0/.test(src) && /if \(sessionOut\.current > 0\) \{ addressOwed\.current = addressOwed\.current \|\| force; addressWaiting\.current = true; return null \}/.test(src) && /const updateOut = \(\) => sessionOut\.current > 0 \|\| syncing\.current \|\| shippingBusy\.current/.test(src) && /const firstLook = \(\) => pressGate\(\{ order: freshOrder\(\), sessionMatches: freshMatch\(\), updateOut: updateOut\(\), /.test(src) && /const second = pressGate\(\{ order: freshOrder\(\), sessionMatches: freshMatch\(\), /.test(src))
  check('wiring: every address ask goes through the one gate (one post at a time, a forced one kept and made when that one has returned: B8, N6), and the post is called from nowhere else', /asks\.current = createAddressAsks\(\{\s*run: \(forced\) => postAddressRunRef\.current\(forced\),\s*formKey: \(\) => \(addressComplete\(formRef\.current\) \? addressKey\(formRef\.current\) : null\),/.test(src) && /return asks\.current\n/.test(src) && /await addressGate\(\)\.ask\(force\)/.test(src) && !/postAddressRun\(/.test(src) && (src.match(/postAddressRunRef\.current\(/g) ?? []).length === 1 && !/addressRunning|addressAgain/.test(src) && !/setTimeout\(\(\) => void postAddress\(true\), 0\)/.test(src))
  check('wiring: the form dropped for "no rates" is known to the post before the page has drawn it, and forgotten when an address prices, a form loads or a session starts', /phase: psRef\.current\.phase, droppedForNoRates: droppedForNoRates\.current \}\)\) return null/.test(src) && /actionsRef\.current = null\s*droppedForNoRates\.current = true/.test(src) && /if \(result\.kind === 'offers'\) \{ setNoRatesByEdit\(false\); droppedForNoRates\.current = false \}/.test(src) && /actionsRef\.current = loaded\.actions\s*droppedForNoRates\.current = false/.test(src) && (src.match(/droppedForNoRates\.current = false/g) ?? []).length === 3 && (src.match(/droppedForNoRates\.current = true/g) ?? []).length === 1)
  check('wiring: the post answers with the address it asked, and an address changed while it was out is asked by the gate, never from inside the post', /const postAddressRun = useCallback\(async \(force = false\): Promise<string \| null> => \{/.test(src) && /force = false\s*asked = key\s*shippingBusy\.current = true/.test(src) && !/nothing changed while we waited/.test(src) && /postedKeyRef\.current = key \/\/[^\n]*\n\s*return asked\s*\}/.test(src))
  check('wiring: a waiting retry is dropped only by a post that is really made (a field left with nothing changed does not lose it)', /if \(!force && key === postedKeyRef\.current\) return asked\s*if \(retryTimer\.current\) \{ clearTimeout\(retryTimer\.current\); retryTimer\.current = null \}/.test(src))
  check('wiring: an edit waits for the pause, a field left asks on the next tick, and nothing posts straight from a keystroke or a blur', /editedAt\.current = Date\.now\(\)/.test(src) && /if \(addressComplete\(next\)\) askLater\(ADDRESS_PAUSE_MS, \(\) => void postAddress\(\)\)/.test(src) && /persist\(\)\s*\/\/[^\n]*\n\s*askLater\(0, \(\) => void postAddress\(\)\)\s*\}/.test(src) && !/DEBOUNCE_MS/.test(src) && /sinceEditMs: \(\) => Date\.now\(\) - editedAt\.current,\s*later: askLater,/.test(src))
  check('wiring: the State list is told to the gate by the focus (open or not) and by a choice made on it since it got the focus; leaving it starts the pause and asks like any field', /onState: \(\) => document\.activeElement === fieldRefs\.current\.state,\s*stateChanged: \(\) => stateChosen\.current,\s*sinceEditMs:/.test(src) && /<div className="md:col-span-2" onFocus=\{\(\) => \{ stateChosen\.current = false \}\}>\s*<StateSelect ref=\{setField\('state'\) as never\} value=\{form\.state\}\s*onChange=\{\(v\) => \{ stateChosen\.current = document\.activeElement === fieldRefs\.current\.state; edit\(\{ state: v \}\);/.test(src) && /onBlur=\{\(\) => \{ editedAt\.current = Date\.now\(\); flushAddress\('state'\) \}\}/.test(src) && (src.match(/stateChosen\.current = /g) ?? []).length === 2)
  check('wiring (U-1): an edit that drops a waiting retry owes its ask to the gate, and a retry that fires is no longer waiting', /if \(retryTimer\.current\) \{ clearTimeout\(retryTimer\.current\); retryTimer\.current = null; addressGate\(\)\.owe\(\) \}/.test(src) && /retryTimer\.current = setTimeout\(\(\) => \{ retryTimer\.current = null; void postAddressRef\.current\(true\) \}, wait\)/.test(src) && (src.match(/addressGate\(\)\.owe\(\)/g) ?? []).length === 1)
  check('wiring (M-3): a press on Pay makes a forced ask the gate still holds, before its first look, for a delivery only', /if \(psRef\.current\.delivery === 'ship' && addressGate\(\)\.owed\(\)\) void addressGate\(\)\.ask\(false, true\)\s*const first = firstLook\(\)/.test(src) && (src.match(/\.ask\(false, true\)/g) ?? []).length === 1)
  check('wiring: the fields of the address are its own box, the name and the phone (they are sent with it)', /return at !== null && \(at === fieldRefs\.current\.name \|\| at === fieldRefs\.current\.phone \|\| addressBox\.current\?\.contains\(at\) === true\)/.test(src) && /<fieldset ref=\{addressBox\} className="min-w-0">/.test(src))
  check('wiring: the "no rates" sentence is drawn for the address in the form only; for one changed since, the page says it is looking', /const noRates = noRatesFace\(\{ shipping: ps\.shipping, formKey: addressComplete\(form\) \? addressKey\(form\) : null, postedKey \}\)/.test(src) && /\{delivery === 'ship' && noRates === 'said' && \(\s*<Step title="Delivery choice" id="step-choice">\s*<p role="alert"/.test(src) && /\{delivery === 'ship' && noRates === 'finding' && \(\s*<Step title="Delivery choice" id="step-choice">\s*<p aria-live="polite"[^>]*>Finding delivery options\.\.\.<\/p>/.test(src) && (src.match(/We couldn&apos;t price shipping to this address/g) ?? []).length === 1 && !/ps\.shipping === 'no_rates' && \(/.test(src))
  check('wiring: a stopped press that applied an answer posts this form\'s address again, unforced, once the press has ended (B7)', /repost = gate\.apply === true/.test(src) && /if \(!leaving\) setPaying\(false\)\s*\/\/[^\n]*\n\s*if \(repost && !leaving\) void postAddress\(\)/.test(src))
  check('wiring: the card line is by the payment box, and goes when the customer types (the form\'s change event) or the form is complete', /\{cardAgain && !paymentFailed && <p role="status"[^>]*>\{CARD_AGAIN\}<\/p>\}/.test(src) && /mountPayment\(entry, paymentContainer, \(empty, method\) => \{\s*cardTyped\.current = !empty\s*if \(!empty\) setCardAgain\(false\)/.test(src) && /if \(canConfirmNow\) setCardAgain\(false\)/.test(src))
  check('wiring: the form\'s change event carries only whether it is empty and the chosen method\'s type name (never a field\'s value, never the billing details)', /const heard = \(event: \{ empty: boolean; value\?: \{ type\?: string \} \}\) => onInput\?\.\(event\.empty, typeof event\.value\?\.type === 'string' \? event\.value\.type : undefined\)/.test(readFileSync(join(__dirname, '..', 'lib/stripeCheckoutClient.ts'), 'utf8')) && !/billingDetails|payment_method/.test(readFileSync(join(__dirname, '..', 'lib/stripeCheckoutClient.ts'), 'utf8')) && /methodRef\.current = method \?\? null/.test(src) && (src.match(/methodRef\.current/g) ?? []).length === 2)
  check('wiring: only the admin cart can put lines back (the Shopify cart is untouched)', /replaceLines\?: /.test(readFileSync(join(__dirname, '../context/cartContextValue.ts'), 'utf8')) && !/replaceLines/.test(readFileSync(join(__dirname, '../context/CartContext.tsx'), 'utf8')))
}

// the placeholders while a page loads (source: these are about what is drawn, not a decision)
{
  const read = (f: string) => readFileSync(join(__dirname, '..', f), 'utf8')
  const page = read('components/checkout/CheckoutPage.tsx')
  const skeleton = read('components/checkout/skeleton.tsx')
  const done = read('components/checkout/DonePage.tsx')
  // Every string that pulses also stops the pulse for reduced motion: each one is looked at on its own
  const pulsesStop = (source: string) => { const all = source.match(/animate-pulse/g) ?? []; const inStrings = source.match(/["'`][^"'`\n]*animate-pulse[^"'`\n]*["'`]/g) ?? []; return inStrings.length === all.length && inStrings.every((text) => text.includes('motion-reduce:animate-none')) }
  check('skeleton: the loading checkout is the wide frame with the placeholders, busy, and says so in hidden words', /if \(ps\.phase === 'loading'\) \{[\s\S]{0,200}<Shell wide>\s*<div aria-busy="true">\s*<p role="status" className="sr-only">Loading your checkout<\/p>[\s\S]{0,600}<CheckoutSkeleton link=\{linkPage\} lines=\{/.test(page))
  check('skeleton: one frame for every state, so the heading never moves (no narrow frame of its own)', /<div className="mx-auto max-w-6xl px-4 py-8 md:px-8 md:py-12">\s*<h1 /.test(page) && !/max-w-xl'\}/.test(page) && /\{wide \? children : <div className="max-w-xl">\{children\}<\/div>\}/.test(page))
  check('skeleton: the placeholder has the page\'s own two columns and is hidden from assistive tech', /<div aria-hidden="true" className="grid gap-y-10 lg:grid-cols-\[minmax\(0,1fr\)_400px\] lg:gap-x-14">/.test(skeleton) && /className="grid gap-y-10 lg:grid-cols-\[minmax\(0,1fr\)_400px\] lg:gap-x-14"/.test(page))
  check('skeleton: every pulse stops with prefers-reduced-motion', (skeleton.match(/animate-pulse/g) ?? []).length === 1 && /const pulse = 'animate-pulse motion-reduce:animate-none'/.test(skeleton) && pulsesStop(done) && pulsesStop(page) && pulsesStop(read('components/checkout/parts.tsx')) && pulsesStop(read('components/checkout/OrderView.tsx')) && !pulsesStop('<i className="h-2 animate-pulse" /><b className="animate-pulse motion-reduce:animate-none" />'))
  check('skeleton: no black rule or hard box in it', !/border-squarage-black|border-black|border-2/.test(skeleton))
  check('skeleton: the done page waits as placeholders, busy, with Confirming your payment in words', /<div aria-busy="true">\s*<p role="status"/.test(done) && /<Waiting words="Confirming your payment\.\.\." shown/.test(done) && /<OrderSkeleton lines=\{lines\} \/>/.test(done))
  check('skeleton: the payment box shows its placeholder only until Stripe puts something there', /\{!formInPlace && !paymentFailed && <GhostPayment /.test(page) && /setFormInPlace\(container\.childElementCount > 0\)/.test(page))
}

// copy rule: no em dashes in customer-facing words
{
  const src = readFileSync(join(__dirname, '../lib/checkoutPage.ts'), 'utf8')
  check('copy: no em dash in the page logic', !src.includes('—'))
  check('lib/checkoutPage.ts uses no window, localStorage, React or process.env', !/\bwindow\b|localStorage|from 'react'|process\.env/.test(src.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')))
}

// --- a discount code: the box of a cart's checkout ---
{
  const src = readFileSync(join(__dirname, '../components/checkout/CheckoutPage.tsx'), 'utf8')
  const parts = readFileSync(join(__dirname, '../components/checkout/parts.tsx'), 'utf8')
  const lib = readFileSync(join(__dirname, '../lib/checkoutPage.ts'), 'utf8')
  const m = (amount: string, minor: number) => ({ amount, minorUnitsAmount: minor })
  // a session with a 10% code on $450.00 of goods and a $310.17 delivery
  const sess = (discountMinor: number, extra: Record<string, unknown> = {}) => ({
    total: { subtotal: m('$450.00', 45000), discount: m(`$${(discountMinor / 100).toFixed(2)}`, discountMinor), shippingRate: m('$310.17', 31017), taxExclusive: m('$59.01', 5901), total: m('$774.18', 77418) },
    tax: { status: 'ready' },
    discountAmounts: discountMinor > 0 ? [{ ...m(`$${(discountMinor / 100).toFixed(2)}`, discountMinor), displayName: 'Welcome', promotionCode: 'WELCOME10-ABC123', percentOff: 10, recurring: null }] : null,
    ...extra,
  })

  // the words, as ruled
  check('words: the field, the button, the applied line, the refusal, the remove control and the row are the ones ruled', DISCOUNT_LABEL === 'Discount code' && DISCOUNT_APPLY === 'Apply' && DISCOUNT_APPLIED === 'Code applied.' && DISCOUNT_REFUSED === "That code doesn't work." && DISCOUNT_REMOVE === 'Remove' && DISCOUNT_ROW === 'Discount')
  check('words: the two lines for a call that never answered are short and plain', DISCOUNT_NOT_CHECKED === 'We could not check that code. Try again.' && DISCOUNT_NOT_REMOVED === 'We could not remove the code. Try again.' && [DISCOUNT_NOT_CHECKED, DISCOUNT_NOT_REMOVED, DISCOUNT_REFUSED, DISCOUNT_APPLIED].every((w) => !/[\u2014\u2013;]/.test(w) && w.length < 45))

  // the typed string and the prefill
  check('typed: what goes to Stripe is the typed string without the spaces around it; nothing typed is no call', typedCode('  WELCOME10-ABC123 ') === 'WELCOME10-ABC123' && typedCode('welcome10-abc123') === 'welcome10-abc123' && typedCode('') === null && typedCode('   ') === null && (typedCode('x'.repeat(200)) as string).length === MAX_CODE_LENGTH)
  check('prefill: only a plain code fills the field (letters, digits, - and _), never admin\'s PENDING', prefillCode(' WELCOME10-ABC123 ') === 'WELCOME10-ABC123' && prefillCode('SPRING_5') === 'SPRING_5' && [null, undefined, '', ' ', 'PENDING', 'pending', 'a b', '<script>', 'a&b=c', 'x'.repeat(65), 'caf\u00e9', 'a/b', 'a"b'].every((raw) => prefillCode(raw) === null))
  check('prefill: the code that came in the address goes before the popup\'s; a bad one falls back; none is an empty field', startingCode('FROMLINK1', 'FROMPOPUP') === 'FROMLINK1' && startingCode(null, 'FROMPOPUP') === 'FROMPOPUP' && startingCode('<bad>', 'FROMPOPUP') === 'FROMPOPUP' && startingCode('PENDING', null) === '' && startingCode(null, null) === '' && startingCode(undefined, undefined) === '')
  check('prefill: the popup\'s key is the one the popup writes', POPUP_CODE_KEY === 'email_popup_discount_code' && new RegExp(`STORAGE_KEY_DISCOUNT = '${POPUP_CODE_KEY}'`).test(readFileSync(join(__dirname, '../context/EmailCaptureContext.tsx'), 'utf8')))
  // site:M2: a code sitting in the box (from the welcome email's link, or the popup's) is not applied until Apply is pressed.
  // One line under the box says so, in the ruled words. It shows only while the box holds a code that is not applied and
  // no call is out; it goes when the code is applied, refused (the field is cleared) or cleared.
  {
    type Hint = (i: { field: string; applied: boolean; working: boolean; owed: boolean; unchecked: boolean; note: string | null }) => string | null
    const hintOf = (pagePure as unknown as { applyHint?: Hint }).applyHint
    const hint = (o: Partial<Parameters<Hint>[0]> = {}) => (hintOf ? hintOf({ field: 'WELCOME10-ABC123', applied: false, working: false, owed: false, unchecked: false, note: null, ...o }) : undefined)
    check('hint (M2): a box that holds a code that is not applied says "Press Apply to use this code."', hint() === 'Press Apply to use this code.' && (pagePure as unknown as { DISCOUNT_PRESS_APPLY?: string }).DISCOUNT_PRESS_APPLY === 'Press Apply to use this code.' && hint({ field: ' a ' }) === 'Press Apply to use this code.')
    check('hint (M2): nothing for an empty box (a cleared one, or a refused code, which clears the field) and nothing once the code is applied', hint({ field: '' }) === null && hint({ field: '   ' }) === null && hint({ applied: true }) === null)
    check('hint (M2): nothing while a call is out: the box\'s own Apply or Remove, or the page\'s own re-apply of the code', hint({ working: true }) === null && hint({ owed: true }) === null)
    check('hint (M2): nothing beside another line of the box (a note already says what to do; a code the page could not check has its own words)', hint({ note: DISCOUNT_NOT_CHECKED }) === null && hint({ note: DISCOUNT_REFUSED }) === null && hint({ unchecked: true }) === null)
    check('hint (M2): a refused code ends with no hint: the customer\'s own Apply leaves the code under "That code doesn\'t work." (the note speaks), the page\'s re-apply clears the field', (() => { const own = afterCodeCall({ code: 'A1', again: false, outcome: 'refused', secret: 's1', memory: null }); const again = afterCodeCall({ code: 'A1', again: true, outcome: 'refused', secret: 's2', memory: { code: 'A1', secret: 's1' } }); return own.note === DISCOUNT_REFUSED && hint({ field: own.field ?? 'A1', note: own.note }) === null && again.field === '' && hint({ field: again.field ?? 'A1', note: null }) === null })())
    check('hint (M2): the page asks the one rule and the box draws its answer as a plain line (not an alert, not red), named for the field', /hint=\{applyHint\(\{ field: codeInput, applied: discount\.applied, working: codeWorking, owed: codeNow\.owed, unchecked: codeNow\.unchecked, note: codeNote \}\)\}/.test(src) && /\{!applied && hint && <p id=\{`\$\{id\}-hint`\} className="mt-1\.5 text-sm text-squarage-black\/70">\{hint\}<\/p>\}/.test(parts) && /aria-describedby=\{codeFieldDescribedBy\(id, hint\)\}/.test(parts) && !/Press Apply/.test(parts) && !/Press Apply/.test(src))
  }
  // site:M3: the popup's stored code is spent once an order was paid with it (admin switches a welcome code off). Left in the
  // browser it prefilled every later checkout with a dead code. It is removed when the paid order leaves for the done page:
  // only that code, only for a cart's order, and never written here.
  {
    const spent = (pagePure as unknown as { popupCodeSpent?: (stored: string | null | undefined, paidWith: string | null | undefined) => boolean }).popupCodeSpent
    check('popup code (M3): it is spent when the order was paid with that code, however either is cased or spaced', typeof spent === 'function' && spent('WELCOME10-ABC123', 'WELCOME10-ABC123') && spent('welcome10-abc123', 'WELCOME10-ABC123') && spent(' WELCOME10-ABC123 ', 'welcome10-abc123'))
    check('popup code (M3): it stays when the order was paid with another code or with none, and when nothing usable is stored', typeof spent === 'function' && !spent('WELCOME10-ABC123', 'SPRING5') && !spent('WELCOME10-ABC123', null) && !spent('WELCOME10-ABC123', '') && !spent(null, 'WELCOME10-ABC123') && !spent('', '') && !spent('PENDING', 'PENDING') && !spent('a code with spaces', 'a code with spaces'))
    check('popup code (M3): the page removes it as a paid cart\'s order leaves, with the code the session was paid with; never for a link, never written', /const leaveAsPaid = \(paid: readonly \{ variantId: string \| null; quantity: number \}\[\], token: string, paidWith: string \| null\) => \{/.test(src) && /if \(!linkRef\.current && popupCodeSpent\(window\.localStorage\.getItem\(POPUP_CODE_KEY\), paidWith\)\) window\.localStorage\.removeItem\(POPUP_CODE_KEY\)/.test(src) && (src.match(/leaveAsPaid\(captured\.order\?\.lines \?\? \[\], token, paidWith\)/g) ?? []).length === 2 && (src.match(/leaveAsPaid\(/g) ?? []).length === 2 && !/setItem\([^)]*POPUP_CODE_KEY/.test(src))
    check('popup code (M3): the code it was paid with is the session\'s own at the press (Stripe\'s name for it, else the one the page applied), and none when the session holds no discount', /const paidWith = paidCodeOf\(\{ session: \(\) => actions\.getSession\(\), remembered: rememberedCode\.current\?\.code \?\? null \}\)/.test(src) && /export function paidCodeOf\(i: \{ session: \(\) => DiscountSessionLike; remembered: string \| null \}\): string \| null \{\s*try \{\s*const held = sessionDiscount\(i\.session\(\)\)\s*return held\.applied \? held\.code \?\? i\.remembered \?\? null : null\s*\} catch \{\s*return null\s*\}\s*\}/.test(readFileSync(join(__dirname, '../lib/checkoutPage.ts'), 'utf8')))
  }
  check('prefill: the page fills the field from the two places and applies nothing: the only calls are Apply, Remove and the one effect', /setCodeInput\(startingCode\(window\.sessionStorage\.getItem\(ARRIVED_CODE_KEY\), window\.localStorage\.getItem\(POPUP_CODE_KEY\)\)\)/.test(src) && (src.match(/startingCode\(/g) ?? []).length === 1 && (src.match(/changeCode\(/g) ?? []).length === 3 && /const applyCode = \(\) => \{ const code = typedCode\(codeInput\); if \(code !== null\) void changeCode\(code\) \}/.test(src) && /const removeCode = \(\) => void changeCode\(null\)/.test(src) && /if \(now\.do === 'apply' && now\.code !== null\) void changeCode\(now\.code, true\)/.test(src))
  check('prefill: the code that came in the address is dropped once a code is applied here, and read from nowhere else', afterCodeCall({ code: 'A1', again: false, outcome: 'done', secret: 's1', memory: null }).forgetArrival && !afterCodeCall({ code: null, again: false, outcome: 'done', secret: 's1', memory: null }).forgetArrival && (['refused', 'failed', 'inactive'] as const).every((outcome) => !afterCodeCall({ code: 'A1', again: false, outcome, secret: 's1', memory: null }).forgetArrival) && /if \(step\.forgetArrival\) \{ try \{ window\.sessionStorage\.removeItem\(ARRIVED_CODE_KEY\) \}/.test(src) && (src.match(/ARRIVED_CODE_KEY/g) ?? []).length === 3 && ARRIVED_CODE_KEY === 'squarage_discount_arrival')

  // what the session holds
  check('session discount: Stripe\'s figure, its own string and the code it names', same(sessionDiscount(sess(4500)), { applied: true, cents: 4500, amount: '$45.00', code: 'WELCOME10-ABC123' }))
  check('session discount: none on a session without one, on no session, and for a figure that is no whole number above 0', [sess(0), null, undefined, {}, { total: {} }, { total: { discount: null } }, { total: { discount: m('$0.00', 0) }, discountAmounts: [] }, { total: { discount: { amount: '$1.00', minorUnitsAmount: NaN } } }, { total: { discount: m('-$5.00', -500) } }].every((session) => { const d = sessionDiscount(session as never); return !d.applied && d.cents === 0 && d.code === null }))
  check('session discount: a discount Stripe lists counts as applied even at $0.00; a code that is an id is not shown; a discount with no code has none', sessionDiscount(sess(0, { discountAmounts: [{ promotionCode: 'FREEBIE' }] })).applied && sessionDiscount(sess(4500, { discountAmounts: [{ promotionCode: 'promo_1AbCdEf' }] })).code === null && sessionDiscount(sess(4500, { discountAmounts: [{ promotionCode: null }] })).code === null && sessionDiscount(sess(4500, { discountAmounts: null })).applied && sessionDiscount(sess(4500, { discountAmounts: null })).code === null)
  check('row: Stripe\'s string with a minus in front; a string that has its sign is left alone', discountAmountText('$45.00') === '-$45.00' && discountAmountText(' $45.00 ') === '-$45.00' && discountAmountText('-$45.00') === '-$45.00' && discountAmountText('\u2212$45.00') === '\u2212$45.00')

  // the totals
  check('totals: a Discount row, a negative amount from Stripe\'s figure, between Subtotal and Shipping', same(totalRows(sess(4500), 'ship', true).map((r) => [r.label, r.value]), [['Subtotal', '$450.00'], ['Discount', '-$45.00'], ['Shipping', '$310.17'], ['Tax', '$59.01'], ['Total', '$774.18']]))
  check('totals: a pickup with a code has the row too; the last row is still the strong one', same(totalRows(sess(4500), 'pickup', false).map((r) => r.label), ['Subtotal', 'Discount', 'Shipping', 'Tax', 'Total']) && totalRows(sess(4500), 'pickup', false)[4].strong === true && totalRows(sess(4500), 'pickup', false)[1].strong === undefined)
  check('totals: no discount, no row: the four rows of before, for a session with a zero discount or none at all', same(totalRows(sess(0), 'ship', true).map((r) => r.label), ['Subtotal', 'Shipping', 'Tax', 'Total']) && same(totalRows(sess(0), 'ship', true), totalRows({ total: { subtotal: m('$450.00', 45000), shippingRate: m('$310.17', 31017), taxExclusive: m('$59.01', 5901), total: m('$774.18', 77418) }, tax: { status: 'ready' } }, 'ship', true)))
  check('totals: while an address is priced the row stays (it is the session\'s own) and no stale shipping or total shows', same(totalRows(sess(4500), 'ship', true, 'updating').map((r) => [r.label, r.value]), [['Subtotal', '$450.00'], ['Discount', '-$45.00'], ['Shipping', 'Updating'], ['Tax', 'Calculated at the next step'], ['Total', 'Updating']]))
  check('totals: while the order updates, or the form holds another total, the discount\'s figure is hidden like the others', same(rowsWhileOrderUpdates(totalRows(sess(4500), 'ship', true)).map((r) => r.value), ['Updating', 'Updating', 'Updating', 'Updating', 'Updating']))

  // what an answer does
  check('answer: success is done; an error is a refusal; no answer is a failure; "no longer active" starts the page again', afterDiscountCall({ type: 'success' }) === 'done' && afterDiscountCall({ type: 'error', error: { message: 'This code is invalid.', code: 'invalidCode' } }) === 'refused' && afterDiscountCall({ type: 'error', error: { message: 'x', code: 'promotionCodeAmountInsufficient' } }) === 'refused' && afterDiscountCall({ type: 'error', error: { message: 'x', code: null } }) === 'refused' && afterDiscountCall({ type: 'error' }) === 'refused' && afterDiscountCall(null) === 'failed' && afterDiscountCall(undefined) === 'failed' && afterDiscountCall({ type: 'other' }) === 'failed' && afterDiscountCall({ type: 'error', error: { message: 'This Checkout Session is no longer active.' } }) === 'inactive')
  check('line: the page\'s own words, never Stripe\'s message and never the code', discountLine('apply', 'refused') === DISCOUNT_REFUSED && discountLine('apply', 'failed') === DISCOUNT_NOT_CHECKED && discountLine('remove', 'refused') === DISCOUNT_NOT_REMOVED && discountLine('remove', 'failed') === DISCOUNT_NOT_REMOVED && (['apply', 'remove'] as const).every((call) => discountLine(call, 'done') === null) && discountLine('apply', 'inactive') === DISCOUNT_NOT_CHECKED && discountLine('remove', 'inactive') === null && !/error\.message|answer\.error|\$\{code/.test(src.slice(src.indexOf('const takeCodeStep ='), src.indexOf('const applyCode ='))) && !/error\.message|\$\{i\.code/.test(lib.slice(lib.indexOf('export function afterCodeCall'), lib.indexOf('export function settleCode')).replace(/answer\.error\?\.message/g, '')))

  // a call that throws: a session made without promotion codes (seen on the sandbox: IntegrationError), or anything else
  {
    const integration = Object.assign(new Error('You cannot use applyPromotionCode() without first enabling `allow_promotion_codes`.'), { name: 'IntegrationError' })
    check('throw: a session that takes no codes (Stripe.js throws an IntegrationError) reads as a refusal: "That code doesn\'t work.", told by the error\'s name', afterDiscountCall(thrownDiscountAnswer(integration)) === 'refused' && discountLine('apply', afterDiscountCall(thrownDiscountAnswer(integration))) === DISCOUNT_REFUSED && afterDiscountCall(thrownDiscountAnswer({ name: 'IntegrationError', message: 'allow_promotion_codes' })) === 'refused')
    // M9: IntegrationError is Stripe.js's general class for a call it will not make; only the one that names the session's missing flag is about codes
    const otherIntegration = [
      Object.assign(new Error('This checkout object can no longer be used.'), { name: 'IntegrationError' }),
      Object.assign(new Error('You cannot call applyPromotionCode() while another update is in progress.'), { name: 'IntegrationError' }),
      Object.assign(new Error('Promotion codes are not allowed here.'), { name: 'IntegrationError' }),
      Object.assign(new Error(''), { name: 'IntegrationError' }),
      { name: 'IntegrationError' },
      { name: 'IntegrationError', message: null },
      { name: 'IntegrationError', message: { text: 'allow_promotion_codes' } },
      { name: 'IntegrationError', message: 'ALLOW_PROMOTION_CODES' },
      { name: 'IntegrationError', message: 'allow promotion codes' },
    ]
    check('throw (M9): the name read is the API\'s own parameter, written once', PROMOTION_CODES_PARAM === 'allow_promotion_codes' && (lib.match(/'allow_promotion_codes'/g) ?? []).length === 1 && /thrown\.name === 'IntegrationError' && typeof thrown\.message === 'string' && thrown\.message\.includes\(PROMOTION_CODES_PARAM\)/.test(lib))
    check('throw (M9): any other IntegrationError is no answer, not a bad code: "We could not check that code. Try again."', otherIntegration.every((thrown) => thrownDiscountAnswer(thrown) === null && discountLine('apply', afterDiscountCall(thrownDiscountAnswer(thrown))) === DISCOUNT_NOT_CHECKED))
    check('throw (M9): the refusal needs both: the class\'s name AND the parameter\'s name in the message (a name, not a sentence: any wording around it will do)', [{ name: 'IntegrationError', message: 'x allow_promotion_codes y' }, { name: 'IntegrationError', message: '`allow_promotion_codes`' }, integration].every((thrown) => afterDiscountCall(thrownDiscountAnswer(thrown)) === 'refused') && [{ name: 'Error', message: 'allow_promotion_codes' }, { name: 'TypeError', message: 'allow_promotion_codes' }, new Error('allow_promotion_codes')].every((thrown) => thrownDiscountAnswer(thrown) === null))
    check('throw (M9): and such a throw forgets nothing: the customer\'s Apply leaves the memory as it was, the page\'s re-apply keeps the code as unchecked', otherIntegration.every((thrown) => { const outcome = afterDiscountCall(thrownDiscountAnswer(thrown)); const mine = afterCodeCall({ code: 'B2', again: false, outcome, secret: 's1', memory: { code: 'A1', secret: 's1' } }); const pages = afterCodeCall({ code: 'A1', again: true, outcome, secret: 's2', memory: { code: 'A1', secret: 's1' } }); return same(mine.memory, { code: 'A1', secret: 's1' }) && mine.field === null && mine.note === DISCOUNT_NOT_CHECKED && same(pages.memory, { code: 'A1', secret: 's1', unchecked: true }) && pages.field === 'A1' && pages.note === DISCOUNT_NOT_CHECKED }))
    check('throw: any other throw is no answer: "We could not check that code. Try again." (never read from the words)', [new Error('IntegrationError'), new TypeError('Failed to fetch'), 'IntegrationError', null, undefined, { message: 'allow_promotion_codes' }, { name: 'integrationerror' }].every((thrown) => thrownDiscountAnswer(thrown) === null && discountLine('apply', afterDiscountCall(thrownDiscountAnswer(thrown))) === DISCOUNT_NOT_CHECKED))
    check('throw: nothing of what was thrown is kept or shown (no message, no code)', same(thrownDiscountAnswer(integration), { type: 'error', error: { message: null, code: null } }))
    // a re-apply that throws is one that did not go through: the code is forgotten, never tried again
    check('throw: the page\'s own re-apply that throws ends like any that did not go through: forgotten, never tried again', afterCodeCall({ code: 'A1', again: true, outcome: afterDiscountCall(thrownDiscountAnswer(integration)), secret: 's2', memory: { code: 'A1', secret: 's1' } }).memory === null && afterCodeCall({ code: 'A1', again: true, outcome: afterDiscountCall(thrownDiscountAnswer(new TypeError('Failed to fetch'))), secret: 's2', memory: { code: 'A1', secret: 's1' } }).note === DISCOUNT_NOT_CHECKED)
  }

  check('comments: each function of the code\'s answers has its own comment, right above it', /what was thrown is kept or shown\.\n \*\/\nexport function thrownDiscountAnswer\(/.test(lib) && /or the empty field again\)\.\n \*\/\nexport function discountLine\(/.test(lib) && !/\*\/\n\/\*\*/.test(lib))
  // the box: a cart's only, in the page's one queue, locked while a payment is made
  check('box: drawn for a cart\'s checkout, never for a link\'s', discountBoxShown({ link: false }) && !discountBoxShown({ link: true }) && /const codeBox = discountBoxShown\(\{ link: linkView !== null \|\| ps\.link \}\) \? \(/.test(src) && (src.match(/<DiscountBox /g) ?? []).length === 1)
  check('box: above the totals in both layouts, and nowhere else', /<div className="mt-6 hidden lg:block">\{codeBox\}<TotalsBlock rows=\{rows\} \/><\/div>/.test(src) && /<div className="mt-9 lg:hidden">\{codeBox\}<TotalsBlock rows=\{rows\} \/><\/div>/.test(src) && (src.match(/\{codeBox\}/g) ?? []).length === 2)
  check('box: Apply and Remove are Stripe.js\'s own calls, each written once, inside the turn the page\'s one queue gives (so Pay is refused while one is out)', (() => { const run = lib.slice(lib.indexOf('export async function runCodeCall'), lib.indexOf('export function learnCode')); return (lib.match(/applyPromotionCode\(/g) ?? []).length === 1 && (lib.match(/removePromotionCode\(/g) ?? []).length === 1 && /const answer = await i\.inTurn<[^\n]*>\(async \(\) => \{\s*const now = i\.current\(\)\s*const actions = \(used = now\.actions\)\s*usedSecret = now\.secret\s*return actions \? \(i\.code !== null \? actions\.applyPromotionCode\(i\.code\) : actions\.removePromotionCode\(\)\) : null\s*\}, \(\) => null\)\.catch\(thrownDiscountAnswer\)/.test(run) && !/applyPromotionCode|removePromotionCode/.test(src) && (src.match(/runCodeCall\(/g) ?? []).length === 1 && /const done = await runCodeCall\(\{ code, again, inTurn, current: \(\) => \(\{ actions: actionsRef\.current, secret: psRef\.current\.clientSecret \}\), memory: \(\) => rememberedCode\.current \}\)/.test(src) })())
  check('box: while a call of the queue is out Pay says "One moment." and a press is refused', !payView({ delivery: 'ship', ready: true, canConfirm: true, shippingChosen: true, contactOk: true, addressOk: true, shipping: 'offers', offersStale: false, busy: true, total: '$774.18' }).enabled && payView({ delivery: 'ship', ready: true, canConfirm: true, shippingChosen: true, contactOk: true, addressOk: true, shipping: 'offers', offersStale: false, busy: true, total: '$774.18' }).reason === 'One moment.' && !pressGate({ view: { enabled: true, reason: null }, settled: 'ok', drawn: { totalMinor: 1, optionId: null }, live: { totalMinor: 1, optionId: null }, formKey: null, updateOut: true }).ok)
  check('box: an empty string never goes to Stripe.js (it would take the code OFF and answer success), nor one with a space around it', (() => { const ok = { link: false, paying: false, codeBusy: false, hasActions: true, out: false }; return ['', ' ', ' A1', 'A1 ', '\tA1', 'x'.repeat(65)].every((code) => !mayChangeCode({ ...ok, code })) && mayChangeCode({ ...ok, code: 'A1' }) && mayChangeCode({ ...ok, code: 'welcome10-abc123' }) && mayChangeCode({ ...ok, code: null }) })())
  check('box: the handler refuses a link, a payment being made, a second call and a missing card form by itself, before anything else', (() => { const ok = { link: false, paying: false, codeBusy: false, hasActions: true, out: false, code: 'A1' as string | null }; return mayChangeCode(ok) && !mayChangeCode({ ...ok, out: true }) && !mayChangeCode({ ...ok, out: true, code: null }) && !mayChangeCode({ ...ok, link: true }) && !mayChangeCode({ ...ok, paying: true }) && !mayChangeCode({ ...ok, codeBusy: true }) && !mayChangeCode({ ...ok, hasActions: false }) && !mayChangeCode({ ...ok, code: null, link: true }) && /const changeCode = async \(code: string \| null, again = false\) => \{\n    if \(!mayChangeCode\(\{ link: !!linkRef\.current, paying: payingRef\.current, codeBusy: codeBusy\.current, hasActions: actionsRef\.current !== null, out: sessionOut\.current > 0, code \}\)\) return\n/.test(src) && /locked=\{paying \|\| !actionsReady \|\| codeNow\.owed\}/.test(src) })())
  check('box (I1): Apply and Remove are off while any call of the page\'s queue is out (a start call among them); the field can still be typed in', /waiting=\{busy\}/.test(src) && /disabled=\{locked \|\| waiting \|\| working \|\| value\.trim\(\) === ''\}/.test(parts) && /disabled=\{locked \|\| waiting \|\| working\}/.test(parts) && /if \(e\.key === 'Enter'\) \{ e\.preventDefault\(\); if \(!waiting\) press\(onApply\)\(\) \}/.test(parts) && /readOnly=\{locked \|\| working\}/.test(parts))
  check('box: the code goes to Stripe.js and nowhere else: no storage, no log, no event, no start call and no address holds it', (() => {
    const lines = src.split('\n')
    const named = lines.filter((l) => /codeInput|rememberedCode|typedCode\(|\bcode\b/.test(l) && !/^\s*(\/\/|\*|\/\*)/.test(l))
    return named.length > 10 && named.every((l) => !/setItem\(|console\.|trackMetaEvent|gtag|fbq|postStart\(|postShipping\(|buildStart\(|persist\(|location|history\.|fetch\(|getStatus\(/.test(l))
      && !/discount|promo/i.test(readFileSync(join(__dirname, '../lib/checkoutClient.ts'), 'utf8')) && !/discount|promo/i.test(readFileSync(join(__dirname, '../lib/checkoutServer.ts'), 'utf8'))
  })())
  check('box: its words come from the tested constants, the field is not autofilled or corrected, and it keeps to the page\'s soft style', /\{DISCOUNT_LABEL\}<\/label>/.test(parts) && />\{DISCOUNT_APPLY\}<\/button>/.test(parts) && />\{DISCOUNT_REMOVE\}<\/button>/.test(parts) && /<p role="status" className="sr-only">\{applied \? DISCOUNT_APPLIED : ''\}<\/p>/.test(parts) && /autoComplete="off"/.test(parts) && /spellCheck=\{false\}/.test(parts) && /maxLength=\{MAX_CODE_LENGTH\}/.test(parts) && /rounded-xl border border-gray-300 bg-white/.test(parts) && /rounded-full border border-gray-300 bg-white/.test(parts) && !/border-black|border-squarage-black|uppercase/.test(parts.slice(parts.indexOf('export function DiscountBox'), parts.indexOf('export function TotalsBlock'))))
  check('box: no <form> around the field (nothing a tool could read as a form being sent)', !/<form/.test(parts) && !/<form/.test(src))

  // the remembered code and the re-apply: one decision, one effect. Stripe keeps a code through every update of one
  // session (seen on the sandbox); a session admin replaces starts without one
  const step = (o: Partial<Parameters<typeof reapplyStep>[0]>) => reapplyStep({ link: false, remembered: 'WELCOME10-ABC123', newSession: true, applied: false, ready: true, idle: true, ...o })
  check('re-apply: on a new session with no discount the remembered code is applied again, once the form is ready and nothing is out; Pay waits for it', same(step({}), { do: 'apply', owed: true }) && same(step({ idle: false }), { do: 'nothing', owed: true }) && same(step({ ready: false }), { do: 'nothing', owed: true }) && same(step({ ready: false, idle: false }), { do: 'nothing', owed: true }))
  check('re-apply: nothing while the session holds a discount, with no code remembered, or on a link', same(step({ applied: true }), { do: 'nothing', owed: false }) && same(step({ remembered: null }), { do: 'nothing', owed: false }) && same(step({ link: true }), { do: 'nothing', owed: false }) && same(step({ applied: true, newSession: false }), { do: 'nothing', owed: false }))
  check('re-apply: never on the SAME session (Stripe keeps a code there; one that is gone was taken off): it is lost: nothing is applied, Pay does not wait; and it is taken as lost only when no call is out (N2: a session without its discount in the middle of an update is not believed)', same(step({ newSession: false }), { do: 'lost', owed: false }) && same(step({ newSession: false, idle: false }), { do: 'nothing', owed: false }) && same(step({ newSession: false, ready: false }), { do: 'nothing', owed: false }))
  check('re-apply: Pay waits for an owed re-apply at the view and at a press', /busy: busy \|\| paying \|\| codeNow\.owed,/.test(src) && /const updateOut = \(\) => sessionOut\.current > 0 \|\| syncing\.current \|\| shippingBusy\.current \|\| codeFresh\(\)\.owed/.test(src) && (() => { const fresh = (memory: CodeMemory, code: string | null) => settleCode(memory, { link: false, ready: true, discount: { applied: code !== null, cents: code !== null ? 100 : 0, amount: null, code }, secret: 's2', idle: false, codeBusy: true }); return fresh({ code: 'A1', secret: 's1' }, null).owed && !fresh({ code: 'A1', secret: 's2' }, null).owed && !fresh({ code: 'A1', secret: 's1' }, 'A1').owed && !fresh(null, null).owed && fresh({ code: 'A1', secret: 's1', unchecked: true }, null).unchecked && !fresh({ code: 'A1', secret: 's1', unchecked: true }, null).owed })())
  check('re-apply: the page asks the one function (for the view, fresh in its one effect, and fresh at a press) and only carries it out', (src.match(/settleCode\(/g) ?? []).length === 3 && !/reapplyStep|learnCode|afterCodeCall|afterDiscountCall|discountLine/.test(src) && /const codeFacts = \{ link: linkView !== null \|\| ps\.link, ready: actionsReady && session !== null, discount, secret, idle: !busy && !paying && orderState === 'ok' \}\n  const codeNow = settleCode\(rememberedCode\.current, \{ \.\.\.codeFacts, codeBusy: false \}\)/.test(src) && /const now = settleCode\(rememberedCode\.current, \{ \.\.\.codeFacts, codeBusy: codeBusy\.current \}\)\n    rememberedCode\.current = now\.memory\n    if \(now\.relearned\) setCodeNote\(null\)[^\n]*\n    if \(now\.do === 'apply' && now\.code !== null\) void changeCode\(now\.code, true\)\n    if \(now\.do === 'lost'\) takeCodeStep\(codeLostStep\(\)\)/.test(src) && /\}, \[codeNow\.do, session, actionsReady, secret\]\)/.test(src))
  check('re-apply: once per session: a re-apply that went through is remembered with the session it is counted for, one that did not is forgotten (with the page\'s line; after a call that never answered the field holds the code)', same(afterCodeCall({ code: 'A1', again: true, outcome: 'done', secret: 's2', memory: { code: 'A1', secret: 's1' } }), { memory: { code: 'A1', secret: 's2' }, field: '', note: null, forgetArrival: true, recover: false }) && (['refused', 'failed'] as const).every((outcome) => same(afterCodeCall({ code: 'A1', again: true, outcome, secret: 's2', memory: { code: 'A1', secret: 's1' } }), outcome === 'refused' ? { memory: null, field: '', note: DISCOUNT_REFUSED, forgetArrival: false, recover: false } : { memory: { code: 'A1', secret: 's1', unchecked: true }, field: 'A1', note: DISCOUNT_NOT_CHECKED, forgetArrival: false, recover: false })))
  check('re-apply (M1): a refused re-apply CLEARS the field: the dead code is not put back', afterCodeCall({ code: 'A1', again: true, outcome: 'refused', secret: 's2', memory: { code: 'A1', secret: 's1' } }).field === '')
  check('remembered: in the page\'s memory only (a ref written from a step or from the one effect), learned from the session that holds the code (after a reload too), cleared by Remove', /const rememberedCode = useRef<CodeMemory>\(null\)/.test(src) && same(learnCode(null, { ready: true, discount: sessionDiscount(sess(4500)), secret: 's1' }), { code: 'WELCOME10-ABC123', secret: 's1' }) && same(learnCode({ code: 'OLD1', secret: 's0' }, { ready: true, discount: sessionDiscount(sess(4500)), secret: 's1' }), { code: 'WELCOME10-ABC123', secret: 's1' }) && same(learnCode({ code: 'OLD1', secret: 's0' }, { ready: false, discount: sessionDiscount(sess(4500)), secret: 's1' }), { code: 'OLD1', secret: 's0' }) && same(learnCode({ code: 'OLD1', secret: 's0' }, { ready: true, discount: sessionDiscount(sess(0)), secret: 's1' }), { code: 'OLD1', secret: 's0' }) && afterCodeCall({ code: null, again: false, outcome: 'done', secret: 's1', memory: { code: 'A1', secret: 's1' } }).memory === null && src.split('\n').filter((l) => /rememberedCode\.current = /.test(l)).length === 2 && src.split('\n').filter((l) => /rememberedCode/.test(l)).every((l) => !/Storage|setItem|persist|console|track/.test(l)))
  check('remembered: the box shows the code as the session names it', /code=\{discount\.code \?\? rememberedCode\.current\?\.code \?\? null\}/.test(src))

  // a code that stopped being usable is refused only at the Pay press: Stripe charges nothing and takes the discount off the session
  const at = (discountCents: number | null | undefined) => (discountCents === undefined ? {} : { discountCents })
  check('confirm error: the code is what failed when the session\'s discount is no longer the press\'s', codeLostAtConfirm(at(2100), at(0)) && codeLostAtConfirm(at(2100), at(undefined)) && codeLostAtConfirm(at(2100), at(1050)) && codeLostAtConfirm(at(2100), at(null)))
  check('confirm error: with the same discount it is not the code (a card decline keeps the session\'s discount)', !codeLostAtConfirm(at(2100), at(2100)) && !codeLostAtConfirm(at(0), at(0)) && !codeLostAtConfirm(at(undefined), at(0)) && !codeLostAtConfirm(at(0), at(undefined)))
  check('confirm error: only a press made with a discount reads the session again (a decline without a code costs nothing more)', pressHadDiscount(at(2100)) && pressHadDiscount(at(null)) && !pressHadDiscount(at(0)) && !pressHadDiscount(at(undefined)))
  check('confirm error: beside Pay the ruled words, then the line for a changed total', CODE_LOST_AT_PAY === "That code doesn't work. The total changed. Check it, then pay.")
  check('confirm error: the page looks after ANY confirm that did not pay (thrown or answered), before it says anything about the card, reading the session again when it must', (() => {
    const pay = src.slice(src.indexOf('const pay = async'), src.indexOf('// A press message goes when its reason no longer holds'))
    const look = pay.indexOf("if (pressHadDiscount(captured) && (confirmed.threw || (confirmed.result as { type?: string }).type === 'error')) {")
    return look !== -1 && look > pay.indexOf("if (confirmed.then === 'done') {") && look < pay.indexOf('if (confirmed.threw) { setPayError(CONFIRM_THREW); return }') && look < pay.indexOf('setCardError(confirmErrorNote(result.error))')
      && /if \(!codeLostAtConfirm\(captured, chargeFacts\(actions\.getSession\(\)\)\)\) \{\s*const read = await inTurn\(\(\) => rereadSession\(\(run\) => actions\.runServerUpdate\(run\)\), \(\) => 'failed' as const\)\s*if \(read === 'failed'\) markUnread\(true\)/.test(pay)
      && /if \(codeLostAtConfirm\(captured, chargeFacts\(now\)\)\) \{\s*takeCodeStep\(codeLostStep\(\)\)\s*setSession\(now\)\s*setPayError\(CODE_LOST_AT_PAY\)\s*return\s*\}/.test(pay)
  })())
  check('pay (M2): a code that could not be checked keeps Pay off with its own line, after "One moment." and before the card\'s reason', (() => { const base = { delivery: 'pickup' as const, ready: true, canConfirm: true, shippingChosen: false, contactOk: true, addressOk: true, shipping: 'idle' as const, offersStale: false, total: '$100.00', busy: false }; const off = payView({ ...base, ...({ codeUnchecked: true } as object) }); return payView(base).enabled && !off.enabled && off.reason === DISCOUNT_NOT_CHECKED && off.label === 'Pay $100.00' && payView({ ...base, busy: true, ...({ codeUnchecked: true } as object) }).reason === 'One moment.' && payView({ ...base, canConfirm: false, ...({ codeUnchecked: true } as object) }).reason === DISCOUNT_NOT_CHECKED && payView({ ...base, contactOk: false, ...({ codeUnchecked: true } as object) }).reason === 'Enter your name and email to continue.' })())
  check('pay (M2): a press is refused too, read fresh, with the same words', (() => { const base = { view: { enabled: true, reason: null }, settled: 'ok' as const, drawn: { totalMinor: 100, optionId: null }, live: { totalMinor: 100, optionId: null }, formKey: null }; const no = pressGate({ ...base, ...({ codeUnchecked: true } as object) }); return pressGate(base).ok && !no.ok && no.message === DISCOUNT_NOT_CHECKED })() && /const codeFresh = \(\) => settleCode\(rememberedCode\.current, \{ link: linkRef\.current !== null, ready: actionsRef\.current !== null, discount: sessionDiscount\(actionsRef\.current\?\.getSession\(\)\), secret: psRef\.current\.clientSecret, idle: false, codeBusy: true \}\)/.test(src) && /pressGate\(\{ order: freshOrder\(\), sessionMatches: freshMatch\(\), updateOut: updateOut\(\), codeUnchecked: codeFresh\(\)\.unchecked,/.test(src) && /codeUnchecked: codeNow\.unchecked,/.test(src))
  check('pay (M2): a session that holds a discount is believed even when it names no code: the code is no longer unchecked, and is remembered with that session', (() => { const now = settleCode({ code: 'A1', secret: 's1', unchecked: true }, { link: false, ready: true, discount: { applied: true, cents: 100, amount: '$1.00', code: null }, secret: 's2', idle: true, codeBusy: false }); const later = settleCode(now.memory, { link: false, ready: true, discount: { applied: false, cents: 0, amount: null, code: null }, secret: 's2', idle: true, codeBusy: false }); return !now.unchecked && !now.owed && now.do === 'nothing' && same(now.memory, { code: 'A1', secret: 's2' }) && later.do === 'lost' && !later.unchecked })() && !settleCode({ code: 'A1', secret: 's1', unchecked: true }, { link: true, ready: true, discount: { applied: false, cents: 0, amount: null, code: null }, secret: 's2', idle: true, codeBusy: false }).unchecked)
  check('lost (N2): the one function says when a code was learned again, and the effect clears the line then; a call of the box that is out is left alone whatever else holds', (() => {
    const none: SessionDiscount = { applied: false, cents: 0, amount: null, code: null }
    const on: SessionDiscount = { applied: true, cents: 100, amount: '$1.00', code: 'A1' }
    const at = (memory: CodeMemory, discount: SessionDiscount, o: { idle?: boolean; codeBusy?: boolean; ready?: boolean } = {}) => settleCode(memory, { link: false, ready: o.ready ?? true, discount, secret: 's1', idle: o.idle ?? true, codeBusy: o.codeBusy ?? false }) as ReturnType<typeof settleCode>
    return at({ code: 'A1', secret: 's1' }, none).do === 'lost' && at({ code: 'A1', secret: 's1' }, none, { idle: false }).do === 'nothing' && same(at({ code: 'A1', secret: 's1' }, none, { idle: false }).memory, { code: 'A1', secret: 's1' }) && at({ code: 'A1', secret: 's1' }, none, { codeBusy: true }).do === 'nothing' && at({ code: 'A1', secret: 's0' }, none, { codeBusy: true }).do === 'nothing' && at({ code: 'A1', secret: 's0' }, none).do === 'apply'
      && at(null, on).relearned === true && at({ code: 'A1', secret: 's1', unchecked: true }, on).relearned === true && at({ code: 'A1', secret: 's0' }, on).relearned === true && at({ code: 'A1', secret: 's1', unchecked: true }, { ...on, code: null }).relearned === true
      && at({ code: 'A1', secret: 's1' }, on).relearned === false && at({ code: 'A1', secret: 's1' }, none).relearned === false && at(null, none).relearned === false && at(null, on, { ready: false }).relearned === false && at({ code: 'A1', secret: 's1' }, { ...on, code: null }).relearned === false
      && /rememberedCode\.current = now\.memory\n    if \(now\.relearned\) setCodeNote\(null\)[^\n]*\n    if \(now\.do === 'apply' && now\.code !== null\) void changeCode\(now\.code, true\)\n    if \(now\.do === 'lost'\) takeCodeStep\(codeLostStep\(\)\)/.test(src)
  })())
  check('box (M2): while a code is unchecked the box keeps the field and Apply and adds Remove; both are the page\'s two calls', /unchecked=\{codeNow\.unchecked\}/.test(src) && /\{!applied && unchecked && \(\s*<button ref=\{forget\} type="button" onClick=\{press\(onRemove\)\} disabled=\{locked \|\| waiting \|\| working\}/.test(parts) && (parts.match(/>\{DISCOUNT_REMOVE\}<\/button>/g) ?? []).length === 2)
  check('box (M1): while the page\'s own re-apply is owed the field cannot be typed in (what it clears or keeps is then only its own)', /locked=\{paying \|\| !actionsReady \|\| codeNow\.owed\}/.test(src) && /readOnly=\{locked \|\| working\}/.test(parts))
  check('confirm error: it is not shown as a card decline (no card line, so the reason beside Pay does not ask for another card)', (() => { const pay = src.slice(src.indexOf('if (pressHadDiscount(captured)'), src.indexOf('if (confirmed.threw) { setPayError(CONFIRM_THREW); return }')); return pay.length > 200 && !/setCardError\(/.test(pay) && /declined: cardError !== null/.test(src) })())
  check('confirm error: an unread session after it is never payable', !sessionMatchesOrder({ unread: true, delivery: 'ship', preTaxCents: 71517, discountCents: 4500, sessionSubtotalCents: 45000, subtotalCents: 45000, sessionOptionId: 'r1', offers: [{ id: 'r1', amountCents: 31017 }] }))
}

// --- the parts that wait: the turn chain, a session update through Stripe's wrapper, the confirm, the browser's own limit ---
const tick = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
const never = <T,>() => new Promise<T>(() => {})
void (async () => {
  // a pickup that is ready to pay, but for what the session check says
  const baseView: PayInput = { delivery: 'pickup', ready: true, canConfirm: true, shippingChosen: false, contactOk: true, addressOk: true, shipping: 'idle', offersStale: false, busy: false, total: '$450.00', settled: 'ok' }
  // the turn chain (N1, N2)
  {
    const log: string[] = []
    const counts: number[] = []
    let idle = 0
    const turns = createTurns({ limitMs: 1000, onCount: (d) => counts.push(d), onIdle: () => { idle += 1 } })
    const slow = turns.run(async () => { await tick(30); log.push('a'); return 'a' }, () => 'stalled')
    const failing = turns.run(async () => { log.push('b'); throw new Error('no') }, () => 'stalled')
    const last = turns.run(async () => { log.push('c'); return 'c' }, () => 'stalled')
    const outWhileWaiting = turns.out()
    const answers = await Promise.allSettled([slow, failing, last])
    check('turns: links run one at a time in the order asked, however long the first takes', same(log, ['a', 'b', 'c']) && outWhileWaiting === 3)
    check('turns: a link that rejects reaches its own caller and neither skips nor poisons the next', answers[0].status === 'fulfilled' && answers[1].status === 'rejected' && answers[2].status === 'fulfilled' && (answers[2] as PromiseFulfilledResult<string>).value === 'c')
    check('turns: the count is balanced and idle is told once, when none is left', turns.out() === 0 && same(counts, [1, 1, 1, -1, -1, -1]) && idle === 1)
  }
  {
    // a link that never settles: the chain goes on after the bound, the page is told, the caller gets its stall value
    let unread = false
    let stalls = 0
    const turns = createTurns({ limitMs: 200, onStalled: () => { stalls += 1; unread = true } })
    const started = Date.now()
    let seenStalled: boolean | null = null
    const hung = turns.run((turn) => { setTimeout(() => { seenStalled = turn.stalled }, 500); return never<string>() }, () => 'given up')
    let nextRanAfter = -1
    const next = turns.run(async () => { nextRanAfter = Date.now() - started; return 'next' }, () => 'given up')
    await tick(20)
    const blockedBefore = nextRanAfter === -1 && turns.out() === 2
    const got = await Promise.all([hung, next])
    check('turns: a link that never settles blocks the next one only up to the bound (N1)', blockedBefore && same(got, ['given up', 'next']) && nextRanAfter >= 190 && nextRanAfter < 5000 && stalls === 1 && turns.out() === 0)
    await tick(700)
    check('turns: the link is told it was given up (so it does nothing more if it settles late)', seenStalled === true)
    const shape = { delivery: 'pickup' as const, preTaxCents: 45000, subtotalCents: 45000, sessionOptionId: null, offers: [] }
    const offNow = !payView({ ...baseView, sessionMatches: sessionMatchesOrder({ ...shape, unread }) }).enabled
    // the form reads the session again (the repair's no-op update): Pay may come back
    unread = (await rereadSession(async (run) => { await run(); return { type: 'success' } })) === 'failed'
    check('turns: after a stall Pay stays off until the session is read again', offNow && unread === false && payView({ ...baseView, sessionMatches: sessionMatchesOrder({ ...shape, unread }) }).enabled)
    // the bound counts from the link's start, not from when it was asked for
    // (three links of 150 ms against a limit of 400 ms: only time queued could pass it)
    const patient = createTurns({ limitMs: 400 })
    const three = await Promise.all([1, 2, 3].map((n) => patient.run(async () => { await tick(150); return n }, () => -1)))
    check('turns: time spent waiting for its turn does not count against a link', same(three, [1, 2, 3]))
  }

  // a session update through Stripe's wrapper (A1(1), N2): what is called, and whether the form has read the session
  {
    const world = (wrapper: (run: () => Promise<unknown>, n: number) => Promise<{ type: string; error?: { message?: string } }>) => {
      const seen = { calls: 0, wrapped: 0, rereads: 0 }
      const runServerUpdate: ServerUpdate = async (run) => {
        seen.wrapped += 1
        let noop = false
        const counted = async () => { const out = await run(); if (out === null && seen.calls === callsBefore) noop = true; return out }
        const callsBefore = seen.calls
        const answer = await wrapper(counted, seen.wrapped)
        if (noop) seen.rereads += 1
        return answer
      }
      const update = sessionUpdate({ runServerUpdate, call: async () => { seen.calls += 1; return 'answer' }, fallback: 'not reached' })
      return { seen, update }
    }
    const ok = { type: 'success' }
    const a = world(async (run) => { await run(); return ok })
    const doneA = await a.update.run({ stalled: false })
    check('update: the wrapper ran our call and answered success: one call, no reread, the form has read the session', same(doneA, { value: 'answer', stale: false, unread: false }) && same(a.seen, { calls: 1, wrapped: 1, rereads: 0 }))
    const b = world(async (run, n) => { if (n === 1) throw new Error('another update is out'); await run(); return ok })
    const doneB = await b.update.run({ stalled: false })
    check('update: the wrapper refused to run our call: it is made directly, once, and the form is made to read the session', same(doneB, { value: 'answer', stale: false, unread: false }) && same(b.seen, { calls: 1, wrapped: 2, rereads: 1 }))
    const c = world(async (run, n) => { if (n === 1) throw new Error('refused'); await run(); return { type: 'error', error: { message: 'Something went wrong' } } })
    const doneC = await c.update.run({ stalled: false })
    check('update: the direct call went through but the form could not read the session: unread (Pay stays off)', same(doneC, { value: 'answer', stale: false, unread: true }) && c.seen.calls === 1 && !payView({ ...baseView, sessionMatches: sessionMatchesOrder({ unread: doneC.unread === true, delivery: 'pickup', preTaxCents: 1, subtotalCents: 1, sessionOptionId: null, offers: [] }) }).enabled)
    const d = world(async (run, n) => { await run(); return n === 1 ? { type: 'error', error: { message: 'timed out' } } : ok })
    const doneD = await d.update.run({ stalled: false })
    check('update: the wrapper ran our call and then answered an error: no second call, one reread', same(doneD, { value: 'answer', stale: false, unread: false }) && same(d.seen, { calls: 1, wrapped: 2, rereads: 1 }))
    const e = world(async (run) => { await run(); return { type: 'error', error: { message: 'This Checkout Session is no longer active.' } } })
    const doneE = await e.update.run({ stalled: false })
    check('update: "no longer active" is stale, is not read again and says nothing about the form (the page starts over)', same(doneE, { value: 'answer', stale: true, unread: null }) && same(e.seen, { calls: 1, wrapped: 1, rereads: 0 }))
    const direct = sessionUpdate({ runServerUpdate: null, call: async () => 'answer', fallback: 'not reached' })
    check('update: with no card form the call goes directly and nothing is said about a form', same(await direct.run({ stalled: false }), { value: 'answer', stale: false, unread: null }))
    // a link that was given up: the page gets the answer if there was one, else the fallback, and the session is unread
    const f = world(async (run) => { await run(); return never() })
    void f.update.run({ stalled: false })
    await tick(5)
    check('update: given up after our call answered (the wrapper never came back): the answer stands, the session is unread', same(f.update.stalled(), { value: 'answer', stale: false, unread: true }))
    const g = world(() => never())
    void g.update.run({ stalled: false })
    await tick(5)
    check('update: given up before our call ran: not reached, unread, and no call was made', same(g.update.stalled(), { value: 'not reached', stale: false, unread: true }) && g.seen.calls === 0)
    let release: () => void = () => {}
    const h = world(async (_run, n) => { if (n === 1) { await new Promise<void>((r) => { release = r }); throw new Error('late') } return ok })
    const turn = { stalled: false }
    const lateRun = h.update.run(turn)
    await tick(5)
    turn.stalled = true
    release()
    await lateRun
    check('update: a link that settles after it was given up makes no direct call and no reread', same(h.seen, { calls: 0, wrapped: 1, rereads: 0 }))
    check('reread: read, inactive, failed (an error, or a throw)', (await rereadSession(async () => ok)) === 'read' && (await rereadSession(async () => ({ type: 'error', error: { message: 'no longer active' } }))) === 'inactive' && (await rereadSession(async () => ({ type: 'error', error: { message: 'x' } }))) === 'failed' && (await rereadSession(async () => { throw new Error('x') })) === 'failed')
  }

  // the confirm (B3, N2)
  {
    let asked = 0
    const status = (kind: 'order' | 'confirming' | 'open' | 'retry' | 'expired' | 'not_found') => async () => { asked += 1; return { kind } }
    const fine = await confirmOrAsk({ confirm: async () => ({ type: 'success' }), status: status('order') })
    check('confirm: a success is handed back as it is and admin is not asked', !fine.threw && fine.then === 'use' && same(fine.result, { type: 'success' }) && asked === 0)
    // Item 15: an error that is not the card's (Stripe's connection, its API, anything with no kind) may hide a payment that went through
    const decline = { type: 'error', error: { message: 'Your card was declined.', code: 'paymentFailed', paymentFailed: { declineCode: 'generic_decline' } } }
    const lost = { type: 'error', error: { message: 'We are experiencing issues connecting to our payments provider. Please check your internet connection and try again.', code: null } }
    const declined = await confirmOrAsk({ confirm: async () => decline, status: status('order') })
    check('confirm: a card decline keeps its way exactly: handed back, admin not asked (even if admin would say paid)', !declined.threw && declined.then === 'use' && same(declined.result, decline) && asked === 0)
    const lostPaid = await confirmOrAsk({ confirm: async () => lost, status: status('order') })
    const lostConfirming = await confirmOrAsk({ confirm: async () => lost, status: status('confirming') })
    check('confirm: an error that is not the card\'s, and admin says paid or being confirmed: the done page, never Pay on beside a paid session', !lostPaid.threw && lostPaid.then === 'done' && !lostConfirming.threw && lostConfirming.then === 'done' && asked === 2)
    const lostOpen = await Promise.all((['open', 'retry', 'expired', 'not_found'] as const).map((kind) => confirmOrAsk({ confirm: async () => lost, status: status(kind) })))
    const lostOffline = await confirmOrAsk({ confirm: async () => lost, status: async () => { throw new Error('offline') } })
    check('confirm: the same error and admin says unpaid, or cannot be asked: Stripe\'s line with Pay on, as before', lostOpen.every((r) => !r.threw && r.then === 'use' && same(r.result, lost)) && !lostOffline.threw && lostOffline.then === 'use' && asked === 6)
    check('confirm: the kind is read from the error\'s code, never its words; only a failed payment is the card\'s, every other shape is asked about', confirmErrorAsks(decline.error) === false && confirmErrorAsks({ message: 'Your card was declined.', code: null }) && confirmErrorAsks({ message: 'x', code: 'somethingNew' }) && confirmErrorAsks({ message: 'x' }) && confirmErrorAsks(null) && confirmErrorAsks(undefined) && confirmErrorAsks('Your card was declined.'))
    asked = 0
    const thrown = async () => { throw new Error('IntegrationError') }
    let told = 0
    const paid = await confirmOrAsk({ confirm: thrown, status: status('order'), onThrew: () => { told += 1 } })
    const confirming = await confirmOrAsk({ confirm: thrown, status: status('confirming') })
    check('confirm: it threw and admin says the order exists or the payment is being confirmed: the done page', paid.threw && paid.then === 'done' && confirming.threw && confirming.then === 'done' && told === 1 && asked === 2)
    const rest = await Promise.all((['open', 'retry', 'expired', 'not_found'] as const).map((kind) => confirmOrAsk({ confirm: thrown, status: status(kind) })))
    const unreachable = await confirmOrAsk({ confirm: thrown, status: async () => { throw new Error('offline') } })
    check('confirm: it threw and admin says anything else, or cannot be asked: the page says its line (nothing is claimed)', rest.every((r) => r.threw && r.then === 'say') && unreachable.threw && unreachable.then === 'say')
  }

  // the browser's own calls end (N1)
  {
    const real = globalThis.fetch
    let aborted = false
    globalThis.fetch = ((_url: unknown, init?: RequestInit) => new Promise((_resolve, reject) => { init?.signal?.addEventListener('abort', () => { aborted = true; reject(new Error('aborted')) }) })) as typeof fetch
    const started = Date.now()
    const answer = await send('/api/checkout', { method: 'POST' }, 100)
    const took = Date.now() - started
    globalThis.fetch = (async () => ({ status: 200, json: async () => ({ fine: true }) })) as unknown as typeof fetch
    const quick = await send('/api/checkout', { method: 'POST' }, 5000)
    globalThis.fetch = real
    check('send: a call that does not answer is given up as not reached at its limit, and the request is aborted', answer === null && aborted && took >= 90 && took < 5000)
    check('send: a call that answers in time is read as before', same(quick, { status: 200, json: { fine: true } }))
  }

  // how it sits with confirmOrAsk: Stripe's answer for a code that cannot be redeemed has no code of its own, so admin is asked
  // first (the session is not paid: the answer is handed back), and only then is the session read for its discount
  {
    const src = readFileSync(join(__dirname, '../components/checkout/CheckoutPage.tsx'), 'utf8')
    const cannot = { type: 'error', error: { code: null, message: 'This promotion code cannot be redeemed.' } }
    let asked = 0
    const status = (kind: 'open' | 'order' | 'confirming') => async () => { asked += 1; return { kind } }
    const open = await confirmOrAsk({ confirm: async () => cannot, status: status('open') })
    check('confirm error: "cannot be redeemed" is not the card\'s: admin is asked, says unpaid, and the answer comes back to the page', confirmErrorAsks(cannot.error) && !open.threw && open.then === 'use' && same(open.result, cannot) && asked === 1)
    // the session after it, as the sandbox showed it: the discount is gone and the total is higher
    const atPress = chargeFacts({ total: { total: { minorUnitsAmount: 25799 }, taxExclusive: { minorUnitsAmount: 2399 }, discount: { minorUnitsAmount: 2100 }, subtotal: { minorUnitsAmount: 21000 } }, shipping: { shippingOption: { id: 'r1' } } })
    const after = chargeFacts({ total: { total: { minorUnitsAmount: 28114 }, taxExclusive: { minorUnitsAmount: 2614 }, discount: { minorUnitsAmount: 0 }, subtotal: { minorUnitsAmount: 21000 } }, shipping: { shippingOption: { id: 'r1' } } })
    check('confirm error: then the page reads the session: the discount of the press is gone, so the code is what failed', !open.threw && open.result.type === 'error' && pressHadDiscount(atPress) && codeLostAtConfirm(atPress, after) && atPress.discountCents === 2100 && after.discountCents === 0)
    check('confirm error: the session as it is now is payable at its new, higher total (a fresh press pays in full, knowingly)', sessionMatchesOrder({ unread: false, delivery: 'ship', preTaxCents: after.preTaxCents, discountCents: after.discountCents, sessionSubtotalCents: after.sessionSubtotalCents, subtotalCents: 21000, sessionOptionId: 'r1', offers: [{ id: 'r1', amountCents: 4500 }] }) && after.preTaxCents === 25500 && !sessionMatchesOrder({ unread: false, delivery: 'ship', preTaxCents: atPress.preTaxCents, discountCents: 0, sessionSubtotalCents: 21000, subtotalCents: 21000, sessionOptionId: 'r1', offers: [{ id: 'r1', amountCents: 4500 }] }))
    const paid = await confirmOrAsk({ confirm: async () => cannot, status: status('order') })
    check('confirm error: should admin say the order exists after all, the done page wins and the code is never blamed', !paid.threw && paid.then === 'done' && /if \(confirmed\.then === 'done'\) \{[\s\S]{0,160}return\s*\}\s*\/\/ Not paid\./.test(src))
    // a card decline with a code on the press: the session keeps its discount (seen), so the card's line is shown as before
    const kept = chargeFacts({ total: { total: { minorUnitsAmount: 25799 }, taxExclusive: { minorUnitsAmount: 2399 }, discount: { minorUnitsAmount: 2100 }, subtotal: { minorUnitsAmount: 21000 } } })
    check('confirm error: a declined card keeps the session\'s discount: not the code, the card\'s own line', !codeLostAtConfirm(atPress, kept) && !confirmErrorAsks({ code: 'paymentFailed', message: 'Your card has been declined.' }))
  }

  // --- the box's calls in their real order: the real turn chain and the real decisions, wired as the page wires them,
  // with a stand-in for the card form. Each scenario is a sequence of events; what Stripe was asked, and on which
  // session, is read from the stand-in's own log ---
  {
    type Sess = { secret: string; code: string | null }
    type Mode = 'ok' | 'refuse' | 'network' | 'inactive' | 'throw' | 'no codes' | 'answer lost'
    const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
    const stage = () => {
      const turns = createTurns({ limitMs: 2000 })
      const inTurn = <T,>(link: () => Promise<T>, onStall: () => T): Promise<T> => turns.run(link, onStall)
      const log: string[] = []
      let mode: Mode = 'ok'
      // the card form's change event: it comes BEFORE the call that caused it has answered, and the page's effect runs on it
      let changed: () => void = () => undefined
      const formFor = (sess: Sess): CodeActions<Sess> & { sess: Sess } => ({
        sess,
        getSession: () => sess,
        applyPromotionCode: async (code) => {
          await tick()
          log.push(`apply ${code} on ${sess.secret}`)
          if (mode === 'throw') throw Object.assign(new Error('This checkout object can no longer be used.'), { name: 'IntegrationError' })
          if (mode === 'no codes') throw Object.assign(new Error('You cannot use applyPromotionCode() without first enabling `allow_promotion_codes`.'), { name: 'IntegrationError' })
          if (mode === 'network') throw new TypeError('Failed to fetch')
          if (mode === 'answer lost') { sess.code = code.toUpperCase(); throw new TypeError('Failed to fetch') }
          if (mode === 'inactive') return { type: 'error', error: { message: 'This Checkout Session is no longer active.', code: null } }
          if (mode === 'refuse') return { type: 'error', error: { message: 'This promotion code is invalid.', code: 'invalidCode' } }
          sess.code = code.toUpperCase()
          changed()
          return { type: 'success', session: sess }
        },
        removePromotionCode: async () => {
          await tick()
          log.push(`remove on ${sess.secret}`)
          if (mode === 'network') throw new TypeError('Failed to fetch')
          if (mode === 'inactive') return { type: 'error', error: { message: 'This Checkout Session is no longer active.', code: null } }
          sess.code = null
          changed()
          return { type: 'success', session: sess }
        },
      })
      const page = { form: null as ReturnType<typeof formFor> | null, secret: null as string | null, memory: null as CodeMemory, field: '', note: null as string | null, payLine: null as string | null, codeBusy: false, paying: false, recovered: 0, held: [] as string[], said: [] as string[] }
      const discountOf = (): SessionDiscount => { const code = page.form?.sess.code ?? null; return { applied: code !== null, cents: code !== null ? 2100 : 0, amount: code !== null ? '$21.00' : null, code } }
      const facts = (codeBusy: boolean) => ({ link: false, ready: page.form !== null, discount: discountOf(), secret: page.secret, idle: turns.out() === 0 && !page.paying, codeBusy })
      // every value the field is given by the page (never by the customer) is kept, to see what it ever held
      const setField = (value: string) => { page.field = value; page.held.push(value) }
      // as the page's takeCodeStep
      const take = (step: CodeStep) => { page.memory = step.memory; if (step.field !== null) setField(step.field); page.note = step.note; if (step.note !== null) page.said.push(step.note) }
      // as the page's changeCode: the one rule first, then the one call, then the step is taken
      const changeCode = async (code: string | null, again = false, o: { anyway?: boolean } = {}): Promise<boolean> => {
        // `anyway`: a call that got into the queue all the same (a press the page let through a moment before the other call began)
        if (!o.anyway && !mayChangeCode({ link: false, paying: page.paying, codeBusy: page.codeBusy, hasActions: page.form !== null, out: turns.out() > 0, code })) return false
        page.codeBusy = true
        page.note = null
        try {
          const done = await runCodeCall<Sess>({ code, again, inTurn, current: () => ({ actions: page.form, secret: page.secret }), memory: () => page.memory })
          take(done.step)
          if (done.step.recover) page.recovered += 1
        } finally {
          page.codeBusy = false
        }
        return true
      }
      // as the page's one effect, run until it has nothing left to do (it never needs more than a few rounds: a loop would show here)
      let rounds = 0
      const settle = async () => {
        for (let n = 0; n < 8; n++) {
          rounds += 1
          const now = settleCode(page.memory, facts(page.codeBusy))
          page.memory = now.memory
          if (now.relearned) page.note = null
          if (now.do === 'lost') take(codeLostStep())
          if (now.do === 'apply' && now.code !== null) { await changeCode(now.code, true); continue }
          return
        }
      }
      changed = () => { void settle() }
      const owed = () => settleCode(page.memory, facts(false)).owed
      const unchecked = () => (settleCode(page.memory, facts(false)) as { unchecked?: boolean }).unchecked === true
      // Pay as the page draws it, with everything else in order: only the code's two flags vary
      const payNow = () => payView({ delivery: 'pickup', ready: true, canConfirm: true, shippingChosen: false, contactOk: true, addressOk: true, shipping: 'idle', offersStale: false, total: '$100.00', busy: turns.out() > 0 || page.paying || owed(), ...({ codeUnchecked: unchecked() } as object) })
      // as the page's branch after a confirm that did not pay because the code was refused
      const lostAtPay = () => { take(codeLostStep()); page.payLine = CODE_LOST_AT_PAY }
      const open = (sess: Sess) => { page.form = formFor(sess); page.secret = sess.secret }
      // a start call that replaces the session, as the page makes it: the call takes its turn, and the new secret is
      // installed by the CALLER after it (applyStart); the new card form loads later still
      const replacingStart = async (next: Sess) => {
        await inTurn(async () => { await tick(); log.push(`start answers ${next.secret}`) }, () => undefined)
        page.form = null
        page.secret = next.secret
        log.push(`page holds ${next.secret}`)
        await tick()
        await tick()
        page.form = formFor(next)
      }
      // a call that changes the session, in the queue; `emit` is the card form's change event
      const update = (link: (emit: () => void) => Promise<void>) => inTurn(() => link(changed), () => undefined)
      return { page, log, changeCode, settle, owed, unchecked, payNow, open, replacingStart, lostAtPay, update, setMode: (m: Mode) => { mode = m }, rounds: () => rounds }
    }
    const asked = (log: string[], on: string) => log.filter((line) => /^(apply|remove) /.test(line) && line.endsWith(` on ${on}`))

    // an Apply, with nothing else going on
    {
      const s1 = { secret: 's1', code: null as string | null }
      const t = stage()
      t.open(s1)
      t.page.field = 'welcome10-abc123'
      const made = await t.changeCode('welcome10-abc123')
      await t.settle()
      check('order: an Apply goes to the session the page holds, once; the code is then the session\'s (its own spelling), the field is empty, Pay does not wait', made && same(t.log, ['apply welcome10-abc123 on s1']) && s1.code === 'WELCOME10-ABC123' && same(t.page.memory, { code: 'WELCOME10-ABC123', secret: 's1' }) && t.page.field === '' && t.page.note === null && !t.owed())
    }

    // a code applied, then the session is replaced (Deliver to Pick up): one re-apply on the new session, Pay waiting until it is on
    {
      const s1 = { secret: 's1', code: null as string | null }
      const s2 = { secret: 's2', code: null as string | null }
      const t = stage()
      t.open(s1)
      await t.changeCode('A1')
      await t.settle()
      await t.replacingStart(s2)
      const waited = t.owed()
      await t.settle()
      check('order: a new session gets the remembered code again, once, and Pay waits until it is on it', waited && same(asked(t.log, 's2'), ['apply A1 on s2']) && s2.code === 'A1' && same(t.page.memory, { code: 'A1', secret: 's2' }) && !t.owed() && t.page.note === null)
      await t.settle()
      await t.settle()
      check('order: once it is on, the effect asks for nothing more however often it runs', asked(t.log, 's2').length === 1)
    }

    // a Remove pressed while a start call that replaces the session is out
    {
      const s1 = { secret: 's1', code: null as string | null }
      const s2 = { secret: 's2', code: null as string | null }
      const t = stage()
      t.open(s1)
      await t.changeCode('A1')
      await t.settle()
      const start = t.replacingStart(s2)
      const refused = await t.changeCode(null)
      check('order: a Remove pressed while a start call is out is refused by the one rule, like an Apply', refused === false && t.log.every((line) => !/^remove /.test(line)))
      const remove = t.changeCode(null, false, { anyway: true })
      await Promise.all([start, remove])
      await t.settle()
      check('order: should a Remove be queued behind such a start all the same, it runs on the OLD session\'s object (its turn comes before the caller installs the new one)', same(t.log, ['apply A1 on s1', 'start answers s2', 'page holds s2', 'remove on s1']))
      check('order: after it the code is forgotten and the new session is left without one: nothing is applied again, Pay does not wait, nothing is said', t.page.memory === null && s2.code === null && asked(t.log, 's2').length === 0 && !t.owed() && t.page.note === null)
    }

    // I1: an Apply queued behind a start call that replaces the session
    {
      const s1 = { secret: 's1', code: null as string | null }
      const s2 = { secret: 's2', code: null as string | null }
      const t = stage()
      t.open(s1)
      t.page.field = 'A1'
      const start = t.replacingStart(s2)
      const refused = await t.changeCode('A1')
      check('order (I1): a press made while a start call is out is refused by the one rule: no call is queued behind the start', refused === false && t.log.every((line) => !/^apply /.test(line)))
      const apply = t.changeCode('A1', false, { anyway: true })
      await Promise.all([start, apply])
      check('order (I1): should one be queued all the same, it runs on the OLD session\'s object, and the code is remembered with THAT session, not the one the page holds by then', same(asked(t.log, 's1'), ['apply A1 on s1']) && t.log.indexOf('apply A1 on s1') > t.log.indexOf('page holds s2') && same(t.page.memory, { code: 'A1', secret: 's1' }) && t.page.secret === 's2')
      const waits = t.owed()
      await t.settle()
      check('order (I1): so the new session counts as new: Pay waits, the code is applied on it once, and it is on the session Stripe will charge', waits && same(asked(t.log, 's2'), ['apply A1 on s2']) && s2.code === 'A1' && same(t.page.memory, { code: 'A1', secret: 's2' }) && !t.owed() && t.page.note === null)
      // the same, and the new session refuses the code: said, never silent
      const r1 = { secret: 'r1', code: null as string | null }
      const r2 = { secret: 'r2', code: null as string | null }
      const u = stage()
      u.open(r1)
      const startAgain = u.replacingStart(r2)
      const applyAgain = u.changeCode('A1', false, { anyway: true })
      await Promise.all([startAgain, applyAgain])
      u.setMode('refuse')
      await u.settle()
      check('order (I1): and when the new session refuses it, the page says so: the code is on the session, or the words are shown', r2.code === null && u.page.note === DISCOUNT_REFUSED && u.page.memory === null && !u.owed())
    }

    // the customer's own Remove: the session's change event comes before the call has answered
    {
      const s1 = { secret: 's1', code: null as string | null }
      const t = stage()
      t.open(s1)
      await t.changeCode('A1')
      await t.settle()
      await t.changeCode(null)
      await t.settle()
      check('order: the customer\'s own Remove is never read as a lost code: the effect leaves a call of the box alone until it has ended, and nothing is said', same(t.log, ['apply A1 on s1', 'remove on s1']) && t.page.said.length === 0 && t.page.note === null && t.page.memory === null && t.page.field === '')
    }

    // the page's own re-apply and the customer's own Apply at the same moment: one call at a time, never two codes fighting
    {
      const run = async (first: 'customer' | 'page') => {
        const s1 = { secret: 's1', code: null as string | null }
        const s2 = { secret: 's2', code: null as string | null }
        const t = stage()
        t.open(s1)
        await t.changeCode('A1')
        await t.settle()
        await t.replacingStart(s2)
        if (first === 'customer') {
          const mine = t.changeCode('B2')
          await t.settle() // the effect runs while the customer's call is out
          await mine
          await t.settle()
        } else {
          const auto = t.settle()
          const mine = await t.changeCode('B2') // pressed while the re-apply is out
          await auto
          await t.settle()
          if (mine) t.log.push('THE CUSTOMER\'S CALL WAS MADE BESIDE THE RE-APPLY')
        }
        return { t, s2 }
      }
      const customer = await run('customer')
      check('order: the customer\'s Apply first: the effect starts nothing beside it, and the code Stripe took is the one remembered (the old one is never applied over it)', same(asked(customer.t.log, 's2'), ['apply B2 on s2']) && customer.s2.code === 'B2' && same(customer.t.page.memory, { code: 'B2', secret: 's2' }) && !customer.t.owed())
      const page = await run('page')
      check('order: the re-apply first: a press made while it is out is refused by the one rule, and the session holds the remembered code', same(asked(page.t.log, 's2'), ['apply A1 on s2']) && page.s2.code === 'A1' && same(page.t.page.memory, { code: 'A1', secret: 's2' }) && !page.t.owed())
      // the customer's own code is refused while the remembered one still waits for the new session: the wait is not lost
      const s1 = { secret: 's1', code: null as string | null }
      const s2 = { secret: 's2', code: null as string | null }
      const t = stage()
      t.open(s1)
      await t.changeCode('A1')
      await t.settle()
      await t.replacingStart(s2)
      t.setMode('refuse')
      const mine = t.changeCode('NOPE')
      await t.settle()
      await mine
      const note = t.page.note
      const still = t.owed()
      t.setMode('ok')
      await t.settle()
      check('order: the customer\'s other code is refused while the remembered one waits: the words are said, Pay still waits, and the remembered code is then applied, once', note === DISCOUNT_REFUSED && still && same(asked(t.log, 's2'), ['apply NOPE on s2', 'apply A1 on s2']) && s2.code === 'A1' && !t.owed())
    }

    // a re-apply that is refused, and the sessions after it
    {
      const s1 = { secret: 's1', code: null as string | null }
      const s2 = { secret: 's2', code: null as string | null }
      const s3 = { secret: 's3', code: null as string | null }
      const t = stage()
      t.open(s1)
      await t.changeCode('A1')
      await t.settle()
      await t.replacingStart(s2)
      t.setMode('refuse')
      await t.settle()
      const rounds = t.rounds()
      await t.settle()
      await t.settle()
      check('order: a re-apply that is refused is tried once on that session, the words are said and the code is forgotten: never a loop', same(asked(t.log, 's2'), ['apply A1 on s2']) && t.page.note === DISCOUNT_REFUSED && t.page.memory === null && !t.owed() && t.rounds() === rounds + 2)
      check('order (M1): and the field is cleared: the page never puts the refused code back in it', t.page.field === '' && !t.page.held.includes('A1'))
      t.setMode('ok')
      await t.replacingStart(s3)
      await t.settle()
      check('order: a new session after a refusal gets no code: the refused one is not applied again by itself, and Pay does not wait for it', asked(t.log, 's3').length === 0 && s3.code === null && t.page.memory === null && !t.owed())
    }

    // M2: a re-apply that gets no answer (the network): Pay does not come back at the full price in silence
    {
      const fresh = async (mode: Mode) => {
        const s1 = { secret: 's1', code: null as string | null }
        const s2 = { secret: 's2', code: null as string | null }
        const t = stage()
        t.open(s1)
        await t.changeCode('A1')
        await t.settle()
        await t.replacingStart(s2)
        t.setMode(mode)
        await t.settle()
        return { t, s2 }
      }
      const a = await fresh('network')
      const rounds = a.t.rounds()
      await a.t.settle()
      await a.t.settle()
      check('order (M2): a re-apply with no answer: Pay is off and the line beside it is "We could not check that code. Try again."', same(a.t.payNow(), { show: true, enabled: false, label: 'Pay $100.00', reason: 'We could not check that code. Try again.' }) && a.t.unchecked() && !a.t.owed())
      check('order (M2): the field holds the code (Apply tries it again), the same words are under the box, and the page does not try again by itself: never a loop', a.t.page.field === 'A1' && a.t.page.note === DISCOUNT_NOT_CHECKED && same(asked(a.t.log, 's2'), ['apply A1 on s2']) && a.t.rounds() === rounds + 2 && a.s2.code === null)
      // the customer tries again and it goes through
      a.t.setMode('ok')
      await a.t.changeCode('A1')
      await a.t.settle()
      check('order (M2): the customer applies it again and Stripe takes it: the code is on the session and Pay comes back', same(asked(a.t.log, 's2'), ['apply A1 on s2', 'apply A1 on s2']) && a.s2.code === 'A1' && a.t.payNow().enabled && !a.t.unchecked() && a.t.page.note === null && a.t.page.field === '')
      // the customer removes it and pays the full price
      const b = await fresh('network')
      b.t.setMode('ok')
      await b.t.changeCode(null)
      await b.t.settle()
      check('order (M2): or the customer presses Remove: Stripe is asked to hold no code (it answers success with none on), the field is empty, and Pay comes back at the full price', same(asked(b.t.log, 's2'), ['apply A1 on s2', 'remove on s2']) && b.s2.code === null && b.t.page.memory === null && b.t.page.field === '' && b.t.page.note === null && b.t.payNow().enabled && !b.t.unchecked())
      // the customer tries again and the network is still down
      const c = await fresh('network')
      await c.t.changeCode('A1')
      await c.t.settle()
      check('order (M2): tried again with the network still down: Pay still waits with the same line', !c.t.payNow().enabled && c.t.payNow().reason === DISCOUNT_NOT_CHECKED && c.t.unchecked() && c.t.page.note === DISCOUNT_NOT_CHECKED)
      await c.t.changeCode(null)
      await c.t.settle()
      check('order (M2): a Remove that gets no answer either leaves Pay waiting, with "We could not remove the code. Try again." under the box', !c.t.payNow().enabled && c.t.payNow().reason === DISCOUNT_NOT_CHECKED && c.t.unchecked() && c.t.page.note === DISCOUNT_NOT_REMOVED)
      // the customer tries again and Stripe refuses it
      const d = await fresh('network')
      d.t.setMode('refuse')
      await d.t.changeCode('A1')
      await d.t.settle()
      check('order (M2): tried again and refused: "That code doesn\'t work." is said, the code is forgotten, and Pay comes back (the customer has been told)', d.t.page.note === DISCOUNT_REFUSED && d.t.page.memory === null && d.t.payNow().enabled && !d.t.unchecked())
      // Stripe took the code and only the answer was lost: the session says so
      const e = await fresh('answer lost')
      check('order (M2): when Stripe took the code and only the answer was lost, the session is believed: applied, Pay does not wait', e.s2.code === 'A1' && same(e.t.page.memory, { code: 'A1', secret: 's2' }) && e.t.payNow().enabled && !e.t.unchecked() && same(asked(e.t.log, 's2'), ['apply A1 on s2']))
      check('order (N2): and the line under the box goes with it: "We could not check that code." is not left beside "Code applied."', e.t.page.note === null)
      // the new session is already gone when the re-apply reaches it
      const f = await fresh('inactive')
      check('order (M2): a re-apply answered "no longer active" starts the page again and is not counted as applied: Pay waits with the line', f.t.page.recovered === 1 && f.t.unchecked() && f.t.payNow().reason === DISCOUNT_NOT_CHECKED && f.t.page.field === 'A1')
      const s3 = { secret: 's3', code: null as string | null }
      f.t.setMode('ok')
      await f.t.replacingStart(s3)
      await f.t.settle()
      check('order (M2): on the session that follows nothing is applied by itself (never a loop): Pay still waits, and the customer\'s Apply puts the code on THAT session', asked(f.t.log, 's3').length === 0 && f.t.unchecked() && !f.t.payNow().enabled && (await f.t.changeCode('A1')) && s3.code === 'A1' && f.t.payNow().enabled)
    }

    // N2: what the card form emits in the middle of an update is not believed
    {
      const s1 = { secret: 's1', code: null as string | null }
      const t = stage()
      t.open(s1)
      await t.changeCode('A1')
      await t.settle()
      // an address post or a delivery choice: the form emits a session without the discount, then the session with it
      await t.update(async (emit) => { s1.code = null; emit(); await tick(); emit(); await tick(); s1.code = 'A1'; emit(); await tick() })
      await t.settle()
      check('order (N2): a session without its discount in the middle of an update is not a lost code: nothing is said, nothing forgotten, nothing asked of Stripe', t.page.said.length === 0 && t.page.note === null && same(t.page.memory, { code: 'A1', secret: 's1' }) && same(t.log, ['apply A1 on s1']) && t.page.field === '' && !t.owed())
      // the update ends and the discount is really gone: then it is lost, said once
      await t.update(async (emit) => { s1.code = null; emit(); await tick() })
      const during = t.page.said.length
      await t.settle()
      check('order (N2): once the update has ended and the session still holds none, the code is lost and the words are said', during === 0 && same(t.page.said, [DISCOUNT_REFUSED]) && t.page.note === DISCOUNT_REFUSED && t.page.memory === null)
      // and should the session name the code again, the words go
      s1.code = 'A1'
      await t.settle()
      check('order (N2): a session that names the code again after the page called it lost is learned again, and "That code doesn\'t work." is cleared', t.page.note === null && same(t.page.memory, { code: 'A1', secret: 's1' }) && same(t.log, ['apply A1 on s1']))
      // a line that is about something else stays: a Remove that got no answer, under the applied code
      t.setMode('network')
      await t.changeCode(null)
      await t.settle()
      await t.settle()
      check('order (N2): a line that still holds is not cleared by it: "We could not remove the code. Try again." stays under the applied code', t.page.note === DISCOUNT_NOT_REMOVED && s1.code === 'A1' && same(t.page.memory, { code: 'A1', secret: 's1' }))
    }

    // M9: Stripe.js throws: only the session's missing flag is a refusal
    {
      const s1 = { secret: 's1', code: null as string | null }
      const s2 = { secret: 's2', code: null as string | null }
      const t = stage()
      t.open(s1)
      await t.changeCode('A1')
      await t.settle()
      await t.replacingStart(s2)
      t.setMode('throw')
      await t.settle()
      check('order (M9): a re-apply that Stripe.js throws on for another reason is not a bad code: nothing is forgotten, Pay waits with "We could not check that code. Try again."', same(asked(t.log, 's2'), ['apply A1 on s2']) && !t.page.said.includes(DISCOUNT_REFUSED) && t.page.note === DISCOUNT_NOT_CHECKED && t.page.memory !== null && t.page.memory.code === 'A1' && t.unchecked() && t.page.field === 'A1' && t.payNow().reason === DISCOUNT_NOT_CHECKED)
      t.setMode('ok')
      await t.changeCode('A1')
      check('order (M9): and the good code goes on when the customer applies it again', s2.code === 'A1' && t.payNow().enabled && !t.unchecked())
      const u = stage()
      u.open({ secret: 'u1', code: null })
      u.page.field = 'A1'
      u.setMode('throw')
      await u.changeCode('A1')
      check('order (M9): the customer\'s own Apply that throws so reads "We could not check that code. Try again.", the field keeps the code', u.page.note === DISCOUNT_NOT_CHECKED && u.page.field === 'A1' && !u.page.said.includes(DISCOUNT_REFUSED))
      const n1 = { secret: 'n1', code: null as string | null }
      const n2 = { secret: 'n2', code: null as string | null }
      const v = stage()
      v.open(n1)
      await v.changeCode('A1')
      await v.settle()
      await v.replacingStart(n2)
      v.setMode('no codes')
      await v.settle()
      check('order (M9): a session that takes no codes is still a refusal: "That code doesn\'t work.", the code forgotten, the field cleared, Pay not held', v.page.note === DISCOUNT_REFUSED && v.page.memory === null && v.page.field === '' && !v.unchecked() && v.payNow().enabled && same(asked(v.log, 'n2'), ['apply A1 on n2']))
    }

    // a Remove or an Apply that reaches a session that is gone
    {
      const s1 = { secret: 's1', code: null as string | null }
      const s2 = { secret: 's2', code: null as string | null }
      const t = stage()
      t.open(s1)
      await t.changeCode('A1')
      await t.settle()
      t.setMode('inactive')
      await t.changeCode(null)
      t.setMode('ok')
      await t.replacingStart(s2)
      await t.settle()
      check('order (M2): a Remove answered "no longer active": the customer\'s wish stands, the session that follows gets no code and Pay does not wait', t.page.recovered === 1 && t.page.memory === null && asked(t.log, 's2').length === 0 && s2.code === null && !t.owed() && !t.unchecked())
      const u = stage()
      u.open({ secret: 'u1', code: null })
      u.page.field = 'A1'
      u.setMode('inactive')
      await u.changeCode('A1')
      check('order (M2): an Apply answered "no longer active" is said too: "We could not check that code. Try again." (the page starts again, the field keeps the code)', u.page.recovered === 1 && u.page.note === DISCOUNT_NOT_CHECKED && u.page.field === 'A1' && u.page.memory === null)
    }

    // a reload with a code on the session: learned from the session, no call
    {
      const s1 = { secret: 's1', code: 'A1' as string | null }
      const t = stage()
      t.open(s1)
      await t.settle()
      check('order: a page that loads a session holding a code remembers it from the session and asks Stripe for nothing', t.log.length === 0 && same(t.page.memory, { code: 'A1', secret: 's1' }) && !t.owed() && t.page.field === '')
    }

    // the same session loses its code without this page (taken off in another tab): nothing is applied by itself
    {
      const s1 = { secret: 's1', code: null as string | null }
      const t = stage()
      t.open(s1)
      await t.changeCode('A1')
      await t.settle()
      s1.code = null
      await t.settle()
      check('order (M1): the same session lost its code without this page: nothing is applied by itself, the page says the code is not on the order, and does not put it back in the field', same(t.log, ['apply A1 on s1']) && t.page.memory === null && t.page.note === DISCOUNT_REFUSED && t.page.field === '' && !t.page.held.includes('A1') && !t.owed())
      await t.settle()
      check('order (M1): said once: the next runs of the effect change nothing', t.page.note === DISCOUNT_REFUSED && t.page.field === '' && same(t.log, ['apply A1 on s1']))
    }

    // M1: the code is refused at the Pay press (Stripe takes the discount off the session and charges nothing)
    {
      const s1 = { secret: 's1', code: null as string | null }
      const t = stage()
      t.open(s1)
      await t.changeCode('A1')
      await t.settle()
      t.page.paying = true
      s1.code = null // the session's change event comes while the press is still out
      await t.settle()
      const during = { field: t.page.field, asked: t.log.length }
      t.lostAtPay()
      t.page.paying = false
      await t.settle()
      check('order (M1): a code lost at the Pay press: the field is empty during and after, the code is never put back, nothing is applied again', during.field === '' && during.asked === 1 && t.page.field === '' && !t.page.held.includes('A1') && same(t.log, ['apply A1 on s1']) && t.page.memory === null)
      check('order (M1): the words are under the box and beside Pay, and Pay does not wait: a fresh press is asked', t.page.note === DISCOUNT_REFUSED && t.page.payLine === CODE_LOST_AT_PAY && !t.owed())
    }

    // the wiring this stand-in copies is the page's own: the rule first, the one call, the step taken, one effect
    {
      const src = readFileSync(join(__dirname, '../components/checkout/CheckoutPage.tsx'), 'utf8')
      const handler = src.slice(src.indexOf('const changeCode = async'), src.indexOf('const applyCode ='))
      check('order: the page\'s handler is the rule, the one call and the step, in that order, and decides nothing itself', handler.indexOf('if (!mayChangeCode(') !== -1 && handler.indexOf('if (!mayChangeCode(') < handler.indexOf('codeBusy.current = true') && handler.indexOf('codeBusy.current = true') < handler.indexOf('await runCodeCall(') && handler.indexOf('await runCodeCall(') < handler.indexOf('takeCodeStep(done.step)') && /\} finally \{\s*codeBusy\.current = false\s*setCodeWorking\(false\)\s*\}/.test(handler) && !/outcome|=== 'done'|=== 'refused'|again\)/.test(handler.replace(/if \(!again\) \{ setPayError\(null\); setPressMessage\(null\) \}[^\n]*/, '')))
      check('order: a step is taken in one place: the memory, the field, the note, the stored arrival', /const takeCodeStep = \(step: CodeStep\) => \{\s*rememberedCode\.current = step\.memory\s*if \(step\.field !== null\) setCodeInput\(step\.field\)\s*setCodeNote\(step\.note\)\s*if \(step\.forgetArrival\)/.test(src) && (src.match(/takeCodeStep\(/g) ?? []).length === 3 && same(codeLostStep(), { memory: null, field: '', note: DISCOUNT_REFUSED, forgetArrival: false, recover: false }))
    }
  }

  // --- P1: the session the page holds after a call of the box, with the card already complete. Seen on Stripe's
  // sandbox (2026-12-21), for Apply and for Remove alike: the form's change events come BEFORE the call answers
  // (cannot confirm; cannot confirm with the new total; can confirm with the new total), and the call's own answer
  // is a session from while the update was out: `canConfirm: false`. No event follows it. The live session
  // (`getSession()`) says `canConfirm: true` throughout. So the session the page puts in place after a call is the
  // live one, never the answer's: `runCodeCall` reads it, and the page only installs what it is given ---
  {
    type Live = { canConfirm: boolean; total: number; code: string | null }
    type Order = 'events first' | 'no event' | 'event after'
    const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
    const stand = (order: Order, refuse = false) => {
      const turns = createTurns({ limitMs: 2000 })
      const inTurn = <T,>(link: () => Promise<T>, onStall: () => T): Promise<T> => turns.run(link, onStall)
      // the card is complete: Stripe's live session can be confirmed
      let live: Live = { canConfirm: true, total: 50000, code: null }
      let heard: (s: Live) => void = () => undefined
      const emit = (next: Live) => { live = next; heard(next) }
      const call = async (code: string | null) => {
        await tick()
        if (refuse) {
          // as seen for a refused code: cannot confirm, then can again, and an error for an answer
          emit({ ...live, canConfirm: false }); emit({ ...live, canConfirm: true })
          return { type: 'error' as const, error: { message: 'This promotion code is invalid.', code: 'invalidCode' } }
        }
        const total = code !== null ? 45000 : 50000
        if (order === 'events first') { emit({ ...live, canConfirm: false }); emit({ canConfirm: false, total, code }); emit({ canConfirm: true, total, code }) }
        else if (order === 'no event') live = { canConfirm: true, total, code }
        else { live = { canConfirm: false, total, code }; setTimeout(() => emit({ canConfirm: true, total, code }), 0) }
        // the call's own answer: the session as it was while the update was out
        return { type: 'success' as const, session: { canConfirm: false, total, code } as Live }
      }
      const form = { applyPromotionCode: (code: string) => call(code.toUpperCase()), removePromotionCode: () => call(null), getSession: () => live } as unknown as CodeActions<Live>
      const page = { form: form as CodeActions<Live> | null, session: live as Live | null, memory: null as CodeMemory }
      heard = (s) => { page.session = s } // as the page's onChange: setSession(s)
      // as the page's changeCode, with its one line that installs the session after the call
      const changeCode = async (code: string | null) => {
        const done = await runCodeCall<Live>({ code, again: false, inTurn, current: () => ({ actions: page.form, secret: 's1' }), memory: () => page.memory })
        page.memory = done.step.memory
        if (done.session !== null && done.used !== null && page.form === done.used) page.session = done.session
        return done
      }
      // Pay as the page draws it for a pickup with everything else in order: only the session's canConfirm varies
      const pay = () => payView({ delivery: 'pickup', ready: page.session !== null, canConfirm: page.session?.canConfirm === true, shippingChosen: false, contactOk: true, addressOk: true, shipping: 'idle', offersStale: false, busy: turns.out() > 0, total: page.session ? String(page.session.total) : null, settled: 'ok' })
      return { page, changeCode, pay, live: () => live }
    }
    for (const order of ['events first', 'no event', 'event after'] as Order[]) {
      const t = stand(order)
      const before = t.pay()
      await t.changeCode('proof10')
      await tick(); await tick()
      const applied = { pay: t.pay(), session: t.page.session }
      check(`card first (P1), ${order}: the card is complete and Pay is on; Apply; Pay is on again, with the discounted total and the code on the session drawn`, before.enabled && applied.pay.enabled && applied.pay.reason === null && applied.session?.total === 45000 && applied.session?.code === 'PROOF10' && applied.session?.canConfirm === t.live().canConfirm)
      await t.changeCode(null)
      await tick(); await tick()
      check(`card first (P1), ${order}: Remove; Pay is on again, with the full total and no code`, t.pay().enabled && t.pay().reason === null && t.page.session?.total === 50000 && t.page.session?.code === null && t.page.session?.canConfirm === t.live().canConfirm)
    }
    {
      const t = stand('events first')
      const done = await t.changeCode('proof10')
      check('card first (P1): the session put in place is the live one, the very object, not the answer\'s', done.session === t.live() && t.page.session === t.live())
      const u = stand('no event', true)
      const refused = await u.changeCode('nope')
      check('card first (P1): a refused code leaves Pay on: the page holds the live session after that call too', refused.step.note === DISCOUNT_REFUSED && u.pay().enabled && u.page.session === u.live() && u.page.session?.code === null)
      // a card form whose live session cannot be read: the answer's session is used, as before (never a throw)
      const turns = createTurns({ limitMs: 2000 })
      const answer = { canConfirm: false, total: 45000, code: 'X' }
      const broken = { applyPromotionCode: async () => ({ type: 'success' as const, session: answer }), removePromotionCode: async () => ({ type: 'success' as const, session: answer }), getSession: () => { throw new Error('gone') } } as unknown as CodeActions<Live>
      const safe = await runCodeCall<Live>({ code: 'x', again: false, inTurn: (link, onStall) => turns.run(link, onStall), current: () => ({ actions: broken, secret: 's1' }), memory: () => null }).then((d) => d.session, () => 'threw' as const)
      check('card first (P1): a live session that cannot be read never throws: the answer\'s session stands in', safe === answer)
      const none = await runCodeCall<Live>({ code: 'x', again: false, inTurn: (link, onStall) => turns.run(link, onStall), current: () => ({ actions: null, secret: null }), memory: () => null })
      check('card first (P1): no card form, no session', none.session === null && none.used === null)
    }
    {
      const src = readFileSync(join(__dirname, '../components/checkout/CheckoutPage.tsx'), 'utf8')
      check('card first (P1): the page installs the session `runCodeCall` gives it, while its object is still the page\'s, in one line', (src.match(/if \(done\.session !== null && done\.used !== null && actionsRef\.current === done\.used\) setSession\(done\.session\)/g) ?? []).length === 1 && !/P1-TEMP|__p1/.test(src))
      const lib = readFileSync(join(__dirname, '../lib/checkoutPage.ts'), 'utf8')
      const run = lib.slice(lib.indexOf('export async function runCodeCall'), lib.indexOf('export function learnCode'))
      check('card first (P1): the answer\'s session is never returned where the live one can be read', /liveSession\(used\)/.test(run) && !/session: answer !== null && answer\.type === 'success' \? answer\.session : null/.test(run))
    }
  }

  // --- P2: a reload on Pick up keeps the name as a reload on Deliver does. Deliver's comes back from admin's start
  // answer (`shipTo.name`); a pickup's answer has no shipTo, so the name comes back from the same answer's `contact`.
  // Nothing new is stored by the site ---
  {
    const { formFromContact } = pagePure as unknown as { formFromContact?: (contact: { name?: string; phone?: string } | null | undefined, previous: ReturnType<typeof emptyAddress>) => ReturnType<typeof emptyAddress> }
    check('pickup name (P2): there is one pure step for it', typeof formFromContact === 'function')
    if (formFromContact) {
      const empty = emptyAddress()
      check('pickup name (P2): an empty form takes the name and the phone admin holds', same(formFromContact({ name: 'Proof Person', phone: '555 0100' }, empty), { ...empty, name: 'Proof Person', phone: '555 0100' }))
      check('pickup name (P2): a typed name is never written over, a typed phone neither', same(formFromContact({ name: 'Old Name', phone: '555 0100' }, { ...empty, name: 'New Name' }), { ...empty, name: 'New Name', phone: '555 0100' }) && same(formFromContact({ name: 'Old', phone: '1' }, { ...empty, name: 'A', phone: '2' }), { ...empty, name: 'A', phone: '2' }))
      check('pickup name (P2): no contact, or an empty one, changes nothing (the very same form)', formFromContact(null, empty) === empty && formFromContact(undefined, empty) === empty && formFromContact({}, empty) === empty)
      check('pickup name (P2): no address field is touched', (() => { const f = { ...empty, line1: 'L', city: 'C', state: 'CA', postal_code: '90012' }; const g = formFromContact({ name: 'N' }, f); return g.line1 === 'L' && g.city === 'C' && g.state === 'CA' && g.postal_code === '90012' && g.name === 'N' && g.phone === '' })())
    }
    const src = readFileSync(join(__dirname, '../components/checkout/CheckoutPage.tsx'), 'utf8')
    const apply = src.slice(src.indexOf('const applyStart = useCallback('), src.indexOf('const titlesBefore') > src.indexOf('const applyStart = useCallback(') ? src.indexOf('const titlesBefore') : src.indexOf('const applyStart = useCallback(') + 6000)
    check('pickup name (P2): the page fills it from the first start answer of a page load only (a field cleared later is not filled again), after the address of a delivery', /const firstAnswer = psRef\.current\.start === null/.test(apply) && apply.indexOf('const firstAnswer = psRef.current.start === null') < apply.indexOf("dispatch({ type: 'start'") && /if \(firstAnswer\) \{\s*const withContact = formFromContact\(d\.contact, formRef\.current\)\s*if \(withContact !== formRef\.current\) \{ formRef\.current = withContact; setForm\(withContact\) \}\s*\}/.test(apply) && apply.indexOf('formFromShipTo(d.shipTo, f)') < apply.indexOf('formFromContact(d.contact'))
    const store = [src, readFileSync(join(__dirname, '../lib/checkoutPage.ts'), 'utf8'), readFileSync(join(__dirname, '../lib/checkoutClient.ts'), 'utf8')].join('\n')
    check('pickup name (P2): the site stores no name: no storage call names one', !/(localStorage|sessionStorage)\.setItem\([^)]*name/i.test(store.replace(/setItem\([A-Z_]*KEY/g, 'setItem(KEY')))
  }

  // --- R2: the read of the code an order was paid with can never keep a customer who has paid from the done page:
  // it is made BEFORE the confirm, and a session that cannot be read answers null (never a throw) ---
  {
    const paidCodeOf = (pagePure as unknown as { paidCodeOf?: (i: { session: () => unknown; remembered: string | null }) => string | null }).paidCodeOf
    check('paid code (R2): there is one pure step for the read', typeof paidCodeOf === 'function')
    if (paidCodeOf) {
      const withCode = { total: { discount: { minorUnitsAmount: 5000 } }, discountAmounts: [{ minorUnitsAmount: 5000, promotionCode: 'WELCOME10-ABC123' }] }
      const noName = { total: { discount: { minorUnitsAmount: 5000 } }, discountAmounts: [] }
      const none = { total: { discount: { minorUnitsAmount: 0 } }, discountAmounts: [] }
      check('paid code (R2): Stripe\'s own name for the code, else the one the page applied, and none when the session holds no discount (as before)', paidCodeOf({ session: () => withCode, remembered: 'other' }) === sessionDiscount(withCode as never).code && sessionDiscount(withCode as never).code !== null && paidCodeOf({ session: () => noName, remembered: 'welcome10-abc123' }) === 'welcome10-abc123' && paidCodeOf({ session: () => noName, remembered: null }) === null && paidCodeOf({ session: () => none, remembered: 'welcome10-abc123' }) === null)
      let threw = false
      let answer: string | null = 'unset'
      try { answer = paidCodeOf({ session: () => { throw new Error('This checkout object can no longer be used.') }, remembered: 'welcome10-abc123' }) } catch { threw = true }
      check('paid code (R2): a session that cannot be read answers null, never a throw', !threw && answer === null)
      check('paid code (R2): a session that is not one answers null too', [null, undefined, 7, 'x', {}, { total: null }, { discountAmounts: 'x' }].every((odd) => { try { return paidCodeOf({ session: () => odd, remembered: 'a' }) === null } catch { return false } }))
    }
    const src = readFileSync(join(__dirname, '../components/checkout/CheckoutPage.tsx'), 'utf8')
    const pay = src.slice(src.indexOf('const pay = async () => {'), src.indexOf('// A press message goes when its reason no longer holds'))
    const read = pay.indexOf('const paidWith = paidCodeOf({ session: () => actions.getSession(), remembered: rememberedCode.current?.code ?? null })')
    const confirm = pay.indexOf('const confirmed = await confirmOrAsk({')
    check('paid code (R2): the page reads it once, before the confirm, and hands that to both exits', read !== -1 && confirm !== -1 && read < confirm && (pay.match(/paidCodeOf\(/g) ?? []).length === 1 && (pay.match(/leaveAsPaid\(captured\.order\?\.lines \?\? \[\], token, paidWith\)/g) ?? []).length === 2 && !/paidCode\(\)/.test(src))
    // nothing between a payment and the exit reads the card form: each exit follows its "paid" at once
    check('paid code (R2): between "paid" and the exit nothing is read from the card form', /if \(confirmed\.then === 'done'\) \{\s*leaving = true\s*leaveAsPaid\(captured\.order\?\.lines \?\? \[\], token, paidWith\)\s*return\s*\}/.test(pay) && /\/\/ Paid, or being confirmed[^\n]*\n\s*leaving = true\s*leaveAsPaid\(captured\.order\?\.lines \?\? \[\], token, paidWith\)/.test(pay))
  }

  // --- R3: the kept Deliver / Pick up word belongs to a checkout, not to the tab. It is used only when a stored
  // checkout id came with it (else it is removed), and the first start answer of a page load that is not `ok`
  // removes it, so "Try again" (a reload) after a pickup that cannot start asks to deliver, as before the word ---
  {
    const pure = pagePure as unknown as {
      keptChoice?: (i: { stored: string | null | undefined; checkoutId: string | null }) => { delivery: 'ship' | 'pickup'; forget: boolean }
      firstStartDropsWord?: (result: { kind: string }) => boolean
    }
    check('kept word (R3): the two steps exist', typeof pure.keptChoice === 'function' && typeof pure.firstStartDropsWord === 'function')
    if (pure.keptChoice && pure.firstStartDropsWord) {
      const keptChoice = pure.keptChoice
      const drops = pure.firstStartDropsWord
      const WORD = pagePure.DELIVERY_CHOICE_KEY
      const NOW = 1_800_000_000_000
      // a page load of a cart's checkout, as the mount effect does it: the stored record, the word, the cart, the first start
      const load = (i: { record: string | null; word: string | null; cart: number; answer: 'ok ship' | 'ok pickup' | 'retry' | 'invalid' | 'closed' | 'closed token' | 'empty' | 'not_found' }) => {
        const session = new Map<string, string>()
        if (i.word !== null) session.set(WORD, i.word)
        const stored = parseStoredCheckout(i.record, NOW)
        const choice = keptChoice({ stored: session.get(WORD) ?? null, checkoutId: stored.checkoutId })
        if (choice.forget) session.delete(WORD)
        if (i.cart === 0) { session.delete(WORD); return { asked: null as string | null, word: session.get(WORD) ?? null } }
        const asked = choice.delivery
        const result = i.answer === 'ok ship' || i.answer === 'ok pickup' ? { kind: 'ok', delivery: i.answer === 'ok pickup' ? 'pickup' as const : 'ship' as const } : i.answer === 'closed token' ? { kind: 'closed', statusToken: 'st_' + 'k'.repeat(40) } : { kind: i.answer }
        if (drops(result)) session.delete(WORD)
        // as applyStart: an ok answer of a cart's start writes the word admin answered with
        if (result.kind === 'ok') { const keep = pagePure.deliveryToKeep({ link: false, delivery: (result as { delivery: 'ship' | 'pickup' }).delivery }); if (keep !== null) session.set(WORD, keep) }
        return { asked, word: session.get(WORD) ?? null }
      }
      const live = JSON.stringify({ checkoutId: 'co_1', email: 'a@b.co', expiresAt: NOW + 60_000 })
      const expired = JSON.stringify({ checkoutId: 'co_1', email: 'a@b.co', expiresAt: NOW - 1 })
      check('kept word (R3): a reload of a Pick up checkout asks for a pickup and keeps the word (the stored id came with it)', same(load({ record: live, word: 'pickup', cart: 1, answer: 'ok pickup' }), { asked: 'pickup', word: 'pickup' }) && same(load({ record: live, word: 'ship', cart: 1, answer: 'ok ship' }), { asked: 'ship', word: 'ship' }))
      check('kept word (R3): a word with no stored checkout (the order was paid or the cart emptied in another tab, or this is the next order) is not used: the page asks to deliver, and the word is removed before the call', same(load({ record: null, word: 'pickup', cart: 1, answer: 'retry' }), { asked: 'ship', word: null }) && same(load({ record: null, word: 'pickup', cart: 1, answer: 'ok ship' }), { asked: 'ship', word: 'ship' }) && same(keptChoice({ stored: 'pickup', checkoutId: null }), { delivery: 'ship', forget: true }))
      check('kept word (R3): a stored record that expired is no checkout: the same', same(load({ record: expired, word: 'pickup', cart: 1, answer: 'ok ship' }), { asked: 'ship', word: 'ship' }) && same(load({ record: '{', word: 'pickup', cart: 1, answer: 'retry' }), { asked: 'ship', word: null }))
      check('kept word (R3): an empty cart removes the word (no start is made)', same(load({ record: live, word: 'pickup', cart: 0, answer: 'empty' }), { asked: null, word: null }) && same(load({ record: null, word: 'pickup', cart: 0, answer: 'empty' }), { asked: null, word: null }))
      check('kept word (R3): a first start that is not ok removes the word: "Try again" reloads and then asks to deliver', (['retry', 'invalid', 'closed', 'closed token', 'empty', 'not_found'] as const).every((answer) => { const first = load({ record: live, word: 'pickup', cart: 1, answer }); const again = load({ record: live, word: first.word, cart: 1, answer: 'ok ship' }); return first.asked === 'pickup' && first.word === null && again.asked === 'ship' && again.word === 'ship' }))
      check('kept word (R3): nothing is removed where nothing is kept, and no word is ever made up', same(keptChoice({ stored: null, checkoutId: null }), { delivery: 'ship', forget: false }) && same(keptChoice({ stored: null, checkoutId: 'co_1' }), { delivery: 'ship', forget: false }) && same(keptChoice({ stored: 'anything', checkoutId: 'co_1' }), { delivery: 'ship', forget: false }) && same(keptChoice({ stored: undefined, checkoutId: 'co_1' }), { delivery: 'ship', forget: false }) && drops({ kind: 'ok' }) === false)
    }
    const src = readFileSync(join(__dirname, '../components/checkout/CheckoutPage.tsx'), 'utf8')
    check('kept word (R3, page): the word is read with the stored record\'s id, removed when it has none and on an empty cart, and the start asks with what is left', /const dropKeptWord = \(\) => \{ try \{ window\.sessionStorage\.removeItem\(DELIVERY_CHOICE_KEY\) \} catch \{[^}]*\} \}/.test(src) && /const choice = keptChoice\(\{ stored: keptDelivery, checkoutId: stored\.checkoutId \}\)\s*if \(choice\.forget\) dropKeptWord\(\)\s*const startWith = choice\.delivery\s*dispatch\(\{ type: 'kept', delivery: startWith \}\)/.test(src) && /if \(lines\.length === 0\) \{ dropKeptWord\(\); dispatch\(\{ type: 'start', result: \{ kind: 'empty' \}, titleOf: \(\) => null \}\); return \}/.test(src))
    check('kept word (R3, page): the first answer of the page load removes it unless it is ok, before the answer is applied', /const first = await buildStart\(startWith\)\s*const result = await postStart\(first\.request\)\s*if \(alive\) \{\s*(?:\/\/[^\n]*\n\s*)*if \(firstStartDropsWord\(result\)\) dropKeptWord\(\)\s*applyStart\(result, first\.sent\)\s*\}/.test(src) && (src.match(/firstStartDropsWord\(/g) ?? []).length === 1)
  }

  // --- R4: the code field names its hint for assistive tech only while the hint is drawn ---
  {
    const describedBy = (pagePure as unknown as { codeFieldDescribedBy?: (id: string, hint: string | null) => string }).codeFieldDescribedBy
    check('hint (R4): there is one pure step for what the field is described by', typeof describedBy === 'function')
    if (describedBy) {
      check('hint (R4): with no hint the field names its note only; with a hint, the note and the hint', describedBy('x', null) === 'x-note' && describedBy('x', '') === 'x-note' && describedBy('x', pagePure.DISCOUNT_PRESS_APPLY) === 'x-note x-hint')
    }
    const parts = readFileSync(join(__dirname, '../components/checkout/parts.tsx'), 'utf8')
    check('hint (R4): the field asks that step, and the hint\'s line is drawn under the same condition (the field is only there while no code is applied)', /aria-describedby=\{codeFieldDescribedBy\(id, hint\)\}/.test(parts) && !/aria-describedby=\{`\$\{id\}-note \$\{id\}-hint`\}/.test(parts) && /\{!applied && hint && <p id=\{`\$\{id\}-hint`\}/.test(parts) && /<p id=\{`\$\{id\}-note`\} role="alert"/.test(parts))
  }

  // --- the address asks, in their real order (the live bug: an address changed while a post was out was never asked) ---
  {
    const A = addressKey(texas)
    const la: AddressForm = { ...texas, city: 'Los Angeles', state: 'CA', postal_code: '90012' }
    const B = addressKey(la)
    const half: AddressForm = { ...texas, city: 'Los Angeles' } // a new city with the old state and ZIP
    const priced: ShippingResult = { kind: 'offers', options: [{ id: 'r1', kind: 'carrier', label: 'x', amountCents: 100 }], selectedId: 'r1', totals: { subtotalCents: 1, shippingCents: 1, taxCents: 0, totalCents: 2 } }
    const noRates: ShippingResult = { kind: 'no_rates', clientSecret: 'cs_test_NEW_secret_NEW' }
    const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
    // The page as its address post sees it. `drawn` is what the last render drew (the page's psRef): an answer
    // changes the reducer's state at once, and `drawn` only at the next render. `run` is the page's post
    // (postAddressRun): the same guards, in the same order, and what each answer does.
    const page = () => {
      let state = pageReducer(initialState('ship'), { type: 'start', result: parseStartAnswer(200, startJson()), titleOf })
      const m = {
        form: texas, drawn: state, posted: null as string | null, asked: [] as string[], runs: 0,
        actions: true, dropped: false, focused: false, onState: false, stateChanged: false, now: 500_000, editedAt: 0,
        timer: null as { at: number; call: () => void } | null,
        retry: null as (() => void) | null,
        answer: (_: ShippingResult) => {},
        render: () => { m.drawn = state },
        formKey: () => (addressComplete(m.form) ? addressKey(m.form) : null),
        // the customer types: the page's addressChanged (the form, the time, the one timer)
        // (a change made on the State list ends its hold; an edit that drops a waiting retry owes its ask)
        edit: (next: AddressForm, focused: boolean, onState = false) => {
          if (m.retry) { m.retry = null; asks.owe() }
          m.form = next; m.focused = focused; m.onState = onState; if (onState) m.stateChanged = true; m.editedAt = m.now
          m.timer = addressComplete(next) ? { at: m.now + ADDRESS_PAUSE_MS, call: () => void asks.ask() } : null
        },
        // the customer leaves a field: the page's flushAddress
        // (leaving the State list starts the pause: the page's onBlur of the list; arriving on it, nothing is chosen yet)
        leave: (focusStays: boolean, onState = false) => { if (m.onState) m.editedAt = m.now; m.focused = focusStays; m.onState = onState; if (onState) m.stateChanged = false; m.timer = { at: m.now, call: () => void asks.ask() } },
        wait: async (ms: number) => {
          m.now += ms
          while (m.timer && m.timer.at <= m.now) { const t = m.timer; m.timer = null; t.call(); await settle() }
          await settle()
        },
        // the new form has loaded (the page's effect on a new object): the session has no address yet
        load: () => {
          m.actions = true; m.dropped = false; m.render()
          const key = m.formKey()
          const todo = afterLoadPost({ lacksAddress: true, hasStoredOrCompleteAddress: key !== null, complete: key !== null, formKey: key, postedKey: m.posted })
          if (todo === 'force') void asks.ask(true)
          else if (todo === 'post') void asks.ask()
        },
      }
      const run = async (force: boolean): Promise<string | null> => {
        m.runs += 1
        if (!canPostAddress({ hasActions: m.actions, hasCheckoutId: true, delivery: 'ship', shipping: m.drawn.shipping, paymentFailed: false, phase: m.drawn.phase, droppedForNoRates: m.dropped })) return null
        m.retry = null // a newer post replaces a waiting retry
        const key = m.formKey()
        if (key === null || (!force && key === m.posted)) return null
        m.asked.push(key)
        state = pageReducer(state, { type: 'working' })
        const result = await new Promise<ShippingResult>((resolve) => { m.answer = resolve })
        const before = state.clientSecret
        if (pagePure.afterShipping(result).do === 'retry') { m.retry = () => void asks.ask(true); return key }
        state = pageReducer(state, { type: 'shipping', result })
        if (result.kind === 'offers' || result.kind === 'no_rates' || result.kind === 'address') m.posted = key
        if (result.kind === 'offers') m.dropped = false
        // no rates and a new session: the page drops the form itself, and draws it at the next render
        if (result.kind === 'no_rates' && secretChanged(before, result.clientSecret)) { m.actions = false; m.dropped = true; return key }
        if (pagePure.afterShipping(result).do === 'restart') {
          // the session was replaced: a new form is loading, and the effect after its load posts the address
          state = pageReducer(state, { type: 'start', result: parseStartAnswer(200, startJson({ clientSecret: 'cs_test_AGAIN_secret_AGAIN' })), titleOf })
          m.actions = false; m.dropped = false; m.posted = null
        }
        return key
      }
      const asks = createAddressAsks({ run, formKey: () => m.formKey(), focused: () => m.focused, onState: () => m.onState, stateChanged: () => m.stateChanged, sinceEditMs: () => m.now - m.editedAt, later: (ms, call) => { m.timer = { at: m.now + ms, call } } })
      return { m, asks }
    }

    // ask A, change the address to B while A is out and leave its fields, then A answers
    const walk = async (answer: ShippingResult, how: 'left' | 'typed') => {
      const { m, asks } = page()
      void asks.ask()
      await settle()
      m.edit(la, how === 'typed')
      if (how === 'left') { m.leave(false); await m.wait(0) } // the field is left while the post is out
      const whileOut = [...m.asked]
      m.answer(answer) // no render follows: the page asks again in the same breath
      await settle()
      return { m, asks, whileOut }
    }

    {
      // the live bug: "no rates" for half an address, the session replaced, the finished address never asked
      const { m, whileOut } = await walk(noRates, 'left')
      check('asks: while A is out, B waits (one post at a time)', same(whileOut, [A]))
      check('asks, no rates: A answered "no rates" with a new session and B, left while A was out, is asked with no touch, before the page has drawn the answer', same(m.asked, [A, B]) && m.drawn.shipping !== 'no_rates', JSON.stringify(m.asked.map((k) => (k === A ? 'A' : k === B ? 'B' : '?'))))
      m.answer(priced)
      await settle()
      m.render()
      await m.wait(5 * ADDRESS_PAUSE_MS)
      check('asks, no rates: B is asked once, and its answer is the one the page holds', same(m.asked, [A, B]) && m.posted === B && m.drawn.shipping === 'offers')
    }
    {
      const { m } = await walk(priced, 'left')
      check('asks, priced: A priced and B, left while A was out, is asked', same(m.asked, [A, B]))
      m.answer(priced)
      await settle()
      await m.wait(5 * ADDRESS_PAUSE_MS)
      check('asks, priced: B is asked once', same(m.asked, [A, B]) && m.posted === B)
    }
    {
      const { m } = await walk({ kind: 'retry' }, 'left')
      check('asks, retry: A failed and B is asked at once (A\'s waiting retry is dropped, it was for another address)', same(m.asked, [A, B]) && m.retry === null)
      m.answer(priced)
      await settle()
      await m.wait(5 * ADDRESS_PAUSE_MS)
      check('asks, retry: B is asked once', same(m.asked, [A, B]) && m.posted === B)
    }
    {
      const { m } = await walk({ kind: 'expired' }, 'left')
      check('asks, a replaced session: nothing is posted while the new form loads (its load posts the address)', same(m.asked, [A]) && m.actions === false)
      m.load()
      await settle()
      check('asks, a replaced session: the new form posts B, the address on screen', same(m.asked, [A, B]))
      m.answer(priced)
      await settle()
      await m.wait(5 * ADDRESS_PAUSE_MS)
      check('asks, a replaced session: B is asked once', same(m.asked, [A, B]) && m.posted === B)
    }
    {
      // typed while A was out, the customer still in the field: asked after the pause, not before, and once
      const { m } = await walk(noRates, 'typed')
      check('asks, typing: B was typed while A was out and the customer is still in the field: not asked yet', same(m.asked, [A]) && m.timer !== null)
      await m.wait(ADDRESS_PAUSE_MS - 1)
      check('asks, typing: still not asked just before the pause is over', same(m.asked, [A]))
      await m.wait(1)
      check('asks, typing: asked when the customer has paused about a second, with no touch', same(m.asked, [A, B]))
      m.answer(priced)
      await settle()
      await m.wait(5 * ADDRESS_PAUSE_MS)
      check('asks, typing: B is asked once', same(m.asked, [A, B]))
    }
    {
      // half of a change is never sent: city, then state, then ZIP, each field left for the next
      const { m, asks } = page()
      void asks.ask()
      await settle()
      m.answer(priced)
      await settle()
      m.render()
      m.edit(half, true); await m.wait(300)
      m.leave(true); await m.wait(200) // from City to State
      m.edit({ ...half, state: 'CA' }, true); await m.wait(400)
      m.leave(true); await m.wait(300) // from State to ZIP
      m.edit({ ...half, state: 'CA', postal_code: '9001' }, true); await m.wait(250)
      m.edit(la, true); await m.wait(400)
      check('asks, field by field: no half address is sent while the customer moves through the fields', same(m.asked, [A]), JSON.stringify(m.asked.length))
      m.leave(false); await m.wait(0) // the ZIP is left for something that is not the address
      check('asks, field by field: the finished address is asked when its fields are left, at once', same(m.asked, [A, B]))
      m.answer(priced)
      await settle()
      check('asks, field by field: once', same(m.asked, [A, B]) && m.posted === B)
    }
    {
      // a forced ask (a new form, a retry) that meets a customer who is typing is kept, not lost
      const { m, asks } = page()
      void asks.ask()
      await settle()
      m.answer(priced)
      await settle()
      m.edit(texas, true) // a character typed and deleted: the same address as the one priced
      void asks.ask(true)
      await settle()
      check('asks, forced: not sent while the customer is typing', same(m.asked, [A]))
      await m.wait(ADDRESS_PAUSE_MS)
      check('asks, forced: sent after the pause, although the address is the one already priced', same(m.asked, [A, A]))
      m.answer(priced)
      await settle()
    }
    {
      // a post that a guard turned away asks nothing and owes nothing: no loop
      const { m, asks } = page()
      m.actions = false // the form is loading
      m.form = la
      await asks.ask()
      await asks.ask()
      check('asks: a post turned away by a guard is not made again by itself (what lifts the guard asks)', m.runs === 2 && m.asked.length === 0)
    }
    {
      // the State list: a person takes longer than a second to choose a state, so it never starts the pause
      const { m, asks } = page()
      void asks.ask()
      await settle()
      m.answer(priced)
      await settle()
      m.render()
      m.edit(half, true); await m.wait(300)
      m.leave(true, true); await m.wait(3000) // from City to the State list, held open 3 s
      check('asks, the State list: held open for 3 s with a new city and the old state, nothing is sent', same(m.asked, [A]) && m.timer === null, JSON.stringify(m.asked.length))
      m.edit({ ...half, state: 'CA' }, true, true); await m.wait(600) // a state chosen: the pause starts at the choice
      check('asks, the State list: a state chosen, and nothing is sent before the pause is over', same(m.asked, [A]) && m.timer !== null)
      m.leave(true); await m.wait(ADDRESS_PAUSE_MS - 1) // from the State list to the ZIP: the pause starts again when the list is left
      check('asks, the State list: left for the ZIP, the old ZIP is not sent at once', same(m.asked, [A]) && m.timer !== null)
      m.edit(la, true); await m.wait(300)
      check('asks, the State list: left for the ZIP, the pause of the other fields is back, and nothing was sent meanwhile', same(m.asked, [A]) && m.timer !== null)
      m.leave(false); await m.wait(0)
      check('asks, the State list: the finished address is asked when its fields are left', same(m.asked, [A, B]))
      m.answer(priced)
      await settle()
    }
    {
      // the state is the last thing changed: the address is asked when the list is left
      const { m, asks } = page()
      void asks.ask()
      await settle()
      m.answer(priced)
      await settle()
      const texasToCa: AddressForm = { ...texas, state: 'CA' }
      m.leave(true, true); await m.wait(3000) // the list opened with the mouse, nothing chosen yet
      check('asks, the State list (I-1): open with nothing chosen, nothing is sent', same(m.asked, [A]))
      m.edit(texasToCa, true, true); await m.wait(ADDRESS_PAUSE_MS - 1) // a state chosen with the mouse: the list keeps the focus, and nothing else is touched
      check('asks, the State list (I-1): the state chosen last, not asked before the pause is over', same(m.asked, [A]))
      await m.wait(1)
      check('asks, the State list (I-1): the state chosen last and nothing else touched: asked a second after the choice, although the list still has the focus', same(m.asked, [A, addressKey(texasToCa)]))
      m.answer(priced)
      await settle()
      await m.wait(10 * ADDRESS_PAUSE_MS)
      check('asks, the State list (I-1): asked once', same(m.asked, [A, addressKey(texasToCa)]) && m.posted === addressKey(texasToCa))
    }
    {
      // a forced ask that meets the State list is kept, and made when the list is left
      const { m, asks } = page()
      void asks.ask()
      await settle()
      m.answer(priced)
      await settle()
      m.focused = true; m.onState = true
      void asks.ask(true)
      await settle()
      await m.wait(5 * ADDRESS_PAUSE_MS)
      check('asks, the State list: a forced ask is not sent while the list has the focus', same(m.asked, [A]))
      m.leave(false); await m.wait(0)
      check('asks, the State list: the forced ask is made when the list is left, although the address is the one already priced', same(m.asked, [A, A]))
      m.answer(priced)
      await settle()
    }
    check('asks: on the State list the address is held until a state is chosen on it, whatever the time since the last edit; a choice starts the pause of any field', addressWait({ focused: true, onState: true, sinceEditMs: 0 }) === 'held' && addressWait({ focused: true, onState: true, stateChanged: false, sinceEditMs: 60_000 }) === 'held' && addressWait({ focused: true, onState: true, stateChanged: true, sinceEditMs: 300 }) === ADDRESS_PAUSE_MS - 300 && addressWait({ focused: true, onState: true, stateChanged: true, sinceEditMs: ADDRESS_PAUSE_MS }) === 0 && addressWait({ focused: true, onState: false, sinceEditMs: 60_000 }) === 0 && addressWait({ focused: false, onState: false, sinceEditMs: 0 }) === 0)
    {
      // U-1: a retry is waiting for B, and the customer edits back to A, the address already priced
      const { m } = page()
      m.edit(texas, false); m.leave(false); await m.wait(0)
      m.answer(priced)
      await settle()
      m.render()
      m.edit(la, false); m.leave(false); await m.wait(0)
      m.answer({ kind: 'retry' })
      await settle()
      check('retry (U-1): B failed once, its retry waits and the page reads working', same(m.asked, [A, B]) && m.retry !== null)
      m.edit(texas, false); m.leave(false); await m.wait(0) // back to the priced address inside the wait
      check('retry (U-1): an edit back to the priced address drops the retry and is asked all the same (the page would look for ever)', same(m.asked, [A, B, A]) && m.retry === null, JSON.stringify(m.asked.length))
      m.answer(priced)
      await settle()
      m.render()
      check('retry (U-1): it ends priced, the page no longer reads working', m.posted === A && m.drawn.shipping === 'offers')
    }
    {
      // M-3: a forced ask the gate still holds is made at a press on Pay, and Pay waits for it
      const { m, asks } = page()
      void asks.ask()
      await settle()
      m.answer(priced)
      await settle()
      m.edit(texas, true) // the customer is in a field, the address is the one priced
      void asks.ask(true)
      await settle()
      check('owed (M-3): a forced ask that waits for the typing to stop is owed', asks.owed() === true && same(m.asked, [A]))
      void asks.ask(false, true) // the press: the address is finished
      await settle()
      check('owed (M-3): the press makes it at once, forced, and nothing is owed any more', same(m.asked, [A, A]) && asks.owed() === false)
      m.answer(priced)
      await settle()
      const none = page()
      check('owed (M-3): nothing is owed with nothing kept, nor for half an address', none.asks.owed() === false && (() => { none.m.form = { ...texas, city: '' }; none.asks.owe(); return none.asks.owed() === false })())
    }
    check('asks: the wait is nothing once the fields are left, the rest of about a second in them, never negative', addressWait({ focused: false, sinceEditMs: 0 }) === 0 && addressWait({ focused: true, sinceEditMs: 0 }) === ADDRESS_PAUSE_MS && addressWait({ focused: true, sinceEditMs: 400 }) === ADDRESS_PAUSE_MS - 400 && addressWait({ focused: true, sinceEditMs: ADDRESS_PAUSE_MS + 5 }) === 0 && addressWait({ focused: true, sinceEditMs: -50 }) === ADDRESS_PAUSE_MS && ADDRESS_PAUSE_MS === 1000)
    check('asks: after an answer the form is asked when it is complete and not the address that was asked; a forced ask that waited is made; a post that asked nothing owes nothing', askAfterAnswer({ asked: A, formKey: B, forceOwed: false }) && !askAfterAnswer({ asked: A, formKey: A, forceOwed: false }) && !askAfterAnswer({ asked: A, formKey: null, forceOwed: false }) && !askAfterAnswer({ asked: null, formKey: B, forceOwed: false }) && askAfterAnswer({ asked: null, formKey: null, forceOwed: true }))
    const base = { hasActions: false, hasCheckoutId: true, delivery: 'ship' as 'ship' | 'pickup', shipping: 'working' as ShippingStatus, paymentFailed: false, phase: 'ready' as 'ready' | 'loading' }
    check('post: the form dropped on a "no rates" the page has not drawn yet (it still reads working): the address may be posted', canPostAddress({ ...base, droppedForNoRates: true }) && !canPostAddress(base) && !canPostAddress({ ...base, droppedForNoRates: false }))
    check('post: a dropped form does not open a pickup or a page that is not ready', !canPostAddress({ ...base, droppedForNoRates: true, delivery: 'pickup' }) && !canPostAddress({ ...base, droppedForNoRates: true, phase: 'loading' }))
    check('no rates: the sentence is for the address in the form only; for one changed since, the page is looking; for half an address, nothing', noRatesFace({ shipping: 'no_rates', formKey: A, postedKey: A }) === 'said' && noRatesFace({ shipping: 'no_rates', formKey: B, postedKey: A }) === 'finding' && noRatesFace({ shipping: 'no_rates', formKey: null, postedKey: A }) === 'none' && noRatesFace({ shipping: 'offers', formKey: A, postedKey: A }) === 'none' && noRatesFace({ shipping: 'working', formKey: B, postedKey: A }) === 'none')
  }

  console.log(failures === 0 ? `OK: ${checks} checks passed` : `${failures} of ${checks} checks failed`)
  process.exit(failures === 0 ? 0 : 1)
})()
