'use client'

// The browser half of Stripe's custom checkout, kept OUTSIDE React's render on purpose.
//
// One checkout object per client secret, held in a module-level map: React's strict mode runs
// effects twice, and two objects made for one secret do not share state (a server update seen by
// one is invisible to the other). A second Payment Element on one object throws, so
// `getPaymentElement() ?? createPaymentElement()` is the only way one is made, and an effect's
// cleanup only unmounts it. An object is destroyed only when its secret is replaced.
//
// Stripe.js comes from js.stripe.com at run time (the `pure` loader: nothing loads until this is
// called, and only on the checkout page), never bundled. The publishable key arrives in the
// start answer, so it can never disagree with admin's mode. A client secret is never logged,
// stored, or put in an address here.
import { loadStripe } from '@stripe/stripe-js/pure'
import type {
  Appearance,
  Stripe,
  StripeCheckoutElementsSdk,
  StripeCheckoutLoadActionsResult,
  StripeCheckoutSession,
  StripePaymentElement,
} from '@stripe/stripe-js'

export type CheckoutEntry = {
  checkout: StripeCheckoutElementsSdk
  /** loadActions() is called once per object: every caller gets the same promise. */
  loaded: Promise<StripeCheckoutLoadActionsResult>
  session: StripeCheckoutSession | null
  listeners: Set<(session: StripeCheckoutSession) => void>
}

const stripes = new Map<string, Promise<Stripe | null>>()
const entries = new Map<string, CheckoutEntry>()

/** Stripe's object for a publishable key; loads Stripe.js on the first call. The developer pill is off. */
export function stripeFor(publishableKey: string): Promise<Stripe | null> {
  let promise = stripes.get(publishableKey)
  if (!promise) {
    promise = loadStripe(publishableKey, { developerTools: { assistant: { enabled: false } } })
    stripes.set(publishableKey, promise)
    // A script that failed to load is not kept: the next call asks again
    promise.catch(() => { if (stripes.get(publishableKey) === promise) stripes.delete(publishableKey) })
  }
  return promise
}

// The site's own look: cream and white, the green, Neue Haas, 12px corners, thin gray lines.
// The card fields use the font stack below: Stripe's frame is another origin and /fonts is not
// served with CORS headers, so the site's own face would not load there. No `fonts` are offered.
function appearance(): Appearance {
  return {
    theme: 'flat',
    variables: {
      colorPrimary: '#4A9B4E',
      colorBackground: '#ffffff',
      colorText: '#333333',
      colorDanger: '#b3261e',
      borderRadius: '12px',
      fontFamily: "neue-haas-grotesk, 'Helvetica Neue', Helvetica, Arial, sans-serif",
      fontSizeBase: '16px',
    },
    rules: {
      '.Input': { border: '1px solid #d9d4cc', boxShadow: 'none' },
      '.Tab': { border: '1px solid #d9d4cc', boxShadow: 'none' },
      '.Label': { color: '#6b655d' },
    },
  }
}

/**
 * The one checkout object for this client secret: the existing one, or a new one made now.
 * `email` seeds the new object only (after a reload or a new secret the SDK starts with none);
 * `defaultValues.shippingAddress` is never given (it breaks a server-only checkout).
 */
export function checkoutEntry(stripe: Stripe, clientSecret: string, email: string | null): CheckoutEntry {
  const existing = entries.get(clientSecret)
  if (existing) return existing
  const checkout = stripe.initCheckoutElementsSdk({
    clientSecret,
    elementsOptions: { appearance: appearance() },
    ...(email ? { defaultValues: { email } } : {}),
  })
  const entry: CheckoutEntry = { checkout, loaded: checkout.loadActions(), session: null, listeners: new Set() }
  checkout.on('change', (session) => {
    entry.session = session
    entry.listeners.forEach((listener) => listener(session))
  })
  entries.set(clientSecret, entry)
  return entry
}

/**
 * Puts the payment fields in `container`. The cleanup unmounts them and keeps the object.
 * `onInput` hears only whether the fields hold anything (never what) and which payment method is chosen: the element's own change event.
 */
export function mountPayment(entry: CheckoutEntry, container: HTMLElement, onInput?: (empty: boolean, method?: string) => void): () => void {
  const element: StripePaymentElement =
    entry.checkout.getPaymentElement() ?? entry.checkout.createPaymentElement({ layout: 'accordion', wallets: { link: 'never' } })
  // (`method`: the chosen payment method's type, its name only, e.g. `card` or `us_bank_account`; never a value of a field)
  const heard = (event: { empty: boolean; value?: { type?: string } }) => onInput?.(event.empty, typeof event.value?.type === 'string' ? event.value.type : undefined)
  if (onInput) element.on('change', heard)
  element.mount(container)
  return () => {
    try {
      if (onInput) element.off('change', heard)
      element.unmount()
    } catch {
      // already gone
    }
  }
}

/** The secret was replaced (the delivery changed, or shipping could not be priced): this object is done. */
export function dropEntry(clientSecret: string): void {
  const entry = entries.get(clientSecret)
  if (!entry) return
  entries.delete(clientSecret)
  entry.listeners.clear()
  try {
    entry.checkout.getPaymentElement()?.destroy()
  } catch {
    // already gone
  }
}

/** Forget a loaded or failed Stripe.js for this key, so the next call loads it again. */
export function forgetStripe(publishableKey: string): void {
  stripes.delete(publishableKey)
}

/** Whether an object is already held for this secret (a Back navigation remounts the page onto it). */
export const hasEntry = (clientSecret: string) => entries.has(clientSecret)
