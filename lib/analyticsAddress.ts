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
//
// Every other address comes back exactly as it was given. A full address keeps its origin; a path
// stays a path.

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
  return null
}

/** The address with a token in it taken out, or the same address when it holds none. Never throws. */
export function safeAnalyticsAddress(address: string): string {
  try {
    const absolute = /^[a-z][a-z0-9+.-]*:\/\//i.test(address)
    const url = new URL(address, BASE)
    const safe = scrubbed(url.pathname, url.searchParams)
    if (safe === null) return address
    return absolute ? `${url.origin}${safe}` : safe
  } catch {
    // Not an address we can read: send nothing that could hold a token
    return '/'
  }
}

/** True when the address holds a token (so it was changed). The browser pixel stays off such a page. */
export function addressHoldsToken(address: string): boolean {
  return safeAnalyticsAddress(address) !== address
}
