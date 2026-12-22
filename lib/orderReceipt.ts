// The customer's receipt, in words: what /order/<token> and the done page print for an order answer.
// Pure (no React, no window), checked by scripts/verifyOrderReceipt.ts. Every sentence a customer
// reads on a receipt is in this file, so the owner can read them in one place.
//
// The answer is admin's (lib/checkout.ts reads it). Since the orders redesign it carries the day the
// order was placed, the payment (whether, when, how) and the row of steps to draw. An answer from
// before the redesign has none of them: `receiptOf` then returns null and the page draws the order as
// it always did.
import type { Order, OrderPayment, OrderStep } from '@/lib/checkout'
import { lineMoney, orderStateWords } from '@/lib/checkoutPage'

/**
 * The amounts of an order above its total, as admin's answer holds them: the subtotal, the discount when
 * there is one (a negative amount, above Shipping), the shipping and the tax. With the total they add up:
 * subtotal - discount + shipping + tax. Both drawings of an order use these rows (the done page's too).
 *
 * "Free" is a promise, so it is not made for an order that is not paid yet: an office order can be
 * shown before its shipping is typed, and the bill will change. While the state is `unpaid` and the
 * shipping is 0, a delivery has no Shipping row at all (a pickup still reads "Free pickup").
 */
export function amountRows(order: Pick<Order, 'state' | 'subtotalCents' | 'discountCents' | 'shippingCents' | 'taxCents' | 'delivery'>): [string, string][] {
  const shippingNotTyped = order.state === 'unpaid' && order.delivery !== 'pickup' && order.shippingCents === 0
  return [
    ['Subtotal', lineMoney(order.subtotalCents)],
    ...(order.discountCents > 0 ? ([['Discount', `-${lineMoney(order.discountCents)}`]] as [string, string][]) : []),
    ...(shippingNotTyped ? [] : ([['Shipping', order.delivery === 'pickup' ? 'Free pickup' : order.shippingCents === 0 ? 'Free' : lineMoney(order.shippingCents)]] as [string, string][])),
    ['Tax', lineMoney(order.taxCents)],
  ]
}

/**
 * An order's number as a customer reads it: "#0102", at least four digits, more when the number is
 * longer. Only for words on a page. Analytics ids, their stored marks and every address keep the plain
 * number (lib/purchaseEvent.ts).
 */
export function orderNumberText(number: number | string): string {
  const plain = String(number).trim()
  return `#${/^\d+$/.test(plain) ? plain.padStart(4, '0') : plain}`
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/**
 * A day as the receipt writes it, always with its year: "Dec 5, 2026". Read from the text admin sent
 * ('YYYY-MM-DD', already the studio's day): never through a Date, which would move it by the reader's
 * time zone. Anything that is no day is ''.
 */
export function receiptDay(day: string | null | undefined): string {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day ?? '')
  if (!parts) return ''
  const month = MONTHS[Number(parts[2]) - 1]
  return month === undefined ? '' : `${month} ${Number(parts[3])}, ${Number(parts[1])}`
}

export const ORDER_CANCELLED = 'This order was cancelled.'
export const ORDER_REFUNDED = 'This order was refunded.'
export const NOT_PAID_YET = 'Not paid yet.'
export const NOT_PAID = 'Not paid'
/**
 * An office order paid from a bank account is not paid until the bank clears it, days later. Until then
 * the done page and the receipt say so, and never "is confirmed", "Paid" or "Thank you".
 * `BANK_WAIT`: this browser saw the bank payment made. `PAYMENT_CLEARING`: it only knows a payment is being
 * confirmed (a card's is here in seconds), so the words are true of both.
 */
export const BANK_WAIT = 'We are waiting for your bank. This can take a few days. We will email you when it clears.'
export const PAYMENT_CLEARING = 'We are confirming your payment. A bank payment can take a few days. We will email you when it clears.'

