'use client'

// /checkout: one page in the site's own design where only the card fields are Stripe's. The
// logic that is not Stripe is in lib/checkoutPage.ts (pure, checked by scripts/verifyCheckoutPage.ts);
// the Stripe objects live outside React in lib/stripeCheckoutClient.ts; this file is the glue.
//
// What the rules from the spike look like here:
//  - one checkout object per client secret (the module-level map), the Payment Element mounted
//    into `container` and only unmounted by the cleanup;
//  - every call that makes admin change the session runs inside actions.runServerUpdate();
//  - after a reload the address stored at admin is put back in the fields and posted once more,
//    inside a runServerUpdate, before Pay can show;
//  - Pay is enabled only while session.canConfirm and (for a delivery) session.shipping is set;
//  - confirm() both throws and answers { type: 'error' }: both are handled;
//  - money shown comes from Stripe's session, never from our own sums.
import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import Link from 'next/link'
import type { StripeCheckoutLoadActionsSuccess, StripeCheckoutSession } from '@stripe/stripe-js'
import { useCart } from '@/context/CartContext'
import { catalogApi } from '@/lib/catalog'
import { findVariant, parseStoredCart, CART_STORAGE_KEY } from '@/lib/cart'
import { trackMetaEvent } from '@/lib/metaPixel'
import type { Delivery, Offer, ShippingResult, StartResult } from '@/lib/checkout'
import {
  ADDRESS_REFUSED,
  CHECKOUT_NOTICE_KEY,
  DELIVERY_FAILED,
  INITIATED_KEY,
  cartDiffers,
  cartSignature,
  orderSettled,
  steppedQuantity,
  summaryLines,
  rowsWhileOrderUpdates,
  mayUpdateOrder,
  sessionMatchesOrder,
  rereadSession,
  sessionUpdate,
  createTurns,
  confirmOrAsk,
  choiceNoticeAfterPick,
  failureOver,
  retryOnReturn,
  sessionEmailIs,
  emailStep,
  pickMoved,
  DELIVERY_CHECK,
  TURN_LIMIT_MS,
  type Turn,
  type Turns,
  healStep,
  syncStep,
  syncOutcome,
  repriceAfterEdit,
  ORDER_UPDATING,
  choiceAfterEdit,
  CONFIRM_THREW,
  cardLineAfterEdit,
  editMayLoseRates,
  CARD_AGAIN,
  NO_RATES_FOR_QUANTITY,
  EDIT_QUIET_MS,
  EDIT_RETRY_MS,
  ORDER_UPDATE_FAILED,
  type OrderSettled,
  type CartRef,
  offersStale as pricedForOtherAddress,
  swallowedPressNotice,
  payGate,
  type Captured,
  chargeFacts,
  CHECKOUT_STORAGE_KEY,
  OPEN_NOTICE,
  FIELD_MESSAGES,
  addressComplete,
  addressKey,
  addressProblems,
  afterShipping,
  emailValid as isEmail,
  cartAfterStart,
  emptyAddress,
  firstStartDropsWord,
  formFromContact,
  formFromShipTo,
  initialState,
  inactiveMessage,
  keptChoice,
  SHOP_UNREACHABLE,
  pageReducer,
  parseStoredCheckout,
  parseStoredLinkCheckout,
  canPostAddress,
  createAddressAsks,
  type AddressAsks,
  ADDRESS_PAUSE_MS,
  noRatesFace,
  priceHints,
  shownPrices,
  settledState,
  drawnOptionId,
  pressGate,
  confirmErrorNote,
  STILL_WORKING,
  STILL_WORKING_MS,
  afterLoadPost,
  autoPickId,
  cardPressMessage,
  cleanPrefill,
  linkContactDefaults,
  serializeStoredLinkCheckout,
  readLinkParams,
  linkStamp,
  designHref,
  rememberCheckoutKind,
  forgetCheckoutKind,
  cartAfterPaid,
  leaveForDone,
  DELIVERY_CHOICE_KEY,
  startForgets,
  deliveryToKeep,
  sessionComparable,
  fieldToFix,
  pressMessageStands,
  storageKeysFor,
  CHECKOUT_KINDS_KEY,
  LINK_STORAGE_KEY,
  LINK_NOT_AVAILABLE,
  LINK_PAID,
  PICKUP_WORDS,
  type LinkRef,
  payView,
  secretChanged,
  serializeStoredCheckout,
  shortStamp,
  shippingBody,
  totalRows,
  POPUP_CODE_KEY,
  applyHint,
  paidCodeOf,
  popupCodeSpent,
  CODE_LOST_AT_PAY,
  DISCOUNT_REFUSED,
  codeLostAtConfirm,
  codeLostStep,
  pressHadDiscount,
  discountBoxShown,
  mayChangeCode,
  runCodeCall,
  type CodeMemory,
  type CodeStep,
  settleCode,
  sessionDiscount,
  startingCode,
  typedCode,
  storesRecord,
  payTokenOf,
  startLeaves,
  receiptHref,
  contactFieldsShown,
  rowsWithPickupCharge,
  orderRestartNotice,
  pressStopMessage,
  rowsWithTypedTax,
  pickupChargeCents,
  pickupIsLine,
  PAY_LINK_NOT_AVAILABLE,
  ORDER_ALREADY_PAID,
  type AddressForm,
  type CheckoutKind,
  type FieldKey,
} from '@/lib/checkoutPage'
import { orderNumberText } from '@/lib/orderReceipt'
import { ARRIVED_CODE_KEY } from '@/lib/discountArrival'
import { getStatus, postOrderShipping, postShipping, postStart, type StartRequest } from '@/lib/checkoutClient'
import { checkoutEntry, dropEntry, forgetStripe, hasEntry, mountPayment, stripeFor, type CheckoutEntry } from '@/lib/stripeCheckoutClient'
import { secureCheckoutLabel } from '@/lib/catalog'
import { Segmented } from '@/components/shelf/designer/controls'
import { StateSelect, Step, TextField, focusRing } from './fields'
import { OrderSummary, TotalsBlock, DeliveryChoice, DiscountBox } from './parts'
import { CheckoutSkeleton, GhostPayment } from './skeleton'

/** A start call after a lost session may repeat this many times before the page gives up and says so. */
const MAX_RESTARTS = 2
// What a call that never came back counts as: not reached (the page's retry rules take it from there)
const START_RETRY: StartResult = { kind: 'retry' }
const SHIPPING_RETRY: ShippingResult = { kind: 'retry' }

// InitiateCheckout fires once per checkout (a sessionStorage mark), when the customer arrives with something to buy.
let arrivalTracked = false
const SHIPPING_RETRY_DELAYS = [3000, 8000]

type Actions = StripeCheckoutLoadActionsSuccess

/**
 * What the page pays when it is not the cart (null): a custom link, or an office order by its pay token
 * (/pay/<token>). Either token lives in this memory only. An order's checkout is "not a cart's" wherever a
 * link's is (`linkRef.current !== null`); where the two differ the page asks for the kind.
 */
type Source = { link: LinkRef; stamp: string | null } | { order: string } | null
const kindOfSource = (source: Source): CheckoutKind => (source === null ? 'cart' : 'order' in source ? 'order' : 'link')
/** Stripe's name for a payment from a US bank account: the one method that is not paid when the confirm succeeds. */
const BANK_METHOD = 'us_bank_account'

/** Every way from this page to the done page after a payment: the paid-here note (with whose checkout it was), then the address (`leaveForDone`). */
function goDone(statusToken: string, lines: number, kind: CheckoutKind, bank = false) {
  leaveForDone({ statusToken, lines, kind, bank, store: (key, value) => window.sessionStorage.setItem(key, value), go: (address) => window.location.replace(address) })
}

/** Marks a status token as a cart's, a link's or an office order's checkout (by a short stamp), so the done page knows what to clear. */
function rememberKind(statusToken: string, kind: CheckoutKind) {
  try {
    window.localStorage.setItem(CHECKOUT_KINDS_KEY, rememberCheckoutKind(window.localStorage.getItem(CHECKOUT_KINDS_KEY), statusToken, kind))
  } catch {
    // storage blocked: the done page then clears nothing it is not sure of
  }
}

/**
 * `linkPage`: the server saw `?link=` in the address, so the first paint's placeholder has a link's shape
 * (no Deliver / Pick up choice). It decides nothing else: the page reads the address itself.
 * `payToken`: an office order's pay token, from /pay/<token> (app/pay/[token]/page.tsx). With it the page
 * pays that one order: no cart, no choice, no discount box, nothing stored. Held in memory only.
 */
