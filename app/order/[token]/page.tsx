import type { Metadata } from 'next'
import Link from 'next/link'
import { headers } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { tokenPageReferrer } from '@/lib/analyticsAddress'
import { catalogSource } from '@/lib/catalog'
import { trustedClientIp } from '@/lib/checkoutGuard'
import { adminReceipt, adminStatus, photoOrigins } from '@/lib/checkoutServer'
import { orderNumberText, receiptClearing } from '@/lib/orderReceipt'
import OrderView from '@/components/checkout/OrderView'

// An order, for later visits (the emails link here): the customer's receipt, for a website order and
// for one made in the office (which may not be paid yet). Rendered per request from admin's status
// answer, which carries no email, phone, name or street. Noindex, its own canonical, not in the
// sitemap, and no referrer sent to other sites: the token in the address is the customer's own.
// No pay button and no purchase event here: the office sends its own payment link.
export const dynamic = 'force-dynamic'

export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const { token } = await params
  return {
    title: 'Your Order',
    robots: { index: false, follow: false },
    referrer: tokenPageReferrer(),
    alternates: { canonical: `https://www.squarage.com/order/${token}` },
  }
}

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-[100dvh] bg-cream pt-[60px] md:pt-[90px] lg:pt-[98px]">
      <div className="mx-auto max-w-xl px-4 py-8 md:px-8 md:py-12">
        <h1 className="mb-8 font-neue-haas text-3xl font-bold text-squarage-black md:text-4xl">Your order</h1>
        {children}
      </div>
    </main>
  )
}

export default async function OrderPage({ params }: { params: Promise<{ token: string }> }) {
  if (catalogSource() !== 'admin') redirect('/products')
  const { token } = await params
  // The visitor's own address goes with the call (the trust rule of the checkout routes), for admin's per-visitor limit
  // Asked the new way (X-Store-Order-Version: 2), so an order that is not paid is answered too
  const ip = trustedClientIp(await headers())
  const result = await adminReceipt(token, ip)
  // Outside any try/catch: notFound() works by throwing
  if (result.kind === 'not_found') notFound()
  if (result.kind === 'order') {
    // An order that is not paid may have a payment on its way (an office order paid from a bank account clears for
    // days). The receipt's own read cannot say so; the plain status call can, and is asked for such an order only.
    const clearing = result.order.state === 'unpaid' && receiptClearing(result.order, await adminStatus(token, ip))
    return <Frame><OrderView order={result.order} heading={`Order ${orderNumberText(result.order.number)}`} photoOrigins={photoOrigins()} receipt clearing={clearing} /></Frame>
  }
  const line =
    result.kind === 'confirming' ? 'We are confirming your payment. Reload this page in a minute.'
    : result.kind === 'open' ? 'This order was not paid.'
    : result.kind === 'expired' ? 'This checkout expired.'
    : 'We could not load your order. Please try again in a minute.'
  return (
    <Frame>
      <p className="font-neue-haas text-lg text-squarage-black">{line}</p>
      {(result.kind === 'open' || result.kind === 'expired') && (
        <p className="mt-3"><Link href="/checkout" className="font-neue-haas text-lg text-squarage-green underline">Go to checkout</Link></p>
      )}
      <p className="mt-3"><Link href="/contact" className="font-neue-haas text-lg text-squarage-green underline">Contact us</Link></p>
    </Frame>
  )
}
