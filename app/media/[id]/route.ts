import type { NextRequest } from 'next/server'
import { openAndLimited } from '@/lib/checkoutGuard'
import { rateLimit } from '@/lib/email'
import { MEDIA_UNKNOWN_PER_MINUTE, mediaStep, plainMediaAddress } from '@/lib/sitePhoto'
import { catalogPhotoIds, sitePhotoResponse } from '@/lib/sitePhotoServer'

// A product photo, in admin mode: the catalog's photos that live on admin are shown from this path, so a
// browser never meets admin's host (lib/sitePhoto.ts). The site's server asks admin for the photo by its id
// and passes the bytes on with admin's cache header. With the switch on shopify this route is a 404, as
// every admin-mode route is. The limit is a page's worth of photos many times over, per visitor. An id the
// catalog does not name has a much lower one (`mediaStep`): it may name no photo, such an answer is never kept
// by the edge, and admin counts every call of the site's as one caller's.
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = openAndLimited(request, 'media', 1200)
  if ('response' in gate) return gate.response
  const { id } = await params
  // One photo, one address: with a query, other letters or a %xx the edge would keep each as a new answer
  if (!plainMediaAddress(request.url, id)) return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } })
  const step = mediaStep(id, await catalogPhotoIds(), () => rateLimit(`checkout:media-unknown:${gate.ip ?? 'local'}`, MEDIA_UNKNOWN_PER_MINUTE))
  if (step === 'slow') return new Response(null, { status: 429, headers: { 'Cache-Control': 'no-store', 'Retry-After': '60' } })
  if (step === 'not_found') return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } })
  return sitePhotoResponse(id)
}
