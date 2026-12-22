import type { Metadata } from 'next'
import { tokenPageReferrer } from '@/lib/analyticsAddress'

// An office order's payment link. The token in the address is a bearer, like a custom link's: never
// indexed, not in the sitemap, and its address is not sent on as a referrer (admin mode only; the
// same goes out as response headers from next.config.js).
export const metadata: Metadata = {
  title: 'Pay your order',
  robots: { index: false, follow: false },
  referrer: tokenPageReferrer(),
}

export default function PayLayout({ children }: { children: React.ReactNode }) {
  return children
}
