'use client'

// /checkout/done?t=<statusToken>. Stripe returns the customer here, and a card payment sends the
// page here itself. The address says nothing about whether the payment worked, so the page asks
// its own server (which asks admin) and shows what the answer says:
//   confirming: ask again, gently (1 s growing to 5 s), for about two minutes; a failed ask does not
//     stop the loop and does not leave the page;
//   paid or later: the order, and only now the cart and the stored checkout are cleared;
//   open: back to /checkout with one line; expired: a plain line with a way back; 404 or no token.
import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useCart } from '@/context/CartContext'
import { STATUS_TOKEN, type Order } from '@/lib/checkout'
import { CHECKOUT_NOTICE_KEY, CHECKOUT_STORAGE_KEY, INITIATED_KEY, doneView, pollDelayMs, type DoneView } from '@/lib/checkoutPage'
import { getStatus } from '@/lib/checkoutClient'
import { reportPurchase } from '@/lib/purchaseClient'
import OrderView from './OrderView'

type Seen = { kind: string; order?: Order }

export default function DonePage() {
  const { clearCart } = useCart()
  const [token, setToken] = useState<string | null | undefined>(undefined)
  const [seen, setSeen] = useState<Seen | null>(null)
  const [view, setView] = useState<DoneView>({ kind: 'confirming' })
  const cleared = useRef(false)

  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get('t')
    setToken(t && STATUS_TOKEN.test(t) ? t : null)
  }, [])

  useEffect(() => {
    if (!token) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | null = null
    const started = Date.now()
    let attempt = 0

    const ask = async () => {
      const answer = await getStatus(token)
      if (stopped) return
      const elapsed = Date.now() - started
      const next = doneView(answer, elapsed)
      setSeen({ kind: answer.kind, order: answer.kind === 'order' ? answer.order : undefined })
      setView(next)
      if (next.kind === 'paid') {
        if (!cleared.current) {
          cleared.current = true
          clearCart() // only now, never on arrival
          try { window.localStorage.removeItem(CHECKOUT_STORAGE_KEY); window.sessionStorage.removeItem(INITIATED_KEY) } catch { /* nothing to clear */ }
          // One purchase event per order (Meta through the server, then Google Analytics), never on the order page
          if (answer.kind === 'order' && ['paid', 'shipped', 'delivered'].includes(answer.order.state)) void reportPurchase(token, answer.order.number)
        }
        return
      }
      if (next.kind === 'open') {
        try { window.sessionStorage.setItem(CHECKOUT_NOTICE_KEY, 'open') } catch { /* the notice is a courtesy */ }
        window.location.replace('/checkout')
        return
      }
      if (next.kind === 'confirming') {
        timer = setTimeout(ask, pollDelayMs(attempt++))
      }
    }
    void ask()
    return () => { stopped = true; if (timer) clearTimeout(timer) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token])

  return (
    <main className="min-h-[100dvh] bg-cream pt-[60px] md:pt-[90px] lg:pt-[98px]">
      <div className="mx-auto max-w-xl px-4 py-8 md:px-8 md:py-12">
        <h1 className="mb-8 font-neue-haas text-3xl font-bold text-squarage-black md:text-4xl">Thank you</h1>
        <Body token={token} view={view} order={seen?.order} />
      </div>
    </main>
  )
}

function Body({ token, view, order }: { token: string | null | undefined; view: DoneView; order?: Order }) {
  if (token === undefined) return <p aria-live="polite" className="font-neue-haas text-lg text-squarage-black/70">Loading...</p>
  if (token === null || view.kind === 'missing') {
    return (
      <p className="font-neue-haas text-lg text-squarage-black">
        We couldn&apos;t find that order. <Link href="/contact" className="text-squarage-green underline">Contact us</Link> and we will sort it out.
      </p>
    )
  }
  if (view.kind === 'paid' && order) {
    return <OrderView order={order} orderHref={`/order/${token}`} heading={`Thank you. Your order #${order.number} is confirmed.`} />
  }
  if (view.kind === 'expired') {
    return (
      <p className="font-neue-haas text-lg text-squarage-black">
        This checkout expired. Your cart is still here. <Link href="/checkout" className="text-squarage-green underline">Go back to checkout</Link>
      </p>
    )
  }
  if (view.kind === 'slow') {
    return (
      <p aria-live="polite" className="font-neue-haas text-lg text-squarage-black">
        This is taking longer than usual. We will email you as soon as it is confirmed. <Link href="/contact" className="text-squarage-green underline">Contact us</Link> if you have a question.
      </p>
    )
  }
  return <p aria-live="polite" className="font-neue-haas text-lg text-squarage-black/80">Confirming your payment...</p>
}
