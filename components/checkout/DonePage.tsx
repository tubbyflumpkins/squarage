'use client'

// /checkout/done?t=<statusToken>. Stripe returns the customer here, and a card payment sends the
// page here itself. The address says nothing about whether the payment worked, so the page asks
// its own server (which asks admin) and shows what the answer says:
//   confirming: ask again, gently (1 s growing to 5 s), for about two minutes; a failed ask does not
//     stop the loop and does not leave the page. When admin itself says "confirming" (Stripe holds the
//     session as complete) the cart and the stored checkout are cleared at once, so a tab closed before
//     the order shows leaves no bought cart behind. (A card payment made on the checkout page has already
//     taken its paid lines out there and dropped its mark: this page then empties nothing. What is left
//     here is the return from a redirect, Klarna's or a bank's.);
//   paid or later: the order (and the same clearing, if it was not done yet);
//   open: back to /checkout with one line; expired: a plain line with a way back; 404 or no token.
// An office order's payment (/pay/<token>, `kind=order` in this address) may be a bank's, which clears for days:
// the page then says so in plain words (never "is confirmed", never a purchase) and shows the order once it is paid.
import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useCart } from '@/context/CartContext'
import { STATUS_TOKEN, type Order } from '@/lib/checkout'
import { CHECKOUT_KINDS_KEY, CHECKOUT_NOTICE_KEY, PAID_HERE_KEY, readPaidHere, checkoutKindOf, doneKind, donePlan, doneEmptiesNow, doneView, forgetCheckoutKind, nextPollDelayMs, type CheckoutKind, type DoneView } from '@/lib/checkoutPage'
import { getStatus } from '@/lib/checkoutClient'
import { BANK_WAIT, PAYMENT_CLEARING, doneHeading, doneTitle } from '@/lib/orderReceipt'
import { reportPurchase } from '@/lib/purchaseClient'
import OrderView from './OrderView'
import { OrderSkeleton } from './skeleton'

type Seen = { kind: string; order?: Order }

export default function DonePage({ photoOrigins = [] }: { photoOrigins?: readonly string[] }) {
  const { clearCart, state: cart } = useCart()
  const [token, setToken] = useState<string | null | undefined>(undefined)
  const [seen, setSeen] = useState<Seen | null>(null)
  const [view, setView] = useState<DoneView>({ kind: 'confirming' })
  // This browser started the order as a custom link's checkout (not a cart's)
  const [fromLink, setFromLink] = useState(false)
  const cleared = useRef(false)
  const reported = useRef(false)
  // The placeholder keeps the number of lines the cart had on arrival (the cart is emptied while the page still waits)
  const ghostCount = useRef<number | null>(null)
  if (ghostCount.current === null && cart.lineItems.length > 0) ghostCount.current = cart.lineItems.length

  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get('t')
    const valid = t && STATUS_TOKEN.test(t) ? t : null
    // A card payment made on the checkout page: the cart was emptied there, and the page left its number of lines
    try {
      const lines = valid ? readPaidHere(window.sessionStorage.getItem(PAID_HERE_KEY), valid)?.lines : 0
      if (lines) ghostCount.current = lines
    } catch { /* the placeholder keeps its default */ }
    setToken(valid)
  }, [])

  useEffect(() => {
    if (!token) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | null = null
    const started = Date.now()
    let attempt = 0

    let kind: CheckoutKind | null = null
    try { kind = checkoutKindOf(window.localStorage.getItem(CHECKOUT_KINDS_KEY), token) } catch { /* storage blocked: nothing is cleared that is not known */ }
    kind = doneKind(kind, window.location.search) // `kind=order`: an office order's payment, with or without a mark
    const ownLink = kind === 'link' || kind === 'order' // paid from a link of its own (a design's, or an office order's)
    setFromLink(ownLink)
    // This tab saw the payment made (the checkout page's note for this token): "open" is then an answer kept from before
    let paidHere = false
    let bankPaid = false // the note says an office order was paid from a bank account in this tab
    try { const note = readPaidHere(window.sessionStorage.getItem(PAID_HERE_KEY), token); paidHere = note !== null; bankPaid = note?.bank === true } catch { /* no note */ }

    const ask = async () => {
      const answer = await getStatus(token)
      if (stopped) return
      const elapsed = Date.now() - started
      const next = doneView(answer, elapsed, paidHere, { order: kind === 'order', bank: bankPaid })
      setSeen({ kind: answer.kind, order: answer.kind === 'order' ? answer.order : undefined })
      setView(next)
      // As soon as admin says the payment was made (the order, or "being confirmed"), never on arrival and never on
      // this page's own waiting view: only what the mark says this order was. The cart is emptied for a cart's
      // order alone; a link's order, or one with no mark, leaves it be. The mark is used once.
      if (doneEmptiesNow(answer.kind) && !cleared.current) {
        cleared.current = true
        const plan = donePlan(kind)
        if (plan.clearCart) clearCart()
        try {
          for (const key of plan.local) window.localStorage.removeItem(key)
          for (const key of plan.session) window.sessionStorage.removeItem(key)
          window.localStorage.setItem(CHECKOUT_KINDS_KEY, forgetCheckoutKind(window.localStorage.getItem(CHECKOUT_KINDS_KEY), token))
        } catch { /* nothing to clear */ }
      }
      if (next.kind === 'paid') {
        // One purchase event per order (Meta through the server, then Google Analytics), never on the order page
        if (!reported.current && answer.kind === 'order' && ['paid', 'shipped', 'delivered'].includes(answer.order.state)) {
          reported.current = true
          void reportPurchase(token, answer.order, kind)
        }
        return
      }
      if (next.kind === 'open') {
        // A link's address is not stored (it holds the token), so a link's customer opens the link again: the page says so
        if (ownLink) return
        try { window.sessionStorage.setItem(CHECKOUT_NOTICE_KEY, 'open') } catch { /* the notice is a courtesy */ }
        window.location.replace('/checkout')
        return
      }
      if (next.kind === 'confirming' || next.kind === 'slow' || next.kind === 'bank') {
        // Keeps asking after the "taking longer" sentence, quietly, and turns into the confirmed page when the order exists
        const wait = nextPollDelayMs(elapsed, attempt++)
        if (wait !== null) timer = setTimeout(ask, wait)
      }
    }
    void ask()
    return () => { stopped = true; if (timer) clearTimeout(timer) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token])

  return (
    <main className="min-h-[100dvh] bg-cream pt-[60px] md:pt-[90px] lg:pt-[98px]">
      <div className="mx-auto max-w-xl px-4 py-8 md:px-8 md:py-12">
        <h1 className="mb-8 font-neue-haas text-3xl font-bold text-squarage-black md:text-4xl">{doneTitle(seen?.order)}</h1>
        <Body token={token} view={view} order={seen?.order} fromLink={fromLink} photoOrigins={photoOrigins} ghostLines={fromLink ? [true] : Array.from({ length: ghostCount.current ?? 2 }, () => false)} />
      </div>
    </main>
  )
}