export default function CheckoutPage({ linkCustomer = null, linkPage = false, payToken = null }: { linkCustomer?: { name: string; email: string } | null; linkPage?: boolean; payToken?: string | null }) {
  const { state: cartState, removeFromCart, updateCartItem, replaceLines } = useCart()
  const [ps, dispatch] = useReducer(pageReducer, undefined, () => initialState('ship'))
  const [form, setForm] = useState<AddressForm>(emptyAddress())
  const [email, setEmail] = useState('')
  const [touched, setTouched] = useState<Set<FieldKey>>(new Set())
  const [session, setSession] = useState<StripeCheckoutSession | null>(null)
  const [actionsReady, setActionsReady] = useState(false)
  const [emailSynced, setEmailSynced] = useState<string | null>(null)
  const [emailRefused, setEmailRefused] = useState(false)
  const [emailSpent, setEmailSpent] = useState(false) // the page's own sends are used up and the form holds another email
  const [emailTick, setEmailTick] = useState(0)
  const [paying, setPaying] = useState(false)
  const [stillWorking, setStillWorking] = useState(false)
  const [loadSlow, setLoadSlow] = useState(false) // the first start of the page is taking a while
  const [ghostLines, setGhostLines] = useState(2) // how many lines the loading placeholder draws (the cart's count, once read)
  const addressOwed = useRef(false) // a forced address post that waited for another update of the session
  const addressWaiting = useRef(false) // an address post waited for a call that is not the cart sync (an email, a delivery choice, a start)
  const asks = useRef<AddressAsks | null>(null) // the one gate every address ask goes through (createAddressAsks)
  const editedAt = useRef(0) // when the address was last edited, or the State list last left: it is not asked while it is being typed
  const addressBox = useRef<HTMLFieldSetElement | null>(null)
  const stateChosen = useRef(false) // a state was chosen on the State list since it got the focus: its hold is over
  const droppedForNoRates = useRef(false) // the form was dropped on a "no rates" answer: known here before the page has drawn it
  const postAddressRef = useRef<(force?: boolean) => Promise<void>>(async () => {})
  const emailSent = useRef<{ key: string; n: number }>({ key: '', n: 0 }) // the page's own sends of one email to one card form
  const paidOut = useRef(false) // the order is paid and its lines are out of the cart: the page is leaving and follows the cart no more
  const lastPicked = useRef<string | null>(null) // the delivery option the customer (or the page for them) last asked for
  // Every call that changes the session takes its turn here, and is counted while it is out or waiting:
  // the cart sync, the address post and the first look of a press read the count (one update at a time)
  const sessionOut = useRef(0)
  const pickRef = useRef<(id: string) => Promise<boolean>>(async () => false)
  const keepChoiceRef = useRef<(before: { kind: string; label: string } | null, offers: Offer[], selectedId: string | null, idsBefore?: readonly string[]) => Promise<void>>(async () => {})
  const afterTurns = useRef<() => void>(() => {})
  // The form could not be made to read the session again after a call that ran outside its wrapper
  const [unread, setUnread] = useState(false)
  const unreadRef = useRef(false)
  const markUnread = (on: boolean) => { unreadRef.current = on; setUnread(on) }
  const markUnreadRef = useRef(markUnread)
  const turns = useRef<Turns | null>(null)
  const healTried = useRef(0)
  const healGaveUp = useRef(false)
  const retryAsked = useRef(false) // Try again was pressed: when the page and the session agree again, the order panel's line goes too
  const returnRetryAt = useRef(0)
  const [healTick, setHealTick] = useState(0)
  const [formInPlace, setFormInPlace] = useState(false) // Stripe's form has put something in its box (its own loader counts)
  const [payError, setPayError] = useState<string | null>(null) // a notice: the order changed, the shop could not be reached
  const [cardError, setCardError] = useState<string | null>(null) // what Stripe said about the card
  const [failedKey, setFailedKey] = useState<string | null>(null) // the address whose last pricing failed (after its quiet retries)
  const [pressMessage, setPressMessage] = useState<string | null>(null) // why a press of an off Pay did nothing (never Stripe's words)
  const [syncFailed, setSyncFailed] = useState(false)
  const syncFailedRef = useRef(false)
  // The cart while it is not what the open checkout holds (an edit waiting, in flight or failed); null when it is
  const [orderView, setOrderView] = useState<{ state: OrderSettled; lines: CartRef[] } | null>(null)
  const [editFailed, setEditFailed] = useState(false) // an update of the order failed and the cart was put back
  const [paymentFailed, setPaymentFailed] = useState(false)
  const paymentFailedRef = useRef(false)
  const [loadTick, setLoadTick] = useState(0)
  const [postedKey, setPostedKey] = useState<string | null>(null)
  const [container, setContainer] = useState<HTMLDivElement | null>(null)
  const [pickError, setPickError] = useState<string | null>(null)
  const [choiceNotice, setChoiceNotice] = useState<string | null>(null) // after an edit of the order: what became of the delivery choice
  const cardTyped = useRef(false) // Stripe's fields hold something (its change event says only that, never what)
  const [cardAgain, setCardAgain] = useState(false) // an edit replaced the session and the typed card went with it
  const ratesWatch = useRef(false) // an edit of a priced order came back with no offers: no rate for the address now means the quantity
  const [noRatesByEdit, setNoRatesByEdit] = useState(false)
  // The delivery choice an edit of the order should keep, while the offers for the new lines are still to come (by the address post)
  const choiceWanted = useRef<{ kind: string; label: string } | null>(null)
  const [pageNotice, setPageNotice] = useState<string | null>(null)
  // A discount code (a cart's checkout only). The typed string goes to Stripe.js alone, when Apply is pressed.
  const [codeInput, setCodeInput] = useState('')
  const [codeNote, setCodeNote] = useState<string | null>(null) // the page's own line after an apply or a remove that did not go through
  const [codeWorking, setCodeWorking] = useState(false)
  const codeBusy = useRef(false) // an apply or a remove is out
  const codePrefilled = useRef(false)
  // The code the session holds, and the session (its client secret) it was last seen on. In this memory only:
  // never in storage, never in the stored record. The ONE place a re-apply reads (`settleCode`, carried out by one effect below).
  const rememberedCode = useRef<CodeMemory>(null)
  // A custom link's checkout (/checkout?link=...&option=...). The token lives in this component's memory
  // only: storage holds a hash of it, never the token. null: the cart's checkout, exactly as before.
  const [linkView, setLinkView] = useState<LinkRef | null>(null)
  // (An office order's pay token sits in the same ref, from the first render: see `Source`.)
  const linkRef = useRef<Source>(payToken ? { order: payToken } : null)
  // The payment method chosen in Stripe's fields, by its type's name only (the fields' own change event)
  const methodRef = useRef<string | null>(null)

  // Mirrors for callbacks that run later than the render that made them
  const psRef = useRef(ps)
  const formRef = useRef(form)
  const emailRef = useRef(email)
  const actionsRef = useRef<Actions | null>(null)
  const entryRef = useRef<CheckoutEntry | null>(null)
  const checkoutIdRef = useRef<string | null>(null)
  const expiresAtRef = useRef<number | null>(null)
  const postedKeyRef = useRef<string | null>(null)
  const shippingBusy = useRef(false)
  const addressTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const restarts = useRef(0)
  const payingRef = useRef(false)
  const syncing = useRef(false)
  const syncRetries = useRef(0)
  const loadFailures = useRef(0)
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const syncTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const syncRetryAt = useRef(0) // a failed update's own second try is not hurried by a refocus
  const busy = ps.busy > 0
  const setBusy = (on: boolean) => dispatch({ type: 'busy', on })
  const pressedAt = useRef<number | null>(null)
  const lastSyncSig = useRef('')
  const shippingRetries = useRef(0)
  const fieldRefs = useRef<Partial<Record<FieldKey, HTMLElement | null>>>({})
  const setField = (key: FieldKey) => (el: HTMLElement | null) => { fieldRefs.current[key] = el }
  psRef.current = ps
  paymentFailedRef.current = paymentFailed
  syncFailedRef.current = syncFailed
  formRef.current = form
  emailRef.current = email

  const delivery: Delivery = ps.delivery
  const emailOk = isEmail(email)

  // --- storage: the checkout id, the email, and when the checkout ends. Nothing else. ---
  const persist = useCallback(() => {
    // An office order's checkout keeps no record: its token is the key, and a token is never stored
    if (!storesRecord(kindOfSource(linkRef.current))) return
    try {
      const record = { checkoutId: checkoutIdRef.current, email: emailRef.current.trim(), expiresAt: expiresAtRef.current }
      const asLink = linkRef.current
      const keys = storageKeysFor(asLink !== null)
      if (asLink && 'link' in asLink) {
        // The link's own record, tied to its link and option by a hash; no hash (an insecure page), no record
        if (asLink.stamp) window.localStorage.setItem(keys.record, serializeStoredLinkCheckout(record, asLink.stamp))
      } else {
        window.localStorage.setItem(keys.record, serializeStoredCheckout(record))
      }
    } catch {
      // storage blocked: the checkout still works for this page view
    }
  }, [])
  const forgetCheckout = useCallback(() => {
    checkoutIdRef.current = null
    expiresAtRef.current = null
    // Nothing of an office order's checkout is stored, and a link's record is not its to remove
    if (!storesRecord(kindOfSource(linkRef.current))) return
    try {
      const keys = storageKeysFor(linkRef.current !== null)
      window.sessionStorage.removeItem(keys.initiated)
      // The Deliver / Pick up choice goes with the checkout it was made for (a link has none)
      if (keys.delivery) window.sessionStorage.removeItem(keys.delivery)
      window.localStorage.removeItem(keys.record)
    } catch {
      // nothing to forget
    }
  }, [])

  // --- the start call -------------------------------------------------------------------------
  const storedLines = () => {
    try {
      return parseStoredCart(window.localStorage.getItem(CART_STORAGE_KEY)).lines
    } catch {
      return []
    }
  }

  /**
   * The start request, and with it the cart's lines exactly as it carries them (`sent`; null for a link).
   * The answer is judged against these, so `sent` travels with its own request to `applyStart`: two start
   * calls can be out at once (they take turns), and each answer is about its own request.
   */
  const buildStart = useCallback(async (deliveryNow: Delivery): Promise<{ request: StartRequest; sent: CartRef[] | null }> => {
    const asLink = linkRef.current
    // An office order: the pay token and nothing else. Admin reads no delivery, no contact and no price for it.
    if (asLink && 'order' in asLink) return { sent: null, request: { order: { token: asLink.order } } }
    if (asLink) {
      // A link: no cart, no catalog. Admin decides the shape from the link, so the site always asks to ship.
      const f = formRef.current
      const contactEmail = emailRef.current.trim()
      return {
        sent: null,
        request: {
          checkoutId: checkoutIdRef.current,
          delivery: 'ship',
          link: { token: asLink.link.token, option: asLink.link.option },
          contact: {
            ...(isEmail(contactEmail) ? { email: contactEmail } : {}),
            ...(f.name.trim() ? { name: f.name.trim() } : {}),
            ...(f.phone.trim() ? { phone: f.phone.trim() } : {}),
          },
        },
      }
    }
    const stored = storedLines()
    // (The first start of a fresh checkout takes its hint from the catalog's cached price: that is the price the cart showed the
    // customer, so a notice can follow an admin price edit for a few minutes. As designed.)
    // What the page showed, so admin can say "the price changed". Never used as a price. A line a start
    // answer has already priced is hinted with THAT price (what the page shows now), so a change is announced
    // once; the catalog's cached price is only for a line no answer has priced yet.
    const catalog = new Map<string, number>()
    if (stored.some((l) => !shownPricesRef.current.has(l.variantId))) {
      try {
        const products = await catalogApi.getProducts()
        for (const line of stored) {
          const found = findVariant(products as never, line.variantId)
          if (found) catalog.set(line.variantId, Math.round(parseFloat(found.variant.price.amount) * 100))
        }
      } catch {
        // no catalog hints: admin then has nothing to compare, and says nothing about a price
      }
    }
    const hints = priceHints(stored, shownPricesRef.current, catalog)
    const f = formRef.current
    const contactEmail = emailRef.current.trim()
    return {
      sent: stored,
      request: {
        checkoutId: checkoutIdRef.current,
        delivery: deliveryNow,
        lines: stored.map((l) => ({ variantId: l.variantId, quantity: l.quantity, ...(hints.has(l.variantId) ? { unitCents: hints.get(l.variantId) as number } : {}) })),
        contact: {
          ...(isEmail(contactEmail) ? { email: contactEmail } : {}),
          ...(f.name.trim() ? { name: f.name.trim() } : {}),
          ...(f.phone.trim() ? { phone: f.phone.trim() } : {}),
        },
      },
    }
  }, [])

  const titlesBefore = useRef(new Map<string, string>())
  const shownPricesRef = useRef(new Map<string, number>())

  /**
   * What a start answer does: the page's state, the browser's cart, the stored id, the Stripe object's fate.
   * `sent`: the cart's lines its own request carried (from `buildStart`), null for a link.
   */
  const applyStart = useCallback((result: StartResult, sent: CartRef[] | null): boolean => {
    const before = psRef.current.clientSecret
    const asLink = linkRef.current !== null
    const kind = kindOfSource(linkRef.current)
    // The first answer of this page load (a reload, or the first visit): read before the answer is in the state
    const firstAnswer = psRef.current.start === null
    // An office order that is paid goes to its receipt, and one whose payment is being confirmed (a bank's
    // clears for days) to the done page. Both are full page loads, and the page draws nothing more.
    const leaves = kind === 'order' ? startLeaves(result, kind) : null
    if (leaves) {
      if (leaves.to === 'receipt') { window.location.replace(receiptHref(leaves.statusToken)); return false }
      rememberKind(leaves.statusToken, kind)
      goDone(leaves.statusToken, psRef.current.start?.lines.length ?? 0, kind)
      return false
    }
    dispatch({ type: 'start', result, link: asLink, titleOf: (id) => (id ? titlesBefore.current.get(id) ?? null : null) })
    // Nothing to buy, no such link, or "closed" with no token to follow: the stored checkout is forgotten
    if (startForgets(result)) forgetCheckout()
    if (result.kind === 'closed' && result.statusToken) {
      rememberKind(result.statusToken, asLink ? 'link' : 'cart')
      // Admin says this checkout is paid: the note goes with it (the done page must not believe a kept "open")
      goDone(result.statusToken, psRef.current.start?.lines.length ?? 0, asLink ? 'link' : 'cart')
      return false
    }
    if (result.kind !== 'ok') return false
    // The shop answered: that one notice has no more to say (the "order changed" notice is not cleared here)
    setPayError((current) => (current === SHOP_UNREACHABLE ? null : current))
    const d = result.data
    // The lines on the page are now this answer's: what the cart sync was last answered for is forgotten,
    // unless this IS its answer (it then stands for the cart it sent)
    if (!syncing.current) lastSyncSig.current = ''
    checkoutIdRef.current = d.checkoutId
    expiresAtRef.current = d.expiresAt
    persist()
    // A link's order, and an office order's, are told apart from a cart's on the done page by this mark (the cart is then left alone)
    rememberKind(d.statusToken, kind)
    // The delivery admin holds for this cart's checkout is kept for the tab (the word only), so a reload asks the
    // same way and admin keeps the session, and with it the discount. Never for a link.
    const keep = deliveryToKeep({ link: asLink, delivery: d.delivery })
    if (keep !== null) try { window.sessionStorage.setItem(DELIVERY_CHOICE_KEY, keep) } catch { /* storage blocked: a reload starts with Deliver, as before */ }

    // The browser's cart follows what admin froze (a gone item out, a clamped quantity). A link's checkout never reads or changes the cart.
    if (!asLink) {
      const stored = storedLines()
      const next = cartAfterStart(stored, d, sent ?? undefined)
      for (const line of stored) {
        const now = next.find((n) => n.variantId === line.variantId)
        if (!now) void removeFromCart(line.variantId)
        else if (now.quantity !== line.quantity) void updateCartItem(line.variantId, now.quantity)
      }
    }

    if (secretChanged(before, d.clientSecret)) {
      if (before) dropEntry(before)
      actionsRef.current = null
      droppedForNoRates.current = false // a new session: its form loads, and the load posts the address
      entryRef.current = null
      setActionsReady(false)
      setSession(null)
      setEmailSynced(null)
      postedKeyRef.current = null
      setPostedKey(null)
    }
    // A reload: the address stored at admin comes back into the fields
    const f = formRef.current
    if (d.shipTo && !f.line1 && !f.city) {
      const filled = formFromShipTo(d.shipTo, f)
      formRef.current = filled
      setForm(filled)
    }
    // A reload on Pick up: no address comes back, so the name and phone admin holds come back by themselves,
    // into empty fields only, and only with the first answer (a field cleared later is not filled again)
    if (firstAnswer) {
      const withContact = formFromContact(d.contact, formRef.current)
      if (withContact !== formRef.current) { formRef.current = withContact; setForm(withContact) }
    }
    // Offers that came with the answer were priced for the address admin stored: they belong to it
    if (d.shipTo && d.options.length > 0) {
      const priced = formFromShipTo(d.shipTo, emptyAddress())
      if (addressComplete(priced)) {
        postedKeyRef.current = addressKey(priced)
        setPostedKey(postedKeyRef.current)
      }
    }
    for (const line of d.lines) if (line.variantId) titlesBefore.current.set(line.variantId, line.title)
    shownPrices(d, shownPricesRef.current)

    // The same once-per-checkout event as a cart's. On a link's page the address holds a token, so the browser
    // pixel is off there (lib/metaPixel.ts) and the relay carries a scrubbed address: nothing new is sent.
    // An office order (/pay/<token>) has no checkout id and sends no such event: it is a bill, not a visit to the shop.
    const stamp = d.checkoutId === null ? null : shortStamp(d.checkoutId)
    const markKey = storageKeysFor(asLink).initiated
    let marked = false
    try { marked = window.sessionStorage.getItem(markKey) === stamp } catch { /* no mark: fire once per page load */ }
    if (stamp !== null && !arrivalTracked && !marked && d.lines.length > 0) {
      arrivalTracked = true
      try { window.sessionStorage.setItem(markKey, stamp) } catch { /* the module flag still holds for this load */ }
      trackMetaEvent('InitiateCheckout', {
        value: d.subtotalCents / 100,
        currency: 'USD',
        num_items: d.lines.reduce((n, l) => n + l.quantity, 0),
        // A link's lines are no catalog products: no ids to name
        ...(asLink ? {} : {
          content_ids: d.lines.flatMap((l) => (l.variantId ? [l.variantId] : [])),
          content_type: 'product',
          contents: d.lines.flatMap((l) => (l.variantId ? [{ id: l.variantId, quantity: l.quantity, item_price: l.unitCents / 100 }] : [])),
        }),
      })
    }
    return true
  }, [forgetCheckout, persist, removeFromCart, updateCartItem])

  // First load
  useEffect(() => {
    let alive = true
    ;(async () => {
      // An office order (/pay/<token>): its token is already in memory. No cart, no catalog, no stored record, and
      // nothing of the address is read. The cart's "did not finish" notice is not this page's to show or to use up.
      const source = linkRef.current
      if (source && 'order' in source) {
        // A token of another shape calls nothing: the link is not available
        if (payTokenOf(source.order) === null) { dispatch({ type: 'start', result: { kind: 'not_found' }, titleOf: () => null, link: true }); return }
        const first = await buildStart('ship')
        const result = await postStart(first.request)
        if (alive) applyStart(result, first.sent)
        return
      }
      try {
        if (window.sessionStorage.getItem(CHECKOUT_NOTICE_KEY) === 'open') {
          window.sessionStorage.removeItem(CHECKOUT_NOTICE_KEY)
          setPageNotice(OPEN_NOTICE)
        }
      } catch {
        // the notice is a courtesy
      }
      // A custom link: its own stored record, no cart, no catalog. A malformed link calls nothing.
      const params = readLinkParams(window.location.search)
      if (params.kind === 'bad') { dispatch({ type: 'start', result: { kind: 'not_found' }, titleOf: () => null, link: true }); return }
      if (params.kind === 'link') {
        const stamp = await linkStamp(params.link)
        if (!alive) return
        linkRef.current = { link: params.link, stamp }
        setLinkView(params.link)
        let rawLink: string | null = null
        try { if (stamp) rawLink = window.localStorage.getItem(LINK_STORAGE_KEY) } catch { /* storage blocked */ }
        const storedLink = stamp ? parseStoredLinkCheckout(rawLink, Date.now(), stamp) : parseStoredLinkCheckout(null, Date.now(), '')
        checkoutIdRef.current = storedLink.checkoutId
        expiresAtRef.current = storedLink.expiresAt
        // The link's own customer fills Full name and Email; a record stored for this link (a resume) wins for the email
        const defaults = linkContactDefaults(storedLink.email, cleanPrefill(linkCustomer))
        if (defaults.email) { emailRef.current = defaults.email; setEmail(defaults.email) }
        if (defaults.name) { const filled = { ...formRef.current, name: defaults.name }; formRef.current = filled; setForm(filled) }
        const first = await buildStart('ship')
        const result = await postStart(first.request)
        if (alive) applyStart(result, first.sent)
        return
      }
      let raw: string | null = null
      try { raw = window.localStorage.getItem(CHECKOUT_STORAGE_KEY) } catch { /* storage blocked */ }
      const stored = parseStoredCheckout(raw, Date.now())
      checkoutIdRef.current = stored.checkoutId
      expiresAtRef.current = stored.expiresAt
      if (stored.email) { emailRef.current = stored.email; setEmail(stored.email) }
      // The Deliver / Pick up choice this tab made for its checkout: the page starts with it, so a reload of a
      // Pick up checkout asks admin the same way and keeps its session. (Read here, not in the reducer's first
      // state: the server's first paint cannot read the tab's storage. Never for a link: it returned above.)
      // The word belongs to the stored checkout it was made for: with no stored id, or an empty cart, it is another
      // order's and is removed; so is it when the first start below is not ok ("Try again" then asks to deliver).
      const dropKeptWord = () => { try { window.sessionStorage.removeItem(DELIVERY_CHOICE_KEY) } catch { /* storage blocked: nothing kept */ } }
      let keptDelivery: string | null = null
      try { keptDelivery = window.sessionStorage.getItem(DELIVERY_CHOICE_KEY) } catch { /* storage blocked: Deliver */ }
      const choice = keptChoice({ stored: keptDelivery, checkoutId: stored.checkoutId })
      if (choice.forget) dropKeptWord()
      const startWith = choice.delivery
      dispatch({ type: 'kept', delivery: startWith })
      const lines = storedLines()
      if (lines.length === 0) { dropKeptWord(); dispatch({ type: 'start', result: { kind: 'empty' }, titleOf: () => null }); return }
      setGhostLines(Math.min(lines.length, 4))
      // The discount field starts with the code that came in the address (`?discount=`, kept for this tab until a
      // code is applied here) or the popup's stored one. It only fills the field: nothing is applied until Apply
      // is pressed. Never for a link (it returned above).
      if (!codePrefilled.current) {
        codePrefilled.current = true
        try {
          setCodeInput(startingCode(window.sessionStorage.getItem(ARRIVED_CODE_KEY), window.localStorage.getItem(POPUP_CODE_KEY)))
        } catch {
          // storage blocked: the field starts empty
        }
      }
      try {
        const products = await catalogApi.getProducts()
        for (const l of lines) {
          const found = findVariant(products as never, l.variantId)
          if (found) titlesBefore.current.set(l.variantId, found.product.title)
        }
      } catch {
        // titles are only for a notice
      }
      const first = await buildStart(startWith)
      const result = await postStart(first.request)
      if (alive) {
        // The first answer of this page load: any but ok removes the kept word (an ok answer writes admin's own)
        if (firstStartDropsWord(result)) dropKeptWord()
        applyStart(result, first.sent)
      }
    })()
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // The first start can wait up to 15 s: after about 4 s the loading line says it is still working
  useEffect(() => {
    if (ps.phase !== 'loading') { setLoadSlow(false); return }
    const timer = setTimeout(() => setLoadSlow(true), STILL_WORKING_MS)
    return () => clearTimeout(timer)
  }, [ps.phase])

  // The payment box shows its placeholder until Stripe puts its form (or its own loader) there
  useEffect(() => {
    if (!container) { setFormInPlace(false); return }
    const look = () => setFormInPlace(container.childElementCount > 0)
    look()
    const observer = new MutationObserver(look)
    observer.observe(container, { childList: true })
    return () => observer.disconnect()
  }, [container])

  // A page restored from the back/forward cache holds Stripe frames that no longer work: start over
  useEffect(() => {
    const onShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return
      window.location.reload()
    }
    window.addEventListener('pageshow', onShow)
    return () => window.removeEventListener('pageshow', onShow)
  }, [])

  // --- recovery: "no longer active" is silent until Pay or a server update says it ---
  const recover = useCallback(async () => {
    const token = psRef.current.start?.statusToken
    if (token) {
      const status = await getStatus(token)
      if (status.kind === 'order' || status.kind === 'confirming') {
        goDone(token, psRef.current.start?.lines.length ?? 0, kindOfSource(linkRef.current))
        return
      }
    }
    if (restarts.current >= MAX_RESTARTS) {
      setPayError('This checkout can no longer be used. Reload the page to start again.')
      return
    }
    restarts.current += 1
    const again = await buildStart(psRef.current.delivery)
    // No wrapper: the object this follows is done. Still in turn, and counted as a session update.
    applyStart(await inTurn(() => postStart(again.request), () => START_RETRY), again.sent)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applyStart, buildStart])

  // --- the payment form: one object per secret, mounted into `container` ---
  const secret = ps.clientSecret
  const publishableKey = ps.start?.publishableKey ?? null
  const showPayment = ps.phase === 'ready' && !(delivery === 'ship' && ps.shipping === 'no_rates')
  const paymentContainer = showPayment ? container : null

  // The object (or Stripe.js itself) failed to load: it is dropped and built again once; a second failure is said
  const failLoad = useCallback(async (key: string, clientSecret: string, withRecover: boolean, isCancelled: () => boolean) => {
    const n = ++loadFailures.current
    dropEntry(clientSecret) // destroys the payment element; the SDK has no destroy for the checkout object itself, so it is simply let go
    if (!withRecover) forgetStripe(key) // only Stripe.js itself failing asks for a new Stripe(...)
    if (n > 1) { setPaymentFailed(true); return }
    if (withRecover) await recover()
    else await new Promise((resolve) => setTimeout(resolve, 2000)) // a transient failure gets a moment before the second try
    if (!isCancelled()) setLoadTick((t) => t + 1)
  }, [recover])

  useEffect(() => {
    if (!secret || !publishableKey || !paymentContainer) return
    let cancelled = false
    let unmount: (() => void) | null = null
    let entry: CheckoutEntry | null = null
    const onChange = (s: StripeCheckoutSession) => setSession(s)
    ;(async () => {
      const stripe = await stripeFor(publishableKey).catch(() => null)
      if (cancelled) return
      if (!stripe) { await failLoad(publishableKey, secret, false, () => cancelled); return }
      const seed = isEmail(emailRef.current.trim()) ? emailRef.current.trim() : null
      const existed = hasEntry(secret)
      entry = checkoutEntry(stripe, secret, seed)
      entryRef.current = entry
      entry.listeners.add(onChange)
      if (!existed) cardTyped.current = false // a new form is empty
      unmount = mountPayment(entry, paymentContainer, (empty, method) => {
        cardTyped.current = !empty
        if (!empty) setCardAgain(false)
        methodRef.current = method ?? null // the chosen method's name: an office order paid from a bank account clears for days
      })
      const loaded = await entry.loaded.catch(() => null)
      if (cancelled) return
      if (!loaded || loaded.type === 'error') {
        await failLoad(publishableKey, secret, true, () => cancelled)
        return
      }
      loadFailures.current = 0
      setPaymentFailed(false)
      actionsRef.current = loaded.actions
      droppedForNoRates.current = false
      if (existed) {
        // A kept object (Back by client navigation) may be older than the session: one no-op server
        // update through Stripe's wrapper makes the SDK read the session again before Pay can show.
        try { await loaded.actions.runServerUpdate(async () => null) } catch { /* the next update repairs it */ }
        if (cancelled) return
      }
      const current = loaded.actions.getSession()
      setSession(current)
      if (seed && current.email === seed) setEmailSynced(seed)
      setActionsReady(true)
    })()
    return () => {
      cancelled = true
      entry?.listeners.delete(onChange)
      unmount?.()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [secret, publishableKey, paymentContainer, loadTick])

  // --- every call that makes admin change the session goes through runServerUpdate, one at a time ---
  /**
   * One session-changing call at a time, in order; counted (and Pay kept off) from the moment it is asked for until
   * it ends. The chain itself is `createTurns` (lib/checkoutPage.ts): a link that never settles is given up after
   * TURN_LIMIT_MS, the session is marked unread (Pay stays off until the form reads it again; the repair below does
   * that on its own) and the caller gets `onStall()`.
   */
  function inTurn<T>(link: (turn: Turn) => Promise<T>, onStall: () => T): Promise<T> {
    if (!turns.current) {
      turns.current = createTurns({
        limitMs: TURN_LIMIT_MS,
        onCount: (delta) => { sessionOut.current += delta; dispatch({ type: 'busy', on: delta === 1 }) },
        onIdle: () => afterTurns.current(),
        onStalled: () => markUnreadRef.current(true),
      })
    }
    return turns.current.run(link, onStall)
  }

  /** A call that makes admin change the session: through Stripe's wrapper, in turn, and the form reads the session after it (`sessionUpdate`). */
  async function throughSession<T>(call: () => Promise<T>, fallback: T): Promise<{ value: T; stale: boolean }> {
    const actions = actionsRef.current
    const update = sessionUpdate({
      runServerUpdate: actions ? (run) => actions.runServerUpdate(run) : null,
      call,
      fallback,
      onRefused: (error) => console.error('[checkout] a server update was refused', error instanceof Error ? error.name : 'unknown'),
    })
    const done = await inTurn(update.run, update.stalled)
    // Whether the form has read the session after the call: Pay stays off while it has not (`sessionMatchesOrder`)
    if (done.unread !== null) markUnread(done.unread)
    return done
  }

  // The post itself. It answers with the address it asked last (null: it asked nothing), so that what called it
  // can ask again for an address the customer changed while it was out (createAddressAsks, askAfterAnswer).
  const postAddressRun = useCallback(async (force = false): Promise<string | null> => {
    const id = checkoutIdRef.current
    // An office order has no checkout id: its pay token is the key, sent in the body of its own route
    const source = linkRef.current
    const order = source && 'order' in source ? source.order : null
    // Posts through the card form's object, or straight to admin when the page dropped the form itself (no rates, form failed)
    // (psRef is what the page last drew: right after a "no rates" answer it still reads `working`, so the dropped form is told by its own ref)
    if ((!id && !order) || !canPostAddress({ hasActions: actionsRef.current !== null, hasCheckoutId: true, delivery: psRef.current.delivery, shipping: psRef.current.shipping, paymentFailed: paymentFailedRef.current, phase: psRef.current.phase, droppedForNoRates: droppedForNoRates.current })) return null
    // One update of the session at a time: while the order's new lines are being sent, the address waits (the update posts it when it ends)
    if (syncing.current) { addressOwed.current = addressOwed.current || force; return null }
    // The same for any other call that changes the session (an email, a delivery choice, a start): it is posted when they end
    if (sessionOut.current > 0) { addressOwed.current = addressOwed.current || force; addressWaiting.current = true; return null }
    let asked: string | null = null
    for (let round = 0; round < 3; round++) {
      const f = formRef.current
      if (!addressComplete(f)) return asked
      const key = addressKey(f)
      if (!force && key === postedKeyRef.current) return asked
      if (retryTimer.current) { clearTimeout(retryTimer.current); retryTimer.current = null } // a newer post replaces a waiting retry
      force = false
      asked = key
      shippingBusy.current = true
      setBusy(true)
      dispatch({ type: 'working' })
      const got: { result: ShippingResult } = { result: { kind: 'retry' } }
      let stale = false
      try {
        const done = await throughSession(async () => {
          got.result = order ? await postOrderShipping(order, shippingBody(f)) : await postShipping(id as string, shippingBody(f))
          return got.result
        }, SHIPPING_RETRY)
        stale = done.stale
      } finally {
        shippingBusy.current = false
        setBusy(false)
      }
      const result = got.result
      const act = afterShipping(result)
      const before = psRef.current.clientSecret
      if (act.do === 'retry' && shippingRetries.current < SHIPPING_RETRY_DELAYS.length) {
        // A failure is retried twice on its own, with a pause; the page keeps saying it is looking
        const wait = SHIPPING_RETRY_DELAYS[shippingRetries.current++]
        if (retryTimer.current) clearTimeout(retryTimer.current)
        retryTimer.current = setTimeout(() => { retryTimer.current = null; void postAddressRef.current(true) }, wait)
        return asked
      }
      if (act.do !== 'retry') shippingRetries.current = 0
      dispatch({ type: 'shipping', result })
      setFailedKey(result.kind === 'retry' ? key : null)
      if (result.kind === 'offers' || result.kind === 'no_rates' || result.kind === 'address') {
        postedKeyRef.current = key
        setPostedKey(key)
      }
      // Offers that an edit of the order was waiting for: the customer's choice is kept where it is still offered
      const wanted = choiceWanted.current
      choiceWanted.current = null
      // No rate after an edit of a priced order: the words name the quantity. They stay until a rate is found or the address changes
      if (result.kind === 'no_rates' && ratesWatch.current) setNoRatesByEdit(true)
      if (result.kind === 'offers') { setNoRatesByEdit(false); droppedForNoRates.current = false }
      if (result.kind !== 'retry') ratesWatch.current = false
      if (wanted && result.kind === 'offers') await keepChoiceRef.current(wanted, result.options, result.selectedId)
      if (result.kind === 'no_rates' && secretChanged(before, result.clientSecret)) {
        if (before) dropEntry(before)
        actionsRef.current = null
        droppedForNoRates.current = true // no form is shown until an address prices: the next one is posted straight to admin
        entryRef.current = null
        setActionsReady(false)
        setSession(null)
        setEmailSynced(null)
        postedKeyRef.current = key // priced; the new session has no address, and cannot be paid anyway
        return asked
      }
      if (act.do === 'restart' || stale) {
        // The session can no longer be updated: start again (same checkout id). A new client secret
        // means a new object; the effect below posts the address on it, inside the wrapper, once it
        // is ready. Nothing is posted here on a session that has no object yet.
        const built = await buildStart(psRef.current.delivery)
        const drawn = psRef.current.start
        const again = await inTurn(() => postStart(built.request), () => START_RETRY) // no wrapper: this session can no longer be updated
        const ok = applyStart(again, built.sent)
        postedKeyRef.current = null
        setPostedKey(null)
        if (!ok) { dispatch({ type: 'shipping', result: { kind: 'retry' } }); return asked }
        // An office order the office changed meanwhile: other lines or another total are on the page now, and it says so
        const changed = orderRestartNotice(kindOfSource(linkRef.current), drawn, again)
        if (changed) setPayError(changed)
        if (secretChanged(before, again.kind === 'ok' ? again.data.clientSecret : null)) return asked
        force = true // the same session came back: post the address on it again
        continue
      }
      if (act.do === 'closed') { await recover(); return asked }
      if (act.do === 'startAgain') { const built = await buildStart(psRef.current.delivery); applyStart((await throughSession(() => postStart(built.request), START_RETRY)).value, built.sent); return asked }
      // An address changed while we waited is not posted from here: the gate reads the form when this returns, and asks it when it is not mid-edit
      return asked
    }
    return asked
    // (inTurn and throughSession read refs and the reducer's dispatch only: any render's copy does the same)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applyStart, buildStart, recover])
  const postAddressRunRef = useRef(postAddressRun)
  postAddressRunRef.current = postAddressRun
  // The one address timer: an edit's pause, a field just left, the gate's own wait. A newer call replaces a waiting one.
  const askLater = (ms: number, call: () => void) => {
    if (addressTimer.current) clearTimeout(addressTimer.current)
    addressTimer.current = setTimeout(() => { addressTimer.current = null; call() }, ms)
  }
  // Every ask for the address goes through one gate (createAddressAsks, lib/checkoutPage.ts). One post at a time, its
  // tail included (a restart, the kept choice): a forced ask made meanwhile is kept and made when that one has RETURNED,
  // never beside it (B8, N6). Not while the address is being typed: the customer has left its fields (name and phone
  // are sent with it, so they count), or has paused about a second (on the State list the pause starts only when a
  // state is chosen). A pause is not proof of a finished address: half of a change can still go out after one. What
  // holds is that it is never left there: when a post has returned the form is read again, and an address changed
  // while it was out is asked then, with no touch. Unforced, it posts only a form that changed.
  const addressGate = useCallback(() => {
    if (!asks.current) {
      asks.current = createAddressAsks({
        run: (forced) => postAddressRunRef.current(forced),
        formKey: () => (addressComplete(formRef.current) ? addressKey(formRef.current) : null),
        focused: () => {
          const at = document.activeElement
          return at !== null && (at === fieldRefs.current.name || at === fieldRefs.current.phone || addressBox.current?.contains(at) === true)
        },
        // (an open State list starts no pause: choosing a state takes a person longer than that. Its own change does:
        // a list keeps the focus after a choice, and a state changed last must be asked with nothing else touched)
        onState: () => document.activeElement === fieldRefs.current.state,
        stateChanged: () => stateChosen.current,
        sinceEditMs: () => Date.now() - editedAt.current,
        later: askLater,
      })
    }
    return asks.current
    // (the gate reads refs only: any render's copy does the same)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const postAddress = useCallback(async (force = false) => {
    await addressGate().ask(force)
  }, [addressGate])
  postAddressRef.current = postAddress

  // After the form object loads: put a stored or typed address on the session (reload, new secret)
  useEffect(() => {
    if (!actionsReady || delivery !== 'ship' || !ps.start) return
    const current = entryRef.current?.session
    const lacksAddress = !current || current.shippingAddress == null
    // (an address typed while the form loaded is posted too: the session has one, but not the one in the form)
    const f = formRef.current
    const todo = afterLoadPost({ lacksAddress, hasStoredOrCompleteAddress: !!ps.start.shipTo || addressComplete(f), complete: addressComplete(f), formKey: addressComplete(f) ? addressKey(f) : null, postedKey: postedKeyRef.current })
    if (todo === 'force') void postAddress(true)
    else if (todo === 'post') void postAddress()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actionsReady, secret])

  // The same email goes to Stripe once it is valid (on blur), and again after a new object
  const syncEmail = useCallback(async () => {
    const actions = actionsRef.current
    const value = emailRef.current.trim()
    persist()
    if (!actions || !isEmail(value)) return
    if (sessionEmailIs(actionsRef.current?.getSession()?.email, value)) { setEmailSynced(value); return }
    const result = await inTurn(() => actions.updateEmail(value), () => null)
    if (!result) return // never came back: not synced, asked again at the next blur or the next form
    if (result.type === 'error') setEmailRefused(true)
    else { setEmailRefused(false); setEmailSynced(value) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [persist])
  useEffect(() => {
    if (actionsReady && isEmail(emailRef.current.trim()) && emailSynced !== emailRef.current.trim()) void syncEmail()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actionsReady, secret])
  // The session's own email is the truth (admin takes the order's email from it). A valid email the form does not
  // hold is handed to it by the page when the customer is not in the field: an email that arrived with no blur
  // (autofill from another field), or one the form lost. A few times per email and form, then the page says so.
  const sessionEmail = session?.email ?? null
  useEffect(() => {
    if (!actionsReady) { setEmailSpent(false); return }
    const typed = emailRef.current.trim()
    const key = `${secret ?? ''}|${typed}`
    if (emailSent.current.key !== key) emailSent.current = { key, n: 0 }
    const step = emailStep({ typed, valid: isEmail(typed), refused: emailRefused, sessionEmail, idle: !busy && !paying, focused: document.activeElement === fieldRefs.current.email, sent: emailSent.current.n })
    setEmailSpent(step === 'spent')
    if (step !== 'send') return
    emailSent.current.n += 1
    void syncEmail()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actionsReady, secret, sessionEmail, emailSynced, emailRefused, email, busy, paying, emailTick])

  // Typing an address: asked when the customer has left its fields, or has paused about a second in one
  // (ADDRESS_PAUSE_MS). Never per keystroke. Half of a change (a new city with the old ZIP) can still go out
  // after a pause; the finished address is then asked by itself.
  const addressChanged = (next: AddressForm) => {
    formRef.current = next
    editedAt.current = Date.now()
    setForm(next)
    setPayError(null) // the customer acted: a notice has said its piece
    setChoiceNotice(null)
    choiceWanted.current = null // another address: its offers are a new choice
    ratesWatch.current = false
    setNoRatesByEdit(false)
    shippingRetries.current = 0
    restarts.current = 0
    if (addressTimer.current) clearTimeout(addressTimer.current)
    addressTimer.current = null
    // An edit replaces a waiting retry, and owes its ask: an edit back to the address already priced would post
    // nothing by itself, and the page would read "Finding delivery options..." for ever
    if (retryTimer.current) { clearTimeout(retryTimer.current); retryTimer.current = null; addressGate().owe() }
    // (also for the address already priced: a forced ask that waited for the typing to stop is made then; unforced, nothing is posted)
    if (addressComplete(next)) askLater(ADDRESS_PAUSE_MS, () => void postAddress())
  }
  const flushAddress = (key?: FieldKey) => {
    if (key) setTouched((t) => new Set(t).add(key))
    persist()
    // On the next tick, when the focus is where it went: another field of the address (the gate waits), or out of it (asked now)
    askLater(0, () => void postAddress())
  }
  const edit = (patch: Partial<AddressForm>) => {
    // Editing name or phone changes what the address says too
    addressChanged({ ...formRef.current, ...patch })
  }
  useEffect(() => () => {
    if (addressTimer.current) clearTimeout(addressTimer.current)
    if (retryTimer.current) clearTimeout(retryTimer.current)
    if (syncTimer.current) clearTimeout(syncTimer.current)
  }, [])

  // --- delivery or pickup: the start call again, with the same checkout id ---
  const changeDelivery = async (next: Delivery) => {
    // Never while a payment is being made (the handler must not depend on the button being unclickable)
    if (next === psRef.current.delivery || busy || updateOut() || payingRef.current) return
    restarts.current = 0
    // A pending address post belongs to the delivery being left
    if (addressTimer.current) { clearTimeout(addressTimer.current); addressTimer.current = null }
    setBusy(true)
    setPayError(null)
    setChoiceNotice(null)
    choiceWanted.current = null
    ratesWatch.current = false
    setNoRatesByEdit(false)
    try {
      const built = await buildStart(next)
      const done = await throughSession(() => postStart(built.request), START_RETRY)
      const applied = applyStart(done.value, built.sent)
      if (!applied && done.value.kind === 'retry') setPayError(SHOP_UNREACHABLE)
      // Only a switch that took forgets what the offers were priced for. A failed one leaves the page on its
      // delivery with its offers: forgetting anyway judged them stale, with nothing in flight to replace them.
      if (applied) {
        postedKeyRef.current = null
        setPostedKey(null)
      }
    } finally {
      setBusy(false)
    }
  }

  // --- the delivery choice ---
  /** Selects a delivery offer on the session. True when it took. */
  const pick = async (id: string): Promise<boolean> => {
    const actions = actionsRef.current
    if (!actions) return false
    setPickError(null)
    lastPicked.current = id
    const result = await inTurn(() => actions.updateShippingOption(id), () => null)
    if (!result) { setPickError('We could not set that option. Choose again.'); return false }
    if (result.type === 'error') { lastPicked.current = null; setPickError('That option is no longer offered. Choose again.'); return false }
    dispatch({ type: 'picked', id })
    return true
  }
  pickRef.current = pick
  /** After an edit of the order priced the delivery again: keep the customer's choice where it is still offered, and say what happened. */
  const keepChoice = async (before: { kind: string; label: string } | null, offers: Offer[], selectedId: string | null, idsBefore: readonly string[] = []) => {
    const keep = choiceAfterEdit({ link: linkRef.current !== null, before, offers, selectedId, idsBefore })
    const took = keep.pickId ? await pickRef.current(keep.pickId) : true
    // Said only when something was priced; "check your choice" when the kept offer could not be selected again
    setChoiceNotice(choiceNoticeAfterPick(keep, took))
  }
  keepChoiceRef.current = keepChoice

  // --- a discount code: Stripe checks the typed string and computes every amount; the page reads the session ---
  /**
   * Apply (`code`) or Remove (null), in the page's one queue like every other call that changes the session,
   * so Pay is refused while it is out. `again`: the page's own re-apply of the remembered code.
   */
  /** What a step of the code's memory asks of the page: the one place its ref, field, note and stored arrival are written from a step. */
  const takeCodeStep = (step: CodeStep) => {
    rememberedCode.current = step.memory
    if (step.field !== null) setCodeInput(step.field)
    setCodeNote(step.note)
    if (step.forgetArrival) { try { window.sessionStorage.removeItem(ARRIVED_CODE_KEY) } catch { /* storage blocked */ } }
  }
  const changeCode = async (code: string | null, again = false) => {
    if (!mayChangeCode({ link: !!linkRef.current, paying: payingRef.current, codeBusy: codeBusy.current, hasActions: actionsRef.current !== null, out: sessionOut.current > 0, code })) return
    codeBusy.current = true
    setCodeWorking(true)
    setCodeNote(null)
    if (!again) { setPayError(null); setPressMessage(null) } // the customer acted: a notice has said its piece
    try {
      // The call, in the page's one queue, and what it leads to: all of it is `runCodeCall` (lib/checkoutPage.ts)
      const done = await runCodeCall({ code, again, inTurn, current: () => ({ actions: actionsRef.current, secret: psRef.current.clientSecret }), memory: () => rememberedCode.current })
      takeCodeStep(done.step)
      // The card form's live session as it is now the call has ended (never the call's own answer: that one says
      // `canConfirm: false` after the change events have said otherwise), while its object is still the page's
      if (done.session !== null && done.used !== null && actionsRef.current === done.used) setSession(done.session)
      if (done.step.recover) await recover()
    } finally {
      codeBusy.current = false
      setCodeWorking(false)
    }
  }
  const applyCode = () => { const code = typedCode(codeInput); if (code !== null) void changeCode(code) }
  const removeCode = () => void changeCode(null)

  // --- Pay ---
  const offersStale = delivery === 'ship' && pricedForOtherAddress(form, postedKey)
  const contactFields = contactFieldsShown({ order: payToken !== null, delivery })
  const contactProblems: FieldKey[] = [
    ...(emailOk ? [] : (['email'] as FieldKey[])),
    // (an office order shows fewer fields: a field that is not drawn is never a problem)
    ...addressProblems(form).filter((k) => (k === 'name' && contactFields.name) || (k === 'phone' && contactFields.phone)),
  ]
  const addressProblemsNow = delivery === 'ship' ? addressProblems(form).filter((k) => k !== 'name' && k !== 'phone') : []
  const total = session?.total?.total?.amount ?? null // guarded like chargeFacts: a session with no total draws no amount
  // Only the session's own choice is drawn, and only when it is one of the offers shown
  const drawnId = drawnOptionId(session?.shipping?.shippingOption.id, ps.offers)
  const shippingChosen = drawnId !== null
  // Whether the offers, the session's shipping and its total belong to the address in the form
  const settled = settledState({ delivery, formKey: addressComplete(form) ? addressKey(form) : null, postedKey, posting: ps.shipping === 'working', shipping: ps.shipping, failedKey })
  const orderState: OrderSettled = orderView?.state ?? 'ok'
  // The card form's total is the total of the lines and the delivery the page shows (and the form has read the session).
  // A discount is the session's own figure (Stripe's), never the page's; a link's checkout takes none.
  const charge = chargeFacts(session)
  const sessionFacts = { delivery, preTaxCents: charge.preTaxCents, discountCents: charge.discountCents, sessionSubtotalCents: charge.sessionSubtotalCents, link: linkView !== null || ps.link, subtotalCents: ps.start?.subtotalCents ?? null, typedTaxCents: ps.start?.taxCents ?? null, pickupCents: pickupChargeCents(ps.start, payToken !== null ? 'order' : 'cart'), pickupAsLine: pickupIsLine(ps.start, payToken !== null ? 'order' : 'cart'), sessionOptionId: session?.shipping?.shippingOption?.id ?? null, offers: ps.offers, currency: session?.currency }
  const matches = sessionMatchesOrder({ unread, ...sessionFacts })
  // The discount the session holds (Stripe's), and what becomes of the code when a session no longer holds it.
  // `settleCode` is the ONE place that decides: on a new session it is applied again, once.
  const discount = sessionDiscount(session)
  const codeFacts = { link: linkView !== null || ps.link, ready: actionsReady && session !== null, discount, secret, idle: !busy && !paying && orderState === 'ok' }
  const codeNow = settleCode(rememberedCode.current, { ...codeFacts, codeBusy: false })
  const view = payView({
    delivery,
    settled,
    // After the page's own repairs failed the words are the failure's, with its button above
    order: !matches && syncFailed ? 'failed' : orderState,
    sessionMatches: matches,
    ready: actionsReady && session !== null,
    canConfirm: session?.canConfirm === true,
    shippingChosen,
    // The email counts once the form holds it (or the page has just handed it over: then the line below asks)
    contactOk: contactProblems.length === 0 && (emailSynced === email.trim() || sessionEmailIs(session?.email, email)),
    nameAsked: contactFields.name,
    emailOnSession: sessionEmailIs(session?.email, email),
    emailSpent: emailSpent && contactProblems.length === 0,
    addressOk: addressProblemsNow.length === 0,
    shipping: ps.shipping,
    offersStale,
    // (a remembered code about to be applied again counts: the total is about to change)
    busy: busy || paying || codeNow.owed,
    // (one the page could not put on this session keeps Pay off, with its line, until the customer applies or removes it)
    codeUnchecked: codeNow.unchecked,
    total,
    declined: cardError !== null, // Stripe's own refusal only: the page's press message never flips the reason beside Pay
  })

  const focusFirstProblem = () => {
    const order: FieldKey[] = ['email', 'name', 'phone', 'line1', 'city', 'state', 'postal_code']
    setTouched(new Set(order))
    // A valid email the card form does not hold, with nothing out that is handing it over: the press points at it
    const first = fieldToFix({ order, bad: [...contactProblems, ...addressProblemsNow], emailOff: isEmail(emailRef.current.trim()) && !freshEmail() && (emailSpent || !updateOut()) })
    if (first) fieldRefs.current[first]?.focus()
  }

  // The press gate's inputs, read fresh from refs and the live session (never from the last render)
  const freshAddressKey = () => (addressComplete(formRef.current) ? addressKey(formRef.current) : null)
  const freshSettled = () => settledState({ delivery: psRef.current.delivery, formKey: freshAddressKey(), postedKey: postedKeyRef.current, posting: shippingBusy.current || psRef.current.shipping === 'working', shipping: psRef.current.shipping, failedKey: null })
  const liveFacts = (): { totalMinor: number | null; optionId: string | null } => {
    const live = actionsRef.current?.getSession()
    return { totalMinor: live?.total?.total?.minorUnitsAmount ?? null, optionId: drawnOptionId(live?.shipping?.shippingOption?.id, psRef.current.offers) }
  }
  const drawnFacts = () => ({ totalMinor: session?.total?.total?.minorUnitsAmount ?? null, optionId: drawnId })
  // Whether the lines drawn are the cart's, from the stored cart itself (an edit not yet priced refuses the press)
  const freshOrder = (): OrderSettled => {
    if (linkRef.current) return 'ok' // a link's checkout never reads the cart
    const current = psRef.current
    return orderSettled({ link: linkRef.current !== null, stored: storedLines(), shown: current.phase === 'ready' ? current.start?.lines ?? null : null, syncing: syncing.current, answeredSig: lastSyncSig.current, failed: syncFailedRef.current })
  }
  // The same comparison as `matches`, from the live session and the refs
  const freshMatch = (): boolean => {
    const current = psRef.current
    const live = actionsRef.current?.getSession() ?? null
    const liveCharge = chargeFacts(live)
    // (no session or no order yet is not judged, but an unread session is refused whatever else is known)
    return sessionMatchesOrder({ unread: unreadRef.current, delivery: current.delivery, preTaxCents: liveCharge.preTaxCents, discountCents: liveCharge.discountCents, sessionSubtotalCents: liveCharge.sessionSubtotalCents, link: linkRef.current !== null, subtotalCents: current.start?.subtotalCents ?? null, typedTaxCents: current.start?.taxCents ?? null, pickupCents: pickupChargeCents(current.start, kindOfSource(linkRef.current)), pickupAsLine: pickupIsLine(current.start, kindOfSource(linkRef.current)), sessionOptionId: live?.shipping?.shippingOption?.id ?? null, offers: current.offers, currency: live?.currency })
  }
  // Where the code stands, read fresh from the live session: a re-apply about to be made is as good as a call that is out,
  // and a code that could not be checked refuses the press
  const codeFresh = () => settleCode(rememberedCode.current, { link: linkRef.current !== null, ready: actionsRef.current !== null, discount: sessionDiscount(actionsRef.current?.getSession()), secret: psRef.current.clientSecret, idle: false, codeBusy: true })
  const updateOut = () => sessionOut.current > 0 || syncing.current || shippingBusy.current || codeFresh().owed
  const freshEmail = () => sessionEmailIs(actionsRef.current?.getSession()?.email, emailRef.current)
  const firstLook = () => pressGate({ order: freshOrder(), sessionMatches: freshMatch(), updateOut: updateOut(), codeUnchecked: codeFresh().unchecked, emailOnSession: freshEmail(), view, settled: freshSettled(), drawn: drawnFacts(), live: actionsRef.current ? liveFacts() : drawnFacts(), formKey: freshAddressKey() })

  // Paid (Stripe's confirm said so, or admin did when asked): a CART's paid lines leave the cart now, before the page
  // leaves, so a done tab closed in its first second leaves no bought cart behind. Only what was paid for goes: a line
  // added since (another tab, during a bank's challenge) stays. The stored checkout and the done page's mark go with
  // it, so the done page empties nothing more. Never for a link. (A return from a redirect is still the done page's.)
  const paidLeavesCart = (paid: readonly { variantId: string | null; quantity: number }[], token: string) => {
    if (linkRef.current || !replaceLines) return
    paidOut.current = true // the panel keeps the paid order while the page leaves
    try {
      void replaceLines(cartAfterPaid(storedLines(), paid))
      forgetCheckout()
      window.localStorage.setItem(CHECKOUT_KINDS_KEY, forgetCheckoutKind(window.localStorage.getItem(CHECKOUT_KINDS_KEY), token))
    } catch {
      // storage blocked: the done page's own emptying is still there
    }
  }

  // Leaving for the done page as paid, a cart's or a link's: the cart first, then the one exit (it writes the note:
  // this tab saw the payment made, so the done page does not believe an "open" that admin kept from a moment before).
  // The popup's stored code goes too when the order was paid with it (a welcome code works once): a cart's order only.
  const leaveAsPaid = (paid: readonly { variantId: string | null; quantity: number }[], token: string, paidWith: string | null) => {
    try {
      if (!linkRef.current && popupCodeSpent(window.localStorage.getItem(POPUP_CODE_KEY), paidWith)) window.localStorage.removeItem(POPUP_CODE_KEY)
    } catch {
      // storage blocked: the box of a later checkout starts with a code that no longer works, as before
    }
    paidLeavesCart(paid, token)
    const kind = kindOfSource(linkRef.current)
    // An office order paid from a bank account is not paid yet (it clears for days): the note says so, and the done page with it
    goDone(token, paid.length, kind, kind === 'order' && methodRef.current === BANK_METHOD)
  }

  const pay = async () => {
    if (payingRef.current) return // a double click cannot confirm twice
    // A forced ask the gate still holds (it met the customer in a field) is made now: the press says the address is
    // finished. Pay is refused while it is out (updateOut), like any other call that changes the session.
    if (psRef.current.delivery === 'ship' && addressGate().owed()) void addressGate().ask(false, true)
    const first = firstLook()
    if (!first.ok) {
      // A press while the page is still updating does nothing; remember it, so a change that lands next is announced
      pressedAt.current = Date.now()
      focusFirstProblem()
      setPressMessage(first.message)
      // The customer asked: the page's own sends of the email start again (N13)
      if (emailSpent) { emailSent.current.n = 0; setEmailTick((t) => t + 1) }
      return
    }
    // What the first look saw: the second look compares the live session against THESE (not against itself)
    const seen = { key: freshAddressKey(), delivery: psRef.current.delivery, facts: liveFacts() }
    setPressMessage(null)
    const actions = actionsRef.current
    const token = psRef.current.start?.statusToken
    if (!actions || !token) return
    payingRef.current = true
    restarts.current = 0
    setPaying(true)
    const slowTimer = setTimeout(() => setStillWorking(true), STILL_WORKING_MS)
    setPayError(null)
    setCardError(null)
    let leaving = false
    let repost = false
    try {
      // First the start call, through the wrapper: the name and phone reach admin (a pickup has no
      // address call) and the order is priced again from the catalog as it is now. Pay confirms only
      // an order the customer has already seen: anything else is shown, and Pay is pressed again.
      // Captured NOW, before any await: what the customer is looking at (the order, the pre-tax amount
      // and the chosen delivery option). Nothing below reads "what the page shows" again.
      const shownNow = psRef.current.start
      const captured: Captured = {
        order: shownNow ? { lines: shownNow.lines, subtotalCents: shownNow.subtotalCents } : null,
        secret: psRef.current.clientSecret,
        // The live session, read the same way as after the update below (never the page's cached copy)
        ...chargeFacts(actions.getSession()),
      }
      const built = await buildStart(delivery)
      const done = await throughSession(() => postStart(built.request), START_RETRY)
      // What Stripe will charge, read again from the session once the start call has gone through it
      const gate = payGate(captured, done.value, chargeFacts(actions.getSession()))
      if (gate.do === 'closed') { applyStart(done.value, built.sent); leaving = !!gate.statusToken; if (!gate.statusToken) setPayError('This checkout is already paid.'); return }
      if (gate.do === 'empty') { applyStart(done.value, built.sent); return }
      if (gate.do === 'stop') {
        if (gate.apply) applyStart(done.value, built.sent)
        // The answer may be priced for another address than this form's (another tab changed it): this form's is posted again
        repost = gate.apply === true
        // An office order the office changed reads here as it does at the address call
        setPayError(pressStopMessage(kindOfSource(linkRef.current), gate.message, shownNow, done.value))
        return
      }
      // The second look, after every await above: the address is still the one the first look saw and still priced
      const second = pressGate({ order: freshOrder(), sessionMatches: freshMatch(), emailOnSession: freshEmail(), view: { enabled: true, reason: null }, settled: freshSettled(), drawn: liveFacts(), live: liveFacts(), formKey: freshAddressKey(), expectKey: seen.key, delivery: psRef.current.delivery, expect: { delivery: seen.delivery, facts: seen.facts } })
      if (!second.ok) { setPayError(second.message); return }
      // The code this order is paid with: read now, BEFORE the confirm, and never a throw. Nothing after a payment
      // reads the card form, so nothing there can keep a customer who has paid from the done page
      const paidWith = paidCodeOf({ session: () => actions.getSession(), remembered: rememberedCode.current?.code ?? null })
      // The confirm. Thrown (a missing email or address, our fault), or answered with an error that is not the
      // card's own (Stripe's connection: the payment may have gone through): before anything is said admin is
      // asked whether it was paid all the same (`confirmOrAsk`). A card decline is shown at once, as it was.
      const confirmed = await confirmOrAsk({
        confirm: () => actions.confirm({ redirect: 'if_required' }),
        status: () => getStatus(token),
        // Plain words for the customer; the class only in the console
        onThrew: (error) => console.error('[checkout] confirm threw', error instanceof Error ? error.name : 'unknown'),
      })
      if (confirmed.then === 'done') {
        leaving = true
        leaveAsPaid(captured.order?.lines ?? [], token, paidWith)
        return
      }
      // Not paid. With a code on the press, the code may be what failed: Stripe refuses one that stopped being usable
      // only now, charges nothing and takes the discount off the session. The session is read again; a discount that is
      // no longer the press's is not a card decline: the code is forgotten, the amounts are the session's, Pay is pressed again.
      if (pressHadDiscount(captured) && (confirmed.threw || (confirmed.result as { type?: string }).type === 'error')) {
        if (!codeLostAtConfirm(captured, chargeFacts(actions.getSession()))) {
          const read = await inTurn(() => rereadSession((run) => actions.runServerUpdate(run)), () => 'failed' as const)
          if (read === 'failed') markUnread(true) // what the form shows is not known to be the session: not payable until it is read
        }
        const now = actions.getSession()
        if (codeLostAtConfirm(captured, chargeFacts(now))) {
          takeCodeStep(codeLostStep())
          setSession(now)
          setPayError(CODE_LOST_AT_PAY)
          return
        }
      }
      if (confirmed.threw) { setPayError(CONFIRM_THREW); return }
      const result = confirmed.result
      if (result.type === 'error') {
        if (inactiveMessage(result.error.message)) { await recover(); return }
        // Stripe's own message is what the customer reads; ours only when it carries none
        setCardError(confirmErrorNote(result.error))
        return
      }
      // Paid, or being confirmed: the done page asks admin (the address says nothing). Pay stays off while the page leaves.
      leaving = true
      leaveAsPaid(captured.order?.lines ?? [], token, paidWith)
    } finally {
      clearTimeout(slowTimer)
      // The quiet line stays as long as the button says Processing... (also while the page leaves for the done page)
      if (!leaving) setStillWorking(false)
      payingRef.current = leaving
      if (!leaving) setPaying(false)
      // Not forced: it posts only when the form's address is not the one the applied answer was priced for
      if (repost && !leaving) void postAddress()
    }
  }

  // A press message goes when its reason no longer holds (the gate now passes, or would say something else: the
  // gray line beside Pay says that), and with any edit (below)
  useEffect(() => { if (pressMessage !== null && !pressMessageStands(pressMessage, firstLook())) setPressMessage(null) })
  // "Updating your order." goes when the order is settled again, whatever else Pay still waits for
  useEffect(() => { if (orderState === 'ok') setPressMessage((message) => (message === ORDER_UPDATING ? null : message)) }, [orderState])
  // Any edit says its piece: the press message goes with it
  useEffect(() => { setPressMessage(null) }, [form, email])

  // A pick's error line goes when the drawn option changes (the pick did land after all, or new offers came): N9
  useEffect(() => { setPickError(null) }, [drawnId])
  // The option drawn is not the one last picked, with nothing out (an older pick landed over a newer one): say so
  const pickHasMoved = pickMoved({ lastPickedId: lastPicked.current, drawnId, offers: ps.offers, idle: !busy && !paying })
  useEffect(() => { setChoiceNotice((notice) => (pickHasMoved ? DELIVERY_CHECK : notice === DELIVERY_CHECK ? null : notice)) }, [pickHasMoved, drawnId])

  // Offers are showing for this address but the session holds no shipping option (a rebuilt form on a session
  // that already has rates): apply the one admin named, once per set of offers. A click on any option applies it.
  const autoTried = useRef<string | null>(null)
  useEffect(() => { autoTried.current = null; markUnread(false) }, [secret]) // a new object reads its session as it loads
  useEffect(() => {
    if (!actionsReady || busy || paying || orderState !== 'ok') return
    const next = autoPickId({ settled, sessionOptionId: drawnId, offers: ps.offers, selectedId: ps.selectedId, tried: autoTried.current })
    if (!next) return
    autoTried.current = next.key
    void pick(next.id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actionsReady, busy, paying, orderState, settled, session, drawnId, ps.offers, ps.selectedId])

  // The card line also goes when the form is complete again (the change event is the first way to hear it)
  const canConfirmNow = session?.canConfirm === true
  useEffect(() => { if (canConfirmNow) setCardAgain(false) }, [canConfirmNow])

  // A decline's words go when the card is edited: Stripe's canConfirm changes from what it was once the decline settled
  // (it does not always turn off after a decline, so "canConfirm is true" is not "the card was fixed")
  const declineBaseline = useRef<boolean | null>(null)
  useEffect(() => {
    if (cardError === null) { declineBaseline.current = null; return }
    const timer = setTimeout(() => { if (declineBaseline.current === null) declineBaseline.current = entryRef.current?.session?.canConfirm ?? null }, 600)
    return () => clearTimeout(timer)
  }, [cardError])
  useEffect(() => {
    if (cardError !== null && !paying && declineBaseline.current !== null && session?.canConfirm !== undefined && session.canConfirm !== declineBaseline.current) setCardError(null)
  }, [session?.canConfirm, paying, cardError])

  // --- the cart changed while the page is open (its own controls, the drawer, another tab, a return to this tab) ---
  const markSyncFailed = (on: boolean) => { syncFailedRef.current = on; setSyncFailed(on) }
  const syncCartRef = useRef<(force?: boolean) => Promise<void>>(async () => {})

  /**
   * Reads the cart again: what the order panel and Pay show for it (orderView), and, when it is not what the
   * checkout holds, one start call after EDIT_QUIET_MS of quiet (presses are gathered, never one call per press).
   */
  const noteCart = useCallback((quiet: number = EDIT_QUIET_MS) => {
    if (linkRef.current || paidOut.current) return // a link's checkout never reads the cart; nor does a paid one on its way out
    const current = psRef.current
    const state = orderSettled({ link: linkRef.current !== null, stored: storedLines(), shown: current.phase === 'ready' ? current.start?.lines ?? null : null, syncing: syncing.current, answeredSig: lastSyncSig.current, failed: syncFailedRef.current })
    const lines = state === 'ok' ? [] : storedLines()
    setOrderView((was) => {
      if (state === 'ok') return null
      return was && was.state === state && cartSignature(was.lines) === cartSignature(lines) ? was : { state, lines }
    })
    if (syncing.current) return // the update in flight reads the cart again when it ends
    if (syncTimer.current) { clearTimeout(syncTimer.current); syncTimer.current = null }
    if (state !== 'updating') return
    syncTimer.current = setTimeout(() => void syncCartRef.current(), Math.max(quiet, syncRetryAt.current - Date.now()))
  }, [])

  const syncCart = useCallback(async (force = false) => {
    const current = psRef.current
    const asLink = linkRef.current !== null
    // A link's checkout is not the cart: it never reads or follows it (a forced send is the link's own start again)
    const stored = asLink ? [] : storedLines()
    const step = syncStep({
      link: asLink,
      force,
      ready: !!current.start && current.phase === 'ready',
      syncing: syncing.current,
      paying: payingRef.current,
      // One update of the session at a time: an address being priced, a delivery change, an email, a choice go first
      otherUpdateOut: shippingBusy.current || current.busy > 0 || sessionOut.current > 0,
      // Never beside a card form that is still loading (it would keep the old total)
      mayUpdate: mayUpdateOrder({ hasActions: actionsRef.current !== null, delivery: current.delivery, shipping: current.shipping, paymentFailed: paymentFailedRef.current }),
      stored,
      shown: current.start?.lines ?? [],
      answeredSig: lastSyncSig.current,
    })
    if (step === 'no' || !current.start) return
    if (step === 'same' || step === 'wait') { noteCart(); return } // waiting: the quiet timer asks again
    if (!asLink) lastSyncSig.current = cartSignature(stored)
    syncing.current = true
    restarts.current = 0
    setBusy(true)
    noteCart()
    // The delivery option the customer has now, by kind and name: an edit prices the delivery again (new ids, new prices)
    const live = liveFacts().optionId
    const chosen = current.delivery === 'ship' ? current.offers.find((o) => o.id === live) : undefined
    const choiceBefore = chosen ? { kind: chosen.kind, label: chosen.label } : null
    try {
      const frozen = current.start.lines
      const send = async () => {
        const built = await buildStart(current.delivery)
        return { built, done: await throughSession(() => postStart(built.request), START_RETRY) }
      }
      const judge = (kind: StartResult['kind'], retries: number) => syncOutcome({ kind, retries, link: asLink, force, canPutBack: !!replaceLines, stored: asLink ? [] : storedLines(), frozen })
      let { built, done } = await send()
      // A forced send (the repair, its Try again) gets an edit's second try, made here: an unchanged cart arms no
      // timer, and the edits' retry count is not touched by it
      if (judge(done.value.kind, 0).again === 'now') {
        await new Promise((resolve) => setTimeout(resolve, EDIT_RETRY_MS))
        ;({ built, done } = await send())
      }
      const before = { lines: current.start.lines, subtotalCents: current.start.subtotalCents }
      const typed = cardTyped.current // read before the answer is applied: a replaced session takes the old form with it
      applyStart(done.value, built.sent)
      const left = judge(done.value.kind, force ? 1 : syncRetries.current)
      if (done.value.kind === 'retry' || done.value.kind === 'invalid') lastSyncSig.current = ''
      if (left.again === 'timer') {
        // One more try on its own (the `finally` below arms it, after EDIT_RETRY_MS: the cart still differs)
        syncRetries.current += 1
        syncRetryAt.current = Date.now() + EDIT_RETRY_MS
      } else if (done.value.kind === 'retry' || done.value.kind === 'invalid') {
        // For good: the lines the checkout holds are put back in the cart as it holds them (the count goes
        // back, a removed line returns) and the page says so. Lines it does not hold (added elsewhere) stay,
        // with the line and its button as before. The next change gets its own second try again.
        syncRetries.current = 0
        syncRetryAt.current = 0
        if (left.putBack && replaceLines) {
          void replaceLines(left.putBack)
          setEditFailed(true)
        }
        if (left.failed) markSyncFailed(true)
      }
      if (done.value.kind === 'ok') {
        syncRetries.current = 0
        syncRetryAt.current = 0
        markSyncFailed(false)
        setEditFailed(false)
        const d = done.value.data
        // The delivery is priced for the new lines: by admin in this very call (the offers came with the answer),
        // or, when none came, by posting the address in the form again (the `finally` below does it)
        if (repriceAfterEdit(d)) { postedKeyRef.current = null; setPostedKey(null) }
        const notice = swallowedPressNotice(before, { lines: d.lines, subtotalCents: d.subtotalCents }, pressedAt.current, Date.now(), secretChanged(current.clientSecret, d.clientSecret))
        if (notice) setPayError(notice)
        if (cardLineAfterEdit({ formRebuilt: secretChanged(current.clientSecret, d.clientSecret), cardTyped: typed })) setCardAgain(true)
        ratesWatch.current = editMayLoseRates({ link: asLink, delivery: d.delivery, shippingBefore: current.shipping, offersInAnswer: d.options.length })
        if (d.options.length > 0) setNoRatesByEdit(false)
        // The customer's delivery choice: kept now when the new offers came with the answer, or when they come (the address post)
        if (d.delivery === 'ship' && d.options.length > 0) await keepChoice(choiceBefore, d.options, d.selectedId, current.offers.map((o) => o.id))
        else choiceWanted.current = d.delivery === 'ship' ? choiceBefore : null
      }
      pressedAt.current = null
    } finally {
      syncing.current = false
      setBusy(false)
      // A press gathered while this ran is sent next; an address typed meanwhile is priced now
      noteCart()
      const forced = addressOwed.current
      addressOwed.current = false
      addressWaiting.current = false
      void postAddress(forced)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applyStart, buildStart, noteCart, postAddress, replaceLines])
  syncCartRef.current = syncCart
  // When the last session call ends: a cart sync or an address post that waited for it takes its turn
  afterTurns.current = () => {
    noteCart()
    if (!addressWaiting.current) return
    addressWaiting.current = false
    const forced = addressOwed.current
    addressOwed.current = false
    void postAddress(forced)
  }

  // --- the form's total is not the total of what the page shows, and nothing is in flight: repair it ---
  const mismatch = ps.phase === 'ready' && actionsReady && session !== null && !matches
  const idle = !busy && !paying && orderState === 'ok'
  useEffect(() => {
    if (!mismatch) {
      healTried.current = 0
      if (healGaveUp.current) { healGaveUp.current = false; markSyncFailed(false) }
      return
    }
    const step = healStep({ mismatch, idle, tried: healTried.current })
    if (step.failed && !healGaveUp.current) { healGaveUp.current = true; markSyncFailed(true) }
    if (step.do === 'nothing') return
    const timer = setTimeout(async () => {
      const actions = actionsRef.current
      // Read again at the moment of acting: nothing may be out, no payment, no edit waiting
      if (!actions || updateOut() || payingRef.current) return
      healTried.current += 1
      if (step.do === 'reread') markUnread((await inTurn(() => rereadSession((run) => actions.runServerUpdate(run)), () => 'failed' as const)) === 'failed')
      else await syncCartRef.current(true)
      setHealTick((t) => t + 1)
    }, step.waitMs)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mismatch, idle, healTick])

  // The failure line goes when nothing is left to repair: the form's total is the page's again, the cart is the
  // checkout's, nothing is out (a send whose answer was lost had landed). After a Try again press the panel's line too.
  const failureDone = failureOver({ failed: syncFailed, sessionMatches: matches, comparable: actionsReady && session !== null && sessionComparable(sessionFacts), order: orderState, idle: !busy && !paying })
  useEffect(() => {
    if (!failureDone) return
    healGaveUp.current = false
    markSyncFailed(false)
    if (retryAsked.current) { retryAsked.current = false; setEditFailed(false) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [failureDone])

  // --- the remembered code: what `settleCode` decided above is carried out here, and only here ---
  useEffect(() => {
    // Asked again with the memory as it is now (a call of the box may have ended since the render)
    const now = settleCode(rememberedCode.current, { ...codeFacts, codeBusy: codeBusy.current })
    rememberedCode.current = now.memory
    if (now.relearned) setCodeNote(null) // the session holds the code after all: what the box said about it no longer holds
    if (now.do === 'apply' && now.code !== null) void changeCode(now.code, true)
    if (now.do === 'lost') takeCodeStep(codeLostStep())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [codeNow.do, session, actionsReady, secret])

  // The page's own controls: the cart is changed at once (the drawer and the cart icon follow, it is one cart),
  // the order panel shows the new count, and the checkout is updated by the same path as any other cart change.
  const editCart = (change: () => void) => {
    // Never while a payment is being made, never for a link (the handler must not depend on the controls being locked)
    const current = psRef.current
    if (payingRef.current || linkRef.current || !current.start || current.phase !== 'ready') return
    setPayError(null) // the customer acted: a notice has said its piece
    setChoiceNotice(null)
    setPressMessage(null)
    setEditFailed(false)
    markSyncFailed(false)
    syncRetries.current = 0
    syncRetryAt.current = 0
    change()
    noteCart()
  }
  const stepLine = (variantId: string, delta: 1 | -1) => editCart(() => {
    // The count as the cart holds it now (not as the last render drew it): two quick presses are two steps
    const now = storedLines().find((l) => l.variantId === variantId)?.quantity
    if (now === undefined) return
    const next = steppedQuantity(now, delta)
    if (next === now) return
    // Both write the stored cart before they return
    if (next === 0) void removeFromCart(variantId)
    else void updateCartItem(variantId, next)
  })
  const removeLine = (variantId: string) => editCart(() => { void removeFromCart(variantId) })

  // Any change of the cart, a new answer on the page, and the end of a payment attempt: read the cart again
  useEffect(() => { noteCart() }, [cartState.lineItems, ps.start, ps.phase, paying, noteCart])
  useEffect(() => {
    // Another tab or a return to this one: as above, and a failed update is tried again (as before)
    const onChange = () => {
      noteCart()
      // A failed update is tried again (as before); forced when the page's own repair had given up (`retryOnReturn`)
      const todo = retryOnReturn({ failed: syncFailedRef.current, gaveUp: healGaveUp.current, sinceLastMs: Date.now() - returnRetryAt.current })
      if (todo === 'force') returnRetryAt.current = Date.now()
      if (todo !== 'no') void syncCartRef.current(todo === 'force')
    }
    const onStorage = (event: StorageEvent) => { if (event.key === CART_STORAGE_KEY || event.key === null) onChange() }
    window.addEventListener('storage', onStorage)
    window.addEventListener('focus', onChange)
    document.addEventListener('visibilitychange', onChange)
    return () => {
      window.removeEventListener('storage', onStorage)
      window.removeEventListener('focus', onChange)
      document.removeEventListener('visibilitychange', onChange)
    }
  }, [noteCart])

  // --- what shows ---
  const fieldError = (key: FieldKey, problems: FieldKey[]): string | null => {
    if (ps.refused.includes(key)) return FIELD_MESSAGES[key]
    if (key === 'email' && emailRefused && emailOk) return FIELD_MESSAGES.email
    return touched.has(key) && problems.includes(key) ? FIELD_MESSAGES[key] : null
  }
  const blockRefused = ps.refused.includes('address')

  if (ps.phase === 'loading') {
    // The page's own layout at once, as placeholders; the heading above is already where it stays
    return (
      <Shell wide>
        <div aria-busy="true">
          <p role="status" className="sr-only">Loading your checkout</p>
          {/* In the gap under the heading (its own height taken back), so the placeholders do not move when it appears */}
          {loadSlow && <p aria-live="polite" className="-mt-8 mb-2 h-6 font-neue-haas text-base text-squarage-black/60">{STILL_WORKING}</p>}
          {/* One placeholder line per cart line, with a variant's line where the cart already shows one */}
          <CheckoutSkeleton link={linkPage} lines={cartState.lineItems.length > 0 ? cartState.lineItems.map(hasVariantLine) : Array.from({ length: ghostLines }, () => false)} />
        </div>
      </Shell>
    )
  }
  if (ps.phase === 'empty') {
    return (
      <Shell>
        <p className="font-neue-haas text-xl font-bold text-squarage-black">Your cart is empty.</p>
        <p className="mt-3"><Link href="/products" className="font-neue-haas text-lg text-squarage-green underline">Browse the products</Link></p>
      </Shell>
    )
  }
  const back = linkView ? (
    // A plain link: a full page load back to the link's own page, on the option the customer left
    <p className="mt-5"><a href={designHref(linkView)} className="font-neue-haas text-base text-squarage-green underline">Back to your design</a></p>
  ) : null
  if (ps.phase === 'notfound') {
    return (
      <Shell>
        <p className="font-neue-haas text-xl font-bold text-squarage-black">{payToken ? PAY_LINK_NOT_AVAILABLE : LINK_NOT_AVAILABLE}{' '}
          <Link href="/contact" target="_blank" rel="noopener" className="text-squarage-green underline">Contact us<span className="sr-only"> (opens in a new tab)</span></Link>.
        </p>
      </Shell>
    )
  }
  if (ps.phase === 'closed') {
    return (
      <Shell>
        <p className="font-neue-haas text-xl font-bold text-squarage-black">{payToken ? ORDER_ALREADY_PAID : ps.link ? LINK_PAID : 'This checkout is already paid.'}</p>
        <p className="mt-3 font-neue-haas text-lg text-squarage-black/80">If you did not get a confirmation, <Link href="/contact" className="text-squarage-green underline">contact us</Link>.</p>
      </Shell>
    )
  }
  if (ps.phase === 'unavailable' || !ps.start) {
    return (
      <Shell>
        <p className="font-neue-haas text-xl font-bold text-squarage-black">We could not load your checkout.</p>
        <p className="mt-3 font-neue-haas text-lg text-squarage-black/80">{ps.link ? 'Something went wrong on our side.' : 'Something went wrong on our side. Your cart is still here.'}</p>
        <button type="button" onClick={() => window.location.reload()} className={`mt-5 rounded-full bg-squarage-green px-6 py-3 font-neue-haas font-medium text-white ${focusRing}`}>Try again</button>
        {back}
      </Shell>
    )
  }

  // (an office order whose tax the office typed: the lines as Subtotal and the typed amount as Tax, `rowsWithTypedTax`)
  // (and an office order's pickup at a typed charge shows the charge, `rowsWithPickupCharge`)
  // (when admin charges that as a line of the session, Stripe's subtotal holds it: the Subtotal row is then the order's own)
  const sessionRows = rowsWithPickupCharge(rowsWithTypedTax(totalRows(session as never, delivery, shippingChosen, settled, session?.shipping != null), { subtotalCents: ps.start.subtotalCents, taxCents: ps.start.taxCents }), pickupChargeCents(ps.start, payToken !== null ? 'order' : 'cart'), pickupIsLine(ps.start, payToken !== null ? 'order' : 'cart') ? ps.start.subtotalCents : null)
  // While an edit of the order is being priced, no figure of the old lines
  // nor any figure of a session that does not hold what the page shows
  const rows = orderState === 'updating' || !matches ? rowsWhileOrderUpdates(sessionRows) : sessionRows
  // The lines as the cart holds them now (a pressed count shows at once); a link's lines are fixed and have no controls
  const shownLines = summaryLines(ps.start.lines, orderState === 'updating' && orderView ? orderView.lines : null)
  // Only the session's own choice is drawn selected: an option admin named but the session does not hold is applied below, never just drawn
  const chosenId = drawnId
  const showChoice = delivery === 'ship' && ps.shipping === 'offers' && !offersStale && ps.offers.length > 0
  const noRates = noRatesFace({ shipping: ps.shipping, formKey: addressComplete(form) ? addressKey(form) : null, postedKey })
  const reasonId = 'pay-reason'
  // The discount code box: a cart's checkout only, never a link's. Drawn above the totals (twice, like them: one per layout).
  const codeBox = discountBoxShown({ link: linkView !== null || ps.link }) ? (
    <div className="mb-5">
      <DiscountBox value={codeInput} onChange={(value) => { setCodeInput(value); setCodeNote(null) }} onApply={applyCode} onRemove={removeCode} applied={discount.applied} code={discount.code ?? rememberedCode.current?.code ?? null} note={codeNote} working={codeWorking} locked={paying || !actionsReady || codeNow.owed} waiting={busy} unchecked={codeNow.unchecked} hint={applyHint({ field: codeInput, applied: discount.applied, working: codeWorking, owed: codeNow.owed, unchecked: codeNow.unchecked, note: codeNote })} />
    </div>
  ) : null

  return (
    <Shell wide>
      <div className="grid gap-y-10 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-x-14">
        <div className="lg:col-start-2 lg:row-start-1">
          <div className="lg:sticky lg:top-[128px]">
            <OrderSummary
              lines={shownLines}
              notices={ps.notices}
              updating={orderState === 'updating'}
              problem={editFailed ? ORDER_UPDATE_FAILED : null}
              edit={linkView || ps.link ? undefined : { step: stepLine, remove: removeLine, locked: paying }}
              title={payToken && ps.start.number !== undefined ? `Order ${orderNumberText(ps.start.number)}` : undefined}
            />
            <div className="mt-6 hidden lg:block">{codeBox}<TotalsBlock rows={rows} /></div>
          </div>
        </div>

        <div className="lg:col-start-1 lg:row-start-1">
          {syncFailed && (
            <div role="alert" className="mb-6 rounded-xl bg-squarage-yellow/20 px-4 py-3 font-neue-haas text-base text-squarage-black">
              <p>We could not update your order. Try again.</p>
              <button type="button" onClick={() => { syncRetries.current = 0; syncRetryAt.current = 0; lastSyncSig.current = ''; healTried.current = 1; healGaveUp.current = false; retryAsked.current = true; markSyncFailed(false); void syncCart(true) }} className={`mt-2 rounded-full border border-gray-300 bg-white px-5 py-2 font-neue-haas text-base font-medium text-squarage-black hover:border-gray-400 ${focusRing}`}>Try again</button>
            </div>
          )}
          {back && <div className="-mt-3 mb-6">{back}</div>}
          {pageNotice && <p role="status" className="mb-6 rounded-xl bg-squarage-yellow/20 px-4 py-3 font-neue-haas text-base text-squarage-black">{pageNotice}</p>}
          {!linkView && !payToken ? (
            <Step title="Delivery" id="step-delivery">
              <Segmented
                label="Delivery or pickup"
                value={delivery}
                onChange={(v) => void changeDelivery(v as Delivery)}
                disabled={paying}
                options={[{ value: 'ship', label: 'Deliver' }, { value: 'pickup', label: 'Pick up in Los Angeles' }]}
              />
            </Step>
          ) : delivery === 'pickup' ? (
            // A link with no delivery (an invoice), or an office order to pick up: no choice to make, no address
            <Step title="Delivery" id="step-delivery">
              <p className="font-neue-haas text-base text-squarage-black">{PICKUP_WORDS}</p>
            </Step>
          ) : null}

          <Step title="Contact" id="step-contact">
            <div className="grid gap-4 md:grid-cols-2">
              <div className="md:col-span-2">
                <TextField ref={setField('email')} label="Email" type="email" inputMode="email" autoComplete="email" name="email" value={email} maxLength={320}
                  onChange={(v) => { setEmail(v); emailRef.current = v; setEmailRefused(false); setPayError(null) }}
                  onBlur={() => { setTouched((t) => new Set(t).add('email')); void syncEmail() }}
                  error={fieldError('email', contactProblems)} locked={paying} />
              </div>
              {/* (with no phone beside it, an office order's name takes the row) */}
              {contactFields.name && <div className={contactFields.phone ? 'contents' : 'md:col-span-2'}><TextField ref={setField('name')} label="Full name" autoComplete="name" name="name" value={form.name}
                onChange={(v) => edit({ name: v })} onBlur={() => flushAddress('name')} error={fieldError('name', contactProblems)} locked={paying} /></div>}
              {contactFields.phone && <TextField ref={setField('phone')} label="Phone" optional type="tel" inputMode="tel" autoComplete="tel" name="phone" value={form.phone} maxLength={30}
                onChange={(v) => edit({ phone: v })} onBlur={() => flushAddress('phone')} error={fieldError('phone', contactProblems)} locked={paying} />}
            </div>
          </Step>

          {delivery === 'ship' && (
            <Step title="Address" id="step-address">
              <fieldset ref={addressBox} className="min-w-0">
                <legend className="sr-only">Shipping address</legend>
                {blockRefused && <p role="alert" className="mb-4 font-neue-haas text-base text-squarage-red">{ADDRESS_REFUSED}</p>}
                <div className="grid gap-4 md:grid-cols-6">
                  <div className="md:col-span-6">
                    <TextField ref={setField('line1')} label="Address" autoComplete="shipping address-line1" name="address-line1" value={form.line1}
                      onChange={(v) => edit({ line1: v })} onBlur={() => flushAddress('line1')} error={fieldError('line1', addressProblemsNow)} locked={paying} />
                  </div>
                  <div className="md:col-span-6">
                    <TextField label="Apartment, suite, etc." optional autoComplete="shipping address-line2" name="address-line2" value={form.line2}
                      onChange={(v) => edit({ line2: v })} onBlur={() => flushAddress()} error={fieldError('line2', addressProblemsNow)} locked={paying} />
                  </div>
                  <div className="md:col-span-3">
                    <TextField ref={setField('city')} label="City" autoComplete="shipping address-level2" name="city" value={form.city} maxLength={100}
                      onChange={(v) => edit({ city: v })} onBlur={() => flushAddress('city')} error={fieldError('city', addressProblemsNow)} locked={paying} />
                  </div>
                  <div className="md:col-span-2" onFocus={() => { stateChosen.current = false }}>
                    <StateSelect ref={setField('state') as never} value={form.state}
                      onChange={(v) => { stateChosen.current = document.activeElement === fieldRefs.current.state; edit({ state: v }); setTouched((t) => new Set(t).add('state')) }}
                      onBlur={() => { editedAt.current = Date.now(); flushAddress('state') }} error={fieldError('state', addressProblemsNow)} locked={paying} />
                  </div>
                  <div className="md:col-span-1">
                    <TextField ref={setField('postal_code')} label="ZIP" inputMode="numeric" autoComplete="shipping postal-code" name="postal-code" value={form.postal_code} maxLength={10}
                      onChange={(v) => edit({ postal_code: v })} onBlur={() => flushAddress('postal_code')} error={fieldError('postal_code', addressProblemsNow)} locked={paying} />
                  </div>
                </div>
                <p className="mt-4 font-neue-haas text-sm text-gray-500">We ship within the 50 US states and DC.</p>
              </fieldset>
            </Step>
          )}

          {delivery === 'ship' && (ps.shipping === 'working' || ps.shipping === 'failed' || showChoice) && (
            <Step title="Delivery choice" id="step-choice">
              {ps.shipping === 'failed' ? (
                <div role="alert">
                  <p className="font-neue-haas text-base text-squarage-black">{DELIVERY_FAILED}</p>
                  <button type="button" onClick={() => { shippingRetries.current = 0; void postAddress(true) }} className={`mt-3 rounded-full border border-gray-300 bg-white px-5 py-2 font-neue-haas text-base font-medium text-squarage-black hover:border-gray-400 ${focusRing}`}>Try again</button>
                </div>
              ) : ps.shipping === 'working' || offersStale || orderState === 'updating' ? (
                // Also while an edit of the order is priced: the offers on screen were for the old lines, so none is shown
                <p aria-live="polite" className="font-neue-haas text-base text-squarage-black/70">Finding delivery options...</p>
              ) : (
                <>
                  <DeliveryChoice offers={ps.offers} chosenId={chosenId} onPick={(id) => { setChoiceNotice(null); void pick(id) }} error={pickError} locked={paying} />
                  {/* After an edit of the order: what became of the delivery choice, until the customer chooses or edits again */}
                  <p role="status" className="mt-3 font-neue-haas text-sm text-squarage-black/70 empty:hidden">{choiceNotice ?? ''}</p>
                </>
              )}
            </Step>
          )}

          {/* "No rates" is said for the address in the form only: one changed since is being asked, and its answer wins */}
          {delivery === 'ship' && noRates === 'finding' && (
            <Step title="Delivery choice" id="step-choice">
              <p aria-live="polite" className="font-neue-haas text-base text-squarage-black/70">Finding delivery options...</p>
            </Step>
          )}
          {delivery === 'ship' && noRates === 'said' && (
            <Step title="Delivery choice" id="step-choice">
              <p role="alert" className="font-neue-haas text-base text-squarage-black">
                {noRatesByEdit ? NO_RATES_FOR_QUANTITY[0] : <>We couldn&apos;t price shipping to this address.{' '}</>}
                <Link href="/contact" target="_blank" rel="noopener" className="text-squarage-green underline">{noRatesByEdit ? NO_RATES_FOR_QUANTITY[1] : 'Contact us'}<span className="sr-only"> (opens in a new tab)</span></Link>.
              </p>
            </Step>
          )}

          <div className="mt-9 lg:hidden">{codeBox}<TotalsBlock rows={rows} /></div>

          {showPayment && (
            <Step title="Payment" id="step-payment">
              {paymentFailed && (
                <div role="alert" className="mb-3">
                  <p className="font-neue-haas text-base text-squarage-black">We could not load the payment form. Try again.</p>
                  <button type="button" onClick={() => { loadFailures.current = 0; setPaymentFailed(false); setLoadTick((t) => t + 1) }} className={`mt-3 rounded-full border border-gray-300 bg-white px-5 py-2 font-neue-haas text-base font-medium text-squarage-black hover:border-gray-400 ${focusRing}`}>Try again</button>
                </div>
              )}
              {/* An edit replaced the session and the typed card went with it: said until the customer types */}
              {cardAgain && !paymentFailed && <p role="status" className="mb-3 font-neue-haas text-sm text-squarage-black/70">{CARD_AGAIN}</p>}
              <div className="relative">
                {!formInPlace && !paymentFailed && <GhostPayment className="absolute inset-x-0 top-0" />}
                <div ref={setContainer} className="relative min-h-[120px]" />
              </div>
              {/* Stripe's own badge (served from /public, never hotlinked), unaltered, fixed size so nothing shifts */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/images/powered-by-stripe.svg" alt="Powered by Stripe" width={115} height={26} loading="lazy" decoding="async" className="mx-auto mt-4 block h-[22px] w-[97px] md:mx-0 md:h-[26px] md:w-[115px]" />
            </Step>
          )}

          {view.show && (
            <div className="mt-6">
              <button
                type="button"
                onClick={() => void pay()}
                // aria-disabled, not disabled, on purpose: a press must still reach pay(), which refuses it and says why
                // (pay() gates on the address last priced, the form's state and the card, read fresh at the press)
                aria-disabled={!view.enabled || paying}
                aria-describedby={reasonId}
                className={`w-full rounded-full px-6 py-4 font-neue-haas text-xl font-bold text-white transition-colors duration-200 ${focusRing} ${view.enabled && !paying ? 'bg-squarage-green hover:bg-squarage-green/90' : 'cursor-not-allowed bg-gray-300'}`}
              >
                {paying ? 'Processing...' : view.label}
              </button>
              <p id={reasonId} aria-live="polite" className="mt-3 min-h-[1.5rem] text-center font-neue-haas text-sm text-squarage-black/70">
                {!view.enabled ? view.reason : ''}
              </p>
              <p aria-live="polite" className="text-center font-neue-haas text-sm text-squarage-black/60 empty:hidden">{paying && stillWorking ? STILL_WORKING : ''}</p>
              <p role="alert" className="mt-2 text-center font-neue-haas text-base text-squarage-red empty:hidden">{cardError ?? pressMessage ?? payError ?? ''}</p>
            </div>
          )}

          <div className="mt-6 space-y-2 text-center font-neue-haas text-sm text-squarage-black/60">
            <p>{secureCheckoutLabel()}</p>
            <p>
              <Link href="/customer-service?doc=return-policy" className="underline">Returns</Link>
              {' and '}
              <Link href="/customer-service?doc=shipping-policy" className="underline">shipping policy</Link>
            </p>
          </div>
        </div>
      </div>
    </Shell>
  )
}

/** Whether a cart line shows a variant's name under its title (the same rule the order panel uses). */
const hasVariantLine = (item: unknown): boolean => {
  const title = (item as { variant?: { title?: string } } | null)?.variant?.title
  return typeof title === 'string' && title !== '' && title !== 'Default Title'
}

// One frame for every state of the page, so the heading is in its final place from the first paint:
// the loading placeholders, the checkout and a short message (empty cart, could not load) all sit under
// the same "Checkout". A message keeps a readable line length (`wide` off).
function Shell({ children, wide = false }: { children: React.ReactNode; wide?: boolean }) {
  return (
    <main className="min-h-[100dvh] bg-cream pt-[60px] md:pt-[90px] lg:pt-[98px]">
      <div className="mx-auto max-w-6xl px-4 py-8 md:px-8 md:py-12">
        <h1 className="mb-8 font-neue-haas text-3xl font-bold text-squarage-black md:text-4xl">Checkout</h1>
        {wide ? children : <div className="max-w-xl">{children}</div>}
      </div>
    </main>
  )
}

