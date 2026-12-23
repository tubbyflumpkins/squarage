// The checkout page's logic that is not Stripe: pure, no React, no window, no network. The
// component (components/checkout/CheckoutPage.tsx) is thin glue over this. Checked by
// scripts/verifyCheckoutPage.ts.
//
// Money on the page comes from Stripe's session, through the checkout object: this file only
// chooses which words to put beside a figure Stripe gave, never adds one.
import {
  LINK_OPTION_MAX,
  LINK_TOKEN,
  PAY_TOKEN,
  US_STATES,
  type Delivery,
  type LineChange,
  type Offer,
  type ShipTo,
  type ShippingRequest,
  type ShippingResult,
  type StartContact,
  type StartData,
  type StartResult,
} from '@/lib/checkout'
import { isSitePhoto } from '@/lib/sitePhoto'

export const CHECKOUT_STORAGE_KEY = 'squarage_checkout_v1'
/** sessionStorage: the done page leaves one line for /checkout to show once (the payment did not finish). */
export const CHECKOUT_NOTICE_KEY = 'squarage_checkout_notice'
/** sessionStorage: InitiateCheckout fired for this checkout (cleared when the order is paid or the cart is emptied). */
export const INITIATED_KEY = 'squarage_checkout_initiated'
export const OPEN_NOTICE = 'That payment did not finish. Your cart is still here.'

// --- what the browser stores: the checkout id, the email, when the checkout ends -----------------

export type StoredCheckout = { checkoutId: string | null; email: string; expiresAt: number | null }

export const emptyStored = (): StoredCheckout => ({ checkoutId: null, email: '', expiresAt: null })

/** Reads the stored record. Anything unreadable, or past its expiry, is nothing. Never throws. */
export function parseStoredCheckout(raw: string | null | undefined, now: number): StoredCheckout {
  if (typeof raw !== 'string' || raw === '') return emptyStored()
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return emptyStored()
  }
  if (typeof data !== 'object' || data === null) return emptyStored()
  const { checkoutId, email, expiresAt } = data as Record<string, unknown>
  const id = typeof checkoutId === 'string' && checkoutId.length > 0 && checkoutId.length <= 255 ? checkoutId : null
  const at = typeof expiresAt === 'number' && Number.isFinite(expiresAt) ? expiresAt : null
  if (at !== null && at <= now) return emptyStored() // the checkout ended: its id and email go with it
  return { checkoutId: id, email: typeof email === 'string' ? email.slice(0, 320) : '', expiresAt: at }
}

/** Only these three keys are ever written. */
export function serializeStoredCheckout(stored: StoredCheckout): string {
  return JSON.stringify({ checkoutId: stored.checkoutId, email: stored.email, expiresAt: stored.expiresAt })
}

// --- a custom link's checkout: kept apart from the cart's, and never holding the token ----------------

/** localStorage: a link's stored checkout. A different key from the cart's, so neither touches the other. */
export const LINK_STORAGE_KEY = 'squarage_checkout_link_v1'
/** localStorage: whose checkout a status token belongs to (cart or link), by a short stamp, so the done page knows what to clear. */
export const CHECKOUT_KINDS_KEY = 'squarage_checkout_kinds'
/** sessionStorage: InitiateCheckout fired for this link checkout (the cart's mark is left alone). */
export const LINK_INITIATED_KEY = 'squarage_checkout_link_initiated'

export type LinkRef = { token: string; option: number }

export type LinkParams = { kind: 'none' } | { kind: 'bad' } | { kind: 'link'; link: LinkRef }

/**
 * `/checkout?link=<token>&option=<n>`. With no `link` the page is the cart's. With one that is not
 * a token of the right shape, or no option number, or an option that is not a number from 1 to 1000:
 * bad (the page says the link is not available and calls nothing).
 */
export function readLinkParams(search: string): LinkParams {
  const params = new URLSearchParams(search)
  if (!params.has('link')) return { kind: 'none' }
  const token = params.get('link') ?? ''
  const option = params.get('option') ?? ''
  if (!LINK_TOKEN.test(token) || !/^\d{1,4}$/.test(option)) return { kind: 'bad' }
  const n = Number(option)
  if (n < 1 || n > LINK_OPTION_MAX) return { kind: 'bad' }
  return { kind: 'link', link: { token, option: n } }
}

/** Where "Back to your design" goes: the link's own page, on the option the customer left. */
export const designHref = (link: LinkRef) => `/custom/${link.token}?option=${link.option}`

/**
 * What ties a stored link checkout to its link and option, without being the token: the first 16 hex
 * digits of a SHA-256 of both. Null when the browser has no SubtleCrypto (an insecure page): then
 * nothing is stored, and the checkout simply does not resume.
 */