function Body({ token, view, order, fromLink, photoOrigins, ghostLines }: { token: string | null | undefined; view: DoneView; order?: Order; fromLink: boolean; photoOrigins: readonly string[]; ghostLines: readonly boolean[] }) {
  if (token === undefined) return <Waiting words="Loading your order" lines={ghostLines} />
  if (token === null || view.kind === 'missing') {
    return (
      <p className="font-neue-haas text-lg text-squarage-black">
        We couldn&apos;t find that order. <Link href="/contact" className="text-squarage-green underline">Contact us</Link> and we will sort it out.
      </p>
    )
  }
  if (view.kind === 'paid' && order) {
    return <OrderView order={order} orderHref={`/order/${token}`} heading={doneHeading(order)} photoOrigins={photoOrigins} />
  }
  if (fromLink && (view.kind === 'open' || view.kind === 'expired')) {
    return (
      <p className="font-neue-haas text-lg text-squarage-black">
        {view.kind === 'open' ? 'That payment did not finish.' : 'This checkout expired.'} Open your link again to pay.
      </p>
    )
  }
  if (view.kind === 'expired') {
    return (
      <p className="font-neue-haas text-lg text-squarage-black">
        This checkout expired. Your cart is still here. <Link href="/checkout" className="text-squarage-green underline">Go back to checkout</Link>
      </p>
    )
  }
  if (view.kind === 'bank') {
    return (
      <div aria-live="polite" className="font-neue-haas text-lg text-squarage-black">
        <p>{view.known ? BANK_WAIT : PAYMENT_CLEARING}</p>
        {/* Only for a bank payment this tab saw made: a card's payment not recorded yet would read "Not paid yet." there */}
        {view.known && <p className="mt-3"><a href={`/order/${token}`} className="text-squarage-green underline">View your order</a></p>}
      </div>
    )
  }
  if (view.kind === 'slow') {
    return (
      <p aria-live="polite" className="font-neue-haas text-lg text-squarage-black">
        This is taking longer than usual. We will email you as soon as it is confirmed. <Link href="/contact" className="text-squarage-green underline">Contact us</Link> if you have a question.
      </p>
    )
  }
  return <Waiting words="Confirming your payment..." shown lines={ghostLines} />
}

/**
 * While the order is not here yet: its shape as placeholders, where the order will be drawn, so nothing
 * moves when it arrives. "Confirming your payment..." stays in words, in the heading's own place (with
 * room for the two lines the confirmed heading takes).
 */
function Waiting({ words, shown = false, lines }: { words: string; shown?: boolean; lines: readonly boolean[] }) {
  return (
    <div aria-busy="true">
      <p role="status" className={shown ? 'min-h-[4rem] font-neue-haas text-2xl font-bold text-squarage-black md:min-h-[4.5rem] md:text-3xl' : 'sr-only'}>{words}</p>
      {!shown && <div aria-hidden="true" className="flex min-h-[4rem] items-start md:min-h-[4.5rem]"><div className="mt-2 h-5 w-64 max-w-full animate-pulse rounded-full bg-squarage-black/[0.07] motion-reduce:animate-none" /></div>}
      {/* As many lines as the cart still holds (it is emptied only once the order is confirmed); a link's order has one */}
      <OrderSkeleton lines={lines} />
    </div>
  )
}
