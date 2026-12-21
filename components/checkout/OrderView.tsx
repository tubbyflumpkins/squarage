import type { Order, Shipment } from '@/lib/checkout'
import { lineMoney, orderStateWords } from '@/lib/checkoutPage'
import { receiptOf, startLine, whereWords, type Receipt, type TrackerStep } from '@/lib/orderReceipt'
import { OrderLines } from './parts'

/**
 * An order as the status answer carries it. It shows only what the answer holds, which has no email,
 * phone, name or street by design. Used by the done page and the order page. `photoOrigins` comes from
 * the server (lib/checkoutServer.ts): where product photos are served from.
 *
 * Two drawings:
 * - the short one: number, one line about where the order is, lines (with their pictures), totals, where
 *   it goes (the receipt's words), a tracking link per shipment. The done page's drawing, and the order
 *   page's for an answer from before the orders redesign (no `payment` key);
 * - `receipt` (the order page): the same order as a receipt, top to bottom the day it was placed, the
 *   tracker, the tracking, the lines, the amounts, the payment, where it goes. Its words are
 *   lib/orderReceipt.ts's.
 */
export default function OrderView({ order, orderHref, heading, photoOrigins = [], receipt = false }: { order: Order; orderHref?: string; heading: string; photoOrigins?: readonly string[]; receipt?: boolean }) {
  const drawn = receipt ? receiptOf(order) : null
  if (drawn) return <ReceiptView order={order} receipt={drawn} heading={heading} photoOrigins={photoOrigins} />
  return (
    <div>
      <h2 className="font-neue-haas text-2xl font-bold text-squarage-black md:text-3xl">{heading}</h2>
      {/* Where the order starts, when the answer carries its steps; else its state in plain words */}
      <p className="mt-2 font-neue-haas text-lg text-squarage-black/80">{startLine(order) ?? orderStateWords(order.state)}</p>

      {/* The same lines as the checkout's "Your order" panel, pictures included */}
      <OrderLines lines={order.lines} photoOrigins={photoOrigins} className="mt-8" />

      <Amounts order={order} totalLabel="Total" />

      {/* The receipt's own words for where it goes: a pickup is one word, never a place */}
      <p className="mt-6 font-neue-haas text-base text-squarage-black/80">{whereWords(order.delivery, order.shipTo)}</p>

      <Shipments shipments={order.shipments} className="mt-4" />

      {orderHref && (
        <p className="mt-8">
          {/* A plain link: a full page load, so the analytics tools start the order page fresh (scrubbed address) */}
          <a href={orderHref} className="font-neue-haas text-lg text-squarage-green underline">View this order any time</a>
        </p>
      )}
    </div>
  )
}

/** Subtotal, discount when there is one, shipping, tax and the total. */
function Amounts({ order, totalLabel }: { order: Order; totalLabel: string }) {
  const rows: [string, string][] = [
    ['Subtotal', lineMoney(order.subtotalCents)],
    ...(order.discountCents > 0 ? ([['Discount', `-${lineMoney(order.discountCents)}`]] as [string, string][]) : []),
    ['Shipping', order.delivery === 'pickup' ? 'Free pickup' : order.shippingCents === 0 ? 'Free' : lineMoney(order.shippingCents)],
    ['Tax', lineMoney(order.taxCents)],
  ]
  return (
    <dl className="mt-6 space-y-2.5 border-t border-gray-200 pt-5 font-neue-haas text-base text-squarage-black">
      {rows.map(([label, value]) => (
        <div key={label} className="flex items-baseline justify-between gap-4">
          <dt className="text-squarage-black/70">{label}</dt>
          <dd className="tabular-nums">{value}</dd>
        </div>
      ))}
      <div className="flex items-baseline justify-between gap-4 border-t border-gray-200 pt-3 text-xl font-bold">
        <dt>{totalLabel}</dt>
        <dd className="tabular-nums">{lineMoney(order.totalCents)}</dd>
      </div>
    </dl>
  )
}

