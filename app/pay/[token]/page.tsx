import { redirect } from 'next/navigation'
import { catalogSource } from '@/lib/catalog'
import CheckoutPage from '@/components/checkout/CheckoutPage'

// /pay/<token>: an order typed in the office, paid here in the checkout's own design (admin mode only).
// The server calls nothing for it: the token is handed to the page, which keeps it in memory and asks
// this site's own routes. A token of another shape calls nothing and reads "not available", like a link
// the office turned off. With the switch unset this page does what /checkout does.
export const dynamic = 'force-dynamic'

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  if (catalogSource() !== 'admin') redirect('/products')
  const { token } = await params
  return <CheckoutPage payToken={token} linkPage />
}
