import type { Metadata } from 'next'
import { catalogSource } from '@/lib/catalog'

// Checkout and its done page: never indexed, never in the sitemap, and no address sent on to other
// sites as a referrer (the done page's address carries the customer's own status token).
export const metadata: Metadata = {
  title: 'Checkout',
  robots: { index: false, follow: false },
  // `origin`, not `same-origin`: the next page of this site must not receive this address as its referrer
  referrer: catalogSource() === 'admin' ? 'origin' : undefined,
}

export default function CheckoutLayout({ children }: { children: React.ReactNode }) {
  return children
}
