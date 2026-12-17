// What the checkout, the done page and the payment form show while they load: the page's real layout,
// drawn at once as pale rounded shapes where the content will be, softly pulsing (no pulse with
// prefers-reduced-motion). The shapes have the sizes of what replaces them, so nothing moves when it
// does. They are decoration: every caller hides them from assistive tech and says "Loading..." in words.
import type { ReactNode } from 'react'

const pulse = 'animate-pulse motion-reduce:animate-none'
const ink = 'bg-squarage-black/[0.07]'

/** A line of text to come: a pale bar in a box as tall as the text's line. */
export function Bar({ width, line = 'h-5', bar = 'h-3', className = '' }: { width: string; line?: string; bar?: string; className?: string }) {
  return (
    <div className={`flex items-center ${line} ${className}`}>
      <div className={`${bar} rounded-full ${ink} ${pulse}`} style={{ width }} />
    </div>
  )
}

/** A labelled field to come: the label's bar and the field's own rounded shape. */
function GhostField({ label, className = '' }: { label: string; className?: string }) {
  return (
    <div className={className}>
      <Bar width={label} className="mb-1.5" />
      <div className={`h-12 rounded-xl border border-gray-200 bg-white/70 ${pulse}`} />
    </div>
  )
}

/** A step's heading (the real words, already in their final place) and the shapes of its content. */
function GhostStep({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mt-9 first:mt-0">
      <p className="mb-4 font-neue-haas text-xl font-bold text-squarage-black md:text-2xl">{title}</p>
      {children}
    </div>
  )
}

/**
 * Order lines to come: a picture, the title, the variant's line where the line has one (`rows`: one
 * entry per line, true for a variant line), then the quantity (the checkout's controls when `controls`),
 * and a price.
 */
export function GhostLines({ rows, controls = false, picture = true, className = '' }: { rows: readonly boolean[]; controls?: boolean; picture?: boolean; className?: string }) {
  const lines = rows.length > 0 ? rows : [false]
  return (
    <div className={`divide-y divide-gray-200 ${className}`}>
      {lines.map((variant, i) => (
        <div key={i} className="flex gap-4 py-4 first:pt-0">
          {picture && <div className={`h-16 w-16 shrink-0 rounded-xl ${ink} ${pulse}`} />}
          <div className="min-w-0 flex-1">
            <Bar width={i % 2 === 0 ? '7rem' : '5.5rem'} line="h-6" bar="h-3.5" />
            {variant && <Bar width="3.5rem" />}
            {controls ? <div className={`mt-2 h-[42px] w-[10.5rem] rounded-full ${ink} ${pulse}`} /> : <Bar width="4.5rem" />}
          </div>
          <Bar width="4rem" line="h-6" bar="h-3.5" />
        </div>
      ))}
    </div>
  )
}

/** The totals to come: three rows and the total under its thin line. */
export function GhostTotals({ className = '' }: { className?: string }) {
  return (
    <div className={`space-y-2.5 ${className}`}>
      {['4.5rem', '4.5rem', '2rem'].map((width, i) => (
        <div key={i} className="flex h-6 items-center justify-between gap-4">
          <Bar width={width} />
          <Bar width={i === 0 ? '4.5rem' : '7rem'} />
        </div>
      ))}
      <div className="flex items-center justify-between gap-4 border-t border-gray-200 pt-3">
        <Bar width="3rem" line="h-7" bar="h-4" />
        <Bar width="6rem" line="h-7" bar="h-4" />
      </div>
    </div>
  )
}

/** Stripe's card fields to come, in the box the payment form is mounted into (it has the form's height). */
export function GhostPayment({ className = '' }: { className?: string }) {
  return (
    <div aria-hidden="true" className={`grid grid-cols-2 gap-x-3 gap-y-3 ${className}`}>
      <div className={`col-span-2 h-11 rounded-xl border border-gray-200 bg-white/70 ${pulse}`} />
      <div className={`h-11 rounded-xl border border-gray-200 bg-white/70 ${pulse}`} />
      <div className={`h-11 rounded-xl border border-gray-200 bg-white/70 ${pulse}`} />
    </div>
  )
}

/**
 * The checkout while its first answer loads: the two columns of the real page (one on a phone, the order
 * first), with the steps' headings where they will stay. `link`: a custom link's checkout has no
 * Deliver / Pick up choice, and its one line no picture and no controls. `lines`: the cart's lines, as far
 * as the page already knows them (one entry each, true for a line with a variant's name under its title).
 */
export function CheckoutSkeleton({ link = false, lines = [false, false] }: { link?: boolean; lines?: readonly boolean[] }) {
  return (
    <div aria-hidden="true" className="grid gap-y-10 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-x-14">
      <div className="lg:col-start-2 lg:row-start-1">
        <p className="mb-4 font-neue-haas text-xl font-bold text-squarage-black md:text-2xl">Your order</p>
        {link ? <GhostLines rows={[true]} picture={false} /> : <GhostLines rows={lines} controls />}
        <GhostTotals className="mt-6 hidden lg:block" />
      </div>

      <div className="lg:col-start-1 lg:row-start-1">
        {!link && (
          <GhostStep title="Delivery">
            <div className={`h-12 rounded-full bg-squarage-black/[0.06] md:h-[52px] ${pulse}`} />
          </GhostStep>
        )}
        <GhostStep title="Contact">
          <div className="grid gap-4 md:grid-cols-2">
            <GhostField label="2.5rem" className="md:col-span-2" />
            <GhostField label="4rem" />
            <GhostField label="6rem" />
          </div>
        </GhostStep>
        <GhostStep title="Address">
          <div className="grid gap-4 md:grid-cols-6">
            <GhostField label="3.5rem" className="md:col-span-6" />
            <GhostField label="10rem" className="md:col-span-6" />
            <GhostField label="2rem" className="md:col-span-3" />
            <GhostField label="2.5rem" className="md:col-span-2" />
            <GhostField label="1.5rem" className="md:col-span-1" />
          </div>
          <Bar width="15rem" className="mt-4" />
        </GhostStep>
        <GhostTotals className="mt-9 lg:hidden" />
        <GhostStep title="Payment">
          <GhostPayment className="min-h-[120px] content-start" />
          <div className="mt-4 h-[22px] md:h-[26px]" />
        </GhostStep>
        <div className={`mt-6 h-[60px] rounded-full ${ink} ${pulse}`} />
      </div>
    </div>
  )
}

/** An order to come (the done page while the payment is confirmed): its state line, lines and totals. */
export function OrderSkeleton({ lines = [false, false] }: { lines?: readonly boolean[] }) {
  return (
    <div aria-hidden="true">
      <Bar width="11rem" line="h-7" bar="h-3.5" className="mt-2" />
      <GhostLines rows={lines} className="mt-8" />
      <GhostTotals className="mt-6 border-t border-gray-200 pt-5" />
      <Bar width="10rem" line="h-6" bar="h-3.5" className="mt-6" />
    </div>
  )
}