/**
 * Whether the receipt of an order that is not paid says a payment is clearing. The receipt's own read
 * (asked the new way) says only `unpaid`; the plain status call says `confirming` while the order's
 * payment is being confirmed or a bank payment is clearing. Both must say so; anything else is "Not paid yet."
 */
export function receiptClearing(order: { state: string } | null | undefined, plain: { kind: string } | null | undefined): boolean {
  return order?.state === 'unpaid' && plain?.kind === 'confirming'
}
export const REFUNDED_IN_FULL = 'Refunded in full'
export const UNPAID_QUESTIONS = 'Questions? Reply to your order email.'

const HOW_WORDS: Record<NonNullable<OrderPayment['how']>, string> = { cash: ' in cash', transfer: ' by bank transfer', online: ' online' }

/** "Paid Dec 5, 2026 in cash". Never a company's name: admin sends one of three words, or none. */
function paidWords(payment: OrderPayment): string {
  const day = receiptDay(payment.day)
  return `Paid${day === '' ? '' : ` ${day}`}${payment.how ? HOW_WORDS[payment.how] : ''}`
}

/**
 * The money, a line at a time. Paid: when and how, and "Refunded $X" under it for a part refund.
 * Refunded in full: said plainly under the day it was paid. Not paid: "Not paid yet." (for a cancelled
 * order nothing is due any more: "Not paid").
 */
export function paymentLines(payment: OrderPayment, cancelled: boolean): string[] {
  if (payment.status === 'unpaid') return [cancelled ? NOT_PAID : NOT_PAID_YET]
  if (payment.status === 'refunded') return [paidWords(payment), REFUNDED_IN_FULL]
  return [paidWords(payment), ...(payment.refundedCents > 0 ? [`Refunded ${lineMoney(payment.refundedCents)}`] : [])]
}

/** Where it goes. A pickup is one word: never an address, never a phone number (the owner's ruling). */
export function whereWords(delivery: Order['delivery'], shipTo: Order['shipTo']): string {
  if (delivery === 'pickup') return 'Pickup'
  const where = shipTo && shipTo.city && shipTo.state ? ` to ${shipTo.city}, ${shipTo.state}` : ''
  return delivery === 'local_delivery' ? `Local delivery${where}` : `Delivery${where}`
}

export type TrackerAt = 'done' | 'current' | 'next'
export type TrackerStep = {
  key: string
  /** Admin's label, drawn as sent. */
  label: string
  at: TrackerAt
  /** The day it was reached, "Dec 11, 2026", or '' (not reached, or reached on a day nobody wrote down). */
  day: string
  /** What a screen reader is told before the label. */
  said: string
}

export const TRACKER_SAID: Record<TrackerAt, string> = { done: 'Done', current: 'Current step', next: 'Not yet' }

/**
 * The tracker's row from admin's steps, in admin's order and with admin's labels: the current step is
 * the last one reached, those before it are done, the rest are still to come. The row is never worked
 * out from the delivery. No step carries a promised day (there is none in the answer).
 */
export function trackerOf(steps: readonly OrderStep[] | null): TrackerStep[] {
  if (!steps || steps.length === 0) return []
  let last = -1
  steps.forEach((step, i) => { if (step.reached) last = i })
  // A row where nothing was reached says nothing: no tracker
  if (last === -1) return []
  return steps.map((step, i) => {
    const at: TrackerAt = i < last ? 'done' : i === last ? 'current' : 'next'
    return { key: step.key, label: step.label, at, day: at === 'next' ? '' : receiptDay(step.day), said: TRACKER_SAID[at] }
  })
}

/**
 * The done page's one calm line, from admin's row: where the order is and what comes next, in admin's
 * own labels. "Order placed. Next: In production." null when there is no row to read (an answer from
 * before the redesign, a cancelled or refunded order): the page then says the state in words, as before.
 */
