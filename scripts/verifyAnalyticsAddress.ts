// Checks for the analytics address scrubber (lib/analyticsAddress.ts), and that every place the
// site hands a page address to Meta, Google Analytics or Clarity uses it.
//
// Usage: npx tsx scripts/verifyAnalyticsAddress.ts
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { addressHoldsToken as holds, gaPageParams, recordingBlocked, safeAnalyticsAddress, safeReferrer, tokenPageReferrer } from '../lib/analyticsAddress'
import { fullLoadTarget, type ClickFacts } from '../lib/fullLoadExit'
import { ARRIVED_CODE_KEY, DISCOUNT_ARRIVAL_SCRIPT, DISCOUNT_PARAM, takeDiscount } from '../lib/discountArrival'
import { prefillCode } from '../lib/checkoutPage'

// Every check below runs in admin mode unless it says otherwise: the functions take the switch as an argument
const safe = (a: string) => safeAnalyticsAddress(a, true)
const addressHoldsToken = (a: string) => holds(a, true)

let checks = 0
let failures = 0
function check(name: string, ok: boolean, detail?: string) {
  checks++
  if (!ok) {
    failures++
    console.log(`  FAIL ${name}${detail ? `: ${detail}` : ''}`)
  }
}

const T = 'abcdefghijklmnopqrstuvwxyz012345'
const H = 'https://www.squarage.com'

const cases: [string, string][] = [
  [`/checkout?link=${T}&option=2`, '/checkout?link=[link]&option=2'],
  [`/checkout?option=2&link=${T}`, '/checkout?link=[link]&option=2'],
  [`/checkout?link=${T}`, '/checkout?link=[link]'],
  [`/checkout/?link=${T}`, '/checkout?link=[link]'],
  [`/checkout?link=${T}&option=x%20y`, '/checkout?link=[link]'],
  [`/checkout?link=${T}&option=2&utm=1`, '/checkout?link=[link]&option=2'],
  [`/checkout/done?t=${T}`, '/checkout/done'],
  [`/checkout/done/?t=${T}&x=1`, '/checkout/done'],
  [`/order/${T}`, '/order/[order]'],
  [`/order/${T}/`, '/order/[order]'],
  [`/order/${T}?x=1#top`, '/order/[order]'],
  [`/custom/${T}`, '/custom/[link]'],
  [`/custom/${T}?option=3`, '/custom/[link]'],
  [`${H}/custom/${T}?option=3`, `${H}/custom/[link]`],
  [`${H}/checkout/done?t=${T}`, `${H}/checkout/done`],
  [`${H}/order/${T}`, `${H}/order/[order]`],
  [`http://127.0.0.1:3000/checkout?link=${T}&option=1`, 'http://127.0.0.1:3000/checkout?link=[link]&option=1'],
]
for (const [input, want] of cases) check(`${input.replace(T, '<token>')} -> ${want}`, safe(input) === want, safe(input))

// addresses with no token come back exactly as given
const same2 = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const same = ['/', '/products', '/products/the-harper?color=blue', '/checkout', '/checkout?foo=1', '/checkout/done', '/custom', '/custom/', '/collections/warped/designer', '/customer-service?doc=return-policy', `${H}/`, `${H}/products?x=1#a`, '/orders', '/ordering/x', '/customs/x', '/checkout-extra?link=1']
for (const input of same) check(`unchanged: ${input}`, safe(input) === input, safe(input))

check('no token survives any scrubbed address', cases.every(([input]) => !safe(input).includes(T)))
check('a scrubbed address is stable', cases.every(([input]) => safe(safe(input)) === safe(input)))
check('addressHoldsToken: a token page', addressHoldsToken(`/order/${T}`) && addressHoldsToken(`/checkout/done?t=${T}`) && addressHoldsToken(`/custom/${T}`) && addressHoldsToken(`/checkout?link=${T}`))
check('addressHoldsToken: an ordinary page', !addressHoldsToken('/products') && !addressHoldsToken('/checkout') && !addressHoldsToken('/checkout/done'))
check('an unreadable address gives nothing that could hold a token', safe('http://[bad') === '/')

