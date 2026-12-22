import type { NextRequest } from 'next/server'
import { openAndLimited } from '@/lib/checkoutGuard'
import { sitePhotoResponse } from '@/lib/sitePhotoServer'

// A product photo, in admin mode: the catalog's photos that live on admin are shown from this path, so a
// browser never meets admin's host (lib/sitePhoto.ts). The site's server asks admin for the photo by its id
// and passes the bytes on with admin's cache header. With the switch on shopify this route is a 404, as
// every admin-mode route is. The limit is a page's worth of photos many times over, per visitor.
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = openAndLimited(request, 'media', 1200)
  if ('response' in gate) return gate.response
  const { id } = await params
  return sitePhotoResponse(id)
}