export async function linkStamp(link: LinkRef): Promise<string | null> {
  const subtle = globalThis.crypto?.subtle
  if (!subtle) return null
  try {
    const bytes = new TextEncoder().encode(`squarage-link-v1|${link.token}|${link.option}`)
    const digest = new Uint8Array(await subtle.digest('SHA-256', bytes))
    return [...digest.slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('')
  } catch {
    return null
  }
}

/** The stored link checkout, only when it was made for this link and option (its stamp). Anything else is nothing. */
export function parseStoredLinkCheckout(raw: string | null | undefined, now: number, stamp: string): StoredCheckout {
  if (typeof raw !== 'string' || raw === '') return emptyStored()
  try {
    const data = JSON.parse(raw) as Record<string, unknown> | null
    if (typeof data !== 'object' || data === null || data.link !== stamp) return emptyStored()
  } catch {
    return emptyStored()
  }
  return parseStoredCheckout(raw, now)
}

/** Four keys: the checkout id, the email, when it ends, and the link's stamp (a hash, never the token). */
export function serializeStoredLinkCheckout(stored: StoredCheckout, stamp: string): string {
  return JSON.stringify({ checkoutId: stored.checkoutId, email: stored.email, expiresAt: stored.expiresAt, link: stamp })
}

/**
 * Whose checkout a page is: a cart's, a custom link's, or an office order's (the /pay page: an order typed
 * in the office, paid on the site). An order's is "not a cart's" in every way a link's is, and keeps less.
 */
export type CheckoutKind = 'cart' | 'link' | 'order'
const isKind = (v: unknown): v is CheckoutKind => v === 'cart' || v === 'link' || v === 'order'
export const MAX_KIND_MARKS = 20

const readKinds = (raw: string | null | undefined): [string, CheckoutKind][] => {
  try {
    const parsed = JSON.parse(raw ?? '[]')
    if (!Array.isArray(parsed)) return []
    return parsed.filter((e): e is [string, CheckoutKind] => Array.isArray(e) && typeof e[0] === 'string' && e[0].length <= 20 && isKind(e[1]))
  } catch {
    return []
  }
}

/** The marks with this status token's kind added (newest last, at most 20). A stamp, never the token. */
export function rememberCheckoutKind(raw: string | null | undefined, statusToken: string, kind: CheckoutKind): string {
  const stamp = shortStamp(statusToken)
  return JSON.stringify([...readKinds(raw).filter(([s]) => s !== stamp), [stamp, kind]].slice(-MAX_KIND_MARKS))
}

/** Whose checkout this status token was, or null when this browser has no mark for it. */
export function checkoutKindOf(raw: string | null | undefined, statusToken: string): CheckoutKind | null {
  const stamp = shortStamp(statusToken)
  return readKinds(raw).find(([s]) => s === stamp)?.[1] ?? null
}

/** The marks without this status token's (the done page uses a mark once). */
export function forgetCheckoutKind(raw: string | null | undefined, statusToken: string): string {
  const stamp = shortStamp(statusToken)
  return JSON.stringify(readKinds(raw).filter(([s]) => s !== stamp))
}

/**
 * What a paid order empties, by whose checkout it was. The cart is emptied only when the page positively
 * knows it was a cart's: a link's order, or one with no mark, leaves the cart and the cart's checkout alone.
 */
export function donePlan(kind: CheckoutKind | null): { clearCart: boolean; local: string[]; session: string[] } {
  if (kind === 'cart') return { clearCart: true, local: [CHECKOUT_STORAGE_KEY], session: [INITIATED_KEY, DELIVERY_CHOICE_KEY] }
  if (kind === 'link') return { clearCart: false, local: [LINK_STORAGE_KEY], session: [LINK_INITIATED_KEY] }
  // An office order's payment, or one with no mark: nothing of this browser's is its
  return { clearCart: false, local: [], session: [] }
}

/**
 * Whose order the done page shows: `kind=order` in its address (the return address admin gives an office
 * order's session, and this site's own exit from /pay) makes it an order's with no mark at all, and wins
 * over a mark: the cart is then left alone. Any other word is nothing, and the mark decides as before.
 */
export function doneKind(mark: CheckoutKind | null, search: string): CheckoutKind | null {
  try {
    if (new URLSearchParams(search).get('kind') === 'order') return 'order'
  } catch {
    // an address that cannot be read says nothing
  }
  return mark
}

/** Whether a checkout of this kind keeps a record in this browser. An office order's keeps none: its token is the key, and it is never stored. */
export const storesRecord = (kind: CheckoutKind): boolean => kind !== 'order'

/** An office order's pay token as the page takes it from its address: the token, or null for anything else. */
export function payTokenOf(value: string | null | undefined): string | null {
  return typeof value === 'string' && PAY_TOKEN.test(value) ? value : null
}

export const PAY_LINK_NOT_AVAILABLE = 'This payment link is not available.'
export const ORDER_ALREADY_PAID = 'This order is already paid.'

/** The receipt of an order: a page of this site, opened with a full page load. */
export const receiptHref = (statusToken: string): string => `/order/${encodeURIComponent(statusToken)}`

/**
 * Where a start answer sends the page, or null when it stays. "Closed" with a status token: a cart's and a
 * link's go to the done page (as before); an office order's goes to its receipt (the order is paid, perhaps
 * long ago, perhaps refunded: the receipt says which). "Confirming" is an office order's alone: a payment is
 * being confirmed, or a bank payment is clearing, and the done page says so.
 */
export function startLeaves(result: StartResult, kind: CheckoutKind): { to: 'done' | 'receipt'; statusToken: string } | null {
  if (result.kind === 'confirming') return { to: 'done', statusToken: result.statusToken }
  if (result.kind === 'closed' && result.statusToken) return { to: kind === 'order' ? 'receipt' : 'done', statusToken: result.statusToken }
  return null
}

/**
 * The Contact step's fields besides the email. An office order asks only for what its payment needs: a name
 * with a delivery's address, nothing for a pickup, and never a phone (admin keeps none for it).
 */
export function contactFieldsShown(i: { order: boolean; delivery: Delivery }): { name: boolean; phone: boolean } {
  if (!i.order) return { name: true, phone: true }
  return { name: i.delivery === 'ship', phone: false }
}

/**
 * When the done page empties what `donePlan` names: as soon as admin itself says the order exists or the
 * payment is being confirmed (Stripe holds the session as complete), so a tab closed in the seconds
 * before the order shows does not leave a bought cart behind. Never on the page's own waiting view,
 * which also covers a status call that failed.
 */
export function doneEmptiesNow(answerKind: string | null | undefined): boolean {
  return answerKind === 'order' || answerKind === 'confirming'
}

/**
 * Whether a start answer ends the stored checkout (its record, its InitiateCheckout mark, its delivery
 * choice): nothing to buy, no such link, or "closed" with no status token. Admin sends the token whenever
 * the caller named the checkout; should it ever not, the page can only say "already paid", and a kept
 * record would repeat that on every reload, with no new order possible in that browser. "Closed" WITH a
 * token is not forgotten here: the page leaves for the done page, which clears by its own mark.
 */
export function startForgets(result: { kind: string; statusToken?: string | null }): boolean {
  if (result.kind === 'empty' || result.kind === 'not_found') return true
  return result.kind === 'closed' && !result.statusToken
}

/**
 * sessionStorage: the Deliver / Pick up choice of a cart's checkout in this tab. The word only ('ship' or
 * 'pickup'), nothing else. Cleared when the order is paid, when the checkout is forgotten, when a page load
 * finds it with no stored checkout or an empty cart (`keptChoice`), and when the first start of a page load
 * is not ok (`firstStartDropsWord`). A link has none.
 */
export const DELIVERY_CHOICE_KEY = 'squarage_checkout_delivery'

/**
 * The keys a checkout of this kind stores its record, its InitiateCheckout mark and its delivery choice
 * under. A link has no delivery choice (admin sets its shape), so no key: nothing is read or written for it.
 */
export const storageKeysFor = (asLink: boolean): { record: string; initiated: string; delivery: string | null } =>
  asLink
    ? { record: LINK_STORAGE_KEY, initiated: LINK_INITIATED_KEY, delivery: null }
    : { record: CHECKOUT_STORAGE_KEY, initiated: INITIATED_KEY, delivery: DELIVERY_CHOICE_KEY }

/**
 * The delivery a page load starts with: the word this tab kept for a cart's checkout, else Deliver.
 * Admin compares a start request with the checkout's row, and another delivery is another order: it
 * replaces the session, and a new session holds no discount. A reload of a Pick up checkout that asked
 * to ship lost the choice and the code; one that asks with the kept word keeps its session. A link
 * always asks to ship (admin decides its shape), whatever is stored.
 */
export function startingDelivery(stored: string | null | undefined, link: boolean): Delivery {
  return !link && stored === 'pickup' ? 'pickup' : 'ship'
}

/**
 * The kept word belongs to a checkout, not to the tab: a cart's page load uses it only when a stored
 * checkout id came with it. With no stored id (the order was paid or the cart emptied in another tab, the
 * record expired, or this is the next order) the word was chosen for another order: the page starts on
 * Deliver and removes it (`forget`).
 */
export function keptChoice(i: { stored: string | null | undefined; checkoutId: string | null }): { delivery: Delivery; forget: boolean } {
  if (!i.checkoutId) return { delivery: 'ship', forget: i.stored != null }
  return { delivery: startingDelivery(i.stored, false), forget: false }
}

/**
 * Whether the first start answer of a page load removes the kept word: every answer but `ok` (an ok answer
 * writes the word admin answered with). A pickup that cannot start (admin answers "retry" every time) is
 * then not asked for again by "Try again", which reloads: the reload asks to deliver, as before the word.
 * A `closed` answer ends the checkout the word was made for.
 */
export function firstStartDropsWord(result: { kind: string }): boolean {
  return result.kind !== 'ok'
}

/** What an ok start answer leaves kept for the tab: the delivery admin answered with, for a cart's checkout. Null (write nothing) for a link. */
export function deliveryToKeep(i: { link: boolean; delivery: Delivery }): Delivery | null {
  if (i.link) return null
  return i.delivery === 'pickup' ? 'pickup' : 'ship'
}

// --- a line's picture ---------------------------------------------------------------------------

export type LinePicture = { src: string; how: 'product' | 'plain' }

const originOf = (src: string): string => {
  try {
    return new URL(src).origin
  } catch {
    return '' // a path of this site, or nothing readable: no origin to compare
  }
}

/**
 * The origins product photos are served from, out of the values the server holds for them (admin's own
 * origin and, when there is one, the separate photo host). Anything that is not an http(s) address is left out.
 */
export function photoOriginsFrom(values: readonly (string | null | undefined)[]): string[] {
  const out: string[] = []
  for (const value of values) {
    if (!value) continue
    try {
      const url = new URL(value)
      if ((url.protocol === 'http:' || url.protocol === 'https:') && !out.includes(url.origin)) out.push(url.origin)
    } catch {
      // not an address: no origin
    }
  }
  return out
}

/**
 * The picture to draw for a line and how, or null: then no picture box at all. A product photo
 * (`product`) is drawn as every product photo on the site is: a catalog line (it has a variant), or an
 * order's line (admin's order lines carry no variant id) whose picture is on one of the product photo
 * origins. Any other picture (a link's line: no variant, no product page) is drawn plainly, and only
 * from an https address or a path of this site.
 */
export function linePicture(line: { variantId: string | null; imageSrc: string | null }, photoOrigins: readonly string[] = []): LinePicture | null {
  const src = line.imageSrc
  if (!src) return null
  if (line.variantId) return { src, how: 'product' }
  // A photo of admin's, which the site shows from its own path (lib/sitePhoto.ts)
  if (isSitePhoto(src)) return { src, how: 'product' }
  const origin = originOf(src)
  if (origin !== '' && photoOrigins.includes(origin)) return { src, how: 'product' }
  return /^(https:\/\/|\/(?!\/))/i.test(src) ? { src, how: 'plain' } : null
}

/** The picture's address alone (see linePicture), or null for no picture box. */
export function linePictureSrc(line: { variantId: string | null; imageSrc: string | null }, photoOrigins: readonly string[] = []): string | null {
  return linePicture(line, photoOrigins)?.src ?? null
}

// --- the contact fields of a link's checkout ---------------------------------------------------------

/** What the link's own customer is (labs' name and email), cleaned for the two fields. Never a phone. */
export function cleanPrefill(raw: { name?: string | null; email?: string | null } | null | undefined): { name: string; email: string } {
  const name = typeof raw?.name === 'string' ? raw.name.replace(/\s+/g, ' ').trim().slice(0, 200) : ''
  const email = typeof raw?.email === 'string' && emailValid(raw.email) ? raw.email.trim() : ''
  return { name: UNSEEN.test(name) ? '' : name, email }
}

/** How long the checkout page waits for labs to say who a link is for. A miss is no pre-fill, never a slower page. */
export const PREFILL_TIMEOUT_MS = 2000

/** The pre-fill from labs' answer: only a read that came back in time and well gives one; a late, failed or missing read gives none. */
export function prefillFromRead(result: { status: string; share?: { customerName?: string | null; customerEmail?: string | null } } | null | undefined): { name: string; email: string } | null {
  if (!result || result.status !== 'ok' || !result.share) return null
  return cleanPrefill({ name: result.share.customerName, email: result.share.customerEmail })
}

/**
 * The first values of Full name and Email on a link's checkout: what this browser stored for the same
 * link (a resume) wins over the link's own customer; what is typed later wins over both (state).
 */
export function linkContactDefaults(storedEmail: string, prefill: { name: string; email: string }): { name: string; email: string } {
  return { name: prefill.name, email: storedEmail.trim() !== '' ? storedEmail : prefill.email }
}

// --- the form ------------------------------------------------------------------------------------

export type AddressForm = { name: string; phone: string; line1: string; line2: string; city: string; state: string; postal_code: string }
export const emptyAddress = (): AddressForm => ({ name: '', phone: '', line1: '', line2: '', city: '', state: '', postal_code: '' })

export type FieldKey = 'email' | 'name' | 'phone' | 'line1' | 'line2' | 'city' | 'state' | 'postal_code' | 'address'

const STATE_CODES = new Set(US_STATES.map(([code]) => code))
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const ZIP = /^\d{5}(?:-?\d{4})?$/
const PHONE = /^[0-9+()\-. ]{7,30}$/
/** Control and zero-width characters belong in no address field (admin refuses them too). */
const UNSEEN = /[\p{Cc}​-‍⁠﻿]/u

const tidy = (value: string) => value.replace(/\s+/g, ' ').trim()
const textOk = (value: string, max: number) => !UNSEEN.test(value) && tidy(value).length >= 1 && tidy(value).length <= max

export const emailValid = (email: string) => email.length <= 320 && EMAIL.test(email.trim())

/** The fields admin would refuse, by the same rule: name, line 1, city, a state of the 50 and DC, a 5 or 9 digit ZIP; a phone only if typed. */
export function addressProblems(form: AddressForm): FieldKey[] {
  const bad: FieldKey[] = []
  if (!textOk(form.name, 200)) bad.push('name')
  const phone = form.phone.trim()
  if (phone !== '' && !(PHONE.test(phone) && (phone.match(/\d/g)?.length ?? 0) >= 7)) bad.push('phone')
  if (!textOk(form.line1, 200)) bad.push('line1')
  if (form.line2.trim() !== '' && !textOk(form.line2, 200)) bad.push('line2')
  if (!textOk(form.city, 100)) bad.push('city')
  if (!STATE_CODES.has(form.state.trim().toUpperCase())) bad.push('state')
  if (!ZIP.test(form.postal_code.trim())) bad.push('postal_code')
  return bad
}

/** Ready to send for pricing. A shipping call is made only when this is true, never per keystroke. */
export const addressComplete = (form: AddressForm) => addressProblems(form).length === 0

/** The request body for admin's shipping call. Call only when addressComplete. */
export function shippingBody(form: AddressForm): ShippingRequest {
  return {
    name: tidy(form.name),
    ...(form.phone.trim() ? { phone: form.phone.trim() } : {}),
    address: {
      line1: tidy(form.line1),
      ...(form.line2.trim() ? { line2: tidy(form.line2) } : {}),
      city: tidy(form.city),
      state: form.state.trim().toUpperCase(),
      postal_code: form.postal_code.trim(),
      country: 'US',
    },
  }
}

/** A comparison key: the same address typed again (or with other spacing) is not a change. */
export function addressKey(form: AddressForm): string {
  const b = shippingBody(form)
  return JSON.stringify([b.name, b.phone ?? '', b.address.line1, b.address.line2 ?? '', b.address.city, b.address.state, b.address.postal_code.replace('-', '')])
}

/** The form fields filled from the address admin stored (a reload). */
export function formFromShipTo(shipTo: ShipTo, previous: AddressForm = emptyAddress()): AddressForm {
  return {
    ...previous,
    name: shipTo.name,
    phone: shipTo.phone ?? '',
    line1: shipTo.address.line1,
    line2: shipTo.address.line2 ?? '',
    city: shipTo.address.city,
    state: shipTo.address.state.toUpperCase(),
    postal_code: shipTo.address.postal_code,
  }
}

/**
 * A reload on Pick up: the name and phone admin holds for the checkout come back into the fields, as a
 * delivery's come back with its address (`formFromShipTo`). Only into a field that is empty, never over
 * what is typed. No contact, or one that adds nothing, gives the very same form back.
 */
export function formFromContact(contact: StartContact | null | undefined, previous: AddressForm): AddressForm {
  if (!contact) return previous
  const name = previous.name.trim() ? previous.name : contact.name?.trim() || previous.name
  const phone = previous.phone.trim() ? previous.phone : contact.phone?.trim() || previous.phone
  return name === previous.name && phone === previous.phone ? previous : { ...previous, name, phone }
}

const ADMIN_FIELD: Record<string, FieldKey> = {
  name: 'name', phone: 'phone', line1: 'line1', line2: 'line2', city: 'city', state: 'state', postal_code: 'postal_code', address: 'address',
}
/** The fields admin named in a 422, as this page's keys. A name it does not know marks the whole address. */
export function fieldsFromAdmin(fields: string[]): FieldKey[] {
  const out = new Set<FieldKey>()
  for (const f of fields) out.add(ADMIN_FIELD[f] ?? 'address')
  return [...out]
}

export const FIELD_MESSAGES: Record<FieldKey, string> = {
  email: 'Enter a valid email.',
  name: 'Enter your full name.',
  phone: 'Enter a phone number, or leave it empty.',
  line1: 'Enter your street address.',
  line2: 'Check this line.',
  city: 'Enter your city.',
  state: 'Choose your state.',
  postal_code: 'Enter a 5 digit ZIP code.',
  address: "We couldn't verify this address. Check it and try again.",
}

export const ADDRESS_REFUSED = FIELD_MESSAGES.address
export const DELIVERY_FAILED = 'We could not get delivery options. Try again.'

// --- what the answers do to the page ----------------------------------------------------------------

/** What the notice above the order says for each change. `titleOf` gives the name of an item the page showed before. */
export function changeNotices(changes: LineChange[], titleOf: (variantId: string | null) => string | null): string[] {
  const out: string[] = []
  for (const change of changes) {
    const title = titleOf(change.variantId) ?? 'An item'
    if (change.reason === 'gone') out.push(`${title} is no longer available. We removed it.`)
    else if (change.reason === 'price') out.push(`The price of ${title} changed.`)
    else out.push(`We changed the quantity of ${title}.`)
  }
  return out
}

export const LINK_PRICE_NOTICE = 'The price of this design changed. Please check the total before you pay.'
export const LINK_CHANGED_NOTICE = 'This order changed. Please check it before you pay.'
export const LINK_NOT_AVAILABLE = 'This link is not available.'
export const LINK_PAID = 'This link has been paid.'
export const PICKUP_WORDS = 'Pick up in Los Angeles.'

/** A link's one calm notice: the price moved, or (not expected) something else did. No item names: the link's line has no product page. */
export function linkNotices(changes: LineChange[]): string[] {
  if (changes.length === 0) return []
  return [changes.some((c) => c.reason === 'price') ? LINK_PRICE_NOTICE : LINK_CHANGED_NOTICE]
}

/**
 * The price each cart line is sent with, so admin can say "the price changed". Once a start answer has
 * priced a line, the hint is THAT price (what the page now shows), so a change is announced once and the
 * next press pays; the catalog's cached price is only for a line no answer has priced yet.
 */
export function priceHints(lines: { variantId: string }[], shown: ReadonlyMap<string, number>, catalog: ReadonlyMap<string, number>): Map<string, number> {
  const out = new Map<string, number>()
  for (const l of lines) {
    const hint = shown.get(l.variantId) ?? catalog.get(l.variantId)
    if (hint !== undefined) out.set(l.variantId, hint)
  }
  return out
}

/** The prices a start answer showed, by variant (a line with no variant is no cart line). */
export function shownPrices(data: StartData, into: Map<string, number>): void {
  for (const line of data.lines) if (line.variantId) into.set(line.variantId, line.unitCents)
}

/**
 * The browser's cart after admin froze the lines: gone variants out, quantities as frozen. The prices are not stored.
 * `sent`: the lines the request carried. A line whose count in the cart is no longer the one sent (the
 * customer pressed again while the call was out, or added the line since) is left as the cart holds it:
 * the answer is about the older count, and the newer one is sent next. Without it, a press made during
 * an update would be undone by that update's own answer.
 */
export function cartAfterStart(storedLines: { variantId: string; quantity: number }[], data: StartData, sent?: readonly { variantId: string; quantity: number }[]): { variantId: string; quantity: number }[] {
  const frozen = new Map(data.lines.filter((l) => l.variantId).map((l) => [l.variantId as string, l.quantity]))
  const gone = new Set(data.changes.filter((c) => c.reason === 'gone' && c.variantId).map((c) => c.variantId as string))
  const asked = sent ? new Map(sent.map((l) => [l.variantId, l.quantity])) : null
  const next: { variantId: string; quantity: number }[] = []
  for (const line of storedLines) {
    if (gone.has(line.variantId)) continue
    if (asked && asked.get(line.variantId) !== line.quantity) { next.push(line); continue }
    const quantity = frozen.get(line.variantId)
    if (quantity !== undefined) next.push({ variantId: line.variantId, quantity })
    else if (data.changes.length === 0) next.push(line) // no change named: leave the line be
  }
  return next
}

export type Phase = 'loading' | 'ready' | 'empty' | 'closed' | 'unavailable' | 'notfound'
export type ShippingStatus = 'idle' | 'working' | 'offers' | 'no_rates' | 'refused' | 'failed'

export type PageState = {
  /** A custom link's checkout (not a cart's). Set by the first start event. */
  link: boolean
  phase: Phase
  closedToken: string | null
  delivery: Delivery
  start: StartData | null
  clientSecret: string | null
  notices: string[]
  shipping: ShippingStatus
  offers: Offer[]
  selectedId: string | null
  /** Fields admin refused in its last answer. */
  refused: FieldKey[]
  /** Updates in flight (shipping, delivery, cart sync, Pay's start). Pay is on only when none is. */
  busy: number
}

export const initialState = (delivery: Delivery = 'ship', link = false): PageState => ({
  link, phase: 'loading', closedToken: null, delivery, start: null, clientSecret: null, notices: [], shipping: 'idle', offers: [], selectedId: null, refused: [], busy: 0,
})

export type PageEvent =
  | { type: 'start'; result: StartResult; titleOf: (variantId: string | null) => string | null; link?: boolean }
  | { type: 'working' }
  | { type: 'shipping'; result: ShippingResult }
  | { type: 'picked'; id: string }
  | { type: 'addressEdited' }
  | { type: 'busy'; on: boolean }
  /** The delivery this tab kept for its cart's checkout (startingDelivery), told to the page before its first start call. */
  | { type: 'kept'; delivery: Delivery }

/** What a start answer does to the page: the frozen order, a notice for each change, the offers a reload brings back. */
export function pageReducer(state: PageState, event: PageEvent): PageState {
  switch (event.type) {
    case 'start': {
      const { result } = event
      const link = event.link ?? state.link
      if (result.kind === 'ok') {
        const d = result.data
        return {
          ...state,
          link,
          phase: d.lines.length === 0 ? 'empty' : 'ready',
          closedToken: null,
          // A link's shape is admin's to say: a pickup shape (an invoice with no delivery) has no address
          delivery: link && d.shipping.mode === 'pickup' ? 'pickup' : d.delivery,
          start: d,
          clientSecret: d.clientSecret,
          notices: d.changes.length > 0 ? (link ? linkNotices(d.changes) : changeNotices(d.changes, event.titleOf)) : state.notices,
          shipping: d.options.length > 0 ? 'offers' : 'idle',
          offers: d.options,
          selectedId: d.selectedId,
          refused: [],
        }
      }
      if (result.kind === 'closed') return { ...state, link, phase: 'closed', closedToken: result.statusToken }
      // An office order whose payment is being confirmed: the page leaves for the done page (startLeaves) and draws no checkout
      if (result.kind === 'confirming') return { ...state, link, phase: 'closed', closedToken: result.statusToken, start: null, clientSecret: null }
      // A link that cannot be paid, or has nothing to pay, is "not available"; a cart with nothing is empty
      if (result.kind === 'not_found' || (link && result.kind === 'empty')) return { ...state, link, phase: 'notfound', start: null, clientSecret: null }
      if (result.kind === 'empty') return { ...state, link, phase: 'empty', start: null, clientSecret: null }
      // Mid-page (an order is showing) a failed call keeps the page; only a first load gives up
      return state.start ? { ...state, link } : { ...state, link, phase: 'unavailable' }
    }
    case 'working':
      return { ...state, shipping: 'working', refused: [] }
    case 'shipping': {
      const r = event.result
      if (r.kind === 'offers') return { ...state, shipping: 'offers', offers: r.options, selectedId: r.selectedId, refused: [] }
      if (r.kind === 'no_rates') return { ...state, shipping: 'no_rates', offers: [], selectedId: null, clientSecret: r.clientSecret ?? state.clientSecret, refused: [] }
      if (r.kind === 'address') return { ...state, shipping: 'refused', offers: [], selectedId: null, refused: fieldsFromAdmin(r.fields) }
      if (r.kind === 'retry') return { ...state, shipping: 'failed', offers: [], selectedId: null }
      return { ...state, shipping: 'idle' } // expired, closed, pickup: the page decides (afterShipping)
    }
    case 'picked':
      return { ...state, selectedId: event.id }
    case 'busy':
      return { ...state, busy: Math.max(0, state.busy + (event.on ? 1 : -1)) }
    case 'kept':
      // Only before the first answer, and never for a link: afterwards the delivery is admin's answer
      return state.start === null && state.phase === 'loading' && !state.link ? { ...state, delivery: event.delivery } : state
    case 'addressEdited':
      // The offers stay as they are: whether they still belong to the address typed is derived
      // (offersStale), so an edit that is undone brings the choice back with its selection.
      return state
  }
}

/**
 * Whether an address edit may be posted for pricing now. It needs a checkout and a delivery to ship.
 * With the card form's object (`hasActions`) the post goes through it. Without one it may still be
 * posted straight to admin when the page itself dropped the form: after "no rates" (the session was
 * replaced and no form is shown until an address prices) or after the form failed to load twice.
 * While the object is merely loading it waits: the effect that follows the load posts the address.
 * `droppedForNoRates` says the form was dropped for "no rates" at the moment it is dropped: the page
 * asks again in the same breath as the answer, before it has drawn it (the live bug of 2026-12-22: the
 * address changed while the post was out was turned away here, and never asked).
 */
export function canPostAddress(i: { hasActions: boolean; hasCheckoutId: boolean; delivery: Delivery; shipping: ShippingStatus; paymentFailed: boolean; phase: Phase; droppedForNoRates?: boolean }): boolean {
  if (!i.hasCheckoutId || i.delivery !== 'ship' || i.phase !== 'ready') return false
  if (i.hasActions) return true
  // (`shipping` is what the page last drew: a "no rates" it has just been told is known by `droppedForNoRates` first)
  return i.shipping === 'no_rates' || i.droppedForNoRates === true || i.paymentFailed
}

// --- asking for an address's delivery offers: not while it is typed, and never an edit lost -----------

/** About how long the customer must have paused in a field of the address before it is asked. */
export const ADDRESS_PAUSE_MS = 1000

/**
 * How long the address in the form waits before it may be asked (0: now). It is asked when the customer
 * has left its fields, or has paused about a second in one. Not while it is being typed: half of a
 * change (a new city with the old ZIP) is an address admin cannot price, and its answer ends the session.
 * A pause is not proof that it is finished, so half a change can still go out; it is then recovered.
 * The State list starts no pause while nothing is chosen on it ('held'): a person takes longer than a
 * second to choose a state, so an open list with the old state sends nothing. Its own change ends the
 * hold and starts the pause of any field: a list keeps the focus after a choice, and a customer who
 * changes the state last and touches nothing else must still be asked.
 */
export function addressWait(i: { focused: boolean; onState?: boolean; stateChanged?: boolean; sinceEditMs: number }): number | 'held' {
  if (i.onState && !i.stateChanged) return 'held'
  if (!i.focused) return 0
  return Math.max(0, ADDRESS_PAUSE_MS - Math.max(0, i.sinceEditMs))
}

/**
 * After an address post has returned: whether the address in the form must be asked now, with no touch
 * from the customer. `asked` is the address that post asked (null: a guard turned it away and it asked
 * nothing, so it owes nothing: what lifts the guard asks). `formKey` is the form's address now (null: not
 * complete). An address edited while the post was out is asked, whatever the answer was; so is a forced
 * ask that came meanwhile.
 */
export function askAfterAnswer(i: { asked: string | null; formKey: string | null; forceOwed: boolean }): boolean {
  if (i.forceOwed) return true
  return i.asked !== null && i.formKey !== null && i.formKey !== i.asked
}

export type AddressAsks = {
  /** Asks for the form's address. `now`: the customer has finished it (a press on Pay), so it does not wait for the fields to be left. */
  ask: (force?: boolean, now?: boolean) => Promise<void>
  /** A forced ask is owed: one the page dropped before it was made (a waiting retry that an edit replaced). */
  owe: () => void
  /** A forced ask is kept and not made yet, for an address that is complete. */
  owed: () => boolean
}

/**
 * Every ask for the address's delivery offers goes through here (an edit's timer, a field left, a retry,
 * a new form, a call that waited). One at a time, the post's tail included: a forced ask made meanwhile
 * is kept. Not while the address is being typed (`addressWait`): it waits on the page's one address
 * timer, or on the State list until a state is chosen or the list is left, a forced ask kept. A pause
 * is not proof that the customer has finished: half of a change can still go out after one, and what
 * this gate promises is that the finished address is then asked by itself.
 * And when a post has returned, the form is read again (`askAfterAnswer`): an address the customer
 * changed while it was out is asked then, through the same gate.
 */
export function createAddressAsks(o: {
  /** The page's post: resolves with the address it asked last, or null when it asked nothing. */
  run: (force: boolean) => Promise<string | null>
  /** The form's address now: its key when it is complete, else null. */
  formKey: () => string | null
  /** A field of the address has the focus. */
  focused: () => boolean
  /** The State list has the focus (open or not). */
  onState: () => boolean
  /** A state was chosen on the list since it got the focus: its hold is over. */
  stateChanged: () => boolean
  /** Milliseconds since the address was last edited. */
  sinceEditMs: () => number
  /** The page's one address timer: calls back after `ms`; a newer call replaces a waiting one. */
  later: (ms: number, call: () => void) => void
}): AddressAsks {
  let running = false
  let forceOwed = false
  const ask = async (force = false, now = false): Promise<void> => {
    if (running) { forceOwed = forceOwed || force; return }
    const wait = now ? 0 : addressWait({ focused: o.focused(), onState: o.onState(), stateChanged: o.stateChanged(), sinceEditMs: o.sinceEditMs() })
    // (held on the State list: no timer; a choice on it or its leaving asks)
    if (wait === 'held') { forceOwed = forceOwed || force; return }
    if (wait > 0) { forceOwed = forceOwed || force; o.later(wait, () => void ask()); return }
    const forced = force || forceOwed
    forceOwed = false
    running = true
    let asked: string | null = null
    try { asked = await o.run(forced) } finally { running = false }
    if (askAfterAnswer({ asked, formKey: o.formKey(), forceOwed })) await ask()
  }
  return { ask, owe: () => { forceOwed = true }, owed: () => forceOwed && o.formKey() !== null }
}

/**
 * What the page says while the last answer is "no rates". The sentence ("We couldn't price shipping to
 * this address.") only for the address in the form: for one the customer has since changed the page is
 * looking again (the newer address's answer wins), and for half an address it says nothing.
 */
export function noRatesFace(i: { shipping: ShippingStatus; formKey: string | null; postedKey: string | null }): 'said' | 'finding' | 'none' {
  if (i.shipping !== 'no_rates' || i.formKey === null) return 'none'
  return i.formKey === i.postedKey ? 'said' : 'finding'
}

export type AfterShipping =
  | { do: 'show' } // offers, no_rates or a refused address: the state already says it
  | { do: 'restart' } // the session can no longer be updated: start again with the same checkout id, then post the address again
  | { do: 'closed' } // paid already: ask the status route
  | { do: 'retry' } // a failure: say so, allow another try
  | { do: 'startAgain' } // the checkout took the other shape: the delivery choice raced

export function afterShipping(result: ShippingResult): AfterShipping {
  switch (result.kind) {
    case 'offers': case 'no_rates': case 'address': return { do: 'show' }
    case 'expired': return { do: 'restart' }
    case 'closed': return { do: 'closed' }
    case 'pickup': return { do: 'startAgain' }
    default: return { do: 'retry' }
  }
}

/** True when the page must make a new Stripe checkout object: the client secret changed. */
export const secretChanged = (before: string | null, after: string | null) => after !== null && after !== before

// --- Pay ------------------------------------------------------------------------------------

export type PayInput = {
  delivery: Delivery
  /** The checkout object has loaded and the session reads. */
  ready: boolean
  canConfirm: boolean
  /** session.shipping is not null */
  shippingChosen: boolean
  contactOk: boolean
  /** False when the page shows no name field (an office order's pickup: `contactFieldsShown`): the prompt then names the email alone. */
  nameAsked?: boolean
  /** The session's email is the one in the form (`sessionEmailIs`): admin takes the order's email from the session. */
  emailOnSession?: boolean
  /** The page handed the email to the card form as often as it does by itself and the form holds another one (`emailStep`), with no contact field missing. */
  emailSpent?: boolean
  addressOk: boolean
  shipping: ShippingStatus
  /** The address typed is not the one priced yet. */
  offersStale: boolean
  /** A server update, an email update or a payment is in flight. */
  busy: boolean
  total: string | null
  /** The last payment attempt was refused: Stripe keeps Pay off until the card fields change. */
  declined?: boolean
  /** What the page shows belongs to the address in the form (see settledState). Default ok (a cart's older callers). */
  settled?: Settled
  /** The lines the page shows are the cart's (see orderSettled). Default ok (a link, and older callers). */
  order?: OrderSettled
  /** The card form's total is the total of what the page shows (see sessionMatchesOrder). Default true. */
  sessionMatches?: boolean
  /** A code the customer applied is not known to be on this session (`settleCode`): Pay waits for their choice. */
  codeUnchecked?: boolean
}

export type PayView = { show: boolean; enabled: boolean; label: string; reason: string | null }

/** Which words the Pay button wears and why it is disabled. The reason is shown beside the button. */
export function payView(i: PayInput): PayView {
  // No amount beside Pay while the total may belong to another address, or to lines the cart no longer holds
  const label = i.total && (i.settled ?? 'ok') === 'ok' && (i.order ?? 'ok') === 'ok' && i.sessionMatches !== false ? `Pay ${i.total}` : 'Pay'
  if (i.delivery === 'ship' && i.shipping === 'no_rates') return { show: false, enabled: false, label, reason: null }
  const off = (reason: string): PayView => ({ show: true, enabled: false, label, reason })
  if (!i.ready) return off('Loading the payment form.')
  // The cart was edited and the checkout does not hold the new lines yet (or could not take them)
  if (i.order === 'updating') return off(ORDER_UPDATING)
  if (i.order === 'failed') return off(ORDER_UPDATE_FAILED)
  // The card form holds a total that is not the total of the lines and the delivery shown: never payable
  if (i.sessionMatches === false) return off(ORDER_UPDATING)
  if (i.emailSpent) return off(EMAIL_NOT_SAVED)
  if (!i.contactOk) return off(i.nameAsked === false ? EMAIL_REASON : CONTACT_REASON)
  if (i.emailOnSession === false) return off(EMAIL_UPDATING)
  if (i.delivery === 'ship') {
    if (!i.addressOk) return off('Enter your address to see delivery options.')
    if (i.shipping === 'refused') return off(ADDRESS_REFUSED)
    if (i.shipping === 'failed') return off(DELIVERY_FAILED)
    if (i.shipping === 'working' || i.offersStale || i.settled === 'updating') return off('Finding delivery options.')
    // A delivery needs offers shown for THIS address and one chosen
    if (i.shipping !== 'offers' || !i.shippingChosen) return off('Choose a delivery option.')
  }
  if (i.busy) return off('One moment.')
  // The page could not put the customer's code on this session: never the full price in silence
  if (i.codeUnchecked) return off(DISCOUNT_NOT_CHECKED)
  // Stripe's canConfirm is also false until the card fields are complete
  if (!i.canConfirm) return off(i.declined ? CARD_DECLINED_REASON : CARD_REASON)
  return { show: true, enabled: true, label, reason: null }
}

/**
 * The option to apply on its own: offers are showing for the address, the session has no shipping option
 * (a rebuilt form on a session that already holds rates draws none), admin named one, and this set of
 * offers has not been tried. Whatever the drawn selection is, it is the session's own.
 */
export function autoPickId(i: { settled: Settled; sessionOptionId: string | null; offers: Offer[]; selectedId: string | null; tried: string | null }): { id: string; key: string } | null {
  if (i.settled !== 'ok' || i.sessionOptionId !== null || i.offers.length === 0) return null
  const id = i.selectedId && i.offers.some((o) => o.id === i.selectedId) ? i.selectedId : i.offers[0].id
  const key = i.offers.map((o) => o.id).join(',')
  return i.tried === key ? null : { id, key }
}

// --- what is drawn is what Stripe holds ---------------------------------------------------------------

/** The option to draw selected: the session's own, and only when it is one of the offers the page shows. Else none. */
export function drawnOptionId(sessionOptionId: string | null | undefined, offers: { id: string }[]): string | null {
  return sessionOptionId && offers.some((o) => o.id === sessionOptionId) ? sessionOptionId : null
}

export type Drawn = { totalMinor: number | null; optionId: string | null }

export const UPDATING_TOTAL = 'Updating the total.'
export const ADDRESS_CHANGED = 'Your address changed. Check the total, then pay.'
export const DELIVERY_CHANGED = 'Your delivery choice changed. Check the total, then pay.'
export const TOTAL_CHANGED = 'The total changed. Check it, then pay.'

/**
 * The press gate, a pure decision run at the press and again right before confirm (after every await):
 * Pay is off for its own reasons; the address in the form is the one last priced with nothing in flight;
 * the total and the delivery option the page DRAWS are the live session's; and (second look) the address
 * is still the one the first look saw. `expectKey` is that key; leave it undefined for the first look.
 * Before any of that, at both looks: the lines the page draws are the cart's (`order`), so an edit of the
 * order that has not been priced yet refuses the press; and the live session's total is the total of the
 * lines and the delivery drawn (`sessionMatches`). The first look also refuses while any call that changes
 * the session is out (`updateOut`). A refusal carries the words to leave beside Pay.
 */
export function pressGate(i: {
  view: { enabled: boolean; reason: string | null }
  settled: Settled
  drawn: Drawn
  live: Drawn
  formKey: string | null
  /** The lines the page shows are the cart's, read fresh at the look (see orderSettled). Default ok (a link). */
  order?: OrderSettled
  /** The live session's total is the total of what the page shows, read fresh at the look (see sessionMatchesOrder). Default true. */
  sessionMatches?: boolean
  /** First look: some call that changes the session is out or waiting its turn (an email, a delivery choice, a start). */
  updateOut?: boolean
  /** First look: a code the customer applied is not known to be on this session, read fresh (`settleCode`). */
  codeUnchecked?: boolean
  /** The live session's email is the one in the form (`sessionEmailIs`). False: the order's email would be another one. */
  emailOnSession?: boolean
  /** Second look only: what the first look saw (the address key, the delivery kind, and the total and option the live session held). */
  expectKey?: string | null
  delivery?: Delivery
  expect?: { delivery: Delivery; facts: Drawn }
}): { ok: true } | { ok: false; message: string } {
  // First of all: the lines drawn are not the lines the session holds (an edit is waiting, in flight, or failed)
  if (i.order === 'updating') return { ok: false, message: ORDER_UPDATING }
  if (i.order === 'failed') return { ok: false, message: ORDER_UPDATE_FAILED }
  if (i.sessionMatches === false) return { ok: false, message: ORDER_UPDATING }
  if (i.updateOut) return { ok: false, message: 'One moment.' }
  if (i.codeUnchecked) return { ok: false, message: DISCOUNT_NOT_CHECKED }
  if (!i.view.enabled) return { ok: false, message: cardPressMessage(i.view) ?? i.view.reason ?? 'One moment.' }
  // Admin takes the order's email from the session: never pay while it holds another than the one on screen.
  // Asked after the view's own reason (the view already reads the drawn session's email): this adds only what
  // the live session says, so a press with nothing typed is not told "Updating your email."
  if (i.emailOnSession === false) return { ok: false, message: EMAIL_UPDATING }
  if (i.settled === 'updating') return { ok: false, message: 'Finding delivery options.' }
  if (i.settled === 'unknown') return { ok: false, message: 'Enter your address to see delivery options.' }
  if (i.drawn.totalMinor !== i.live.totalMinor || i.drawn.optionId !== i.live.optionId) return { ok: false, message: UPDATING_TOTAL }
  // The second look compares the live session with what the FIRST look saw, not with itself
  if (i.expect && (i.live.totalMinor !== i.expect.facts.totalMinor || i.live.optionId !== i.expect.facts.optionId)) return { ok: false, message: TOTAL_CHANGED }
  if (i.expect && i.delivery !== undefined && i.delivery !== i.expect.delivery) return { ok: false, message: DELIVERY_CHANGED }
  if (i.expectKey !== undefined && i.formKey !== i.expectKey) return { ok: false, message: ADDRESS_CHANGED }
  return { ok: true }
}

/**
 * What the page's red line says for a refused confirm: Stripe's own message (it is specific: declined, expired,
 * wrong security code), and only when Stripe's error carries none, a plain sentence of ours.
 */
export const CONFIRM_FALLBACK = 'The payment did not go through. Try again or use another card.'
export function confirmErrorNote(error: { message?: string | null } | null | undefined): string {
  return error?.message?.trim() ? error.message : CONFIRM_FALLBACK
}

/** After the card form loads: post the stored or typed address (the session has none), or one typed while it loaded. */
export function afterLoadPost(i: { lacksAddress: boolean; hasStoredOrCompleteAddress: boolean; complete: boolean; formKey: string | null; postedKey: string | null }): 'force' | 'post' | null {
  if (i.lacksAddress && i.hasStoredOrCompleteAddress) return 'force'
  if (i.complete && i.formKey !== i.postedKey) return 'post'
  return null
}

/** Stripe's confirm answered `no longer active`: matched on the words only as a hint; the page asks its own server either way. */
export const inactiveMessage = (message: string | null | undefined) => /no longer active/i.test(message ?? '')

// --- Pay never confirms an order the customer has not seen ------------------------------------------

export type ShownOrder = { lines: { variantId: string | null; quantity: number; unitCents: number; title?: string }[]; subtotalCents: number }

/** The same lines (variant, quantity, unit price, in any order) and the same subtotal. */
export function sameOrder(a: ShownOrder, b: ShownOrder): boolean {
  if (a.subtotalCents !== b.subtotalCents || a.lines.length !== b.lines.length) return false
  // A link's line has no variant: its title stands in
  const key = (l: ShownOrder['lines'][number]) => `${l.variantId ?? `t:${l.title ?? ''}`}|${l.quantity}|${l.unitCents}`
  const left = a.lines.map(key).sort()
  const right = b.lines.map(key).sort()
  return left.every((k, i) => k === right[i])
}

// The card fields are rebuilt empty whenever the checkout is updated under the customer, so both notices say so
// Said only when true: the card form is rebuilt (empty) only with a new client secret, so only CHECKOUT_UPDATED asks for the card again
export const ORDER_CHANGED = 'Your order changed. The total is updated. Check it, then pay.'
export const CHECKOUT_UPDATED = 'We updated your checkout. The total is updated. Enter your card details again, then pay.'
// The prompt beside Pay names only the fields the page shows
export const CONTACT_REASON = 'Enter your name and email to continue.'
export const EMAIL_REASON = 'Enter your email to continue.'
export const CARD_REASON = 'Enter your card details to pay.'
export const CARD_DECLINED_REASON = 'Change your card details to try again.'
export const CARD_PRESS_MESSAGE = 'Please complete your card details.'

/**
 * A press of Pay while it is off. The reason beneath the button is small and easy to miss, and a press
 * with the card fields empty (rebuilt after an update) otherwise looks like nothing happened: when the card
 * is the only thing missing the page says so in its alert line. Any other reason is already on the page.
 */
export function cardPressMessage(view: { enabled: boolean; reason: string | null }): string | null {
  if (view.enabled) return null
  return view.reason === CARD_REASON || view.reason === CARD_DECLINED_REASON ? CARD_PRESS_MESSAGE : null
}
export const SHOP_UNREACHABLE = 'We could not reach the shop. Try again.'

export type PayGate =
  | { do: 'confirm' }
  /** Show what changed (when `apply`), say why, and do not confirm: the customer reads it and presses Pay again. */
  | { do: 'stop'; message: string; apply: boolean }
  | { do: 'closed'; statusToken: string | null }
  | { do: 'empty' }

/**
 * What Stripe will charge, before tax: the session's total minus its exclusive tax, and the chosen
 * delivery option. Tax moving alone (a pickup's tax appears only once the card's ZIP is typed) is not
 * a change the customer needs to confirm; the goods, the shipping and the option are.
 */
export type ChargeFacts = {
  preTaxCents: number | null
  optionId: string | null
  /**
   * Stripe's own discount on the session (`total.discount`), in cents: 0 when the session has none, null when
   * it names one that cannot be read. Never a figure of the page's or the browser's. Left out: none (0).
   */
  discountCents?: number | null
  /** The session's own subtotal (`total.subtotal`: its lines before any discount), null when it cannot be read. */
  sessionSubtotalCents?: number | null
}

type MinorLike = { minorUnitsAmount?: number } | null
type SessionLike = { total?: { total?: MinorLike; taxExclusive?: MinorLike; discount?: MinorLike; subtotal?: MinorLike } | null; shipping?: { shippingOption?: { id?: string } } | null } | null | undefined

const wholeCents = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value)