export function startLine(order: Order): string | null {
  if (order.state !== 'paid' && order.state !== 'shipped' && order.state !== 'delivered') return null
  const tracker = trackerOf(order.steps)
  const at = tracker.findIndex((step) => step.at === 'current')
  if (at === -1) return null
  const next = tracker[at + 1]
  return next ? `${tracker[at].label}. Next: ${next.label}.` : `${tracker[at].label}.`
}

/**
 * The one line under the heading of the short drawing (the done page; the order page for an answer from
 * before the redesign): that the order was cancelled or refunded, in the receipt's own sentences; else
 * where it starts (`startLine`); else its state in words.
 */
export function underHeading(order: Order): string {
  if (order.state === 'cancelled') return ORDER_CANCELLED
  if (order.state === 'refunded') return ORDER_REFUNDED
  return startLine(order) ?? orderStateWords(order.state)
}

/**
 * The done page's heading. "is confirmed." is said only of an order that stands (paid, shipped,
 * delivered); a cancelled or refunded order, or any other word, gets its number alone.
 */
export function doneHeading(order: Pick<Order, 'state' | 'number'>): string {
  const number = orderNumberText(order.number)
  return order.state === 'paid' || order.state === 'shipped' || order.state === 'delivered' ? `Thank you. Your order ${number} is confirmed.` : `Order ${number}`
}

/**
 * The done page's title, above the heading. "Thank you" while it waits and for an order that stands;
 * "Your order" (the order page's own title) once it holds an order that is not paid, shipped or
 * delivered: nobody is thanked for an order that was cancelled or refunded.
 */
export function doneTitle(order: Pick<Order, 'state'> | null | undefined): string {
  if (!order) return 'Thank you'
  return order.state === 'paid' || order.state === 'shipped' || order.state === 'delivered' ? 'Thank you' : 'Your order'
}

export type Receipt = {
  /** "Placed Dec 5, 2026", or null when the day was not sent. */
  placed: string | null
  /** The steps to draw; empty for no tracker. */
  tracker: TrackerStep[]
  /** One line in the tracker's place when there is none: that the order was cancelled or refunded, or its state in words. */
  notice: string | null
  /** "Total", or "Total due" for an order that is not paid. */
  totalLabel: 'Total' | 'Total due'
  payment: string[]
  where: string
  /** For an order that is not paid: where to ask (this page has no pay button; the office sends its own link). */
  questions: string | null
}

/**
 * The receipt for an order answer, or null for an answer from before the orders redesign (no `payment`
 * key): that one is drawn as the page always drew it.
 *
 * An order that is not paid never reads as paid: its total is "Total due", its payment line is "Not
 * paid yet.", and (lib/checkout.ts) an answer whose state and payment disagree about that was refused
 * before it got here.
 */
export function receiptOf(order: Order, o: { clearing?: boolean } = {}): Receipt | null {
  const payment = order.payment
  if (!payment) return null
  const cancelled = order.state === 'cancelled'
  const over = cancelled || order.state === 'refunded'
  // A cancelled or refunded order has no tracker, whatever row came with it
  const tracker = over ? [] : trackerOf(order.steps)
  const unpaid = order.state === 'unpaid'
  // A payment that is clearing (a bank's): not paid yet, and nothing more is due from the customer
  const clearing = unpaid && o.clearing === true
  const notice = cancelled ? ORDER_CANCELLED
    : order.state === 'refunded' ? ORDER_REFUNDED
    // No row to draw (not sent, or not one the page could trust): the state in words, as before the row
    // existed. Not for an order that is not paid: its payment line says so, and "Paid" must not appear
    : tracker.length === 0 && !unpaid ? orderStateWords(order.state)
    : null
  return {
    placed: receiptDay(order.placedDay) === '' ? null : `Placed ${receiptDay(order.placedDay)}`,
    tracker,
    notice,
    totalLabel: unpaid && !clearing ? 'Total due' : 'Total',
    payment: clearing ? [PAYMENT_CLEARING] : paymentLines(payment, cancelled),
    where: whereWords(order.delivery, order.shipTo),
    questions: unpaid ? UNPAID_QUESTIONS : null,
  }
}
