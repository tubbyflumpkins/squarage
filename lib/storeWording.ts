// Customer-facing words that name the checkout's company, or who receives a customer's details. With the
// catalog switch unset (Shopify) every function returns today's text byte for byte; in admin mode the
// checkout is Stripe's, installments are Klarna's, and a delivery's label and emails go through services
// of their own. Checked by scripts/verifyWording.ts against the strings at 5da5871.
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

/**
 * Who receives a customer's details for a delivery, in the privacy policy. In admin mode a label is bought
 * through a shipping service (it receives the recipient's name and street address, never the email) and order
 * emails go through an email service (it receives the email address). The words are Dylan's (2026-12-22); no
 * company is named but UPS.
 */
export const POLICY_DELIVERY_SENTENCES: ReadonlyArray<readonly [before: string, after: string]> = [
  [
    'such as UPS or our local delivery team.',
    'such as UPS, the shipping service we buy labels through, or our local delivery team. Order updates are sent through an email service that receives your email address.',
  ],
]

/** Every sentence of a policy that admin mode says differently. */
export const POLICY_SENTENCES: ReadonlyArray<readonly [before: string, after: string]> = [...POLICY_PAYMENT_SENTENCES, ...POLICY_DELIVERY_SENTENCES]

/** A policy's markdown as the page shows it. */
export function policyText(markdown: string, admin: boolean = isAdmin()): string {
  if (!admin) return markdown
  let out = markdown
  for (const [before, after] of POLICY_SENTENCES) out = out.split(before).join(after)
  return out
}