/**
 * The charge facts of a session as `actions.getSession()` reads it. A missing tax field is no tax; a missing total is unknown (null), never NaN.
 * The discount and the subtotal are the session's own (`total.discount`, `total.subtotal`: the field names of
 * @stripe/stripe-js 10.5.1's StripeCheckoutTotalSummary). No discount field is no discount; one that holds no
 * whole number is unknown (null), and so is such a subtotal.
 */
export function chargeFacts(session: SessionLike): ChargeFacts {
  const total = session?.total?.total?.minorUnitsAmount
  const tax = session?.total?.taxExclusive?.minorUnitsAmount ?? 0
  const pre = typeof total === 'number' && Number.isFinite(total) && Number.isFinite(tax) ? total - tax : null
  const discount = session?.total?.discount
  const subtotal = session?.total?.subtotal?.minorUnitsAmount
  return {
    preTaxCents: pre,
    optionId: session?.shipping?.shippingOption?.id ?? null,
    discountCents: discount == null ? 0 : wholeCents(discount.minorUnitsAmount) ? discount.minorUnitsAmount : null,
    sessionSubtotalCents: wholeCents(subtotal) ? subtotal : null,
  }
}
/** Everything the customer was shown at the moment of the press, read before any await. */
export type Captured = { order: ShownOrder | null; secret: string | null } & ChargeFacts