/** Each shipment's carrier, number and link. Nothing at all when there is none (a step the office set by hand has no tracking). */
function Shipments({ shipments, className = '' }: { shipments: Shipment[]; className?: string }) {
  if (shipments.length === 0) return null
  return (
    <ul className={`${className} space-y-2 font-neue-haas text-base text-squarage-black`}>
      {shipments.map((s, i) => (
        <li key={`${s.trackingNumber}-${i}`}>
          {s.carrier || 'Carrier'}
          {s.trackingNumber ? ' ' : ''}
          {s.trackingNumber && s.trackingUrl && /^https?:\/\//i.test(s.trackingUrl) ? (
            <a href={s.trackingUrl} target="_blank" rel="noopener noreferrer" className="text-squarage-green underline">Track {s.trackingNumber}</a>
          ) : (
            s.trackingNumber
          )}
        </li>
      ))}
    </ul>
  )
}

/**
 * The tracker: admin's steps in a row (stacked on a phone). Steps reached are filled, the current one
 * (the last reached) is the larger, ringed one in bold, the rest are quiet. An ordered list, each item
 * saying "Done", "Current step" or "Not yet" before its label for a screen reader. Nothing moves, so
 * there is nothing to stop for reduced motion.
 */
function Tracker({ steps }: { steps: TrackerStep[] }) {
  return (
    // role="list": Safari with VoiceOver drops an unstyled list's semantics ("list, 5 items") without it
    <ol role="list" aria-label="Order progress" className="mt-7 flex flex-col font-neue-haas sm:flex-row">
      {steps.map((step, i) => {
        const next = steps[i + 1]
        const dot = step.at === 'current' ? 'bg-squarage-green ring-4 ring-squarage-green/20'
          : step.at === 'done' ? 'bg-squarage-green'
          : 'border border-gray-300 bg-cream'
        return (
          <li key={step.key} aria-current={step.at === 'current' ? 'step' : undefined} className="relative flex flex-1 items-start gap-3.5 pb-6 last:pb-0 sm:flex-col sm:items-center sm:gap-2.5 sm:pb-0 sm:text-center">
            {/* The line to the next step: down the side on a phone, across on a wider screen */}
            {next && <span aria-hidden="true" className={`absolute left-[7px] top-2 h-full w-0.5 rounded-full sm:left-1/2 sm:top-[7px] sm:h-0.5 sm:w-full ${next.at === 'next' ? 'bg-gray-200' : 'bg-squarage-green'}`} />}
            <span aria-hidden="true" className={`relative z-10 mt-0.5 h-4 w-4 shrink-0 rounded-full sm:mt-0 ${dot}`} />
            <span className="min-w-0 sm:px-1">
              <span className="sr-only">{step.said}: </span>
              <span className={`block text-base leading-5 sm:text-sm sm:leading-[1.15rem] ${step.at === 'current' ? 'font-bold text-squarage-black' : step.at === 'done' ? 'text-squarage-black' : 'text-gray-500'}`}>{step.label}</span>
              {step.day && <span className="mt-0.5 block text-sm text-gray-500 sm:text-xs">{step.day}</span>}
            </span>
          </li>
        )
      })}
    </ol>
  )
}

/** The order page's receipt (see the head of the file for its order, lib/orderReceipt.ts for its words). */
function ReceiptView({ order, receipt, heading, photoOrigins }: { order: Order; receipt: Receipt; heading: string; photoOrigins: readonly string[] }) {
  return (
    <div>
      <h2 className="font-neue-haas text-2xl font-bold text-squarage-black md:text-3xl">{heading}</h2>
      {receipt.placed && <p className="mt-1.5 font-neue-haas text-base text-squarage-black/70">{receipt.placed}</p>}

      {receipt.tracker.length > 0 && <Tracker steps={receipt.tracker} />}
      {receipt.notice && <p className="mt-5 font-neue-haas text-lg text-squarage-black">{receipt.notice}</p>}

      <Shipments shipments={order.shipments} className="mt-6" />

      <OrderLines lines={order.lines} photoOrigins={photoOrigins} className="mt-9" />

      <Amounts order={order} totalLabel={receipt.totalLabel} />

      <div className="mt-6 space-y-1.5 border-t border-gray-200 pt-5 font-neue-haas text-base text-squarage-black">
        {receipt.payment.map((line) => <p key={line}>{line}</p>)}
        <p className="text-squarage-black/80">{receipt.where}</p>
      </div>

      {receipt.questions && <p className="mt-6 font-neue-haas text-base text-squarage-black/70">{receipt.questions}</p>}
    </div>
  )
}
