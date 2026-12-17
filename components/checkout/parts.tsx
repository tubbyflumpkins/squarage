'use client'

import type { ReactNode } from 'react'
import type { FrozenLine, Offer } from '@/lib/checkout'
import { lineMoney, linePicture, offerDays, offerPrice, type TotalRow } from '@/lib/checkoutPage'
import FastProductImage from '@/components/FastProductImage'

/**
 * The lines of an order, drawn one way in the three places that show them: the checkout's "Your order"
 * panel, the done page and the order page. A line with no picture has no picture box (the text takes
 * the row). Under the title sits "Quantity N", or whatever `quantity` gives for the line (the checkout's
 * controls).
 */
export function OrderLines({ lines, photoOrigins = [], quantity, className = '' }: {
  lines: FrozenLine[]
  /** Where product photos are served from: an order's line (no variant id) on one of them is a product photo. */
  photoOrigins?: readonly string[]
  quantity?: (line: FrozenLine, index: number) => ReactNode
  className?: string
}) {
  return (
    <ul className={`divide-y divide-gray-200 ${className}`}>
      {lines.map((line, i) => {
        const picture = linePicture(line, photoOrigins)
        return (
          <li key={`${line.variantId ?? 'x'}-${i}`} className="flex gap-4 py-4 first:pt-0">
            {picture && (
              <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-gray-100">
                <LineImage src={picture.src} how={picture.how} />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="font-neue-haas text-base font-medium text-squarage-black">{line.title}</p>
              {line.variantTitle && line.variantTitle !== 'Default Title' && <p className="font-neue-haas text-sm text-gray-500">{line.variantTitle}</p>}
              {quantity ? quantity(line, i) : <p className="font-neue-haas text-sm text-gray-500">Quantity {line.quantity}</p>}
            </div>
            <p className="font-neue-haas text-base tabular-nums text-squarage-black">{lineMoney(line.lineCents)}</p>
          </li>
        )
      })}
    </ul>
  )
}

/** Your order: every line from the START ANSWER's frozen lines, with a plain notice above when something changed. */
export function OrderSummary({ lines, notices }: { lines: FrozenLine[]; notices: string[] }) {
  return (
    <section aria-labelledby="order-heading">
      <h2 id="order-heading" className="mb-4 font-neue-haas text-xl font-bold text-squarage-black md:text-2xl">Your order</h2>
      {notices.length > 0 && (
        <div role="status" className="mb-4 rounded-xl bg-squarage-yellow/20 px-4 py-3 font-neue-haas text-base text-squarage-black">
          {notices.map((n) => <p key={n}>{n}</p>)}
        </div>
      )}
      <OrderLines lines={lines} />
    </section>
  )
}

/** Subtotal, shipping, tax, total: Stripe's figures through the checkout object. */
export function TotalsBlock({ rows }: { rows: TotalRow[] }) {
  return (
    <dl aria-live="polite" className="space-y-2.5 font-neue-haas text-base text-squarage-black">
      {rows.map((row) => (
        <div key={row.label} className={`flex items-baseline justify-between gap-4 ${row.strong ? 'border-t border-gray-200 pt-3 text-xl font-bold' : ''}`}>
          <dt className={row.strong ? '' : 'text-squarage-black/70'}>{row.label}</dt>
          <dd className="text-right tabular-nums">{row.value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** The offers admin priced for the address, the first one chosen; one pill-shaped radio each. */
export function DeliveryChoice({ offers, chosenId, onPick, error, locked = false }: { offers: Offer[]; chosenId: string | null; onPick: (id: string) => void; error: string | null; locked?: boolean }) {
  return (
    <div role="radiogroup" aria-label="Delivery choice" className="space-y-2.5">
      {offers.map((offer) => {
        const on = offer.id === chosenId
        const days = offerDays(offer)
        return (
          <label
            key={offer.id}
            className={`flex cursor-pointer items-center gap-3 rounded-2xl border px-4 py-3.5 transition-colors duration-200 focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-squarage-green ${on ? 'border-squarage-green bg-white' : 'border-gray-300 bg-white/60 hover:border-gray-400'}`}
          >
            <input type="radio" name="delivery-choice" value={offer.id} checked={on} onChange={() => onPick(offer.id)} disabled={locked} className="h-4 w-4 accent-squarage-green" />
            <span className="min-w-0 flex-1">
              <span className="block font-neue-haas text-base font-medium text-squarage-black">{offer.label}</span>
              {days && <span className="block font-neue-haas text-sm text-gray-500">{days}</span>}
            </span>
            <span className="font-neue-haas text-base tabular-nums text-squarage-black">{offerPrice(offer.amountCents)}</span>
          </label>
        )
      })}
      <p aria-live="polite" className="font-neue-haas text-sm text-squarage-red empty:hidden">{error ?? ''}</p>
    </div>
  )
}

/**
 * A line's picture (see linePicture). A product photo goes through FastProductImage, as every product
 * photo on the site does; any other picture (a link's line, from wherever admin or labs keeps it) is a
 * plain img, since next/image would refuse its host.
 */
export function LineImage({ src, how }: { src: string; how: 'product' | 'plain' }) {
  if (how === 'product') return <FastProductImage src={src} alt="" width={64} height={64} className="h-16 w-16 object-cover" />
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="" width={64} height={64} loading="lazy" decoding="async" referrerPolicy="no-referrer" className="h-16 w-16 object-cover" />
}
