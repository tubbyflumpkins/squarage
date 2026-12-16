// Checks for the analytics address scrubber (lib/analyticsAddress.ts), and that every place the
// site hands a page address to Meta, Google Analytics or Clarity uses it.
//
// Usage: npx tsx scripts/verifyAnalyticsAddress.ts
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { addressHoldsToken as holds, recordingBlocked, safeAnalyticsAddress, safeReferrer } from '../lib/analyticsAddress'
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
check('Google Analytics uses the scrubber', /safeAnalyticsAddress/.test(read('components/ConsentAwareAnalytics.tsx')) && /addressHoldsToken/.test(read('components/ConsentAwareAnalytics.tsx')))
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
check('the three token pages ask for the origin only as a referrer, and only in admin mode', ['app/checkout/layout.tsx', 'app/order/[token]/page.tsx', 'app/custom/[token]/page.tsx'].every((f) => /referrer: catalogSource\(\) === 'admin' \? 'origin' : undefined/.test(read(f)) && !/same-origin/.test(read(f).replace(/\/\/.*$/gm, ''))))
check('GA gets the scrubbed referrer, Clarity is gated by recordingBlocked', /page_referrer/.test(read('components/ConsentAwareAnalytics.tsx')) && /safeReferrer\(document\.referrer\)/.test(read('components/ConsentAwareAnalytics.tsx')) && /!noRecording/.test(read('components/ConsentAwareAnalytics.tsx')))
check('the full-load exits are mounted for every page', /<FullLoadExits \/>/.test(read('components/LayoutWrapper.tsx')))
check('Permissions-Policy: payment() everywhere, payment for Stripe only on /checkout in admin mode', /payment=\(\)'/.test(read('next.config.js')) && /source: '\/checkout\/:path\*'/.test(read('next.config.js')) && /NEXT_PUBLIC_CATALOG_SOURCE === 'admin'/.test(read('next.config.js')))

console.log(failures === 0 ? `OK: ${checks} checks passed` : `${failures} of ${checks} checks failed`)
process.exit(failures === 0 ? 0 : 1)
