import { NextResponse } from 'next/server'
import { getAdminCatalog } from '@/lib/storeFeedServer'
import { catalogSource } from '@/lib/catalog'

// The browser's read of the catalog when NEXT_PUBLIC_CATALOG_SOURCE=admin: admin's feed, already adapted,
// from the server's 60-second cache. The browser never calls admin and never sees its secret.
// With the switch on shopify this route does not exist (404), so it exposes nothing new.
export const dynamic = 'force-dynamic'

export async function GET() {
  if (catalogSource() !== 'admin') {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }
  try {
    const catalog = await getAdminCatalog()
    return NextResponse.json(catalog, {
      headers: { 'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300' },
    })
  } catch (error) {
    console.error('Error reading the store feed for /api/catalog:', error)
    return NextResponse.json({ problem: 'retry' }, { status: 503, headers: { 'Cache-Control': 'no-store' } })
  }
}
