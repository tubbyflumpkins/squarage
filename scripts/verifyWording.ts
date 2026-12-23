// Checks for the words that name the checkout's company (lib/storeWording.ts): with the switch
// unset the text is today's byte for byte (the strings and files at 5da5871); admin mode names no
// Shopify or Shop Pay and changes nothing else.
//
// Usage: npx tsx scripts/verifyWording.ts
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { FINANCING_ANSWER_ADMIN, POLICY_DELIVERY_SENTENCES, POLICY_PAYMENT_SENTENCES, POLICY_SENTENCES, financingAnswer, policyText } from '../lib/storeWording'
import { policyDocuments } from '../lib/policies'

let checks = 0
let failures = 0
function check(name: string, ok: boolean, detail?: string) {
  checks++
  if (!ok) {
    failures++
    console.log(`  FAIL ${name}${detail ? `: ${detail}` : ''}`)
  }
}
const root = join(__dirname, '..')
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

// Shopify mode: the old strings, byte for byte (literals copied from 5da5871)
// The FAQ's old answer is read from the file at 5da5871, not typed here: it appears twice there, and Shopify mode gives exactly it
{
  let faq: string | null = null
  try {
    faq = execFileSync('git', ['show', '5da5871:components/ProductFAQ.tsx'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  } catch {
    // no history here
  }
  check('the FAQ at 5da5871 is readable (this check needs the repository history)', faq !== null)
  if (faq !== null) check('financing answer in Shopify mode is the one at 5da5871, twice', faq.split(`answer: ${JSON.stringify(financingAnswer(false))}`).length === 3)
}
for (const f of ['privacy-policy.md', 'terms-conditions.md', 'return-policy.md', 'shipping-policy.md', 'warranty-policy.md']) {
  const text = readFileSync(join(root, 'public/policies', f), 'utf8')
  check(`${f} is unchanged in Shopify mode`, policyText(text, false) === text)
  let base: string | null = null
  try {
    base = execFileSync('git', ['show', `5da5871:public/policies/${f}`], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  } catch {
    // no history here: the literal checks above and below stand alone
  }
  if (base !== null) check(`${f} on disk is the file at 5da5871`, base === text)
}

// Admin mode: the words
check('financing answer in admin mode names Klarna and no Shopify', financingAnswer(true) === FINANCING_ANSWER_ADMIN && /Klarna/.test(FINANCING_ANSWER_ADMIN) && !/shop/i.test(FINANCING_ANSWER_ADMIN))
check('financing answer has no em dash', !/—/.test(FINANCING_ANSWER_ADMIN) && !/—/.test(FINANCING_ANSWER_ADMIN))
let changedTotal = 0
for (const f of ['privacy-policy.md', 'terms-conditions.md', 'return-policy.md', 'shipping-policy.md', 'warranty-policy.md']) {
  const text = readFileSync(join(root, 'public/policies', f), 'utf8')
  const out = policyText(text, true)
  check(`${f} names no Shopify in admin mode`, !/shopify|shop pay/i.test(out))
  // Nothing but the named words differ: undo them and the file is back
  let back = out
  for (const [before, after] of POLICY_SENTENCES) back = back.split(after).join(before)
  check(`${f} differs only by the named sentences`, back === text)
  if (out !== text) changedTotal++
}
check('privacy and terms are the two policies changed', changedTotal === 2)
for (const [before, after] of POLICY_PAYMENT_SENTENCES) {
  check(`a policy sentence says Stripe: ${after.slice(0, 40)}`, /Stripe/.test(after) && !/Shopify/.test(after) && /Shopify/.test(before))
  check(`a policy sentence has no em dash: ${after.slice(0, 40)}`, !/—/.test(after))
}
// every named sentence is found in the files (none is dead)
const all = ['privacy-policy.md', 'terms-conditions.md'].map((f) => readFileSync(join(root, 'public/policies', f), 'utf8')).join('\n')
for (const [before] of POLICY_SENTENCES) check(`found in the policies: ${before.slice(0, 40)}`, all.includes(before))
check('the helper swaps the payment sentences and the delivery sentence, and nothing else', POLICY_SENTENCES.length === POLICY_PAYMENT_SENTENCES.length + POLICY_DELIVERY_SENTENCES.length && POLICY_DELIVERY_SENTENCES.length === 1 && POLICY_DELIVERY_SENTENCES.every(([before, after]) => !after.includes(before) && !/—|–/.test(after)))

// Admin mode: who receives a customer's details for a delivery. A label is bought through a shipping service (the
// recipient's name and street address, never the email), and order emails go through an email service (the email address).
{
  const privacy = readFileSync(join(root, 'public/policies/privacy-policy.md'), 'utf8')
  const today = 'We share your delivery information only with service providers directly involved in fulfilling your order, such as UPS or our local delivery team. These partners are given only the details they need to perform their services, and nothing more.'
  const admin = 'We share your delivery information only with service providers directly involved in fulfilling your order, such as UPS, the shipping service we buy labels through, or our local delivery team. Order updates are sent through an email service that receives your email address. These partners are given only the details they need to perform their services, and nothing more.'
  const paragraphs = (text: string) => text.split('\n')
  check('privacy: the file says today\'s paragraph, once, on one line', paragraphs(privacy).filter((l) => l === today).length === 1)
  check('privacy (Shopify mode): the paragraph is today\'s, byte for byte', paragraphs(policyText(privacy, false)).filter((l) => l === today).length === 1 && policyText(privacy, false) === privacy)
  check('privacy (admin mode): the paragraph names the shipping service and the email service, in Dylan\'s words', paragraphs(policyText(privacy, true)).filter((l) => l === admin).length === 1 && !policyText(privacy, true).includes('such as UPS or our local delivery team'))
  check('privacy (admin mode): the new words have no em dash and name no company but UPS', !/—|–/.test(admin) && !/shippo|resend|stripe|shopify|easypost|usps|fedex|sendgrid|mailgun|postmark/i.test(admin) && (admin.match(/UPS/g) ?? []).length === 1)
  check('privacy (admin mode): the rest of the section is as in the file', policyText(privacy, true).split(admin).join(today) === policyText(privacy, true).split('\n').map((l) => (l === admin ? today : l)).join('\n') && policyText(policyText(privacy, true), true) === policyText(privacy, true))
  check('the other policies say nothing of who delivers in these words (only the privacy policy changes for it)', ['terms-conditions.md', 'return-policy.md', 'shipping-policy.md', 'warranty-policy.md'].every((f) => !readFileSync(join(root, 'public/policies', f), 'utf8').includes('such as UPS or our local delivery team')))
}

// The FAQ and the policy page use the helpers (one place per file)
check('the FAQ takes its financing answer from the helper', !/Shop Pay/.test(readFileSync(join(root, 'components/ProductFAQ.tsx'), 'utf8')) && /financingAnswer\(\)/.test(readFileSync(join(root, 'components/ProductFAQ.tsx'), 'utf8')))
check('the policy page reads each document through the helper', /policyText\(await response\.text\(\)\)/.test(readFileSync(join(root, 'components/CustomerServicePage.tsx'), 'utf8')))

// --- every sentence of the policies about who takes the payment, in both modes ---
const POLICIES = ['privacy-policy.md', 'terms-conditions.md', 'return-policy.md', 'shipping-policy.md', 'warranty-policy.md']
const count = (text: string, word: RegExp) => (text.match(word) ?? []).length
{
  const disk = Object.fromEntries(POLICIES.map((f) => [f, readFileSync(join(root, 'public/policies', f), 'utf8')]))
  check('the five policies of the page are the five files', same(policyDocuments.map((d) => d.filename).sort(), [...POLICIES].sort()))
  // Shopify mode: the processor named is Shopify, as written; nothing names Stripe
  check('Shopify mode: the policies name Shopify five times on four lines, and never Stripe', POLICIES.reduce((n, f) => n + count(policyText(disk[f], false), /Shopify/g), 0) === 5 && POLICIES.reduce((n, f) => n + disk[f].split('\n').filter((l) => /Shopify/.test(l)).length, 0) === 4 && POLICIES.every((f) => !/stripe/i.test(policyText(disk[f], false))))
  // Admin mode: Stripe exactly where Shopify was named, and no company of the old checkout anywhere
  for (const f of POLICIES) {
    const out = policyText(disk[f], true)
    check(`${f} (admin): Stripe is named exactly as often as the file names Shopify`, count(out, /Stripe/g) === count(disk[f], /Shopify/g))
    check(`${f} (admin): no Shopify, Shop Pay, Shop app or "e-commerce platform" is left`, !/shopify|shop\s?pay|shop app|e-commerce platform/i.test(out))
    // (the delivery sentence is the one place where admin mode says more: it is taken out before the words are counted)
    const paymentOnly = POLICY_DELIVERY_SENTENCES.reduce((t, [before, after]) => t.split(after).join(before), out)
    check(`${f} (admin): the same number of lines, and of words but for the delivery sentence (the payment swap changes a name, not a sentence)`, out.split('\n').length === disk[f].split('\n').length && Math.abs(paymentOnly.split(/\s+/).length - disk[f].split(/\s+/).length) <= 1)
    check(`${f} (admin): swapping twice changes nothing more`, policyText(out, true) === out)
  }
  check('admin mode: every line that names who takes a payment names Stripe', POLICIES.every((f) => policyText(disk[f], true).split('\n').filter((l) => /processed (securely )?through|handled by|payment processor/i.test(l)).every((l) => /Stripe/.test(l))) && POLICIES.reduce((n, f) => n + policyText(disk[f], true).split('\n').filter((l) => /processed (securely )?through|handled by/i.test(l)).length, 0) === 4)
  check('admin mode: what stays said of the card is true of Stripe\'s fields (never seen, stored or handled by the site)', /Your credit card and payment details are never seen by Squarage\./.test(policyText(disk['privacy-policy.md'], true)) && /We never see, store, or handle your credit card or banking details\./.test(policyText(disk['terms-conditions.md'], true)))
  check('the words put in have no em dash and no semicolon', POLICY_PAYMENT_SENTENCES.every(([, after]) => !/[\u2014\u2013;]/.test(after)))
}

// --- a policy asked for by its own address (/policies/<name>.md): admin mode answers with its wording, Shopify mode with the file ---
async function ownAddress() {
  const route = await import('../app/api/policy/[file]/route')
  const ask = (file: string) => route.GET(new Request('http://site.invalid/'), { params: Promise.resolve({ file }) })
  const before = process.env.NEXT_PUBLIC_CATALOG_SOURCE
  const config = () => { const file = require.resolve('../next.config.js'); delete require.cache[file]; return require(file) as { rewrites?: () => Promise<unknown> } }
  try {
    // admin mode
    process.env.NEXT_PUBLIC_CATALOG_SOURCE = 'admin'
    check('route (admin): it is built for the five files and no other', same(route.generateStaticParams().map((p) => p.file).sort(), [...POLICIES].sort()) && route.dynamic === 'force-static' && route.dynamicParams === false)
    for (const f of POLICIES) {
      const answer = await ask(f)
      const body = await answer.text()
      check(`route (admin): ${f} is the file in admin mode's words, as markdown`, answer.status === 200 && body === policyText(readFileSync(join(root, 'public/policies', f), 'utf8'), true) && !/shopify|shop\s?pay/i.test(body) && /^text\/markdown/.test(answer.headers.get('Content-Type') ?? ''))
    }
    check('route (admin): the page\'s own second swap of such an answer changes nothing', (await Promise.all(POLICIES.map(async (f) => { const body = await (await ask(f)).text(); return policyText(body, true) === body }))).every(Boolean))
    check('route (admin): a name that is not one of the five is a 404, and never read from disk', (await Promise.all(['../../package.json', '..%2F..%2Fpackage.json', 'privacy-policy', 'privacy-policy.md/', '.env.local', '', 'PRIVACY-POLICY.MD'].map(async (f) => (await ask(f)).status))).every((status) => status === 404))
    const adminConfig = config()
    check('config (admin): /policies/<name> is sent to the route before the files of public/ are looked at', typeof adminConfig.rewrites === 'function' && same(await adminConfig.rewrites(), { beforeFiles: [{ source: '/policies/:file', destination: '/api/policy/:file' }] }))
    // the switch unset
    delete process.env.NEXT_PUBLIC_CATALOG_SOURCE
    check('route (Shopify mode): nothing is built for it', route.generateStaticParams().length === 0)
    check('route (Shopify mode): every name is a 404', (await Promise.all(POLICIES.map(async (f) => (await ask(f)).status))).every((status) => status === 404))
    check('config (Shopify mode): no rewrite exists: a policy\'s address is the file itself, as before', !('rewrites' in config()))
    process.env.NEXT_PUBLIC_CATALOG_SOURCE = 'shopify'
    check('route and config (the switch set to shopify): the same as unset', route.generateStaticParams().length === 0 && (await ask('privacy-policy.md')).status === 404 && !('rewrites' in config()))
  } finally {
    if (before === undefined) delete process.env.NEXT_PUBLIC_CATALOG_SOURCE
    else process.env.NEXT_PUBLIC_CATALOG_SOURCE = before
  }
  const source = readFileSync(join(root, 'app/api/policy/[file]/route.ts'), 'utf8')
  check('route: only a name from the list is joined to a path, and the text goes through the one helper', source.indexOf("if (!names().includes(file)) return new Response('Not found', { status: 404 })") !== -1 && source.indexOf("if (!names().includes(file))") < source.indexOf('readFile(join(') && /policyText\(markdown, true\)/.test(source))
}

ownAddress().then(() => {
  console.log(failures === 0 ? `OK: ${checks} checks passed` : `${failures} of ${checks} checks failed`)
  process.exit(failures === 0 ? 0 : 1)
}).catch((error) => {
  console.log(`  FAIL the route's checks could not run: ${String(error).slice(0, 200)}`)
  process.exit(1)
})