/**
 * What Pay does with the start call it makes first (so the name and phone reach admin and the
 * order is checked against the catalog as it is now). Only an answer that leaves the order exactly
 * as the customer saw it goes on to confirm(): the same lines, the same discount, the same amount
 * before tax and the same delivery option.
 */
export function payGate(captured: Captured, result: StartResult, after: ChargeFacts): PayGate {
  if (result.kind === 'closed') return { do: 'closed', statusToken: result.statusToken }
  // An office order paid meanwhile (another tab, a bank payment clearing): nothing is confirmed, the page leaves
  if (result.kind === 'confirming') return { do: 'closed', statusToken: result.statusToken }
  if (result.kind === 'empty') return { do: 'empty' }
  // A link revoked while its customer was paying: the page shows that, and nothing is confirmed
  if (result.kind === 'not_found') return { do: 'stop', message: LINK_NOT_AVAILABLE, apply: true }
  if (result.kind !== 'ok') return { do: 'stop', message: SHOP_UNREACHABLE, apply: false }
  const d = result.data
  if (secretChanged(captured.secret, d.clientSecret)) return { do: 'stop', message: CHECKOUT_UPDATED, apply: true }
  if (d.changes.length > 0 || !captured.order || !sameOrder(captured.order, d)) return { do: 'stop', message: ORDER_CHANGED, apply: true }
  // A discount code added or taken off while the start call was out: the discount at the press is not the
  // session's discount now. Stripe's figures both. Stops once: the next press captures the new one.
  const discountAtPress = captured.discountCents === undefined ? 0 : captured.discountCents
  const discountNow = after.discountCents === undefined ? 0 : after.discountCents
  if (discountAtPress === null || discountNow === null || discountAtPress !== discountNow) return { do: 'stop', message: TOTAL_CHANGED, apply: true }
  // What Stripe will charge before tax, and the chosen option, as the session reads them now,
  // against what the customer saw at the press. A repaired session can move either with the lines unchanged.
  if (captured.preTaxCents === null || after.preTaxCents === null || captured.preTaxCents !== after.preTaxCents || captured.optionId !== after.optionId) {
    return { do: 'stop', message: ORDER_CHANGED, apply: true }
  }
  return { do: 'confirm' }
}

export const EMAIL_UPDATING = 'Updating your email.'

/**
 * The email Stripe's session holds is the one in the form (case and outer spaces aside). Admin takes the
 * order's email from the session, so the confirmation goes there: an email update that was given up and
 * landed after a corrected one would otherwise send it to the address with the slip.
 */
export function sessionEmailIs(sessionEmail: string | null | undefined, typed: string): boolean {
  const want = typed.trim().toLowerCase()
  return want !== '' && typeof sessionEmail === 'string' && sessionEmail.trim().toLowerCase() === want
}

/** How many times the page hands one email to one card form by itself (then it says so and waits for the customer). */
export const EMAIL_RESEND_LIMIT = 3
export const EMAIL_NOT_SAVED = 'We could not save your email. Check it and try again.'

/**
 * The card form does not hold the email in the field. Stripe's object keeps the email itself until the
 * payment (`updateEmail` makes no request), so the two can differ only for a moment: while the customer
 * types, on a new form, or when the email reached the field without the customer leaving it (autofill
 * started from another field, a password manager). `send`: hand it over now, when it is valid, nothing
 * is out, no payment is being made and the customer is not in the field (leaving it sends, never a
 * keystroke). `spent`: the page tried EMAIL_RESEND_LIMIT times and the form still holds another one (an
 * address Stripe spells differently): say what to do. An email Stripe refused has its own line at the field.
 */
export function emailStep(i: { typed: string; valid: boolean; refused: boolean; sessionEmail: string | null | undefined; idle: boolean; focused: boolean; sent: number }): 'nothing' | 'send' | 'spent' {
  if (!i.valid || i.refused) return 'nothing'
  if (sessionEmailIs(i.sessionEmail, i.typed)) return 'nothing'
  if (i.sent >= EMAIL_RESEND_LIMIT) return 'spent'
  return i.idle && !i.focused ? 'send' : 'nothing'
}

/** Under the delivery choice when the option drawn is not the one the customer last picked (an older pick landed over a newer one). */
export const DELIVERY_CHECK = 'Check your delivery choice.'

/**
 * The option the session holds is not the one the customer last picked, with nothing out that could
 * still change it. Judged only while that pick is still among the offers shown (new offers have new
 * ids: what became of the choice then is `choiceAfterEdit`'s to say).
 */
export function pickMoved(i: { lastPickedId: string | null; drawnId: string | null; offers: readonly { id: string }[]; idle: boolean }): boolean {
  if (!i.idle || i.lastPickedId === null || i.drawnId === null) return false
  if (!i.offers.some((o) => o.id === i.lastPickedId)) return false
  return i.drawnId !== i.lastPickedId
}

/** What the page says once the kept choice was selected again, or could not be (Stripe refused it: the first offer stays). */
export function choiceNoticeAfterPick(keep: { pickId: string | null; notice: string | null }, took: boolean): string | null {
  return keep.pickId !== null && !took ? DELIVERY_REPRICED : keep.notice
}

/**
 * `confirm` threw. By Stripe's contract that is our mistake (no email, no address) and nothing was
 * charged; a throw from inside a bank's own step would be the exception. So admin is asked before
 * anything is said: an order, or a payment being confirmed, goes to the done page.
 */
export function afterConfirmThrew(statusKind: 'open' | 'confirming' | 'expired' | 'order' | 'not_found' | 'retry'): 'done' | 'say' {
  return statusKind === 'order' || statusKind === 'confirming' ? 'done' : 'say'
}
export const CONFIRM_THREW = 'We could not start the payment. Check your email and address, then try again.'

/**
 * Whether a confirm's error leaves it open if the payment was made. Read from the error's `code` (Stripe.js's
 * `ConfirmError`), never its words: `paymentFailed` is the card's own refusal (declined, expired, wrong code),
 * nothing was charged and the customer fixes it. Every other shape (no code: Stripe's connection or API, a
 * validation it made itself; a code this page does not know) is asked about, because the confirm may have
 * reached Stripe with only its answer lost.
 */
export function confirmErrorAsks(error: unknown): boolean {
  const code = typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined
  return code !== 'paymentFailed'
}

/**
 * The confirm itself, with what an unclear end leads to. A throw, or an error that is not the card's own
 * (`confirmErrorAsks`): admin is asked (`status`) before the page says anything, and `done` sends it to
 * the done page. A success or a card decline is handed back as it is (`use`), and so is the unclear error
 * when admin says unpaid or cannot be asked: the page then shows Stripe's line with Pay on, as before.
 */
export async function confirmOrAsk<R>(i: {
  confirm: () => Promise<R>
  status: () => Promise<{ kind: Parameters<typeof afterConfirmThrew>[0] }>
  onThrew?: (error: unknown) => void
}): Promise<{ threw: false; result: R; then: 'use' | 'done' } | { threw: true; then: 'done' | 'say' }> {
  const ask = async (): Promise<'done' | 'say'> => {
    try {
      return afterConfirmThrew((await i.status()).kind)
    } catch {
      return 'say' // admin could not be asked: nothing is claimed
    }
  }
  let result: R
  try {
    result = await i.confirm()
  } catch (error) {
    i.onThrew?.(error)
    return { threw: true, then: await ask() }
  }
  const answered = result as { type?: unknown; error?: unknown } | null
  if (answered?.type === 'error' && confirmErrorAsks(answered.error)) return { threw: false, result, then: (await ask()) === 'done' ? 'done' : 'use' }
  return { threw: false, result, then: 'use' }
}

/** What an office order's start answer shows its customer: the lines, the typed tax, and how it is delivered and for how much. */
const orderFace = (d: StartData): string => JSON.stringify([
  d.lines.map((l) => `${l.title}|${l.quantity}|${l.unitCents}`).sort(),
  d.subtotalCents, d.taxCents ?? null, d.delivery, d.shipping.mode, d.shipping.amountCents ?? null, d.shipping.label ?? null,
])

/**
 * An office order's address call answered "expired" and the start made again brought the order as it is now.
 * Either the session had only run out (the same order: nothing to say), or the office changed the order
 * meanwhile (its lines, its tax, its delivery amount): the page then draws other figures, and says so in the
 * words Pay uses. Said only when true, and never for a cart or a link (their start answers name their changes).
 */
export function orderRestartNotice(kind: CheckoutKind, drawn: StartData | null, again: StartResult): string | null {
  if (kind !== 'order' || !drawn || again.kind !== 'ok') return null
  return orderFace(drawn) === orderFace(again.data) ? null : ORDER_CHANGED
}

/**
 * One wording for an order the office changed, wherever the page learns of it. At the address call the page
 * says `ORDER_CHANGED` (`orderRestartNotice`). At the Pay press the gate sees the new session first and says
 * `CHECKOUT_UPDATED`: for an office order whose lines, tax or delivery amount are no longer the ones drawn, the
 * words are `ORDER_CHANGED` there too (the empty card form is then asked for by Pay's own reason). A session
 * that was only replaced, the same order on it, keeps the gate's words, and so does every cart and every link.
 */
export function pressStopMessage(kind: CheckoutKind, message: string, drawn: StartData | null, result: StartResult): string {
  if (message !== CHECKOUT_UPDATED) return message
  return orderRestartNotice(kind, drawn, result) ?? message
}

/** A Pay press swallowed while the order was being updated counts for this long. */
export const PRESS_WINDOW_MS = 15_000

/**
 * The customer pressed Pay while the page was updating (Pay is off then, so the press did nothing).
 * When the update changed the order they are told, in the same words Pay uses; otherwise nothing.
 */
export function swallowedPressNotice(before: ShownOrder | null, after: ShownOrder | null, pressedAt: number | null, now: number, formRebuilt = false): string | null {
  if (pressedAt === null || now - pressedAt > PRESS_WINDOW_MS || now < pressedAt) return null
  if (!before || !after || sameOrder(before, after)) return null
  return formRebuilt ? CHECKOUT_UPDATED : ORDER_CHANGED
}

/** The stored cart and the lines the page shows disagree (a quantity changed in the drawer or another tab, an item added or removed). */
export function cartDiffers(stored: { variantId: string; quantity: number }[], shown: { variantId: string | null; quantity: number }[]): boolean {
  const a = new Map(stored.map((l) => [l.variantId, l.quantity]))
  const b = new Map(shown.flatMap((l) => (l.variantId ? [[l.variantId, l.quantity] as [string, number]] : [])))
  if (a.size !== b.size) return true
  for (const [id, q] of a) if (b.get(id) !== q) return true
  return false
}

