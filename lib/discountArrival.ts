// A discount code that arrives in an address: `#discount=<code>` (the welcome email's link from now on: a
// fragment is never sent to a server, so the code is in no request, no Referer and no page data of Next's)
// or `?discount=<code>` (the older emails' form, which keeps working). Admin mode only.
// Pure: no window, no React. Checked by scripts/verifyAnalyticsAddress.ts.
//
// The code must never reach an analytics tool, and the tools read the page address themselves (Google's
// tag also reports the address it saw BEFORE a `history.replaceState`, as the referrer of the next one).
// So the parameter is taken off the address (query and fragment alike, at the same moment) by a small
// script in the document's <head>. The browser runs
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

/** One part of an address (a query or a fragment, without its mark) without its `discount` parts. */
function takeFrom(part: string): { found: boolean; kept: string[]; code: string | null } {
  const parts = part.split('&')
  const kept = parts.filter((one) => keyOf(one) !== DISCOUNT_PARAM)
  const first = parts.find((one) => keyOf(one) === DISCOUNT_PARAM)
  return { found: first !== undefined, kept, code: first === undefined ? null : valueOf(first) }
}

/**
 * An address without its `discount` parameter, and the parameter's (first) value. The parameter is looked
 * for in the query (`?discount=<code>`) and in the fragment (`#discount=<code>`, read as `&`-separated
 * parts like a query); it is taken out of both, and the query's value goes first. Every other character
 * of the address is left exactly as it was: the path, the other parameters in their order and spelling,
 * the other parts of the fragment. A query or a fragment left with nothing loses its mark. An address
 * with no such parameter comes back as the same string, with `code` null.
 */
export function takeDiscount(address: string): { address: string; code: string | null } {
  const hashAt = address.indexOf('#')
  const hash = hashAt < 0 ? '' : address.slice(hashAt)
  const rest = hashAt < 0 ? address : address.slice(0, hashAt)
  const queryAt = rest.indexOf('?')
  const query = queryAt < 0 ? '' : rest.slice(queryAt)
  const path = queryAt < 0 ? rest : rest.slice(0, queryAt)
  const q = query.length > 1 ? takeFrom(query.slice(1)) : { found: false, kept: [], code: null }
  const h = hash.length > 1 ? takeFrom(hash.slice(1)) : { found: false, kept: [], code: null }
  if (!q.found && !h.found) return { address, code: null }
  const part = (mark: string, was: string, taken: { found: boolean; kept: string[] }) => (taken.found ? (taken.kept.length > 0 ? `${mark}${taken.kept.join('&')}` : '') : was)
  return { address: `${path}${part('?', query, q)}${part('#', hash, h)}`, code: q.found ? q.code : h.code }
}

/**
 * The script for the document's <head> (plain ES5, no dependency: it runs before anything else exists).
 * It does what `takeDiscount` does to the page's own address (the query and the fragment, in one
 * `history.replaceState`), FIRST, then keeps a code of a plain shape (the same shape as `prefillCode` in
 * lib/checkoutPage.ts) in sessionStorage. A failure of the storage leaves the address clean all the same.
 * It writes nothing else and calls nothing.
 * A fragment can also change with NO page load (the link opened in a tab that already shows that very
 * page), and then the tools are already there. The browser fires `popstate` and then `hashchange`, and the
 * tools listen to `popstate` and wrap `history.pushState` / `replaceState`. So the script:
 *  - listens for both events as CAPTURE listeners. At the event's only target (the page's global object),
 *    capture listeners run before the others, and each kind runs in the order it was registered; this script registers when
 *    the head is read, before any tool is in the page, so it runs before every other listener of the two
 *    events, however that one was registered;
 *  - cleans the address with the browser's OWN `replaceState`, kept when the head was read, so no wrapper
 *    is entered while the address still holds the code; only then does it call the page's present
 *    `history.replaceState` with the same clean address (Next's router follows it; a tool's wrapper sees a
 *    clean address before and after). At the page's load the two are the same function: one call.
 * What this cannot reach: a reader that does not wait for those events. The Navigation API's `navigate`
 * and `currententrychange` events come before `popstate` (the first one before the address has changed,
 * with the new address in it), and a timer that reads `location` could run in between if a browser fires
 * `popstate` late. Neither Google's tag nor Meta's pixel is known to read the address that way.
 * The text holds no "<" (every comparison is written with ">"), so it can never end the script element or
 * open a comment in the page it is written into.
 */
export const DISCOUNT_ARRIVAL_SCRIPT = [
  // H, R: the history and the browser's own replaceState, kept now, before anything can have wrapped it
  '(function(){var H,R,r;try{H=window.history;R=H.replaceState}catch(x){}r=function(){try{',
  'var l=window.location,c=null,d=0,q,h,u;',
  // t: one part of the address (with its mark) without its discount parts; the first value found is kept in c
  'var t=function(s,m){',
  'if(!s||2>s.length)return s;',
  'var p=s.slice(1).split("&"),k=[],f=0,i,e,n,v;',
  'for(i=0;p.length>i;i++){',
  'e=p[i].indexOf("=");n=0>e?p[i]:p[i].slice(0,e);',
  'try{n=decodeURIComponent(n.replace(/\\+/g," "))}catch(x){}',
  `if(n.toLowerCase()==="${DISCOUNT_PARAM}"){`,
  'f=1;d=1;',
  'if(c===null){v=0>e?"":p[i].slice(e+1);try{v=decodeURIComponent(v.replace(/\\+/g," "))}catch(x){}c=v}',
  '}else{k.push(p[i])}',
  '}',
  'return f?(k.length?m+k.join("&"):""):s};',
  'q=t(l.search,"?");h=t(l.hash,"#");',
  // the address is cleaned by the browser's own call; then the page's present one (Next's, round it the tools') is told the clean address
  'if(!d)return;u=l.pathname+q+h;',
  'R.call(H,H.state,"",u);',
  'try{if(H.replaceState!==R)H.replaceState(H.state,"",u)}catch(x){}',
  'c=c.replace(/^\\s+|\\s+$/g,"");',
  `if(/^[A-Za-z0-9_-]{1,64}$/.test(c)&&c.toUpperCase()!=="PENDING"){try{window.sessionStorage.setItem("${ARRIVED_CODE_KEY}",c)}catch(x){}}`,
  '}catch(x){}};',
  // now, and again when only the fragment changes (no page is loaded then, so no head is read again)
  'r();try{window.addEventListener("popstate",r,true);window.addEventListener("hashchange",r,true)}catch(x){}',
  '})()',
].join('')
