// A page address made safe to hand to an analytics tool (Meta's browser pixel and its relay's
// `event_source_url`, Google Analytics, Clarity). Pure: no window, no React. Checked by
// scripts/verifyAnalyticsAddress.ts.
//
// A status token (an order, a done page) and a custom link's token are bearers: whoever holds one
// sees an order or can pay a link. The tools must never receive them.
//
//   /checkout?link=<token>&option=<n>  ->  /checkout?link=[link]&option=<n>
//   /checkout/done?t=<token>           ->  /checkout/done
//   /order/<token>                     ->  /order/[order]
//   /custom/<token> (and ?option=)     ->  /custom/[link]
//   /pay/<token>                       ->  /pay/[link]       (an office order's payment link)
//
// Every other address comes back exactly as it was given. All of it applies in admin mode only. A full address keeps its origin; a path
// stays a path.
//
// A discount code is not a bearer, but it is the customer's and the tools have no use for it: an
// address that still holds `?discount=<code>` or `#discount=<code>` leaves without that parameter, every
// other character as given. (The page's own address loses it before any tool is loaded: lib/discountArrival.ts.)
//
//   /collections?discount=<code>&x=1   ->  /collections?x=1
import { takeDiscount } from './discountArrival'

export const LINK_PLACEHOLDER = '[link]'
export const ORDER_PLACEHOLDER = '[order]'

const BASE = 'https://address.invalid'

function scrubbed(pathname: string, search: URLSearchParams): string | null {
  const path = pathname.replace(/\/+$/, '') || '/'
  if (path === '/checkout') {
    if (!search.has('link')) return null
    const option = search.get('option')
    return `/checkout?link=${LINK_PLACEHOLDER}${option !== null && /^\d{1,3}$/.test(option) ? `&option=${option}` : ''}`
  }
  if (path === '/checkout/done') return search.size === 0 ? null : '/checkout/done'
  if (/^\/order\/[^/]+/.test(path)) return `/order/${ORDER_PLACEHOLDER}`
  if (/^\/custom\/[^/]+/.test(path)) return `/custom/${LINK_PLACEHOLDER}`
  if (/^\/pay\/[^/]+/.test(path)) return `/pay/${LINK_PLACEHOLDER}`
  return null
}

/**
 * The scrubber is for the admin-mode site only. With the catalog switch unset (Shopify) every
 * function here returns its input untouched and blocks nothing: tracking is exactly as it was.
 * The switch is inlined at build, like `catalogSource()`.
 */
export const scrubbingEnabled = (): boolean => process.env.NEXT_PUBLIC_CATALOG_SOURCE === 'admin'

/** The address with a token in it taken out, or the same address when it holds none. Never throws. */
export function safeAnalyticsAddress(address: string, enabled: boolean = scrubbingEnabled()): string {
  if (!enabled) return address
  try {
    const absolute = /^[a-z][a-z0-9+.-]*:\/\//i.test(address)
    const url = new URL(address, BASE)
    const safe = scrubbed(url.pathname, url.searchParams)
    // No token: the address as given, but for a discount code (the token forms above hold no parameter of the page's own)
    if (safe === null) return takeDiscount(address).address
    return absolute ? `${url.origin}${safe}` : safe
  } catch {
    // Not an address we can read: send nothing that could hold a token
    return '/'
  }
}

/** True when the address holds a token or a discount code (so it was changed). Such a page is one of those `recordingBlocked` names. */
export function addressHoldsToken(address: string, enabled: boolean = scrubbingEnabled()): boolean {
  return safeAnalyticsAddress(address, enabled) !== address
}

/**
 * A referrer as an analytics tool may receive it: a token address leaves as its placeholder form;
 * an empty referrer, an outside one and an ordinary page of this site come back as given.
 */
export function safeReferrer(referrer: string, enabled: boolean = scrubbingEnabled()): string {
  return referrer === '' ? '' : safeAnalyticsAddress(referrer, enabled)
}

/**
 * Pages where Clarity is never loaded and the Meta browser pixel never loads: a token page, and
 * every checkout, order and payment-link page whether or not it holds a token (no session recording of a payment
 * form or an order, and no pixel beside the customer's name, email, phone and address fields).
 * Admin mode only: false everywhere with the switch unset.
 */
export function recordingBlocked(address: string, enabled: boolean = scrubbingEnabled()): boolean {
  if (!enabled) return false
  if (addressHoldsToken(address, true)) return true
  try {
    const path = new URL(address, BASE).pathname
    return /^\/(checkout|order|pay)(\/|$)/.test(path)
  } catch {
    return true
  }
}

/** The referrer policy token pages and the checkout ask for: `origin` in admin mode (never `same-origin`, which would hand the next page this address), nothing otherwise. */
export function tokenPageReferrer(enabled: boolean = scrubbingEnabled()): 'origin' | undefined {
  return enabled ? 'origin' : undefined
}

/**
 * What Google Analytics is told about this page beyond its defaults: the scrubbed address on a
 * token page, and the scrubbed referrer when there is one. Nothing at all with the switch unset.
 */
export function gaPageParams(href: string, referrer: string, enabled: boolean = scrubbingEnabled()): Record<string, string> {
  if (!enabled) return {}
  const out: Record<string, string> = {}
  if (addressHoldsToken(href, true)) {
    const safe = safeAnalyticsAddress(href, true)
    out.page_location = safe
    out.page_path = safe.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]+/i, '')
  }
  if (referrer !== '') out.page_referrer = safeReferrer(referrer, true)
  return out
}
