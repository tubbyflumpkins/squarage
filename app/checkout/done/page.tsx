import { redirect } from 'next/navigation'
import { catalogSource } from '@/lib/catalog'
import DonePage from '@/components/checkout/DonePage'

// Noindex and a same-origin referrer come from app/checkout/layout.tsx. Not in the sitemap.
export default function Page() {
  if (catalogSource() !== 'admin') redirect('/products')
  return <DonePage />
}
