'use client'

import { useEffect, useId, useRef, type ReactNode } from 'react'
import type { FrozenLine, Offer } from '@/lib/checkout'
import { DISCOUNT_APPLIED, DISCOUNT_APPLY, DISCOUNT_LABEL, DISCOUNT_REMOVE, MAX_CODE_LENGTH, MAX_LINE_QUANTITY, ORDER_UPDATING, codeFieldDescribedBy, lineMoney, linePicture, offerDays, offerPrice, type TotalRow } from '@/lib/checkoutPage'
import { minusAt } from '@/lib/cart'
import FastProductImage from '@/components/FastProductImage'
import { focusRing, inputBase } from './fields'
import { Bar } from './skeleton'

/** A line as a page draws it: `pending` while its count was changed and admin has not priced it yet (no figure is drawn then). */
export type DrawnLine = FrozenLine & { pending?: boolean }

/**
 * The lines of an order, drawn one way in the three places that show them: the checkout's "Your order"
 * panel, the done page and the order page. A line with no picture has no picture box (the text takes
 * the row). Under the title sits "Quantity N", or whatever `quantity` gives for the line (the checkout's
 * controls).
 */
export function OrderLines({ lines, photoOrigins = [], quantity, className = '' }: {
  lines: DrawnLine[]
  /** Where product photos are served from: an order's line (no variant id) on one of them is a product photo. */
  photoOrigins?: readonly string[]
  quantity?: (line: DrawnLine, index: number) => ReactNode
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
              {quantity?.(line, i) ?? <p className="font-neue-haas text-sm text-gray-500">Quantity {line.quantity}</p>}
            </div>
            {/* No figure for a count admin has not priced yet: a placeholder in its place */}
            {line.pending
              ? <div aria-hidden="true"><Bar width="3.5rem" line="h-6" bar="h-3.5" /></div>
              : <p className="font-neue-haas text-base tabular-nums text-squarage-black">{lineMoney(line.lineCents)}</p>}
          </li>
        )
      })}
    </ul>
  )
}

/** The checkout's own cart controls: change a line's quantity, take it out. `locked` while a payment is being made. */
export type LineEdit = { step: (variantId: string, delta: 1 | -1) => void; remove: (variantId: string) => void; locked: boolean }

/** Minus, the count, plus and Remove for one line, as the cart drawer has them, in the page's soft style. Minus at 1 removes. */
function QuantityControls({ line, edit }: { line: DrawnLine; edit: LineEdit }) {
  const id = line.variantId as string
  const minus = minusAt(line.quantity, true)
  const round = `flex h-10 w-10 items-center justify-center rounded-full font-neue-haas text-lg leading-none text-squarage-black/70 transition-colors duration-200 hover:text-squarage-black disabled:cursor-not-allowed disabled:text-gray-300 ${focusRing}`
  return (
    <div className="mt-2 flex items-center gap-3">
      <div role="group" aria-label={`Quantity, ${line.title}`} className="inline-flex items-center rounded-full border border-gray-300 bg-white">
        <button type="button" onClick={() => edit.step(id, -1)} disabled={edit.locked} aria-label={`${minus.label}, ${line.title}`} className={round}>&minus;</button>
        <span aria-live="polite" aria-atomic="true" className="min-w-[1.75rem] text-center font-neue-haas text-base font-medium tabular-nums text-squarage-black">
          <span className="sr-only">Quantity </span>{line.quantity}
        </span>
        <button type="button" onClick={() => edit.step(id, 1)} disabled={edit.locked || line.quantity >= MAX_LINE_QUANTITY} aria-label={`Increase quantity, ${line.title}`} className={round}>+</button>
      </div>
      <button type="button" onClick={() => edit.remove(id)} disabled={edit.locked} aria-label={`Remove ${line.title}`} className={`inline-flex h-10 items-center rounded px-1 font-neue-haas text-sm text-gray-500 underline transition-colors duration-200 hover:text-squarage-black disabled:cursor-not-allowed disabled:text-gray-300 ${focusRing}`}>Remove</button>
    </div>
  )
}

/**
 * Your order: every line from the START ANSWER's frozen lines, with a plain notice above when something
 * changed. With `edit` (a cart's checkout, never a link's) each catalog line has the cart's controls.
 * `updating`: an edit is being priced. `problem`: an update failed and the count was put back.
 */
export function OrderSummary({ lines, notices, updating = false, problem = null, edit, title = 'Your order' }: { lines: DrawnLine[]; notices: string[]; updating?: boolean; problem?: string | null; edit?: LineEdit; title?: string }) {
  return (
    <section aria-labelledby="order-heading">
      {/* `title`: an office order's own number ("Order #0102") in place of "Your order" */}
      <h2 id="order-heading" className="mb-4 font-neue-haas text-xl font-bold text-squarage-black md:text-2xl">{title}</h2>
      {notices.length > 0 && (
        <div role="status" className="mb-4 rounded-xl bg-squarage-yellow/20 px-4 py-3 font-neue-haas text-base text-squarage-black">
          {notices.map((n) => <p key={n}>{n}</p>)}
        </div>
      )}
      {lines.length === 0 && updating
        // The last line was taken out: the page's empty-cart words follow once admin has answered
        ? <p aria-live="polite" className="font-neue-haas text-base text-squarage-black/70">{ORDER_UPDATING}</p>
        : <OrderLines lines={lines} quantity={edit ? (line) => (line.variantId ? <QuantityControls line={line} edit={edit} /> : null) : undefined} />}
      {problem && <p role="alert" className="mt-1 rounded-xl bg-squarage-yellow/20 px-4 py-3 font-neue-haas text-base text-squarage-black">{problem}</p>}
    </section>
  )
}

