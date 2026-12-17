import { redirect } from 'next/navigation'
import { catalogSource } from '@/lib/catalog'
import CheckoutPage from '@/components/checkout/CheckoutPage'
import { PREFILL_TIMEOUT_MS, prefillFromRead, readLinkParams } from '@/lib/checkoutPage'
import { fetchSharedDesign } from '@/lib/sharedDesignServer'

// With the catalog on Shopify this page does not exist for the customer: they go to the products.
// For a custom link (?link=<token>&option=<n>) the link's own customer, which the link page already
// shows, fills Full name and Email. Only those two values leave this file (never the phone, never
// logged); a link that cannot be read fills nothing, and the start call stays the judge of payment.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (catalogSource() !== 'admin') redirect('/products')
  const query = await searchParams
  const params = new URLSearchParams()
  for (const key of ['link', 'option']) if (typeof query[key] === 'string') params.set(key, query[key] as string)
  const link = readLinkParams(params.toString())
  let customer: { name: string; email: string } | null = null
  if (link.kind === 'link') {
    // A nicety: its own short limit, so a slow labs never slows the checkout (the link page keeps its longer one)
    customer = prefillFromRead(await fetchSharedDesign(link.link.token, PREFILL_TIMEOUT_MS))
  }
  // `linkPage` only shapes the first paint's placeholder (a link has no Deliver / Pick up choice)
  return <CheckoutPage linkCustomer={customer} linkPage={link.kind !== 'none'} />
}