// --- the order is edited (quantity, remove): on the page, in the drawer, in another tab ----------------

/** Presses are gathered: the start call goes out after this much quiet, never one per press. */
export const EDIT_QUIET_MS = 400
/** A failed update is tried once more on its own after this long, before the count is put back. */
export const EDIT_RETRY_MS = 3000
export const ORDER_UPDATING = 'Updating your order.'
/** By the payment box, after an edit made admin replace the session (the new card form is empty), until the customer types. */
export const CARD_AGAIN = 'Enter your card again. Your order changed.'
/** In the delivery step, when an edit of the order left nothing to price the delivery with (the words end in a link to /contact). */
export const NO_RATES_FOR_QUANTITY = ['We could not price delivery for this many. Change the quantity or ', 'contact us', '.'] as const

/**
 * An edit made admin replace the session: the card form is built again, empty. The customer is told
 * only when they had typed into the old one (nobody is asked to enter "again" what they never entered).
 */
export function cardLineAfterEdit(i: { formRebuilt: boolean; cardTyped: boolean }): boolean {
  return i.formRebuilt && i.cardTyped
}

/**
 * An edit of an order whose delivery was priced came back with no offers: when the address is then
 * priced again and there is still no rate, the quantity is the cause, not the address, and the page says so.
 */
export function editMayLoseRates(i: { link: boolean; delivery: Delivery; shippingBefore: ShippingStatus; offersInAnswer: number }): boolean {
  return !i.link && i.delivery === 'ship' && i.shippingBefore === 'offers' && i.offersInAnswer === 0
}
export const ORDER_UPDATE_FAILED = 'We could not update your order. Try again.'
/** After an edit of the order: the customer's delivery choice was kept at its new price. */
export const DELIVERY_KEPT = 'Delivery was priced again.'
/** After an edit of the order: the choice is no longer offered and the first offer is selected. */
export const DELIVERY_REPRICED = 'Delivery was priced again. Check your delivery choice.'
export const MAX_LINE_QUANTITY = 99

export type CartRef = { variantId: string; quantity: number }

/**
 * The cart once an order is paid: what was paid for is taken out (each paid line's count off the cart's
 * line), and anything else stays. A line added since the press (another tab, during a bank's challenge),
 * or what was added to a paid line, is not part of the order and is still the customer's to buy.
 */
export function cartAfterPaid(stored: readonly CartRef[], paid: readonly { variantId: string | null; quantity: number }[]): CartRef[] {
  const took = new Map<string, number>()
  for (const line of paid) if (line.variantId) took.set(line.variantId, (took.get(line.variantId) ?? 0) + line.quantity)
  return stored.flatMap((l) => {
    const left = l.quantity - (took.get(l.variantId) ?? 0)
    return left > 0 ? [{ variantId: l.variantId, quantity: left }] : []
  })
}

/**
 * sessionStorage: this tab saw the payment made (Stripe's confirm answered success, or admin said paid when
 * asked). A stamp of the status token (never the token), the number of lines paid, and whose checkout it
 * was, as the one word `cart` or `link` (left out when the exit does not know). The done page reads it for
 * its own token: its placeholder keeps the order's number of lines (the cart is emptied before it), an
 * "open" answer is not believed (`doneView`), and the purchase is built with the note's kind when the
 * page's mark is gone (`purchaseKind`).
 */
export const PAID_HERE_KEY = 'squarage_paid_here'
export const paidHereNote = (statusToken: string, lines: number, kind: CheckoutKind | null = null, bank = false): string =>
  // `bank`: an office order paid from a bank account on the page (the one word; a cart's and a link's sessions offer no bank debit)
  JSON.stringify(isKind(kind) ? [shortStamp(statusToken), lines, kind, ...(bank && kind === 'order' ? ['bank'] : [])] : [shortStamp(statusToken), lines])
export function readPaidHere(raw: string | null | undefined, statusToken: string): { lines: number; kind: CheckoutKind | null; bank: boolean } | null {
  try {
    const parsed = JSON.parse(raw ?? 'null')
    if (!Array.isArray(parsed) || parsed[0] !== shortStamp(statusToken)) return null
    const kind = isKind(parsed[2]) ? parsed[2] : null
    return { lines: Number.isInteger(parsed[1]) && parsed[1] > 0 && parsed[1] <= 50 ? parsed[1] : 0, kind, bank: kind === 'order' && parsed[3] === 'bank' }
  } catch {
    return null
  }
}

/**
 * Whose checkout a purchase is built for: the done page's mark, else the kind the checkout page's note
 * carries for this token. A card payment made on the page takes the cart's mark away before it leaves
 * (`paidLeavesCart`), so without the note such an order read as "no mark" and Google's purchase lost its
 * lines' names. The note must SAY the kind: "paid here" with no kind is never read as a cart's (a link's
 * lines are typed text and go out on no path).
 */
export function purchaseKind(mark: CheckoutKind | null, note: string | null | undefined, statusToken: string): CheckoutKind | null {
  return mark ?? readPaidHere(note, statusToken)?.kind ?? null
}

/** A refused press's red line stands only while a press would still say the same thing (the gray line beside Pay says the rest). */
export function pressMessageStands(message: string | null, now: { ok: true } | { ok: false; message: string }): boolean {
  return message !== null && !now.ok && now.message === message
}

/**
 * The one way from the checkout page to the done page once admin or Stripe has said the payment was made
 * (the confirm's success, admin's answer after an unclear confirm, a start answer of `closed`, the
 * recovery's status): the note first (with whose checkout it was), then the address. With storage blocked
 * the page still goes.
 */
export function leaveForDone(i: { statusToken: string; lines: number; kind?: CheckoutKind | null; bank?: boolean; store: (key: string, value: string) => void; go: (address: string) => void }): void {
  try {
    i.store(PAID_HERE_KEY, paidHereNote(i.statusToken, i.lines, i.kind ?? null, i.bank === true))
  } catch {
    // storage blocked: the done page asks as it did before the note
  }
  // An office order's exit carries the plain word admin's own return address carries (`doneKind`)
  i.go(`/checkout/done?t=${encodeURIComponent(i.statusToken)}${i.kind === 'order' ? '&kind=order' : ''}`)
}

/**
 * Where a refused press puts the focus: the first field with a problem, in the form's order. An email that
 * is valid but not the card form's (the page could not hand it over) is something to fix as well, so the
 * press points at it instead of nowhere.
 */
export function fieldToFix<K extends string>(i: { order: readonly K[]; bad: readonly string[]; emailOff: boolean }): K | null {
  const bad = new Set<string>(i.emailOff ? [...i.bad, 'email'] : i.bad)
  return i.order.find((k) => bad.has(k)) ?? null
}

/** One cart, as a string to compare: the lines and their quantities, in order. */
export const cartSignature = (lines: readonly CartRef[]): string => JSON.stringify(lines.map((l) => [l.variantId, l.quantity]))

export type OrderSettled = 'ok' | 'updating' | 'failed'

/**
 * Whether the lines the page shows (the open checkout's) are the cart's. 'ok': they are, or admin has
 * answered for exactly this cart and has nothing more to say (`answeredSig`: no endless asking). 'updating':
 * the cart differs and a start call is in flight or about to go. 'failed': the cart differs and the last
 * update failed (the page says so and offers Try again). A link's checkout is not the cart: always ok.
 */
export function orderSettled(i: { link: boolean; stored: readonly CartRef[]; shown: readonly { variantId: string | null; quantity: number }[] | null; syncing: boolean; answeredSig: string; failed: boolean }): OrderSettled {
  if (i.link || i.shown === null) return 'ok'
  if (i.syncing) return 'updating'
  if (!cartDiffers([...i.stored], [...i.shown])) return 'ok'
  if (cartSignature(i.stored) === i.answeredSig) return 'ok'
  return i.failed ? 'failed' : 'updating'
}

/**
 * Whether the order's new lines may be sent now. The call must go through the card form's object, so the
 * form reads the session again afterwards (a call beside a form that is still loading could leave it
 * showing the old total). So: with the object, yes. Without one, only when the page itself has no form
 * (no rates for the address, or the form failed to load twice); while it is merely loading, wait.
 */
export function mayUpdateOrder(i: { hasActions: boolean; delivery: Delivery; shipping: ShippingStatus; paymentFailed: boolean }): boolean {
  if (i.hasActions) return true
  return (i.delivery === 'ship' && i.shipping === 'no_rates') || i.paymentFailed
}

/**
 * After the order's lines changed, the delivery must be priced for them. Admin does it in the same call
 * when it holds the address (the answer then carries the new offers). True when it did not (the answer is
 * a delivery with no offers): the page then forgets which address it had priced, so the address in the
 * form is posted again by the usual path.
 */
export function repriceAfterEdit(answer: { delivery: Delivery; options: readonly unknown[] }): boolean {
  return answer.delivery === 'ship' && answer.options.length === 0
}

/** A line's quantity after a press of plus or minus: never above 99; 0 means the line goes (minus at 1 removes). */
export function steppedQuantity(quantity: number, delta: 1 | -1): number {
  return Math.max(0, Math.min(MAX_LINE_QUANTITY, quantity + delta))
}

export type SummaryLine<L> = L & { pending: boolean }

/**
 * The lines the "Your order" panel draws. With nothing waiting (`cart` null) they are the checkout's
 * frozen lines. While the cart differs they take the cart's count at once: a line whose count changed
 * is `pending` (its price is not known until admin has priced it: the panel draws no figure for it),
 * and a line no longer in the cart is not drawn. A line with no variant (a link's) is never touched.
 */
export function summaryLines<L extends { variantId: string | null; quantity: number }>(frozen: readonly L[], cart: readonly CartRef[] | null): SummaryLine<L>[] {
  if (cart === null) return frozen.map((line) => ({ ...line, pending: false }))
  const now = new Map(cart.map((l) => [l.variantId, l.quantity]))
  const out: SummaryLine<L>[] = []
  for (const line of frozen) {
    if (line.variantId === null) { out.push({ ...line, pending: false }); continue }
    const quantity = now.get(line.variantId)
    if (quantity === undefined) continue
    out.push(quantity === line.quantity ? { ...line, pending: false } : { ...line, quantity, pending: true })
  }
  return out
}

/**
 * The total rows while an edit of the order is being priced: no figure that belongs to the old lines.
 * Every amount reads "Updating"; words that say something else is still needed stay as they are.
 */
export function rowsWhileOrderUpdates(rows: readonly TotalRow[]): TotalRow[] {
  const words = new Set(['Free pickup', 'Enter your address', 'Calculated at the next step', 'Choose a delivery option', 'Not priced yet'])
  return rows.map((row) => (words.has(row.value) ? row : { ...row, value: 'Updating' }))
}

/** What follows a failed update of the order: once more on its own for a call that did not get through; a refused cart is not asked again. */
export function afterSyncFailure(kind: 'retry' | 'invalid', retries: number): 'again' | 'give_up' {
  return kind === 'retry' && retries < 1 ? 'again' : 'give_up'
}

/**
 * The cart after an update of the order failed for good: every line the checkout holds is put back as
 * the checkout holds it (its count, and a removed line returns), in the checkout's order. A line the
 * checkout does not hold (added elsewhere meanwhile) is kept, after them.
 */
export function cartPutBack(stored: readonly CartRef[], frozen: readonly { variantId: string | null; quantity: number }[]): CartRef[] {
  const held = frozen.flatMap((l) => (l.variantId ? [{ variantId: l.variantId, quantity: l.quantity }] : []))
  const ids = new Set(held.map((l) => l.variantId))
  return [...held, ...stored.filter((l) => !ids.has(l.variantId)).map((l) => ({ variantId: l.variantId, quantity: l.quantity }))]
}

/**
 * An edit of the order prices the delivery again: the offers get new ids and Stripe selects the first.
 * The customer's own choice is kept where it still exists: the offer of the same kind and name is the
 * one to select (`pickId`, null when it already is the selected one), at its new price, and the page
 * says the delivery was priced again. With no such offer the first stays selected and the page asks the
 * customer to check. Nothing for a link (its delivery is admin's fixed shape and it has no edits), with
 * no earlier choice (a pickup, nothing chosen yet), or with no offers to choose from yet.
 */
export function choiceAfterEdit(i: {
  link: boolean
  before: { kind: string; label: string } | null
  offers: readonly { id: string; kind: string; label: string }[]
  selectedId: string | null
  /** The ids of the offers the page showed before. The same ids back: nothing was priced, nothing is said. */
  idsBefore?: readonly string[]
}): { pickId: string | null; notice: string | null } {
  if (i.link || !i.before || i.offers.length === 0) return { pickId: null, notice: null }
  if (i.idsBefore && i.idsBefore.length === i.offers.length && i.offers.every((o) => i.idsBefore!.includes(o.id))) return { pickId: null, notice: null }
  const before = i.before
  const selected = i.selectedId && i.offers.some((o) => o.id === i.selectedId) ? i.selectedId : i.offers[0].id
  const same = i.offers.filter((o) => o.kind === before.kind && o.label === before.label)
  if (same.length === 0) return { pickId: null, notice: DELIVERY_REPRICED }
  // Two offers of one name: the selected one if it is among them, else the first of them
  const keep = same.find((o) => o.id === selected) ?? same[0]
  return { pickId: keep.id === selected ? null : keep.id, notice: DELIVERY_KEPT }
}

// --- a discount code (a cart's checkout only) -----------------------------------------------------------
//
// The customer types a code and presses Apply. The typed string goes to Stripe.js alone
// (`actions.applyPromotionCode`): Stripe checks it and computes every amount. The page sends no price and
// no discount amount anywhere, and reads the discount back from the session. A code is never logged, never
// put in an address, an event or a mark. A custom link's checkout has no box and takes no code.

export const DISCOUNT_LABEL = 'Discount code'
export const DISCOUNT_APPLY = 'Apply'
export const DISCOUNT_REMOVE = 'Remove'
export const DISCOUNT_APPLIED = 'Code applied.'
export const DISCOUNT_REFUSED = "That code doesn't work."
/** The call never answered (a lost connection, a card form that was being rebuilt): nothing is known about the code. */
export const DISCOUNT_NOT_CHECKED = 'We could not check that code. Try again.'
export const DISCOUNT_NOT_REMOVED = 'We could not remove the code. Try again.'
/** Under a box that holds a code that is not applied (it arrived in a link, or the popup stored it): nothing is taken off until Apply is pressed. */
export const DISCOUNT_PRESS_APPLY = 'Press Apply to use this code.'
export const DISCOUNT_ROW = 'Discount'
export const MAX_CODE_LENGTH = 64
/**
 * Where the newsletter popup keeps the code it showed (context/EmailCaptureContext.tsx). Read here to fill the
 * box, removed when an order paid with that code leaves for the done page (`popupCodeSpent`), never written.
 */
export const POPUP_CODE_KEY = 'email_popup_discount_code'

/** The box is drawn for a cart's checkout only: never for a custom link's. */
export const discountBoxShown = (i: { link: boolean }): boolean => !i.link

/** What Apply hands to Stripe: the typed string without the spaces around it. Nothing typed: null (no call). Stripe decides what a code is. */
export function typedCode(raw: string): string | null {
  const code = raw.trim().slice(0, MAX_CODE_LENGTH)
  return code === '' ? null : code
}

const CODE_SHAPE = /^[A-Za-z0-9_-]{1,64}$/
/**
 * A code good enough to put in the box before the customer types: letters, digits, - and _ only, and not
 * admin's placeholder for "no code was made". Anything else (a mangled link, a stored oddity) fills nothing.
 */
export function prefillCode(raw: string | null | undefined): string | null {
  const code = (raw ?? '').trim()
  return CODE_SHAPE.test(code) && code.toUpperCase() !== 'PENDING' ? code : null
}

/**
 * The line under the box, or none. A code can sit in the box without being applied (the welcome email's
 * link and the popup fill it), and Pay would then charge the full price with the code in view. Shown only
 * while the box holds a code that is not applied and no call is out (the box's own, or the page's own
 * re-apply); never beside another line of the box, which already says what to do. So it goes when the
 * code is applied, refused or cleared.
 */