/**
 * The discount code box of a cart's checkout (never drawn for a custom link). Two shapes: a field with
 * Apply, or, once the session holds a discount, the code with Remove and "Code applied.". The typed string
 * goes nowhere from here: the page hands it to Stripe.js when Apply is pressed. `note` is the page's own
 * line after a call that did not go through. `locked`: a payment is being made, or the card form is not there.
 */
export function DiscountBox({ value, onChange, onApply, onRemove, applied, code, note, working, locked, waiting, unchecked, hint }: {
  value: string
  onChange: (value: string) => void
  onApply: () => void
  onRemove: () => void
  /** The session holds a discount. */
  applied: boolean
  /** The applied code's text, when it is known. */
  code: string | null
  note: string | null
  /** An apply or a remove is out. */
  working: boolean
  locked: boolean
  /** Another call that changes the session is out: Apply and Remove are off until it ends. The field can still be typed in. */
  waiting: boolean
  /** The page could not put the customer's code on this session: the field holds it, Apply tries again, Remove gives it up. */
  unchecked: boolean
  /** A plain line under a box that holds a code that is not applied (`applyHint`), or none. */
  hint: string | null
}) {
  const id = useId()
  const field = useRef<HTMLInputElement>(null)
  const remove = useRef<HTMLButtonElement>(null)
  const forget = useRef<HTMLButtonElement>(null)
  // After this box's own Apply or Remove changed its shape, the keyboard stays in the box (the control pressed is gone)
  const pressed = useRef<{ applied: boolean; unchecked: boolean } | null>(null)
  useEffect(() => {
    if (working || !pressed.current) return
    const was = pressed.current
    pressed.current = null
    if (was.applied !== applied) (applied ? remove.current : field.current)?.focus()
    else if (was.unchecked && !unchecked) field.current?.focus() // its Remove is gone
  }, [working, applied, unchecked])
  const press = (act: () => void) => () => { pressed.current = { applied, unchecked }; act() }
  return (
    <div className="font-neue-haas">
      {/* Always in the page, so "Code applied." is read out when it appears */}
      <p role="status" className="sr-only">{applied ? DISCOUNT_APPLIED : ''}</p>
      {applied ? (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-gray-300 bg-white py-1.5 pl-4 pr-3">
          <p className="min-w-0 text-base text-squarage-black">
            <span className="sr-only">{DISCOUNT_LABEL}: </span>
            {code && <span className="mr-2 break-all font-medium">{code}</span>}
            <span aria-hidden="true" className="text-sm text-squarage-black/70">{DISCOUNT_APPLIED}</span>
          </p>
          <button ref={remove} type="button" onClick={press(onRemove)} disabled={locked || waiting || working} aria-label={`${DISCOUNT_REMOVE} ${DISCOUNT_LABEL.toLowerCase()}`} className={`inline-flex h-10 shrink-0 items-center rounded px-1 text-sm text-gray-500 underline transition-colors duration-200 hover:text-squarage-black disabled:cursor-not-allowed disabled:text-gray-300 ${focusRing}`}>{DISCOUNT_REMOVE}</button>
        </div>
      ) : (
        <>
          <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-squarage-black">{DISCOUNT_LABEL}</label>
          <div className="flex gap-2">
            <input
              ref={field}
              id={id}
              name="discount-code"
              type="text"
              value={value}
              maxLength={MAX_CODE_LENGTH}
              autoComplete="off"
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="done"
              onChange={(e) => onChange(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (!waiting) press(onApply)() } }}
              readOnly={locked || working}
              aria-invalid={note ? true : undefined}
              aria-describedby={codeFieldDescribedBy(id, hint)}
              className={`${inputBase} min-w-0 flex-1 ${note ? 'border-squarage-red' : 'border-gray-300'}`}
            />
            <button type="button" onClick={press(onApply)} disabled={locked || waiting || working || value.trim() === ''} className={`h-12 shrink-0 rounded-full border border-gray-300 bg-white px-5 text-base font-medium text-squarage-black transition-colors duration-200 hover:border-gray-400 disabled:cursor-not-allowed disabled:text-gray-400 disabled:hover:border-gray-300 ${focusRing}`}>{DISCOUNT_APPLY}</button>
          </div>
        </>
      )}
      {/* Not an alert and not red: the code in the box takes nothing off until Apply is pressed */}
      {!applied && hint && <p id={`${id}-hint`} className="mt-1.5 text-sm text-squarage-black/70">{hint}</p>}
      <div className="flex items-start justify-between gap-3">
        <p id={`${id}-note`} role="alert" className="mt-1.5 text-sm text-squarage-red empty:hidden">{note ?? ''}</p>
        {/* A code the page could not check: the customer may give it up and pay the full price */}
        {!applied && unchecked && (
          <button ref={forget} type="button" onClick={press(onRemove)} disabled={locked || waiting || working} aria-label={`${DISCOUNT_REMOVE} ${DISCOUNT_LABEL.toLowerCase()}`} className={`ml-auto inline-flex h-10 shrink-0 items-center rounded px-1 text-sm text-gray-500 underline transition-colors duration-200 hover:text-squarage-black disabled:cursor-not-allowed disabled:text-gray-300 ${focusRing}`}>{DISCOUNT_REMOVE}</button>
        )}
      </div>
    </div>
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
