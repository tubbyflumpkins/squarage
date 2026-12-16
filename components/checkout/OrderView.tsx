import type { Order } from '@/lib/checkout'
import { deliveryWords, lineMoney, orderStateWords } from '@/lib/checkoutPage'
import FastProductImage from '@/components/FastProductImage'

/**
 * An order as the status answer carries it: number, state in plain words, lines, totals, delivery
 * and city/state, a tracking link per shipment. It shows only what the answer holds, which has no
 * email, phone, name or street by design. Used by the done page and the order page.
 */
export default function OrderView({ order, orderHref, heading }: { order: Order; orderHref?: string; heading: string }) {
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

      <ul className="mt-8 divide-y divide-gray-200">
        {order.lines.map((line, i) => (
          <li key={`${line.variantId ?? 'x'}-${i}`} className="flex gap-4 py-4 first:pt-0">
            <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-gray-100">
              {line.imageSrc ? <FastProductImage src={line.imageSrc} alt="" width={64} height={64} className="h-16 w-16 object-cover" /> : null}
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-neue-haas text-base font-medium text-squarage-black">{line.title}</p>
              {line.variantTitle && line.variantTitle !== 'Default Title' && <p className="font-neue-haas text-sm text-gray-500">{line.variantTitle}</p>}
              <p className="font-neue-haas text-sm text-gray-500">Quantity {line.quantity}</p>
            </div>
            <p className="font-neue-haas text-base tabular-nums text-squarage-black">{lineMoney(line.lineCents)}</p>
          </li>
        ))}
      </ul>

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
