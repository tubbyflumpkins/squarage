// Checks for the analytics address scrubber (lib/analyticsAddress.ts), and that every place the
// site hands a page address to Meta, Google Analytics or Clarity uses it.
//
// Usage: npx tsx scripts/verifyAnalyticsAddress.ts
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { addressHoldsToken, safeAnalyticsAddress as safe } from '../lib/analyticsAddress'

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
check('Google Analytics and Clarity use it', /safeAnalyticsAddress/.test(read('components/ConsentAwareAnalytics.tsx')) && /addressHoldsToken/.test(read('components/ConsentAwareAnalytics.tsx')))
check('the pixel stays off a token page', /addressHoldsToken/.test(read('lib/metaPixel.ts')) && /addressHoldsToken/.test(read('components/MetaPixel.tsx')))
check('the pure file uses no window, React or process.env', !/\bwindow\b|from 'react'|process\.env/.test(read('lib/analyticsAddress.ts').replace(/\/\/.*$/gm, '')))

console.log(failures === 0 ? `OK: ${checks} checks passed` : `${failures} of ${checks} checks failed`)
process.exit(failures === 0 ? 0 : 1)
