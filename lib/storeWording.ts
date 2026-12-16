// Customer-facing words that name the checkout's company. With the catalog switch unset (Shopify)
// every function returns today's text byte for byte; in admin mode the checkout is Stripe's, and
// installments are Klarna's. Checked by scripts/verifyWording.ts against the strings at 5da5871.
import { catalogSource } from '@/lib/catalog'

const isAdmin = () => catalogSource() === 'admin'

export const FINANCING_ANSWER_SHOPIFY = 'Yes. You can split payments at checkout through Shop Pay Installments or other listed providers.'
// General on purpose: terms and eligibility are Klarna's and are shown at checkout
export const FINANCING_ANSWER_ADMIN = 'Yes. Pay over time with Klarna at checkout.'

/** The product FAQ's answer about paying over time. */
export function financingAnswer(admin: boolean = isAdmin()): string {
  return admin ? FINANCING_ANSWER_ADMIN : FINANCING_ANSWER_SHOPIFY
}

/** The sentences of the policy texts that name Shopify as the payment processor, and what admin mode says instead. Nothing else in a policy changes. */
export const POLICY_PAYMENT_SENTENCES: ReadonlyArray<readonly [before: string, after: string]> = [
  [
    'All payments are processed securely through Shopify, our trusted e-commerce platform.',
    'All payments are processed securely through Stripe, our trusted payment processor.',
  ],
  [
    'Because payments are handled by Shopify, you also benefit from their advanced security standards',
    'Because payments are handled by Stripe, you also benefit from their advanced security standards',
  ],
  [
    'All payments are processed securely through Shopify. We never see, store, or handle your credit card or banking details. Shopify uses industry-standard',
    'All payments are processed securely through Stripe. We never see, store, or handle your credit card or banking details. Stripe uses industry-standard',
  ],
  [
    'all transactions are processed securely through Shopify.',
    'all transactions are processed securely through Stripe.',
  ],
]

/** A policy's markdown as the page shows it. */
export function policyText(markdown: string, admin: boolean = isAdmin()): string {
  if (!admin) return markdown
  let out = markdown
  for (const [before, after] of POLICY_PAYMENT_SENTENCES) out = out.split(before).join(after)
  return out
}
