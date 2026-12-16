// Server only: reads admin's store feed (GET <ADMIN_STORE_URL>/api/store/catalog with the
// bearer secret) and keeps the adapted catalog in Next's data cache for 60 seconds. The
// browser never calls admin; it reads this through /api/catalog.
import { unstable_cache } from 'next/cache'
import { adaptFeed, type Catalog, type StoreFeed } from '@/lib/storeFeed'

export const STORE_FEED_TAG = 'store-feed'
const TIMEOUT_MS = 8_000

export function isAdminStoreConfigured(): boolean {
  return Boolean(process.env.ADMIN_STORE_URL && process.env.ADMIN_STORE_SECRET)
}

async function fetchAdaptedFeed(): Promise<Catalog> {
  if (typeof window !== 'undefined') throw new Error('The store feed is read on the server only')
  const origin = process.env.ADMIN_STORE_URL
  const secret = process.env.ADMIN_STORE_SECRET
  if (!origin || !secret) throw new Error('ADMIN_STORE_URL or ADMIN_STORE_SECRET is not set')

  const response = await fetch(`${origin.replace(/\/+$/, '')}/api/store/catalog`, {
    headers: { Authorization: `Bearer ${secret}`, Accept: 'application/json' },
    cache: 'no-store', // the cache is unstable_cache below, which keeps only successes
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (!response.ok) throw new Error(`Store feed answered ${response.status}`)

  const feed = (await response.json()) as StoreFeed
  if (feed?.version !== 1 || !Array.isArray(feed.products) || !Array.isArray(feed.collections)) {
    throw new Error('Store feed is not version 1')
  }
  return adaptFeed(feed)
}

// A thrown error is not cached, so a failed read is retried on the next request.
const cachedFeed = unstable_cache(fetchAdaptedFeed, ['store-feed-v1', process.env.ADMIN_STORE_URL ?? ''], {
  revalidate: 60,
  tags: [STORE_FEED_TAG],
})

export async function getAdminCatalog(): Promise<Catalog> {
  return cachedFeed()
}
