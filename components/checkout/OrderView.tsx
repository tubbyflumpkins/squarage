import type { Order } from '@/lib/checkout'
import { deliveryWords, lineMoney, orderStateWords } from '@/lib/checkoutPage'
import { OrderLines } from './parts'

/**
 * An order as the status answer carries it: number, state in plain words, lines (with their pictures),
 * totals, delivery and city/state, a tracking link per shipment. It shows only what the answer holds,
 * which has no email, phone, name or street by design. Used by the done page and the order page.
 * `photoOrigins` comes from the server (lib/checkoutServer.ts): where product photos are served from.
 */
export default function OrderView({ order, orderHref, heading, photoOrigins = [] }: { order: Order; orderHref?: string; heading: string; photoOrigins?: readonly string[] }) {
  const rows: [string, string][] = [
    ['Subtotal', lineMoney(order.subtotalCents)],
    ...(order.discountCents > 0 ? ([['Discount', `-${lineMoney(order.discountCents)}`]] as [string, string][]) : []),
    ['Shipping', order.delivery === 'pickup' ? 'Free pickup' : order.shippingCents === 0 ? 'Free' : lineMoney(order.shippingCents)],
    ['Tax', lineMoney(order.taxCents)],
  ]
  return (
    <div>
      <h2 className="font-neue-haas text-2xl font-bold text-squarage-black md:text-3xl">{heading}</h2>
      <p className="mt-2 font-neue-haas text-lg text-squarage-black/80">{orderStateWords(order.state)}</p>

      {/* The same lines as the checkout's "Your order" panel, pictures included */}
      <OrderLines lines={order.lines} photoOrigins={photoOrigins} className="mt-8" />

      <dl className="mt-6 space-y-2.5 border-t border-gray-200 pt-5 font-neue-haas text-base text-squarage-black">
        {rows.map(([label, value]) => (
          <div key={label} className="flex items-baseline justify-between gap-4">
            <dt className="text-squarage-black/70">{label}</dt>
            <dd className="tabular-nums">{value}</dd>
          </div>
        ))}
        <div className="flex items-baseline justify-between gap-4 border-t border-gray-200 pt-3 text-xl font-bold">
          <dt>Total</dt>
          <dd className="tabular-nums">{lineMoney(order.totalCents)}</dd>
        </div>
      </dl>

      <p className="mt-6 font-neue-haas text-base text-squarage-black/80">{deliveryWords(order.delivery, order.shipTo)}</p>

      {order.shipments.length > 0 && (
        <ul className="mt-4 space-y-2 font-neue-haas text-base text-squarage-black">
          {order.shipments.map((s, i) => (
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
      )}

      {orderHref && (
        <p className="mt-8">
          {/* A plain link: a full page load, so the analytics tools start the order page fresh (scrubbed address) */}
          <a href={orderHref} className="font-neue-haas text-lg text-squarage-green underline">View this order any time</a>
        </p>
      )}
    </div>
  )
}
