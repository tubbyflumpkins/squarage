// Checks for the analytics address scrubber (lib/analyticsAddress.ts), and that every place the
// site hands a page address to Meta, Google Analytics or Clarity uses it.
//
// Usage: npx tsx scripts/verifyAnalyticsAddress.ts
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { addressHoldsToken as holds, gaPageParams, recordingBlocked, safeAnalyticsAddress, safeReferrer, tokenPageReferrer } from '../lib/analyticsAddress'
import { fullLoadTarget, type ClickFacts } from '../lib/fullLoadExit'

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
check('the pixel stays off a token page', /addressHoldsToken/.test(read('lib/metaPixel.ts')) && /addressHoldsToken/.test(read('components/MetaPixel.tsx')))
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
check('Permissions-Policy: payment() everywhere, payment for Stripe only on /checkout in admin mode', /payment=\(\)'/.test(read('next.config.js')) && /source: '\/checkout\/:path\*'/.test(read('next.config.js')) && /NEXT_PUBLIC_CATALOG_SOURCE === 'admin'/.test(read('next.config.js')))

console.log(failures === 0 ? `OK: ${checks} checks passed` : `${failures} of ${checks} checks failed`)
process.exit(failures === 0 ? 0 : 1)
