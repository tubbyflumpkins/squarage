// Checks for the words that name the checkout's company (lib/storeWording.ts): with the switch
// unset the text is today's byte for byte (the strings and files at 5da5871); admin mode names no
// Shopify or Shop Pay and changes nothing else.
//
// Usage: npx tsx scripts/verifyWording.ts
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { FINANCING_ANSWER_ADMIN, POLICY_PAYMENT_SENTENCES, financingAnswer, policyText } from '../lib/storeWording'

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
  for (const [before, after] of POLICY_PAYMENT_SENTENCES) back = back.split(after).join(before)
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
for (const [before] of POLICY_PAYMENT_SENTENCES) check(`found in the policies: ${before.slice(0, 40)}`, all.includes(before))

// The FAQ and the policy page use the helpers (one place per file)
check('the FAQ takes its financing answer from the helper', !/Shop Pay/.test(readFileSync(join(root, 'components/ProductFAQ.tsx'), 'utf8')) && /financingAnswer\(\)/.test(readFileSync(join(root, 'components/ProductFAQ.tsx'), 'utf8')))
check('the policy page reads each document through the helper', /policyText\(await response\.text\(\)\)/.test(readFileSync(join(root, 'components/CustomerServicePage.tsx'), 'utf8')))

console.log(failures === 0 ? `OK: ${checks} checks passed` : `${failures} of ${checks} checks failed`)
process.exit(failures === 0 ? 0 : 1)