export function applyHint(i: { field: string; applied: boolean; working: boolean; owed: boolean; unchecked: boolean; note: string | null }): string | null {
  if (i.applied || i.working || i.owed || i.unchecked || i.note !== null) return null
  return typedCode(i.field) === null ? null : DISCOUNT_PRESS_APPLY
}

/**
 * What the code field is described by, for assistive tech: its note (always in the page, empty when there
 * is nothing to say), and its hint only while the hint is drawn (an id that names no element is left out).
 */
export function codeFieldDescribedBy(id: string, hint: string | null): string {
  return hint ? `${id}-note ${id}-hint` : `${id}-note`
}

/**
 * Whether the popup's stored code is the one this order was paid with. A welcome code works once: admin
 * switches it off when its order is paid, so a copy left in the browser would fill the box of every later
 * checkout with a dead code. Compared as a customer types codes: case and the spaces around ignored.
 * Only a card payment made on the page knows its code; a return from a redirect does not.
 */
export function popupCodeSpent(stored: string | null | undefined, paidWith: string | null | undefined): boolean {
  const kept = prefillCode(stored)
  const paid = (paidWith ?? '').trim()
  return kept !== null && paid !== '' && kept.toUpperCase() === paid.toUpperCase()
}

/**
 * What the box starts with: the code that arrived in the address (`?discount=`, kept for one checkout, see
 * lib/discountArrival.ts), else the one the newsletter popup stored, else nothing. It only fills the field:
 * nothing is applied until the customer presses Apply.
 */
export function startingCode(arrived: string | null | undefined, popup: string | null | undefined): string {
  return prefillCode(arrived) ?? prefillCode(popup) ?? ''
}

export type SessionDiscount = {
  /** The session holds a discount (Stripe lists one, or its discount is above 0). */
  applied: boolean
  /** Stripe's own figure, in cents (0 for none or unreadable: the pay gate, not this, judges it). */
  cents: number
  /** Stripe's own string for it ("$45.00"), when there is one. */
  amount: string | null
  /** The code as Stripe names it (the customer-facing text), when it gives one. */
  code: string | null
}

type DiscountSessionLike = {
  total?: { discount?: { minorUnitsAmount?: number; amount?: string } | null } | null
  discountAmounts?: readonly ({ promotionCode?: string | null } | null)[] | null
} | null | undefined

/** The discount a session holds, as the box and the totals draw it. Every figure is Stripe's. */
export function sessionDiscount(session: DiscountSessionLike): SessionDiscount {
  const minor = session?.total?.discount?.minorUnitsAmount
  const cents = wholeCents(minor) && minor > 0 ? minor : 0
  const list = Array.isArray(session?.discountAmounts) ? session.discountAmounts : []
  const amount = session?.total?.discount?.amount
  const named = list.map((d) => d?.promotionCode).find((c): c is string => typeof c === 'string' && c.trim() !== '')
  return {
    applied: cents > 0 || list.length > 0,
    cents,
    amount: typeof amount === 'string' && amount !== '' ? amount : null,
    // Stripe documents this as the customer-facing code; an id would not be shown
    code: named && !/^promo_/.test(named) ? named.trim() : null,
  }
}

/**
 * The code an order is about to be paid with: Stripe's own name for it, else the one the page applied, and
 * none when the session holds no discount. Read at the Pay press BEFORE the confirm, never after it, and a
 * session that cannot be read answers null: nothing about a code may keep a customer who has paid from the
 * done page (the read only decides whether the popup's stored code is removed).
 */
export function paidCodeOf(i: { session: () => DiscountSessionLike; remembered: string | null }): string | null {
  try {
    const held = sessionDiscount(i.session())
    return held.applied ? held.code ?? i.remembered ?? null : null
  } catch {
    return null
  }
}

/** A discount as a row draws it: Stripe's string with a minus in front ("-$45.00"); one that already has its sign is left alone. */
export function discountAmountText(amount: string): string {
  return /^\s*[-\u2212]/.test(amount) ? amount.trim() : `-${amount.trim()}`
}

/** What Stripe.js answered to `applyPromotionCode` or `removePromotionCode` (null: it never answered, or threw). */
export type DiscountAnswer = { type: string; error?: { message?: string | null; code?: string | null } | null } | null | undefined

/**
 * `done`: Stripe took it. `refused`: Stripe said no (a wrong, used up or expired code, an order below its
 * minimum). `inactive`: the session can no longer be used (the page starts again, as after a confirm).
 * `failed`: no answer at all.
 */
export function afterDiscountCall(answer: DiscountAnswer): 'done' | 'refused' | 'inactive' | 'failed' {
  if (!answer) return 'failed'
  if (answer.type === 'success') return 'done'
  if (answer.type !== 'error') return 'failed'
  return inactiveMessage(answer.error?.message) ? 'inactive' : 'refused'
}

/** The Checkout Session's parameter that lets a session take codes. An API name, not a sentence: Stripe.js names it when it throws for its absence. */
export const PROMOTION_CODES_PARAM = 'allow_promotion_codes'

/**
 * The call THREW instead of answering. Stripe.js throws an `IntegrationError` when the session was made
 * without promotion codes (one from before admin allowed them): no code can be used on it, which a customer
 * reads as a refusal, "That code doesn't work." But `IntegrationError` is Stripe.js's general class for a
 * call it will not make (an object that can no longer be used, a call out of turn), and a good code must
 * never be called a bad one: the throw is a refusal only when its name is that class AND its message holds
 * the parameter's name (`PROMOTION_CODES_PARAM`; the words around it are not read). Any other throw is no
 * answer at all (null): "We could not check that code. Try again.", and nothing is forgotten. Nothing of
 * what was thrown is kept or shown.
 */
export function thrownDiscountAnswer(error: unknown): { type: 'error'; error: { message: null; code: null } } | null {
  const thrown = typeof error === 'object' && error !== null ? (error as { name?: unknown; message?: unknown }) : null
  const noCodesHere = thrown !== null && thrown.name === 'IntegrationError' && typeof thrown.message === 'string' && thrown.message.includes(PROMOTION_CODES_PARAM)
  return noCodesHere ? { type: 'error', error: { message: null, code: null } } : null
}

/**
 * The line under the box after a call. Never Stripe's own message and never the code: the page's own words.
 * Nothing after a success (the box then shows the code with "Code applied.", or the empty field again).
 */
export function discountLine(call: 'apply' | 'remove', outcome: ReturnType<typeof afterDiscountCall>): string | null {
  if (outcome === 'done') return null
  // A session that is gone: a Remove has nothing left to say (the code went with it); an Apply was not checked
  if (outcome === 'inactive') return call === 'remove' ? null : DISCOUNT_NOT_CHECKED
  if (call === 'remove') return DISCOUNT_NOT_REMOVED
  return outcome === 'refused' ? DISCOUNT_REFUSED : DISCOUNT_NOT_CHECKED
}

// The box's calls and the code's memory: every decision of the page about a code, in the order it is made.
// The page (components/checkout/CheckoutPage.tsx) only carries these out: it holds the memory in a ref and
// the field, the note and the session in state. Checked in scripts/verifyCheckoutPage.ts by running them
// with the real turn chain (`createTurns`) and stand-ins for the card form.

/**
 * The code the page remembers and the session (its client secret) it was last seen on. In memory only.
 * `unchecked`: the page's own re-apply got no answer (the network, or a session that was gone), so the code
 * is not known to be on the session the page holds. Pay waits with a line beside it until the customer
 * chooses: Apply (try it again) or Remove (pay the full price). The page never tries again by itself.
 */
export type CodeMemory = { code: string; secret: string | null; unchecked?: true } | null

/**
 * Whether a call of the box (Apply, Remove, the page's own re-apply) may be made at all. Never for a link
 * (Stripe.js throws there), never while a payment is being made, one at a time, never behind another call
 * of the queue (the session it would run on may be the one being replaced), and never an empty string
 * or one with a space around it (Stripe.js takes '' as "remove the code" and answers success). The handler
 * asks this itself: it does not depend on the controls being locked.
 */
export function mayChangeCode(i: {
  link: boolean
  paying: boolean
  codeBusy: boolean
  hasActions: boolean
  /** Another call of the page's queue is out (a start call that replaces the session among them): a call of the box is never queued behind one. */
  out: boolean
  code: string | null
}): boolean {
  if (i.code !== null && typedCode(i.code) !== i.code) return false
  return !i.link && !i.paying && !i.codeBusy && i.hasActions && !i.out
}

/** What the page does after a call of the box. */
export type CodeStep = {
  /** The memory from now on. */
  memory: CodeMemory
  /** What the field holds from now on; null leaves what is typed. */
  field: string | null
  /** The line under the box (null: none). */
  note: string | null
  /** A code was applied: the one that came in the address has done its work and fills no field again. */
  forgetArrival: boolean
  /** The session can no longer be used: the page starts again. */
  recover: boolean
}

/**
 * After a call of the box. `again` is the page's own re-apply; `secret` is the session the call is counted
 * for. A code Stripe took is remembered with that session; a Remove it took forgets it. A re-apply that did
 * not go through is never tried again by the page:
 *  - one Stripe REFUSED is a dead code: forgotten, the field cleared, the code not put back;
 *  - one that got NO ANSWER (or reached a session that was gone) is `unchecked`: the field holds the code and
 *    Pay waits (`settleCode`, `payView`) until the customer applies it again or removes it. Never silence.
 * The customer's own Apply that is refused leaves what was typed to be corrected, and ends an unchecked
 * code (the customer has been told). A Remove that reached a session that was gone stands: the session
 * that follows starts without the code.
 */
export function afterCodeCall(i: { code: string | null; again: boolean; outcome: ReturnType<typeof afterDiscountCall>; secret: string | null; memory: CodeMemory }): CodeStep {
  const code = i.code
  const note = discountLine(code !== null ? 'apply' : 'remove', i.outcome)
  const step = (memory: CodeMemory, field: string | null): CodeStep => ({ memory, field, note, forgetArrival: i.outcome === 'done' && code !== null, recover: i.outcome === 'inactive' })
  if (i.outcome === 'done') return step(code !== null ? { code, secret: i.secret } : null, '')
  if (code === null) return i.outcome === 'inactive' ? step(null, '') : step(i.memory, null)
  if (i.outcome === 'refused') return i.again ? step(null, '') : step(i.memory?.unchecked ? null : i.memory, null)
  if (i.again) return step({ code, secret: i.memory?.secret ?? null, unchecked: true }, code)
  return step(i.memory, null)
}

/**
 * A code the session no longer holds though nobody here took it off (Stripe refused it at the Pay press, or
 * dropped it): forgotten, said under the box in the ruled words, and the field is cleared. The dead code is
 * never put back.
 */
export const codeLostStep = (): CodeStep => ({ memory: null, field: '', note: DISCOUNT_REFUSED, forgetArrival: false, recover: false })

/** The answer of Stripe.js's two calls, as far as the page reads it. */
export type CodeAnswer<S> = { type: 'success'; session: S } | { type: 'error'; error: { message?: string | null; code?: string | null } }
/** The two calls of the card form's object the box makes. */
export type CodeActions<S> = { applyPromotionCode: (code: string) => Promise<CodeAnswer<S>>; removePromotionCode: () => Promise<CodeAnswer<S>>; getSession: () => S }

/** The card form's live session, or null when it cannot be read (never a throw). */
function liveSession<S>(actions: CodeActions<S>): S | null {
  try { return actions.getSession() ?? null } catch { return null }
}

/**
 * One call of the box, from the queue to what the page then does. It waits its turn in the page's one queue
 * (`inTurn`), takes the card form's object as it is WHEN THE TURN COMES, with the secret of ITS session,
 * makes Stripe.js's own call, and reads the answer (`afterDiscountCall`, `afterCodeCall`). A code Stripe
 * took is remembered with the session the call was made on: should the page hold another one by the time
 * the call has ended (a start call before this one replaced it, and the page installed the new session
 * only after this turn began), that session is a new one for `settleCode`, which applies the code there.
 * `used` is the object the call was made on and `session` the session the page then draws, while that object
 * is still the one it holds: the card form's LIVE session (`getSession()`), read when the call has ended,
 * whatever its answer. Never the answer's own session where the live one can be read: Stripe.js answers
 * Apply and Remove with the session as it was while the update was out (`canConfirm: false`) AFTER its
 * change events have said the update is over (seen on the sandbox, 2026-12-21), and no event follows, so
 * the answer's session put in place last kept Pay off for a card that was complete.
 */
export async function runCodeCall<S>(i: {
  /** The code to apply, or null to remove the one applied. */
  code: string | null
  again: boolean
  inTurn: <T>(link: () => Promise<T>, onStall: () => T) => Promise<T>
  /** The card form's object and its session's client secret, as the page holds them when asked. */
  current: () => { actions: CodeActions<S> | null; secret: string | null }
  /** The memory as it is when the call has ended. */
  memory: () => CodeMemory
}): Promise<{ step: CodeStep; used: CodeActions<S> | null; session: S | null }> {
  let used: CodeActions<S> | null = null
  let usedSecret: string | null = null
  const answer = await i.inTurn<CodeAnswer<S> | ReturnType<typeof thrownDiscountAnswer>>(async () => {
    const now = i.current()
    const actions = (used = now.actions)
    usedSecret = now.secret
    return actions ? (i.code !== null ? actions.applyPromotionCode(i.code) : actions.removePromotionCode()) : null
  }, () => null).catch(thrownDiscountAnswer)
  const step = afterCodeCall({ code: i.code, again: i.again, outcome: afterDiscountCall(answer), secret: usedSecret, memory: i.memory() })
  const answered = answer !== null && answer.type === 'success' ? answer.session : null
  // (a call given up by the queue, or never made, has not ended: nothing is drawn from it)
  return { step, used, session: used !== null && answer !== null ? liveSession(used) ?? answered : null }
}

/**
 * What a loaded session teaches: the code is the session's, not the page's, so whatever a session names is
 * what is remembered, with that session (after a reload too). Otherwise the memory stays as it is.
 */
export function learnCode(memory: CodeMemory, i: { ready: boolean; discount: SessionDiscount; secret: string | null }): CodeMemory {
  return i.ready && i.discount.applied && i.discount.code !== null ? { code: i.discount.code, secret: i.secret } : memory
}

/**
 * The code the session holds is remembered in the page's memory only (never in storage), with the session it
 * was on. Stripe keeps a code through every update of ONE session, but a session admin replaces (a delivery
 * change, some edits, an expiry) starts without one. This is the one place that decides what then happens:
 *  - a NEW session with no discount: `apply` the remembered code again, once, when the form is ready and
 *    nothing is out. Until then Pay is `owed` to wait (the total is about to change). The page forgets the
 *    code if that call does not go through, so it is never tried twice on one session;
 *  - the SAME session lost it without this page's Remove (Stripe took it off, or another tab did): `lost`:
 *    the page forgets it and says so under the box (`codeLostStep`). Nothing is applied and the code is
 *    not put back in the field. Taken only when the form is ready and nothing is out (`idle`): a session
 *    read without its discount while an update is on its way is not believed.
 * A link's checkout never does either.
 */
export function reapplyStep(i: {
  link: boolean
  /** The code the page remembers, or null. */
  remembered: string | null
  /** The session now is not the one the code was last seen on. */
  newSession: boolean
  /** The session holds a discount (sessionDiscount). */
  applied: boolean
  /** The card form has loaded and reads its session. */
  ready: boolean
  /** Nothing that changes the session is out, no payment is being made, no edit of the order is waiting. */
  idle: boolean
}): { do: 'nothing' | 'apply' | 'lost'; owed: boolean } {
  if (i.link || i.remembered === null || i.applied) return { do: 'nothing', owed: false }
  // Only with nothing out: what the card form emits in the middle of an update is not believed
  if (!i.newSession) return { do: i.ready && i.idle ? 'lost' : 'nothing', owed: false }
  return { do: i.ready && i.idle ? 'apply' : 'nothing', owed: true }
}

