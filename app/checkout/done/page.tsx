import { redirect } from 'next/navigation'
import { catalogSource } from '@/lib/catalog'
import DonePage from '@/components/checkout/DonePage'
import { photoOrigins } from '@/lib/checkoutServer'

// Noindex and a same-origin referrer come from app/checkout/layout.tsx. Not in the sitemap.
export default function Page() {
  if (catalogSource() !== 'admin') redirect('/products')
  // Where product photos come from, so the order's lines show their pictures (an order's line carries no variant id)
  return <DonePage photoOrigins={photoOrigins()} />
}
