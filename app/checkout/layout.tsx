import type { Metadata } from 'next'

// Checkout and its done page: never indexed, never in the sitemap, and no address sent on to other
// sites as a referrer (the done page's address carries the customer's own status token).
export const metadata: Metadata = {
  title: 'Checkout',
  robots: { index: false, follow: false },
  referrer: 'same-origin',
}

export default function CheckoutLayout({ children }: { children: React.ReactNode }) {
  return children
}