/**
 * Where the code stands for the session the page now holds: what is remembered from now on, what the page
 * does about it, and whether Pay waits. It is asked on every render (for Pay) and carried out by ONE effect
 * (which writes `memory`, takes `codeLostStep` for `lost`, or makes the re-apply for `apply`). `owed`: the
 * page's own re-apply is to come, Pay says "One moment.". `unchecked`: that re-apply got no answer, Pay is
 * off with "We could not check that code. Try again." beside it until the customer chooses. While a call
 * of the box is out (`codeBusy`) nothing is started beside it. `relearned`: the session holds a discount
 * the memory did not know to be on it (called lost and back again, unchecked and on after all, a reload):
 * what the box said about the code no longer holds, and the effect clears the line under it.
 */
export function settleCode(memory: CodeMemory, i: {
  link: boolean
  /** The card form has loaded and reads its session. */
  ready: boolean
  /** What that session holds (sessionDiscount). */
  discount: SessionDiscount
  /** The page's session (its client secret). */
  secret: string | null
  /** Nothing that changes the session is out, no payment is being made, no edit of the order is waiting. */
  idle: boolean
  codeBusy: boolean
}): { memory: CodeMemory; do: 'nothing' | 'apply' | 'lost'; owed: boolean; unchecked: boolean; relearned: boolean; code: string | null } {
  const seen = learnCode(memory, i)
  // A session that holds a discount is believed, whatever became of the answer: the code is no longer unchecked
  const learned: CodeMemory = seen !== null && seen.unchecked && i.ready && i.discount.applied ? { code: seen.code, secret: i.secret } : seen
  const same = (memory === null && learned === null) || (memory !== null && learned !== null && memory.code === learned.code && memory.secret === learned.secret && memory.unchecked === learned.unchecked)
  const relearned = !i.link && i.ready && i.discount.applied && !same
  // Unchecked: nothing is applied by the page (never a loop) and Pay waits for the customer's choice, on whatever session
  if (learned !== null && learned.unchecked && !i.link && !i.discount.applied) return { memory: learned, do: 'nothing', owed: false, unchecked: true, relearned, code: null }
  const step = reapplyStep({ link: i.link, remembered: learned?.code ?? null, newSession: learned !== null && learned.secret !== i.secret, applied: i.discount.applied, ready: i.ready, idle: i.idle })
  if (learned === null || i.codeBusy || step.do === 'nothing') return { memory: learned, do: 'nothing', owed: step.owed, unchecked: false, relearned, code: null }
  if (step.do === 'lost') return { memory: null, do: 'lost', owed: false, unchecked: false, relearned, code: null }
  return { memory: learned, do: 'apply', owed: true, unchecked: false, relearned, code: learned.code }
}

/**
 * After a confirm that did not pay: whether the code is what failed. Stripe refuses a code that stopped
 * being usable only at the Pay press ("cannot be redeemed", no error code, nothing charged) and takes the
 * discount off the session, so the total is higher than the one pressed on. Told by the session alone: its
 * discount is no longer the one the press was made with. That is not a card decline: the page says the code
 * does not work, forgets it, draws the session's amounts and waits for a fresh press.
 */
export function codeLostAtConfirm(atPress: Pick<ChargeFacts, 'discountCents'>, now: Pick<ChargeFacts, 'discountCents'>): boolean {
  const before = atPress.discountCents === undefined ? 0 : atPress.discountCents
  const after = now.discountCents === undefined ? 0 : now.discountCents
  return before !== after
}
/** A press that was made with a discount: only then can a confirm error be the code's (the session is read again for it). */
export const pressHadDiscount = (atPress: Pick<ChargeFacts, 'discountCents'>): boolean => atPress.discountCents !== undefined && atPress.discountCents !== 0
/** Beside Pay after the code was refused at the press: the ruled words, then the page's line for a changed total. */
export const CODE_LOST_AT_PAY = `${DISCOUNT_REFUSED} ${TOTAL_CHANGED}`

// --- the card form's total is the total of what the page shows ----------------------------------------

/**
 * Stripe's SDK gives a function run inside `runServerUpdate` this long. The site's own start call must
 * answer sooner (lib/checkoutServer.ts START_TIMEOUT_MS), or the SDK gives up first and the answer lands
 * beside a form that never read it.
 */
export const SDK_UPDATE_LIMIT_MS = 20_000

/**
 * The page draws its lines from admin's answer and its total from Stripe's session. This compares the two:
 * the session's amount before tax must be the subtotal of the lines shown, minus Stripe's own discount,
 * plus the delivery offer drawn selected. With no offer drawn (a pickup, a delivery with no address yet, a
 * link with nothing to ship) it is the subtotal minus the discount alone. False means the form holds a total
 * for something else than what is on screen (a session changed behind the form, a call that landed late):
 * Pay is off until they agree again.
 *
 * The discount (a code the customer applied) is the session's figure, never the page's: it must be a whole
 * number from 0 to the subtotal, and the session's own subtotal must then be the page's. Admin checks a paid
 * session by the same rule. A link's checkout takes no code: any discount on it refuses Pay, and so does a
 * discount that cannot be read.
 *
 * Not judged (true): no session or no order yet (Pay is off for that); a delivery whose session holds
 * an option the page does not show (offers for another address are being found; Pay is off until one of
 * the offers shown is the session's); and a session Stripe presents in another currency than dollars
 * (its amounts are then not admin's cents; admin asks for none, so this only keeps such a session payable
 * as it was before this check).
 */
export function sessionMatchesOrder(i: {
  delivery: Delivery
  /** The session's total minus its exclusive tax (chargeFacts). */
  preTaxCents: number | null
  /** The subtotal of the lines the page shows (the start answer's). */
  subtotalCents: number | null
  sessionOptionId: string | null
  offers: readonly { id: string; amountCents: number }[]
  /** The session's currency, when known. */
  currency?: string | null
  /**
   * The form could not be made to read the session after a call that may have changed it (or a call
   * never came back): whatever it shows is not to be paid. Asked first, whatever else is known.
   */
  unread: boolean
  /** Stripe's own discount on the session (chargeFacts): 0 for none, null when it cannot be read. Left out: none. */
  discountCents?: number | null
  /** The session's own subtotal (chargeFacts), null or left out when it is not known. */
  sessionSubtotalCents?: number | null
  /** A custom link's checkout: it takes no discount code. Left out: a cart's. */
  link?: boolean
  /**
   * An office order whose tax the office typed (the start answer's `taxCents` when it is a number): admin
   * charges it as a line of the session, so Stripe's subtotal, and its amount before its own tax, hold it.
   * null or left out: none (a cart's, a link's, and an order Stripe works the tax out for).
   */
  typedTaxCents?: number | null
  /**
   * An office order's pickup at a charge the office typed (`pickupChargeCents`): the session holds it as its one
   * "Pickup" option. Left out or 0: a pickup costs nothing (a cart's, a link's, and most orders').
   */
  pickupCents?: number
  /**
   * That pickup's amount is not an option but the session's last line (`pickupIsLine`: admin's `shipping.asLine`,
   * sent when Stripe works the tax out, so the amount is taxed at the studio). Stripe's subtotal then holds it.
   * The amount before tax is the same either way. Left out or false: an option, as before.
   */
  pickupAsLine?: boolean
}): boolean {
  if (i.unread) return false
  const discount = i.discountCents === undefined ? 0 : i.discountCents
  // A discount that cannot be read, and any discount on a link, whatever else is known
  if (discount === null) return false
  if (i.link && discount !== 0) return false
  if (i.preTaxCents === null || i.subtotalCents === null) return true
  if (i.currency && i.currency.toLowerCase() !== 'usd') return true
  // 0 <= discount <= subtotal, and with a discount the session's subtotal is known
  if (discount < 0 || discount > i.subtotalCents) return false
  const sessionSubtotal = i.sessionSubtotalCents ?? null
  if (discount > 0 && sessionSubtotal === null) return false
  const typedTax = typeof i.typedTaxCents === 'number' ? i.typedTaxCents : 0
  // The session's subtotal is the page's (with an office order's typed tax, which is one of its lines, and with
  // a pickup's typed amount when admin made it a line: then it is in the subtotal and in no option, never both)
  const pickupLine = i.delivery === 'pickup' && i.pickupAsLine === true ? i.pickupCents ?? 0 : 0
  if (sessionSubtotal !== null && sessionSubtotal !== i.subtotalCents + typedTax + pickupLine) return false
  const goods = i.subtotalCents + typedTax - discount
  if (i.delivery === 'pickup') return i.preTaxCents === goods + (i.pickupCents ?? 0)
  if (i.sessionOptionId === null) return i.preTaxCents === goods
  const drawn = i.offers.find((o) => o.id === i.sessionOptionId)
  if (!drawn) return true
  return i.preTaxCents === goods + drawn.amountCents
}

/**
 * After a call that changes the session: whether the form must be made to read the session again (one
 * no-op `runServerUpdate`). Needed whenever our call ran OUTSIDE the SDK's wrapper (it refused to run
 * it, or gave up on it) or the wrapper answered an error. Not after "no longer active": that object is
 * done and the page starts again.
 */
export function rereadAfterUpdate(i: { ran: boolean; outcome: 'success' | 'inactive' | 'error' | 'threw' }): boolean {
  if (i.outcome === 'inactive') return false
  return !i.ran || i.outcome !== 'success'
}

/** Stripe's `runServerUpdate`, as far as the page reads its answer. */
export type ServerUpdate = (run: () => Promise<unknown>) => Promise<{ type: string; error?: { message?: string } }>

/** One no-op update: the form reads the session again. `inactive`: that form is done (the page starts over). */
export async function rereadSession(runServerUpdate: ServerUpdate): Promise<'read' | 'inactive' | 'failed'> {
  try {
    const answered = await runServerUpdate(async () => null)
    if (answered.type !== 'error') return 'read'
    return inactiveMessage(answered.error?.message) ? 'inactive' : 'failed'
  } catch {
    return 'failed'
  }
}

/** What a session update leaves: its answer, whether the form is done, and whether the form has read the session (null: nothing to say). */
export type UpdateDone<T> = { value: T; stale: boolean; unread: boolean | null }

/**
 * One call that makes admin change the session, made through Stripe's wrapper so the form reads the
 * session afterwards. When the wrapper refuses to run our call it is made directly (once); whenever
 * the call ran outside the wrapper, or the wrapper answered an error, one no-op update makes the form
 * read the session again, and `unread` says whether that worked. `run` is one link of the turn chain;
 * `stalled` is what the page gets when that link never settles: the answer if our call had one, else
 * `fallback`, with the session marked unread. A link that settles after it was given up does nothing more.
 */
export function sessionUpdate<T>(i: {
  /** Null when the page holds no card form: the call goes directly and nothing is read. */
  runServerUpdate: ServerUpdate | null
  call: () => Promise<T>
  fallback: T
  onRefused?: (error: unknown) => void
}): { run: (turn: Turn) => Promise<UpdateDone<T>>; stalled: () => UpdateDone<T> } {
  let value: T | undefined
  let ran = false
  const run = async (turn: Turn): Promise<UpdateDone<T>> => {
    const wrapper = i.runServerUpdate
    if (!wrapper) {
      value = await i.call()
      ran = true
      return { value, stale: false, unread: null }
    }
    let ranInside = false
    let outcome: 'success' | 'inactive' | 'error' | 'threw' = 'threw'
    try {
      const answered = await wrapper(async () => {
        value = await i.call()
        ran = true
        ranInside = true
        return null
      })
      outcome = answered.type !== 'error' ? 'success' : inactiveMessage(answered.error?.message) ? 'inactive' : 'error'
    } catch (error) {
      i.onRefused?.(error)
    }
    if (turn.stalled) return stalled() // given up meanwhile: no second call, no reread from here
    if (!ran) {
      value = await i.call() // the wrapper did not run our function: ask directly
      ran = true
    }
    let unread: boolean | null = outcome === 'success' ? false : null
    if (rereadAfterUpdate({ ran: ranInside, outcome })) unread = (await rereadSession(wrapper)) === 'failed'
    return { value: value as T, stale: outcome === 'inactive', unread }
  }
  const stalled = (): UpdateDone<T> => ({ value: ran ? (value as T) : i.fallback, stale: false, unread: true })
  return { run, stalled }
}

/** A little over the longest honest link: the browser gives its own start call 20 s (`lib/checkoutClient.ts`). */
export const TURN_LIMIT_MS = 25_000

/** One link of the chain. `stalled` turns true when the chain stopped waiting for it. */
export type Turn = { stalled: boolean }
export type Turns = {
  /** Runs `link` after every link asked for before it. If it has not settled `limitMs` after it STARTED, the chain goes on and the caller gets `onStall()`. */
  run<T>(link: (turn: Turn) => Promise<T>, onStall: () => T): Promise<T>
  /** How many links are asked for and not ended (waiting ones included). */
  out(): number
}

/**
 * Every call that changes the session, one at a time and in the order asked. A link that rejects
 * neither skips nor poisons the next. A link that never settles (a stalled connection, an SDK promise
 * that does not resolve) is given up after `limitMs`: the next link runs, `onStalled` is told (the page
 * marks the session unread, so Pay stays off until the form reads it again), and the caller gets its
 * `onStall()` value. `onCount` hears each link asked for (+1) and ended (-1); `onIdle` when none is left.
 */
export function createTurns(o: {
  limitMs: number
  onCount?: (delta: 1 | -1) => void
  onIdle?: () => void
  onStalled?: () => void
}): Turns {
  let tail: Promise<unknown> = Promise.resolve()
  let out = 0
  return {
    out: () => out,
    run<T>(link: (turn: Turn) => Promise<T>, onStall: () => T): Promise<T> {
      out += 1
      o.onCount?.(1)
      const start = () =>
        new Promise<T>((resolve, reject) => {
          const turn: Turn = { stalled: false }
          const timer = setTimeout(() => {
            turn.stalled = true
            o.onStalled?.()
            resolve(onStall())
          }, o.limitMs)
          new Promise<T>((r) => r(link(turn))).then(
            (value) => { if (!turn.stalled) { clearTimeout(timer); resolve(value) } },
            (error) => { if (!turn.stalled) { clearTimeout(timer); reject(error) } },
          )
        })
      const mine = tail.then(start, start)
      tail = mine.catch(() => undefined)
      return mine.finally(() => {
        out -= 1
        o.onCount?.(-1)
        if (out === 0) o.onIdle?.()
      })
    },
  }
}

/** How long a total that disagrees with the page may stand, with nothing in flight, before the page acts. */
export const HEAL_WAIT_MS = 1500
/** After the page has said it could not update the order: it still looks again this often, this many times (a network that comes back). */
export const HEAL_SLOW_MS = 8000
export const HEAL_SLOW_TRIES = 10

/**
 * A form whose total is not the total of what the page shows, with nothing in flight that could explain
 * it: first make the form read the session again; if they still disagree, send the order again (the start
 * call, which makes admin write the lines the page shows). After those two the page says it could not
 * update the order (`failed`, with its Try again button) and keeps reading the session again, slowly and
 * a limited number of times, so a connection that comes back repairs it without a press.
 */
export function healStep(i: { mismatch: boolean; idle: boolean; tried: number }): { do: 'nothing' | 'reread' | 'resend'; waitMs: number; failed: boolean } {
  if (!i.mismatch) return { do: 'nothing', waitMs: 0, failed: false }
  // Nothing is said while something is still out (the resend's own tries are): only once it has ended
  if (!i.idle) return { do: 'nothing', waitMs: 0, failed: false }
  const failed = i.tried >= 2
  if (i.tried <= 0) return { do: 'reread', waitMs: HEAL_WAIT_MS, failed }
  if (i.tried === 1) return { do: 'resend', waitMs: HEAL_WAIT_MS, failed }
  if (i.tried < 2 + HEAL_SLOW_TRIES) return { do: 'reread', waitMs: HEAL_SLOW_MS, failed }
  return { do: 'nothing', waitMs: 0, failed }
}

