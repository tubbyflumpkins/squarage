// The one module pages and components import for product data. Each read goes to Shopify
// (lib/shopify.ts, unchanged) or to admin's store feed, by the switch:
//   NEXT_PUBLIC_CATALOG_SOURCE, read by server and browser alike: 'shopify' (default) | 'admin'
// With 'shopify' every read makes the same call it made before this module existed.
// With 'admin' the server reads the cached feed (lib/storeFeedServer.ts) and the browser reads
// it through this site's /api/catalog, never from admin. The cart stays on lib/shopify.ts.
import { shopifyApi, type Product } from '@/lib/shopify'
import { serializeShopifyProduct } from '@/lib/productTypes'
import { minPrices, productsInCollection, type Catalog, type ProductRecord } from '@/lib/storeFeed'

export type CatalogSource = 'shopify' | 'admin'

/** One product page's data: SerializedProduct plus the collections it is in. */
export type { ProductRecord }

/**
 * What the grid, cards, preloaders and sitemap read. From Shopify it is the Buy SDK's
 * product; from admin it is the adapted record, which carries every field they read.
 */
export type CatalogProduct = Product | ProductRecord

type Price = { amount: string; currencyCode: string }

// One variable for both sides, so the server and the browser can never read from different
// sources. It is inlined at build time, so changing it needs a rebuild.
export function catalogSource(): CatalogSource {
  return process.env.NEXT_PUBLIC_CATALOG_SOURCE === 'admin' ? 'admin' : 'shopify'
}

/** The product pages' checkout line: Shopify is named only while checkout is Shopify's. */
export function secureCheckoutLabel(): string {
  return catalogSource() === 'admin' ? 'Secure checkout' : 'Secure checkout powered by Shopify'
}

/** The grids' empty-state line. Shopify mode keeps today's words, which name Shopify. */
export function emptyProductsMessage(): string {
  return catalogSource() === 'admin'
    ? 'Products are on their way. Check back soon.'
    : "Products coming soon! We're currently setting up our Shopify integration."
}

/**
 * Whether there is a catalog to read. For Shopify this is the exact check the callers made
 * inline before (both public Shopify variables set).
 */
export function isCatalogConfigured(): boolean {
  if (catalogSource() === 'shopify') {
    return Boolean(process.env.NEXT_PUBLIC_SHOPIFY_DOMAIN && process.env.NEXT_PUBLIC_SHOPIFY_STOREFRONT_ACCESS_TOKEN)
  }
  if (typeof window === 'undefined') {
    return Boolean(process.env.ADMIN_STORE_URL && process.env.ADMIN_STORE_SECRET)
  }
  return true
}

// --- admin: one feed, read once per server cache window, and in a tab at most once a minute ---

const BROWSER_CATALOG_TTL_MS = 60_000
let browserCatalog: { promise: Promise<Catalog>; at: number } | null = null

/** The browser's read: this site's /api/catalog, kept for a minute. */
async function browserCatalogRead(): Promise<Catalog> {
  if (!browserCatalog || Date.now() - browserCatalog.at > BROWSER_CATALOG_TTL_MS) {
    const entry = {
      at: Date.now(),
      promise: fetch('/api/catalog', { headers: { Accept: 'application/json' } })
        .then((response) => {
          if (!response.ok) throw new Error(`/api/catalog answered ${response.status}`)
          return response.json() as Promise<Catalog>
        })
        .catch((error) => {
          if (browserCatalog === entry) browserCatalog = null // let the next read try again
          throw error
        }),
    }
    browserCatalog = entry
  }
  return browserCatalog.promise
}

// --- the reads ---

function createCatalogApi(adminCatalog: () => Promise<Catalog>) {
  return {
  /** All products: Shopify's fetchAll(250) order, or admin's feed order. */
  async getProducts(): Promise<CatalogProduct[]> {
    if (catalogSource() === 'shopify') return shopifyApi.getProducts()
    try {
      return (await adminCatalog()).products
    } catch (error) {
      console.error('Error fetching products:', error)
      return []
    }
  },

  /**
   * One product with its collections, or null. The page passes it on without `collections`,
   * as before; the collections decide only which template renders it.
   */
  async getProductByHandle(handle: string): Promise<ProductRecord | null> {
    if (catalogSource() === 'shopify') {
      const product = await shopifyApi.getProductByHandle(handle)
      if (!product) return null
      const collections = ((product as any).collections ?? []) as Array<{ handle: string; title: string }>
      return {
        ...serializeShopifyProduct(product),
        collections: collections.map((c) => ({ handle: String(c.handle), title: String(c.title) })),
      }
    }
    try {
      return (await adminCatalog()).products.find((p) => p.handle === handle) ?? null
    } catch (error) {
      console.error('Error fetching product by handle:', error)
      return null
    }
  },

  /** A collection's products in its display order. */
  async getProductsByCollection(collectionHandle: string): Promise<CatalogProduct[]> {
    if (catalogSource() === 'shopify') return shopifyApi.getProductsByCollection(collectionHandle)
    try {
      return productsInCollection(await adminCatalog(), collectionHandle)
    } catch (error) {
      console.error('Error fetching products by collection:', error)
      return []
    }
  },

  /** Lowest variant price per handle; an unknown handle is left out. */
  async getProductPrices(handles: string[]): Promise<Record<string, Price>> {
    if (catalogSource() === 'shopify') return shopifyApi.getProductPrices(handles)
    if (handles.length === 0) return {}
    try {
      return minPrices(await adminCatalog(), handles)
    } catch (error) {
      console.error('Error fetching product prices:', error)
      return {}
    }
  },
}
}

/** The browser's reads (and, in a client component's server render, never called). Server code imports catalogApi from lib/catalogServer.ts, which reads the feed directly. */
export const catalogApi = createCatalogApi(browserCatalogRead)

export { createCatalogApi }
