// A discount code that arrives in an address (`?discount=<code>`, the welcome email's link). Admin mode only.
// Pure: no window, no React. Checked by scripts/verifyAnalyticsAddress.ts.
//
// The code must never reach an analytics tool, and the tools read the page address themselves (Google's
// tag also reports the address it saw BEFORE a `history.replaceState`, as the referrer of the next one).
// So the parameter is taken off the address by a small script in the document's <head>. The browser runs
// it when it reads the head, before it reads the body, and React cannot start a page before the body's
// own data has been read (Next sends it in scripts at the end of the body; its router takes the address
// from the window then). Every analytics tool is put in the page by a React effect, after that. Next's
// own metas, preloads, stylesheet and chunk scripts come before this script in the head it serves: none
// of them is a tool, and none reports an address. The script keeps the code in
// sessionStorage (this tab only) for the checkout's "Discount code" field to start with; the checkout drops
// it once a code has been applied. The script applies nothing.
//
// `safeAnalyticsAddress` (lib/analyticsAddress.ts) takes the parameter out as well, for every address the
// site itself hands to a tool: the second line, should an address ever still hold one.

export const DISCOUNT_PARAM = 'discount'
/** sessionStorage: the code that arrived in the address, for the checkout's field, until a code is applied there. */
export const ARRIVED_CODE_KEY = 'squarage_discount_arrival'

const keyOf = (part: string): string => {
  const eq = part.indexOf('=')
  const raw = eq < 0 ? part : part.slice(0, eq)
  try { return decodeURIComponent(raw.replace(/\+/g, ' ')).toLowerCase() } catch { return raw.toLowerCase() }
}
const valueOf = (part: string): string => {
  const eq = part.indexOf('=')
  const raw = eq < 0 ? '' : part.slice(eq + 1)
  try { return decodeURIComponent(raw.replace(/\+/g, ' ')) } catch { return raw }
}

/**
 * An address without its `discount` parameter, and the parameter's (first) value. Every other character
 * of the address is left exactly as it was: the path, the other parameters in their order and spelling,
 * the fragment. An address with no such parameter comes back as the same string, with `code` null.
 */
export function takeDiscount(address: string): { address: string; code: string | null } {
  const hashAt = address.indexOf('#')
  const hash = hashAt < 0 ? '' : address.slice(hashAt)
  const rest = hashAt < 0 ? address : address.slice(0, hashAt)
  const queryAt = rest.indexOf('?')
  if (queryAt < 0) return { address, code: null }
  const parts = rest.slice(queryAt + 1).split('&')
  const kept = parts.filter((part) => keyOf(part) !== DISCOUNT_PARAM)
  if (kept.length === parts.length) return { address, code: null }
  const first = parts.find((part) => keyOf(part) === DISCOUNT_PARAM) as string
  return { address: `${rest.slice(0, queryAt)}${kept.length > 0 ? `?${kept.join('&')}` : ''}${hash}`, code: valueOf(first) }
}

/**
 * The script for the document's <head> (plain ES5, no dependency: it runs before anything else exists).
 * It does what `takeDiscount` does to the page's own address with `history.replaceState`, FIRST, then keeps
 * a code of a plain shape (the same shape as `prefillCode` in lib/checkoutPage.ts) in sessionStorage.
 * A failure of the storage leaves the address clean all the same. It writes nothing else and calls nothing.
 * The text holds no "<" (every comparison is written with ">"), so it can never end the script element or
 * open a comment in the page it is written into.
 */
export const DISCOUNT_ARRIVAL_SCRIPT = [
  '(function(){try{',
  'var l=window.location,s=l.search;if(!s||2>s.length)return;',
  'var p=s.slice(1).split("&"),k=[],c=null,i,e,n,v;',
  'for(i=0;p.length>i;i++){',
  'e=p[i].indexOf("=");n=0>e?p[i]:p[i].slice(0,e);',
  'try{n=decodeURIComponent(n.replace(/\\+/g," "))}catch(x){}',
  `if(n.toLowerCase()==="${DISCOUNT_PARAM}"){`,
  'if(c===null){v=0>e?"":p[i].slice(e+1);try{v=decodeURIComponent(v.replace(/\\+/g," "))}catch(x){}c=v}',
  '}else{k.push(p[i])}',
  '}',
  'if(k.length===p.length)return;',
  'window.history.replaceState(window.history.state,"",l.pathname+(k.length?"?"+k.join("&"):"")+l.hash);',
  'c=c.replace(/^\\s+|\\s+$/g,"");',
  `if(/^[A-Za-z0-9_-]{1,64}$/.test(c)&&c.toUpperCase()!=="PENDING"){try{window.sessionStorage.setItem("${ARRIVED_CODE_KEY}",c)}catch(x){}}`,
  '}catch(x){}})()',
].join('')
