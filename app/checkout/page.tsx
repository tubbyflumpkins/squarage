import { redirect } from 'next/navigation'
import { catalogSource } from '@/lib/catalog'
import CheckoutPage from '@/components/checkout/CheckoutPage'

// With the catalog on Shopify this page does not exist for the customer: they go to the products.
export default function Page() {
  if (catalogSource() !== 'admin') redirect('/products')
  return <CheckoutPage />
}