// where the site hands an address to a tool
const read = (f: string) => readFileSync(join(__dirname, '..', f), 'utf8')
check('Meta relay: the browser sends the scrubbed address', /eventSourceUrl:\s*safeAnalyticsAddress\(window\.location\.href\)/.test(read('lib/metaPixel.ts')))
check('Meta server: event_source_url is scrubbed in one place', /event_source_url:\s*safeAnalyticsAddress\(eventSourceUrl\)/.test(read('lib/metaCapi.ts')))
// The Meta browser pixel never loads on a checkout or order page in admin mode, token or not: it shares the page with the
// customer's name, email, phone and address fields, and Meta's automatic advanced matching reads form fields. The rule is
// Clarity's (recordingBlocked). The relay still sends the events. With the switch unset recordingBlocked is false everywhere.
check('the pixel stays off every page where recording is blocked (a token page, and /checkout and /order without one)', /if \(recordingBlocked\(window\.location\.href\)\) return false/.test(read('lib/metaPixel.ts')) && /if \(!recordingBlocked\(window\.location\.href\)\) \{\s*if \(!initMetaPixel\(\)\) return\s*window\.fbq\?\.\('consent', 'grant'\)/.test(read('components/MetaPixel.tsx')) && !/addressHoldsToken/.test(read('lib/metaPixel.ts')) && !/addressHoldsToken/.test(read('components/MetaPixel.tsx')))
check('the pixel: blocked on the cart\'s /checkout and on the done page in admin mode; with the switch unset on no page at all (Shopify mode as live)', recordingBlocked('https://www.squarage.com/checkout', true) && recordingBlocked('https://www.squarage.com/checkout/done', true) && !recordingBlocked('https://www.squarage.com/products', true) && ['/checkout', '/checkout/done', `/order/${T}`, `/custom/${T}`, `/checkout?link=${T}`, '/products', '/'].every((a) => !recordingBlocked(`https://www.squarage.com${a}`, false)))
check('the pixel: the relay half of an event is sent whether or not the browser half is (trackMetaEvent)', /const browserHalf = initMetaPixel\(\)\s*const eventId = generateMetaEventId\(\)\s*if \(browserHalf\) window\.fbq\?\.\('track', eventName, customData, \{ eventID: eventId \}\)\s*try \{\s*fetch\('\/api\/meta-events'/.test(read('lib/metaPixel.ts')))
check('the pure files use no window or React', !/\bwindow\b|from 'react'/.test(read('lib/analyticsAddress.ts').replace(/\/\/.*$/gm, '')) && !/\bwindow\b|from 'react'/.test(read('lib/fullLoadExit.ts').replace(/\/\/.*$/gm, '')))

// Shopify mode (the switch unset): every function returns its input unchanged, for every address
{
  const every = [...cases.map(([i]) => i), ...same, `/custom/${T}`, `/custom/${T}?option=2`, `${H}/custom/${T}`, `/order/${T}`, `/checkout/done?t=${T}`, `/checkout?link=${T}`, 'http://[bad', '']
  check('switch unset: safeAnalyticsAddress returns its input for every address, /custom/<token> included', every.every((a) => safeAnalyticsAddress(a, false) === a))
  check('switch unset: nothing holds a token and nothing is blocked from recording', every.every((a) => !holds(a, false) && !recordingBlocked(a, false)))
  check('switch unset: referrers come back as given', every.every((a) => safeReferrer(a, false) === a))
  check('the default is read from the switch (unset in this script, so off)', safeAnalyticsAddress(`/custom/${T}`) === `/custom/${T}`)
}

// Referrers (admin mode): a token address leaves as its placeholder; others are left alone
{
  const r = (a: string) => safeReferrer(a, true)
  check('referrer: each token shape is scrubbed', r(`${H}/checkout/done?t=${T}`) === `${H}/checkout/done` && r(`${H}/order/${T}`) === `${H}/order/[order]` && r(`${H}/custom/${T}?option=2`) === `${H}/custom/[link]` && r(`${H}/checkout?link=${T}&option=1`) === `${H}/checkout?link=[link]&option=1`)
  check('referrer: a normal page and an outside page are left alone', r(`${H}/products/the-harper?x=1`) === `${H}/products/the-harper?x=1` && r('https://www.google.com/search?q=squarage') === 'https://www.google.com/search?q=squarage')
  check('referrer: empty stays empty', r('') === '')
  check('referrer: an outside address that looks like a token path is scrubbed too (never worse)', !r(`https://mail.example/order/${T}`).includes(T))
}

// Clarity is never loaded on a checkout or order page, token or not (admin mode); other pages are not blocked
{
  const b = (a: string) => recordingBlocked(a, true)
  check('recording blocked: /checkout, /checkout/done, /order/x, /checkout?link=, /custom/<token>', ['/checkout', '/checkout/', '/checkout/done', '/checkout/done?t=x', `/order/${T}`, `/checkout?link=${T}`, `/custom/${T}`].every(b))
  check('recording not blocked: ordinary pages, /custom, /orders, /checkout-extra', ['/', '/products', '/custom', '/orders', '/checkout-extra', '/collections/warped/designer'].every((a) => !b(a)))
}

// Every way out of a token page is a full load
{
  const base: ClickFacts = { href: `${H}/products`, origin: H, current: `${H}/order/${T}`, button: 0, modifiers: false, defaultPrevented: false, target: null, download: false }
  check('exit: a plain same-site link becomes a full load', fullLoadTarget(base) === `${H}/products`)
  check('exit: header, footer and cart links (same-site, any path) too', [`${H}/`, `${H}/contact`, `${H}/customer-service?doc=return-policy`, `${H}/checkout`].every((href) => fullLoadTarget({ ...base, href }) === href))
  check('exit: modified clicks, other buttons, new tabs, downloads, handled clicks are left alone', [{ modifiers: true }, { button: 1 }, { target: '_blank' }, { download: true }, { defaultPrevented: true }].every((o) => fullLoadTarget({ ...base, ...o }) === null))
  check('exit: an outside link and a non-link click are left alone', fullLoadTarget({ ...base, href: 'https://www.google.com/' }) === null && fullLoadTarget({ ...base, href: null }) === null)
  check('exit: an in-page anchor is left alone, a hash on another page is not', fullLoadTarget({ ...base, href: `${base.current}#top` }) === null && fullLoadTarget({ ...base, href: `${H}/contact#form` }) === `${H}/contact#form`)
  check('exit: mailto and javascript links are left alone', fullLoadTarget({ ...base, href: 'mailto:a@b.co' }) === null && fullLoadTarget({ ...base, href: 'javascript:void(0)' }) === null)
  check('exit: _self counts as same tab', fullLoadTarget({ ...base, target: '_self' }) === `${H}/products`)
}

// Metadata and wiring
// Behaviour: what the pages ask for and what GA is told
check('referrer policy: origin in admin mode (never same-origin), nothing otherwise', tokenPageReferrer(true) === 'origin' && tokenPageReferrer(false) === undefined)
check('the three pages take their referrer policy from it', ['app/checkout/layout.tsx', 'app/order/[token]/page.tsx', 'app/custom/[token]/page.tsx'].every((f) => /referrer: tokenPageReferrer\(\)/.test(read(f))))
{
  const g = (href: string, ref: string, on = true) => gaPageParams(href, ref, on)
  check('GA: a token page gets the scrubbed location and path', same2(g(`${H}/order/${T}`, ''), { page_location: `${H}/order/[order]`, page_path: '/order/[order]' }) && same2(g(`${H}/checkout?link=${T}&option=2`, ''), { page_location: `${H}/checkout?link=[link]&option=2`, page_path: '/checkout?link=[link]&option=2' }))
  check('GA: a token referrer is scrubbed, an ordinary one passes, none adds nothing', g(`${H}/products`, `${H}/checkout/done?t=${T}`).page_referrer === `${H}/checkout/done` && g(`${H}/products`, 'https://www.google.com/').page_referrer === 'https://www.google.com/' && same2(g(`${H}/products`, ''), {}))
  check('GA: a token page reached from a token page has both scrubbed and no token anywhere', !JSON.stringify(g(`${H}/checkout/done?t=${T}`, `${H}/checkout?link=${T}`)).includes(T))
  check('GA: with the switch unset nothing is added for any address or referrer', same2(g(`${H}/order/${T}`, `${H}/custom/${T}`, false), {}))
  check('GA: a revert of the scrub would show: the params never carry the raw address', !JSON.stringify(g(`${H}/custom/${T}?option=1`, `${H}/order/${T}`)).includes(T))
}
check('Clarity is gated by recordingBlocked and the GA config by gaPageParams', /!noRecording/.test(read('components/ConsentAwareAnalytics.tsx')) && /gaPageParams\(window\.location\.href, document\.referrer\)/.test(read('components/ConsentAwareAnalytics.tsx')))
check('the exits act wherever recording is blocked (plain /checkout too), not only on token pages', /recordingBlocked\(window\.location\.href\)/.test(read('components/FullLoadExits.tsx')) && !/addressHoldsToken\(window/.test(read('components/FullLoadExits.tsx')) && recordingBlocked('/checkout', true) && recordingBlocked('/checkout/', true) && !recordingBlocked('/products', true))
check('the empty-cart drawer leaves a blocked page by a full load', /recordingBlocked\(window\.location\.href\)\) window\.location\.assign/.test(read('components/CartDrawer.tsx')))
check('a link page keeps its ?option replaceState only with the switch unset (admin mode: GA would send the token as dl and dr)', /if \(!scrubbingEnabled\(\)\) window\.history\.replaceState\(null, '', `\?option=\$\{n\}`\)/.test(read('components/shelf/SharedDesignView.tsx')))
check('the GA parameters are JSON with < escaped', /replace\(\/<\/g, '\\\\u003c'\)/.test(read('components/ConsentAwareAnalytics.tsx')))
check('FullLoadExits is mounted only in admin mode', /catalogSource\(\) === 'admin' && <FullLoadExits \/>/.test(read('components/LayoutWrapper.tsx')))
check('the Clarity effect depends on the path only in admin mode (unset: runs on consent changes only, as at ee08c5a)', /scrubbingEnabled\(\) \? pathname : null/.test(read('components/ConsentAwareAnalytics.tsx')))
check('Permissions-Policy: payment() everywhere, payment for Stripe only on /checkout and an office order\'s /pay/<token> in admin mode', /payment=\(\)'/.test(read('next.config.js')) && /\? \[\.\.\.\['\/checkout\/:path\*', '\/pay\/:token'\]\.map\(\(source\) => \(\{\s*source,\s*headers: \[\{\s*key: 'Permissions-Policy',/.test(read('next.config.js')) && (read('next.config.js').match(/payment=\(self /g) ?? []).length === 1 && /NEXT_PUBLIC_CATALOG_SOURCE === 'admin'/.test(read('next.config.js')))

// --- the response headers of token pages (next.config.js): admin mode adds them, the switch unset leaves the config as live ---
// The page's own <meta name="referrer"> and robots tag are streamed late by Next (after </head>); the response header is there first.
{
  type Header = { key: string; value: string }
  type Rule = { source: string; headers: Header[] }
  const { pathToRegexp } = require('next/dist/compiled/path-to-regexp') as { pathToRegexp: (source: string) => RegExp }
  const rulesFor = async (mode: string | undefined): Promise<Rule[]> => {
    const before = process.env.NEXT_PUBLIC_CATALOG_SOURCE
    if (mode === undefined) delete process.env.NEXT_PUBLIC_CATALOG_SOURCE
    else process.env.NEXT_PUBLIC_CATALOG_SOURCE = mode
    try {
      const file = require.resolve('../next.config.js')
      delete require.cache[file]
      return await (require(file) as { headers: () => Promise<Rule[]> }).headers()
    } finally {
      if (before === undefined) delete process.env.NEXT_PUBLIC_CATALOG_SOURCE
      else process.env.NEXT_PUBLIC_CATALOG_SOURCE = before
      delete require.cache[require.resolve('../next.config.js')]
    }
  }
  // Next's rule: where two rules set the same key for a path, the later rule wins
  const sent = (rules: Rule[], path: string): Record<string, string> => {
    const out: Record<string, string> = {}
    for (const rule of rules) if (pathToRegexp(rule.source).test(path)) for (const h of rule.headers) out[h.key] = h.value
    return out
  }
  const GLOBAL: Header[] = [
    { key: 'X-DNS-Prefetch-Control', value: 'on' },
    { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'Referrer-Policy', value: 'origin-when-cross-origin' },
    { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
    { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  ]
  const CACHE: Header[] = [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }]
  const LIVE: Rule[] = [{ source: '/:path*', headers: GLOBAL }, { source: '/fonts/:path*', headers: CACHE }, { source: '/images/:path*', headers: CACHE }]
  const tokenPaths = ['/checkout', '/checkout/done', `/order/${T}`, `/custom/${T}`]
  const others = ['/', '/products', '/custom', '/customer-service', '/collections/warped/designer', '/orders', '/checkout-extra']
  ;(async () => {
    const [unset, shopify, admin] = [await rulesFor(undefined), await rulesFor('shopify'), await rulesFor('admin')]
    check('headers, switch unset: the whole list is exactly what is live (three rules, no X-Robots-Tag, one Referrer-Policy)', same2(unset, LIVE) && same2(shopify, LIVE))
    check('headers, switch unset: a token page is sent what every page is sent', [...tokenPaths, ...others].every((path) => same2(sent(unset, path), sent(LIVE, '/'))))
    check('headers, admin mode: /checkout, the done page, an order and a link are sent Referrer-Policy: origin and X-Robots-Tag: noindex, nofollow', tokenPaths.every((path) => sent(admin, path)['Referrer-Policy'] === 'origin' && sent(admin, path)['X-Robots-Tag'] === 'noindex, nofollow'), JSON.stringify(tokenPaths.map((path) => [sent(admin, path)['Referrer-Policy'], sent(admin, path)['X-Robots-Tag']])))
    check('headers, admin mode: no other page is touched (the plain /custom page, in the sitemap, stays indexable)', others.every((path) => same2(sent(admin, path), sent(LIVE, '/'))))
    check('headers, admin mode: the other headers of those pages stay, and only /checkout gets payment for Stripe', tokenPaths.every((path) => ['X-Frame-Options', 'X-Content-Type-Options', 'Cross-Origin-Opener-Policy', 'X-DNS-Prefetch-Control'].every((key) => sent(admin, path)[key] === sent(LIVE, '/')[key])) && /payment=\(self /.test(sent(admin, '/checkout')['Permissions-Policy']) && /payment=\(self /.test(sent(admin, '/checkout/done')['Permissions-Policy']) && sent(admin, `/order/${T}`)['Permissions-Policy'] === sent(LIVE, '/')['Permissions-Policy'] && sent(admin, `/custom/${T}`)['Permissions-Policy'] === sent(LIVE, '/')['Permissions-Policy'])
    finish()
  })()
}

// --- a discount code in the address (`?discount=<code>`, the welcome email's link): admin mode only ---
{
  const C = 'WELCOME10-ABC123'
  // the pure half: the address without the parameter, every other character as given
  const taken: [string, string, string | null][] = [
    [`/collections?discount=${C}`, '/collections', C],
    [`/collections?discount=${C}&utm_source=mail`, '/collections?utm_source=mail', C],
    [`/collections?utm_source=mail&discount=${C}#top`, '/collections?utm_source=mail#top', C],
    [`/products/the-harper?color=blue&discount=${C}&x=a%20b+c`, '/products/the-harper?color=blue&x=a%20b+c', C],
    [`${H}/?discount=${C}`, `${H}/`, C],
    [`${H}/collections?a=1&discount=${C}&b=2#f?discount=no`, `${H}/collections?a=1&b=2#f?discount=no`, C],
    [`/checkout?discount=${C}`, '/checkout', C],
    [`/?Discount=${C}`, '/', C],
    [`/?DISCOUNT=${C}`, '/', C],
    [`/?%64iscount=${C}`, '/', C],
    [`/?discount=${C}&discount=SECOND`, '/', C],
    ['/?discount', '/', ''],
    ['/?discount=', '/', ''],
    ['/?discount=a%20b', '/', 'a b'],
    ['/?discount=a+b', '/', 'a b'],
    ['/?discount=%E0%A4%A', '/', '%E0%A4%A'],
    // M4: the same in the fragment (the email link's form from now on): never sent to a server
    [`/collections#discount=${C}`, '/collections', C],
    [`/#discount=${C}`, '/', C],
    [`${H}/#discount=${C}`, `${H}/`, C],
    [`${H}/collections?utm_source=mail&x=a%20b+c#discount=${C}`, `${H}/collections?utm_source=mail&x=a%20b+c`, C],
    [`/collections?x=1#top&discount=${C}`, '/collections?x=1#top', C],
    [`/collections#discount=${C}&section=2`, '/collections#section=2', C],
    [`/collections#a=1&discount=${C}&b=2`, '/collections#a=1&b=2', C],
    [`/checkout#discount=${C}`, '/checkout', C],
    [`/#Discount=${C}`, '/', C],
    [`/#%64iscount=${C}`, '/', C],
    [`/#discount=${C}&discount=SECOND`, '/', C],
    [`/?discount=${C}#discount=OTHER`, '/', C],
    [`/?x=1#discount=${C}?y=2`, '/?x=1', `${C}?y=2`],
    ['/collections?x=1#discount', '/collections?x=1', ''],
    ['/#discount=', '/', ''],
    ['/#discount=a%20b', '/', 'a b'],
  ]
  for (const [input, address, code] of taken) check(`discount: ${input.replace(C, '<code>')} -> ${address}`, same2(takeDiscount(input), { address, code }), JSON.stringify(takeDiscount(input)))
  const untouched = ['/', '/collections', '/collections?x=1', '/products?discounts=1', '/products?my_discount=1', '/products?x=discount', '/products#top', '/products#discounts=1', '/products#my_discount=1', '/products#x=discount', '/products#', `${H}/a?b=c%20d&e=+f#g`, '', '?', '/?&&x=1&']
  check('discount: an address with no such parameter comes back as the very same string', untouched.every((a) => takeDiscount(a).address === a && takeDiscount(a).code === null))
  check('discount: the parameter\'s name is the email link\'s', DISCOUNT_PARAM === 'discount')

  // every address the site hands to a tool (the second line)
  check('discount: the relay\'s address, the GA location and a referrer leave without the code, other parameters as given', safe(`${H}/collections?discount=${C}&utm_source=mail`) === `${H}/collections?utm_source=mail` && safe(`/collections?discount=${C}`) === '/collections' && safeReferrer(`${H}/collections?discount=${C}`, true) === `${H}/collections` && same2(gaPageParams(`${H}/collections?discount=${C}&x=1`, `${H}/?discount=${C}`, true), { page_location: `${H}/collections?x=1`, page_path: '/collections?x=1', page_referrer: `${H}/` }))
  check('discount: a token address with a code in it leaves as its token form (no code either)', [`/checkout?link=${T}&option=2&discount=${C}`, `/checkout/done?discount=${C}`, `/checkout/done?t=${T}&discount=${C}`, `/order/${T}?discount=${C}`, `/custom/${T}?discount=${C}`, `/checkout?link=${T}&option=2#discount=${C}`, `/checkout/done?t=${T}#discount=${C}`, `/order/${T}#discount=${C}`, `/custom/${T}#discount=${C}`].every((a) => !safe(a).includes(C) && !safe(a).includes(T) && !/discount/.test(safe(a))))
  check('discount: no code survives any scrubbed address, and scrubbing is stable', taken.every(([input]) => !safe(input).toLowerCase().includes(C.toLowerCase()) && safe(safe(input)) === safe(input)))
  check('discount: an address that still holds one is treated like a token page (no browser pixel, no recording) until it is clean', addressHoldsToken(`/collections?discount=${C}`) && recordingBlocked(`/collections?discount=${C}`, true) && addressHoldsToken(`/collections#discount=${C}`) && recordingBlocked(`/collections#discount=${C}`, true) && !addressHoldsToken('/collections#top') && !addressHoldsToken('/collections') && !recordingBlocked('/collections', true))
  check('discount: with the switch unset every function returns such an address untouched (Shopify mode is as it was)', taken.every(([input]) => safeAnalyticsAddress(input, false) === input && !holds(input, false) && !recordingBlocked(input, false) && safeReferrer(input, false) === input) && same2(gaPageParams(`${H}/collections?discount=${C}`, `${H}/?discount=${C}`, false), {}))

  // the script that takes it off the page's own address: run here against a stand-in for the window
  const arrive = (pathname: string, search: string, hash = '', o: { state?: unknown; storageThrows?: boolean; noStorage?: boolean; noListeners?: boolean } = {}) => {
    const replaced: unknown[][] = []
    const stored: Record<string, string> = {}
    const order: string[] = []
    const listeners: [string, () => void, boolean][] = []
    const location = { pathname, search, hash }
    // the browser's own replaceState: it is what moves the address
    const history: { state: unknown; replaceState: (...args: unknown[]) => void } = {
      state: o.state ?? null,
      replaceState: (...args: unknown[]) => {
        order.push('replace')
        replaced.push(args)
        const url = String(args[2])
        const hashAt = url.indexOf('#')
        const rest = hashAt < 0 ? url : url.slice(0, hashAt)
        const queryAt = rest.indexOf('?')
        location.pathname = queryAt < 0 ? rest : rest.slice(0, queryAt)
        location.search = queryAt < 0 ? '' : rest.slice(queryAt)
        location.hash = hashAt < 0 ? '' : url.slice(hashAt)
      },
    }
    const window: Record<string, unknown> = { location, history }
    if (!o.noListeners) window.addEventListener = (type: string, listener: () => void, capture?: boolean) => { listeners.push([type, listener, capture === true]) }
    // an event of the window, as the DOM delivers it at its target: capture listeners first, each kind in the order it was registered
    const fire = (type: string) => { for (const capture of [true, false]) for (const [t, listener, c] of [...listeners]) if (t === type && c === capture) listener() }
    if (!o.noStorage) window.sessionStorage = { setItem: (key: string, value: string) => { order.push('store'); if (o.storageThrows) throw new Error('blocked'); stored[key] = value } }
    let threw = false
    try { runInNewContext(DISCOUNT_ARRIVAL_SCRIPT, { window }) } catch { threw = true }
    return { replaced, stored, order, threw, listeners, location, history, window, fire }
  }
  check('script: it takes the code off the address with history.replaceState, keeping the path, the other parameters, the fragment and the history state', (() => { const state = { some: 'state' }; const r = arrive('/collections', `?utm_source=mail&discount=${C}&x=a%20b`, '#top', { state }); return !r.threw && r.replaced.length === 1 && r.replaced[0][0] === state && r.replaced[0][1] === '' && r.replaced[0][2] === '/collections?utm_source=mail&x=a%20b#top' })())
  check('script (M4): a code in the fragment is taken off the same way and at the same moment: one replaceState, the query and the other parts of the fragment kept, then the code kept', (() => { const state = { some: 'state' }; const only = arrive('/collections', '?utm_source=mail&x=a%20b', `#discount=${C}`, { state }); const among = arrive('/collections', '', `#top&discount=${C}&section=2`); const both = arrive('/', `?discount=${C}&x=1`, '#discount=OTHER&top'); return !only.threw && only.replaced.length === 1 && only.replaced[0][0] === state && only.replaced[0][2] === '/collections?utm_source=mail&x=a%20b' && same2(only.order, ['replace', 'store']) && same2(only.stored, { [ARRIVED_CODE_KEY]: C }) && among.replaced.length === 1 && among.replaced[0][2] === '/collections#top&section=2' && same2(among.stored, { [ARRIVED_CODE_KEY]: C }) && both.replaced.length === 1 && both.replaced[0][2] === '/?x=1#top' && same2(both.stored, { [ARRIVED_CODE_KEY]: C }) })())
  check('script (M4): a fragment can change with no page load (the link opened in a tab that already shows that page): the script listens for it and cleans the address the same way, once', (() => { const r = arrive('/collections', '?x=1', ''); const none = arrive('/collections', '', `#discount=${C}`, { noListeners: true }); const count = () => r.replaced.length; if (r.threw || count() !== 0) return false; r.location.hash = `#top&discount=${C}`; r.fire('hashchange'); const once = count() === 1 && r.replaced[0][2] === '/collections?x=1#top' && same2(r.stored, { [ARRIVED_CODE_KEY]: C }); r.location.hash = '#top'; r.fire('hashchange'); r.fire('popstate'); return once && count() === 1 && !none.threw && none.replaced.length === 1 && none.replaced[0][2] === '/collections' })())
  // N1: on such a change the browser fires popstate BEFORE hashchange, and the tools listen to popstate and wrap the history calls
  check('script (N1): it listens for popstate as well as hashchange, with the same function, both as capture listeners (at the window, capture listeners run before the others, each kind in the order registered: this script is first of all)', (() => { const r = arrive('/collections', '?x=1', ''); return same2(r.listeners.map(([type, , capture]) => [type, capture]), [['popstate', true], ['hashchange', true]]) && r.listeners[0][1] === r.listeners[1][1] })())
  {
    // a page with its tools loaded: a wrapper round history.replaceState (as GA's, Meta's and Next's are) and listeners registered after the script's
    const loaded = (o: { wrapperThrows?: boolean } = {}) => {
      const r = arrive('/collections', '?x=1', '')
      const seen: string[] = []
      const address = () => `${r.location.pathname}${r.location.search}${r.location.hash}`
      const native = r.history.replaceState
      r.history.replaceState = (...args: unknown[]) => { seen.push(`wrapper ${address()}`); if (o.wrapperThrows) throw new Error('a tool failed'); native(...args); seen.push(`wrapped ${address()}`) }
      const add = r.window.addEventListener as (type: string, listener: () => void, capture?: boolean) => void
      add('popstate', () => seen.push(`popstate, capture ${address()}`), true)
      add('popstate', () => seen.push(`popstate ${address()}`))
      add('hashchange', () => seen.push(`hashchange ${address()}`))
      r.location.hash = `#top&discount=${C}` // the fragment changes, no page is loaded
      r.fire('popstate')
      r.fire('hashchange')
      return { r, seen }
    }
    const { r, seen } = loaded()
    check('script (N1): with the tools loaded, none of them reads the code: the address is clean before their popstate listeners run (capture ones too), before their hashchange listeners, and before a wrapper round replaceState is entered', seen.length === 5 && seen.every((line) => !line.includes(C) && line.endsWith(' /collections?x=1#top')) && same2(seen.map((line) => line.split(' /')[0]), ['wrapper', 'wrapped', 'popstate, capture', 'popstate', 'hashchange']), JSON.stringify(seen).split(C).join('<code>'))
    check('script (N1): the browser\'s own replaceState, kept from the head, cleans the address first; only then is the page\'s present one called with the same clean address, so the router follows (and it is called once, not again on hashchange)', r.replaced.length === 2 && r.replaced.every((args) => args[2] === '/collections?x=1#top') && same2(r.stored, { [ARRIVED_CODE_KEY]: C }) && same2(r.order, ['replace', 'replace', 'store']))
    const broken = loaded({ wrapperThrows: true })
    check('script (N1): a tool\'s wrapper that throws changes nothing: the address is clean and the code is kept', !broken.r.threw && broken.r.replaced.length === 1 && broken.r.replaced[0][2] === '/collections?x=1#top' && same2(broken.r.stored, { [ARRIVED_CODE_KEY]: C }) && broken.seen.every((line) => !line.includes(C)))
    const atLoad = arrive('/collections', '?x=1', `#discount=${C}`)
    check('script (N1): at the page\'s load nothing has wrapped the call yet: one replaceState, as before', atLoad.replaced.length === 1 && same2(atLoad.order, ['replace', 'store']))
  }
  check('fragment (M4): a code in the fragment is in nothing a server is sent: not the request\'s path and query (what Next puts in its page data), not a Referer', (() => { const u = new URL(`${H}/collections?utm_source=mail#discount=${C}`); return !(u.pathname + u.search).includes(C) && !u.href.split('#')[0].includes(C) && u.hash === `#discount=${C}` && takeDiscount(u.href).address === `${H}/collections?utm_source=mail` })())
  check('script: it does to the page\'s address exactly what the pure function does, for every case above', taken.filter(([input]) => input.startsWith('/')).every(([input, address, code]) => { const hashAt = input.indexOf('#'); const hash = hashAt < 0 ? '' : input.slice(hashAt); const rest = hashAt < 0 ? input : input.slice(0, hashAt); const queryAt = rest.indexOf('?'); const r = arrive(queryAt < 0 ? rest : rest.slice(0, queryAt), queryAt < 0 ? '' : rest.slice(queryAt), hash); const kept = prefillCode(code); return !r.threw && r.replaced.length === 1 && r.replaced[0][2] === address && same2(r.stored, kept === null ? {} : { [ARRIVED_CODE_KEY]: kept }) }))
  check('script: an address with no code is not touched at all: no replaceState, nothing stored', [['/collections', '', ''], ['/collections', '?', '#top'], ['/collections', '?x=1&y=2', '#top'], ['/products', '?discounts=1&my_discount=2', '#discounts=1&my_discount=2'], ['/', '?x=discount', '#x=discount'], ['/', '', '#'], ['/', '?x=1', '#f?discount=no']].every(([path, search, hash]) => { const r = arrive(path, search, hash); return !r.threw && r.replaced.length === 0 && Object.keys(r.stored).length === 0 }))
  check('script: the address is cleaned FIRST, then the code is kept: storage that is blocked or missing leaves the address clean all the same', (() => { const ok = arrive('/collections', `?discount=${C}`); const blocked = arrive('/collections', `?discount=${C}`, '', { storageThrows: true }); const none = arrive('/collections', `?discount=${C}`, '', { noStorage: true }); return same2(ok.order, ['replace', 'store']) && !blocked.threw && blocked.replaced.length === 1 && blocked.replaced[0][2] === '/collections' && !none.threw && none.replaced.length === 1 })())
  check('script: it keeps the code under the key the checkout\'s field reads, and only a code of the plain shape the field accepts', (() => { const raws = [C, 'spring_5', ` ${C} `, 'PENDING', 'pending', '', 'a b', '<script>alert(1)</script>', 'a&b', 'x'.repeat(64), 'x'.repeat(65), 'caf\u00e9', '"quoted"']; return raws.every((raw) => { const r = arrive('/', `?discount=${encodeURIComponent(raw)}`); const want = prefillCode(raw); return r.replaced.length === 1 && r.replaced[0][2] === '/' && same2(r.stored, want === null ? {} : { [ARRIVED_CODE_KEY]: want }) }) && same2(arrive('/', `?discount=${C}`).stored, { squarage_discount_arrival: C }) })())
  check('script: plain old JavaScript that can sit in a page as it is: no arrow, let, const or template; no "<"; one statement', !/=>|\blet\b|\bconst\b|`|</.test(DISCOUNT_ARRIVAL_SCRIPT) && /^\(function\(\)\{var H,R,r;try\{H=window\.history;R=H\.replaceState\}catch\(x\)\{\}r=function\(\)\{try\{[\s\S]*\}catch\(x\)\{\}\};r\(\);try\{window\.addEventListener\("popstate",r,true\);window\.addEventListener\("hashchange",r,true\)\}catch\(x\)\{\}\}\)\(\)$/.test(DISCOUNT_ARRIVAL_SCRIPT) && DISCOUNT_ARRIVAL_SCRIPT.length < 1200 && (DISCOUNT_ARRIVAL_SCRIPT.match(/l\.(search|hash)/g) ?? []).sort().join() === 'l.hash,l.search')
  check('script: it reads the address, replaces it and writes one storage key: it calls nothing else (no network, no log, no cookie, no document)', !/fetch|XMLHttpRequest|sendBeacon|console|document|cookie|localStorage|eval|import|src=|\.href|\.assign|pushState/.test(DISCOUNT_ARRIVAL_SCRIPT) && (DISCOUNT_ARRIVAL_SCRIPT.match(/window\.[a-zA-Z]+/g) ?? []).every((name) => ['window.location', 'window.history', 'window.sessionStorage', 'window.addEventListener'].includes(name)) && (DISCOUNT_ARRIVAL_SCRIPT.match(/addEventListener\(/g) ?? []).length === 2 && (DISCOUNT_ARRIVAL_SCRIPT.match(/setItem\(/g) ?? []).length === 1 && (DISCOUNT_ARRIVAL_SCRIPT.match(/replaceState\(/g) ?? []).length === 1 && (DISCOUNT_ARRIVAL_SCRIPT.match(/R\.call\(/g) ?? []).length === 1 && DISCOUNT_ARRIVAL_SCRIPT.indexOf('R.call(H,H.state,"",u)') !== -1 && DISCOUNT_ARRIVAL_SCRIPT.indexOf('R.call(H,H.state,"",u)') === DISCOUNT_ARRIVAL_SCRIPT.indexOf('if(!d)return;u=l.pathname+q+h;') + 'if(!d)return;u=l.pathname+q+h;'.length)

  // where it runs: first in the document's head, in admin mode only, and before any tool can exist
  const layout = read('app/layout.tsx')
  check('layout: the script is rendered only in admin mode (with the switch unset the head is as it was)', (layout.match(/DISCOUNT_ARRIVAL_SCRIPT/g) ?? []).length === 2 && /\{scrubbingEnabled\(\) && <script id="discount-arrival" dangerouslySetInnerHTML=\{\{ __html: DISCOUNT_ARRIVAL_SCRIPT \}\} \/>\}/.test(layout))
  check('layout: it is the first thing the layout puts in the head, and the head closes before the body opens (Next adds its own metas, preloads, stylesheet and chunks above it: none is a tool)', (() => { const head = layout.slice(layout.indexOf('<head>') + '<head>'.length, layout.indexOf('</head>')).replace(/\{\/\*[\s\S]*?\*\/\}/g, '').trim(); return head.startsWith('{scrubbingEnabled() && <script id="discount-arrival"') && layout.indexOf('</head>') < layout.indexOf('<body') })())
  check('layout: no other script in the document runs with the page: the head holds only this one and JSON-LD data', (() => { const head = layout.slice(layout.indexOf('<head>'), layout.indexOf('</head>')); return (head.match(/<script/g) ?? []).length === 1 && !/<Script|next\/script/.test(layout) && /type="application\/ld\+json"/.test(read('components/StructuredData.tsx')) })())
  // Every analytics tool is put in the page by a React effect, after hydration: none is in the HTML the browser reads first
  const walk = (dir: string): string[] => readdirSync(join(__dirname, '..', dir)).flatMap((name) => { const rel = `${dir}/${name}`; return statSync(join(__dirname, '..', rel)).isDirectory() ? walk(rel) : /\.tsx?$/.test(name) ? [rel] : [] })
  const sources = [...walk('app'), ...walk('components'), ...walk('context'), ...walk('lib')]
  check('order: no script is loaded before the page is interactive, and next/script is used in one place only (Google\'s tag, after hydration)', sources.length > 100 && sources.every((f) => !/beforeInteractive/.test(read(f))) && same2(sources.filter((f) => /from 'next\/script'/.test(read(f))), ['components/ConsentAwareAnalytics.tsx']) && (read('components/ConsentAwareAnalytics.tsx').match(/strategy="afterInteractive"/g) ?? []).length === 2)
  check('order: Google\'s tag is rendered only after a first effect has run, twice over (the wrapper\'s and its own)', /const \[mounted, setMounted\] = useState\(false\)\s*useEffect\(\(\) => \{\s*setMounted\(true\)\s*\}, \[\]\)[\s\S]{0,200}if \(!mounted\) \{\s*return null/.test(read('components/CookieConsentWrapper.tsx')) && /if \(!mounted \|\| ANALYTICS_OFF\) \{\s*return null/.test(read('components/ConsentAwareAnalytics.tsx')))
  check('order: the Meta pixel and Clarity are created inside effects, and the pixel\'s script only by initMetaPixel', (() => { const pixel = read('components/MetaPixel.tsx'); const lib = read('lib/metaPixel.ts'); const ga = read('components/ConsentAwareAnalytics.tsx'); return /useEffect\(\(\) => \{\s*if \(!META_PIXEL_ID\) return[\s\S]*initMetaPixel\(\)[\s\S]*\}, \[hasMarketingConsent, pathname\]\)/.test(pixel) && (lib.match(/connect\.facebook\.net/g) ?? []).length === 1 && lib.indexOf('connect.facebook.net') > lib.indexOf('export function initMetaPixel') && /useEffect\(\(\) => \{\s*if \(hasAnalyticsConsent && typeof window !== 'undefined' && !noRecording\) \{[\s\S]*clarity\.ms\/tag/.test(ga) && same2(sources.filter((f) => /clarity\.ms|googletagmanager\.com|connect\.facebook\.net/.test(read(f))).sort(), ['components/ConsentAwareAnalytics.tsx', 'lib/metaPixel.ts']) })())
  check('order: nothing else in the site changes the page\'s address to one with a code, and nothing reads the parameter but the script', sources.every((f) => f === 'lib/discountArrival.ts' || !/[?&#]discount=/.test(read(f).replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, ''))) && sources.filter((f) => /DISCOUNT_ARRIVAL_SCRIPT/.test(read(f))).sort().join() === 'app/layout.tsx,lib/discountArrival.ts' && sources.filter((f) => /ARRIVED_CODE_KEY/.test(read(f))).sort().join() === 'components/checkout/CheckoutPage.tsx,lib/discountArrival.ts')
  // what the rules file says is kept is what is kept (M3)
  {
    const rules = read('CLAUDE.md')
    const sentence = rules.slice(rules.indexOf('A cart\'s checkout has a "Discount code" box'), rules.indexOf('Checks: `scripts/verifyCheckoutContract.ts`'))
    check('rules (M3): CLAUDE.md does not say a code is never stored: it names the one place, the kind of storage and until when', sentence.length > 200 && !/never goes into storage/.test(sentence) && /`sessionStorage` `squarage_discount_arrival`/.test(sentence) && /this tab/.test(sentence) && /until a code is applied/.test(sentence) && /never `localStorage`/.test(sentence) && /`email_popup_discount_code`[^.]*only read[^.]*removed[^.]*paid with it/.test(sentence))
    check('rules (M4): CLAUDE.md names both forms of the code in an address, the fragment as the email\'s', /`#discount=<code>`/.test(sentence) && /`\?discount=<code>`/.test(sentence) && /never reaches a server/.test(sentence))
    const page = read('components/checkout/CheckoutPage.tsx')
    const others = sources.filter((f) => f !== 'lib/discountArrival.ts' && /ARRIVED_CODE_KEY|squarage_discount_arrival/.test(read(f)))
    check('rules (M3): and it is true: the head script alone writes the key, to sessionStorage; the checkout reads it once and removes it; nothing writes a code to localStorage (the popup\'s own is read, and removed when an order was paid with it)', /window\.sessionStorage\.setItem\("\$\{ARRIVED_CODE_KEY\}",c\)/.test(read('lib/discountArrival.ts')) && !/localStorage/.test(DISCOUNT_ARRIVAL_SCRIPT) && same2(others, ['components/checkout/CheckoutPage.tsx']) && /window\.sessionStorage\.getItem\(ARRIVED_CODE_KEY\)/.test(page) && /window\.sessionStorage\.removeItem\(ARRIVED_CODE_KEY\)/.test(page) && !/setItem\([^)]*(ARRIVED_CODE_KEY|POPUP_CODE_KEY)/.test(page) && /window\.localStorage\.getItem\(POPUP_CODE_KEY\)/.test(page) && /if \(!linkRef\.current && popupCodeSpent\(window\.localStorage\.getItem\(POPUP_CODE_KEY\), paidWith\)\) window\.localStorage\.removeItem\(POPUP_CODE_KEY\)/.test(page) && (page.match(/POPUP_CODE_KEY/g) ?? []).length === 4)
  }
  check('the pure file uses no window or React itself (the script is text)', !/from 'react'|^import /m.test(read('lib/discountArrival.ts')) && !/\bwindow\b/.test(read('lib/discountArrival.ts').replace(/\/\/.*$/gm, '').replace(/'[^'\n]*'|`[^`\n]*`/g, '')))
}

function finish() {
  console.log(failures === 0 ? `OK: ${checks} checks passed` : `${failures} of ${checks} checks failed`)
  process.exit(failures === 0 ? 0 : 1)
}