/**
 * The failure line with its Try again button has nothing left to say: the card form's total is the page's
 * again, the cart is the checkout's and nothing is out. (A send whose answer was lost can still have
 * landed: the page then agrees with the session while the line still stood, beside an enabled Pay.)
 */
export function failureOver(i: { failed: boolean; sessionMatches: boolean; comparable: boolean; order: OrderSettled; idle: boolean }): boolean {
  // `sessionMatches` also says yes when it cannot judge: only a comparison that was really made ends the line
  return i.failed && i.comparable && i.sessionMatches && i.order === 'ok' && i.idle
}

/**
 * Whether `sessionMatchesOrder` can compare at all: there is a total and a subtotal, in dollars, and the
 * session's delivery option (when a delivery has one) is among the offers shown. Where it cannot, its
 * yes only means "nothing to hold against Pay", not that the form agrees with the page.
 */
export function sessionComparable(i: { delivery: Delivery; preTaxCents: number | null; subtotalCents: number | null; sessionOptionId: string | null; offers: readonly { id: string }[]; currency?: string | null }): boolean {
  if (i.preTaxCents === null || i.subtotalCents === null) return false
  if (i.currency && i.currency.toLowerCase() !== 'usd') return false
  if (i.delivery === 'pickup' || i.sessionOptionId === null) return true
  return i.offers.some((o) => o.id === i.sessionOptionId)
}

/**
 * The customer comes back to the tab (or the cart changed elsewhere) while the failure line stands: the
 * order is sent again without a press. `send`: as before, the cart sync's own send (a cart that differs).
 * `force`: the page's own repair had given up (the cart is the checkout's, so only a forced send goes),
 * not more often than every HEAL_SLOW_MS.
 */
export function retryOnReturn(i: { failed: boolean; gaveUp: boolean; sinceLastMs: number }): 'no' | 'send' | 'force' {
  if (!i.failed) return 'no'
  if (!i.gaveUp) return 'send'
  return i.sinceLastMs >= HEAL_SLOW_MS ? 'force' : 'no'
}

// --- the cart sync's two decisions (the page only carries them out) ------------------------------------

/**
 * What the cart sync does now. `no`: nothing, and nothing to look at again. `same`: the cart is what the
 * checkout holds. `wait`: something else is changing the session (or the card form is still loading), ask
 * again shortly. `send`: the start call. `force`: send the order again even though the cart has not
 * changed (the heal above, and its Try again), also for a link.
 */
export function syncStep(i: {
  link: boolean
  force: boolean
  ready: boolean
  syncing: boolean
  paying: boolean
  otherUpdateOut: boolean
  mayUpdate: boolean
  stored: readonly CartRef[]
  shown: readonly { variantId: string | null; quantity: number }[]
  answeredSig: string
}): 'no' | 'same' | 'wait' | 'send' {
  if (i.link && !i.force) return 'no' // a link's checkout is not the cart
  if (!i.ready || i.syncing || i.paying) return 'no'
  if (i.otherUpdateOut || !i.mayUpdate) return 'wait'
  if (i.force) return 'send'
  if (!cartDiffers([...i.stored], [...i.shown])) return 'same'
  return cartSignature(i.stored) === i.answeredSig ? 'no' : 'send'
}

/**
 * What a sync's answer leaves to do. `again`: one more try on its own, `timer` when the cart's own quiet
 * timer makes it (the cart still differs from the checkout), `now` when the page must (a forced send:
 * after EDIT_RETRY_MS, in the same call, so no count is left behind). `putBack`: the cart to write (the
 * counts the checkout holds), or null when there is nothing to put back. `failed`: say so with the Try
 * again button (a line the checkout does not hold remains, the cart cannot be written, a link, or a
 * forced send).
 */
export function syncOutcome(i: {
  kind: StartResult['kind']
  retries: number
  link: boolean
  force: boolean
  canPutBack: boolean
  stored: readonly CartRef[]
  frozen: readonly { variantId: string | null; quantity: number }[]
}): { again: false | 'timer' | 'now'; putBack: CartRef[] | null; failed: boolean } {
  if (i.kind !== 'retry' && i.kind !== 'invalid') return { again: false, putBack: null, failed: false }
  if (afterSyncFailure(i.kind, i.retries) === 'again') {
    // A forced send has no changed cart to arm the second try: the page makes it itself, in the same call
    if (i.force) return { again: 'now', putBack: null, failed: false }
    // The cart is the checkout's again (the customer undid the press meanwhile): nothing is left to send
    if (!i.link && !cartDiffers([...i.stored], [...i.frozen])) return { again: false, putBack: null, failed: false }
    return { again: 'timer', putBack: null, failed: false }
  }
  if (i.link) return { again: false, putBack: null, failed: true }
  const back = cartPutBack(i.stored, i.frozen)
  const putBack = i.canPutBack && cartSignature(back) !== cartSignature(i.stored) ? back : null
  return { again: false, putBack, failed: i.force || !i.canPutBack || cartDiffers(back, [...i.frozen]) }
}

export type Settled = 'ok' | 'updating' | 'unknown'

/**
 * Whether what the page shows (offers, the session's shipping and total) belongs to the address in the
 * form. 'ok': the address in the form is the last one posted successfully, nothing is in flight and the
 * offers are showing. 'updating': a post is in flight, waiting to start, or the form differs from the last
 * post. 'unknown': no complete address, or the last post failed or was refused (nothing priced for it).
 * A pickup has nothing to settle.
 */
export function settledState(i: { delivery: Delivery; formKey: string | null; postedKey: string | null; posting: boolean; shipping: ShippingStatus; failedKey?: string | null }): Settled {
  if (i.delivery !== 'ship') return 'ok'
  if (i.posting || i.shipping === 'working') return 'updating'
  if (i.formKey === null) return 'unknown'
  // The last post for THIS address failed (after its quiet retries): nothing is being priced, say so
  if (i.shipping === 'failed' && i.failedKey === i.formKey) return 'unknown'
  if (i.formKey !== i.postedKey) return 'updating'
  return i.shipping === 'offers' ? 'ok' : 'unknown'
}

/** The offers on screen were priced for another address (or the address is not complete). */
export function offersStale(form: AddressForm, postedKey: string | null): boolean {
  return !addressComplete(form) || postedKey !== addressKey(form)
}

// --- the numbers beside the order -------------------------------------------------------------

type Money = { amount: string; minorUnitsAmount: number }
export type SessionTotals = {
  total: { subtotal: Money; discount?: Money | null; shippingRate: Money; taxExclusive: Money; taxInclusive?: Money; total: Money }
  tax?: { status?: string } | null
}

export type TotalRow = { label: string; value: string; strong?: boolean }

/**
 * The four rows, every figure Stripe's own string. Words stand in only where Stripe has nothing to give yet.
 * A session that holds a discount has a fifth, "Discount", above Shipping: Stripe's figure as a negative amount.
 */
export function totalRows(session: SessionTotals | null, delivery: Delivery, shippingChosen: boolean, settled: Settled = 'ok', sessionHasShipping: boolean = shippingChosen): TotalRow[] {
  if (!session) return []
  const rows = baseTotalRows(session, delivery, shippingChosen, settled, sessionHasShipping)
  const discount = sessionDiscount(session)
  if (discount.cents === 0 || discount.amount === null) return rows
  return [rows[0], { label: DISCOUNT_ROW, value: discountAmountText(discount.amount) }, ...rows.slice(1)]
}

function baseTotalRows(session: SessionTotals, delivery: Delivery, shippingChosen: boolean, settled: Settled, sessionHasShipping: boolean): TotalRow[] {
  // The session's shipping, tax and total may belong to another address (one is being priced, or the last
  // one failed while the session still holds an older one, which is so whenever the SESSION holds shipping, whatever the page draws): no stale figure. With nothing chosen yet the
  // session's own total (no shipping) is true and is shown as before.
  if (delivery === 'ship' && (settled === 'updating' || (sessionHasShipping && (settled === 'unknown' || !shippingChosen)))) {
    const updating = settled === 'updating'
    return [
      { label: 'Subtotal', value: session.total.subtotal.amount },
      { label: 'Shipping', value: updating ? 'Updating' : settled === 'ok' ? 'Choose a delivery option' : 'Enter your address' },
      { label: 'Tax', value: 'Calculated at the next step' },
      { label: 'Total', value: updating ? 'Updating' : 'Not priced yet', strong: true },
    ]
  }
  const t = session.total
  const shipping = delivery === 'pickup' ? 'Free pickup' : !shippingChosen ? 'Enter your address' : t.shippingRate.minorUnitsAmount === 0 ? 'Free' : t.shippingRate.amount
  const taxReady = delivery === 'ship' ? shippingChosen : (session.tax?.status ?? 'ready') === 'ready'
  return [
    { label: 'Subtotal', value: t.subtotal.amount },
    { label: 'Shipping', value: shipping },
    { label: 'Tax', value: taxReady ? t.taxExclusive.amount : 'Calculated at the next step' },
    { label: 'Total', value: t.total.amount, strong: true },
  ]
}

/**
 * An office order whose tax the office typed: Stripe holds that amount as a line ("Sales tax"), so its own
 * Subtotal counts it and its own Tax is nothing. The page shows what the customer was quoted: the lines as
 * Subtotal and the typed amount as Tax, both from admin's answer; Shipping and Total stay Stripe's. The typed
 * tax needs no address, so it shows at once. With `taxCents` null or left out the rows are untouched.
 */
export function rowsWithTypedTax(rows: readonly TotalRow[], i: { subtotalCents: number | null; taxCents: number | null | undefined }): TotalRow[] {
  const { subtotalCents, taxCents } = i
  if (typeof taxCents !== 'number' || subtotalCents === null) return [...rows]
  return rows.map((row) => (row.label === 'Subtotal' ? { ...row, value: lineMoney(subtotalCents) } : row.label === 'Tax' ? { ...row, value: lineMoney(taxCents) } : row))
}

/**
 * What an office order's pickup costs: the order's typed delivery amount, which admin sends with the pickup shape
 * and charges as the session's one "Pickup" option. 0 for everything else: a cart's pickup and a link's are free,
 * and a delivery's amount is its option's.
 */
export function pickupChargeCents(start: Pick<StartData, 'shipping'> | null | undefined, kind: CheckoutKind): number {
  if (kind !== 'order' || !start || start.shipping.mode !== 'pickup') return 0
  return start.shipping.amountCents ?? 0
}

/** True when an office order's pickup has a typed amount that admin charges as a line of the session (`shipping.asLine`), not as an option. */
export function pickupIsLine(start: Pick<StartData, 'shipping'> | null | undefined, kind: CheckoutKind): boolean {
  return pickupChargeCents(start, kind) > 0 && start?.shipping.asLine === true
}

/**
 * The rows of a pickup that has a charge: the Shipping row shows it. With no charge the rows are untouched ("Free pickup").
 * `lineOfSubtotalCents`: the order's own subtotal, given when the charge is a line of Stripe's session (`pickupIsLine`).
 * Stripe's subtotal then holds the charge, so the Subtotal row shows the order's own and the charge stays in its
 * one row: never in both. Tax and Total are Stripe's either way.
 */
export function rowsWithPickupCharge(rows: readonly TotalRow[], cents: number, lineOfSubtotalCents: number | null = null): TotalRow[] {
  if (cents <= 0) return [...rows]
  return rows.map((row) => (
    row.label === 'Shipping' && row.value === 'Free pickup' ? { ...row, value: lineMoney(cents) }
    : row.label === 'Subtotal' && lineOfSubtotalCents !== null ? { ...row, value: lineMoney(lineOfSubtotalCents) }
    : row
  ))
}

/** "Free" or the price, formatted from whole cents for an offer (Stripe formats its own session figures). */
export function offerPrice(cents: number): string {
  if (cents === 0) return 'Free'
  return `$${(cents / 100).toFixed(2)}`
}

/** "3 to 5 business days", "2 business days", or nothing when admin gave no estimate. */
export function offerDays(offer: Pick<Offer, 'minDays' | 'maxDays'>): string | null {
  const { minDays, maxDays } = offer
  if (minDays === undefined && maxDays === undefined) return null
  const low = minDays ?? maxDays as number
  const high = maxDays ?? low
  const unit = high === 1 ? 'business day' : 'business days'
  return low === high ? `${high} ${unit}` : `${low} to ${high} ${unit}`
}

/** Whole cents as dollars, for a line's price from the frozen lines (a line is not one of Stripe's session totals). */
export function lineMoney(cents: number): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100)
}

// --- the done page's asking ---------------------------------------------------------------------

/** Wait before asking again: 1 s, growing gently to 5 s. `attempt` counts from 0. */
export function pollDelayMs(attempt: number): number {
  return Math.min(5000, 1000 + attempt * 500)
}
export const POLL_GIVE_UP_MS = 120_000
/** After the "taking longer" sentence the page keeps asking quietly: every 30 seconds, until 30 minutes in. */
export const SLOW_POLL_EVERY_MS = 30_000
export const POLL_STOP_MS = 30 * 60_000

/** How long to wait before the next ask, or null to stop: the gentle back-off for two minutes, then every 30 s until 30 minutes. */
export function nextPollDelayMs(elapsedMs: number, attempt: number): number | null {
  if (elapsedMs >= POLL_STOP_MS) return null
  return elapsedMs < POLL_GIVE_UP_MS ? pollDelayMs(attempt) : SLOW_POLL_EVERY_MS
}

/** A press of Pay that waits longer than this says "Still working." beside the button (the button's own text stays). */
export const STILL_WORKING_MS = 4000
export const STILL_WORKING = 'Still working.'

/** How long an office order's done page says "Confirming your payment..." before it says a bank payment can take days. */
export const ORDER_WAIT_MS = 10_000

export type DoneView =
  | { kind: 'confirming' }
  | { kind: 'slow' }
  /** An office order's payment that is not paid yet. `known`: this tab saw it made from a bank account. */
  | { kind: 'bank'; known: boolean }
  | { kind: 'paid' }
  | { kind: 'open' }
  | { kind: 'expired' }
  | { kind: 'missing' }

/**
 * What the done page shows for the last answer and how long it has been asking. A failed ask is not an
 * answer: the loop goes on. `paidHere`: this tab saw the payment made, so "open" can only be an answer
 * admin kept from a moment before (it keeps Stripe's word about five seconds): the page keeps asking.
 */
export function doneView(answer: { kind: string } | null, elapsedMs: number, paidHere = false, source: { order?: boolean; bank?: boolean } = {}): DoneView {
  const k = answer?.kind
  if (k === 'order') return { kind: 'paid' }
  if (k === 'open' && !paidHere) return { kind: 'open' }
  if (k === 'expired') return { kind: 'expired' }
  if (k === 'not_found') return { kind: 'missing' }
  // An office order may be paid from a bank account, which clears for days: the page says so instead of
  // waiting in silence. At once when this tab saw such a payment made; else after a short wait (a card's
  // order is here in a second or two), in words that are true of a card's slow confirmation as well.
  if (source.order && paidHere && source.bank) return { kind: 'bank', known: true }
  if (source.order && elapsedMs >= ORDER_WAIT_MS) return { kind: 'bank', known: false }
  return elapsedMs >= POLL_GIVE_UP_MS ? { kind: 'slow' } : { kind: 'confirming' }
}

/** Plain words for an order's state (the order page and the done page). */
export function orderStateWords(state: string): string {
  switch (state) {
    case 'paid': return 'Paid. We are building it.'
    case 'shipped': return 'Shipped'
    case 'delivered': return 'Delivered'
    case 'refunded': return 'Refunded'
    case 'cancelled': return 'Cancelled'
    // Never "Paid", never "Confirmed": an order that is not paid says so wherever its state is put in words
    case 'unpaid': return 'Not paid yet.'
    default: return 'Confirmed'
  }
}

/** A short, stable stamp of an id (not the id): the InitiateCheckout mark is keyed to the checkout without storing its id in a new place. */
export function shortStamp(id: string): string {
  let h = 5381
  for (let i = 0; i < id.length; i++) h = ((h * 33) ^ id.charCodeAt(i)) >>> 0
  return h.toString(36)
}
