// Server only: reads admin's store feed (GET <ADMIN_STORE_URL>/api/store/catalog with the
// bearer secret) and keeps the adapted catalog in Next's data cache for 60 seconds. The
// browser never calls admin; it reads this through /api/catalog.
//
// When admin cannot answer (contract ruling 8): the last good feed keeps being served, a
// failure is remembered for 30 seconds so page views do not each call admin, and every
// failure is logged with the fixed prefix "[store-feed]". A feed with no products or the
// wrong shape is a failure and never replaces a good one.
import 'server-only'
import { unstable_cache } from 'next/cache'
import { adaptFeed, feedProblem, type Catalog } from '@/lib/storeFeed'
import { sitePhotoAddress } from '@/lib/sitePhoto'

export const STORE_FEED_TAG = 'store-feed'
const TIMEOUT_MS = 8_000
const FAILURE_HOLD_MS = 30_000

// Per server instance. lastGood backs up the data cache (which itself serves a stale entry
// while a background refresh fails); lastFailure holds admin off for 30 seconds.
let lastGood: Catalog | null = null
let lastFailure: { at: number; message: string } | null = null

async function fetchAdaptedFeed(): Promise<Catalog> {
  if (typeof window !== 'undefined') throw new Error('The store feed is read on the server only')
  if (lastFailure && Date.now() - lastFailure.at < FAILURE_HOLD_MS) {
    throw new Error(`[store-feed] not retried yet after: ${lastFailure.message}`)
  }
  try {
    const origin = process.env.ADMIN_STORE_URL
    const secret = process.env.ADMIN_STORE_SECRET
    if (!origin || !secret) throw new Error('ADMIN_STORE_URL or ADMIN_STORE_SECRET is not set')

    const response = await fetch(`${origin.replace(/\/+$/, '')}/api/store/catalog`, {
      headers: { Authorization: `Bearer ${secret}`, Accept: 'application/json' },
      cache: 'no-store', // the cache is unstable_cache below, which keeps only successes
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!response.ok) throw new Error(`answered ${response.status}`)

    const feed: unknown = await response.json()
    const problem = feedProblem(feed)
    if (problem) throw new Error(`refused the feed: ${problem}`)

    // A photo on admin's own origin is shown from this site (/media/<id>): no page holds admin's address
    const catalog = adaptFeed(feed as Parameters<typeof adaptFeed>[0], (src) => sitePhotoAddress(src, origin))
    lastFailure = null
    lastGood = catalog
    return catalog
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    lastFailure = { at: Date.now(), message }
    console.error(`[store-feed] read failed: ${message}`)
    throw error
  }
}

// A thrown error is not cached by unstable_cache; the hold above stands in for that.
const cachedFeed = unstable_cache(fetchAdaptedFeed, ['store-feed-v2', process.env.ADMIN_STORE_URL ?? ''], {
  revalidate: 60,
  tags: [STORE_FEED_TAG],
})

/** The adapted catalog. Throws only when admin has never answered well on this instance. */
export async function getAdminCatalog(): Promise<Catalog> {
  try {
    const catalog = await cachedFeed()
    lastGood = catalog
    return catalog
  } catch (error) {
    if (lastGood) {
      console.error('[store-feed] serving the last good feed')
      return lastGood
    }
    throw error
  }
}
