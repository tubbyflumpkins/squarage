// Admin's store feed and the adapter that turns it into the shape the pages read.
// Pure and client-safe: no fetch, no environment. Checked by scripts/verifyCatalogAdapter.ts.
import type { SerializedProduct } from '@/lib/productTypes'

export type StoreFeed = {
  version: 1
  generatedAt: string
  collections: FeedCollection[]
  products: FeedProduct[]
}

export type FeedCollection = {
  handle: string
  title: string
  productHandles: string[]
}

export type FeedProduct = {
  id: string
  handle: string
  title: string
  description: string
  productType: string
  tags: string[]
  createdAt: string
  updatedAt: string
  availableForSale: boolean
  collections: Array<{ handle: string; title: string }>
  sizeText: string
  options: Array<{ id: string; name: string; values: string[] }>
  variants: Array<{
    id: string
    title: string
    availableForSale: boolean
    priceCents: number
    selectedOptions: Array<{ name: string; value: string }>
    imageId: string | null
  }>
  images: Array<{
    id: string
    src: string
    alt: string
    width: number
    height: number
    role: 'photo' | 'dimensions'
    variantId: string | null
    optionValues: string[]
  }>
}

// A product with no options (contract ruling 1) has `options: []` and one variant titled
// 'Default Title' with `selectedOptions: []`; the adapter passes both through as given.
export type ProductRecord = SerializedProduct & { collections: Array<{ handle: string; title: string }> }

export type Catalog = {
  products: ProductRecord[]
  collections: FeedCollection[]
}

type FeedImage = FeedProduct['images'][number]

// --- Shape check (ruling 8: a feed that does not match the shape, or has no products, is a
// failure and never replaces a good one). Returns the first problem, or null when it is fine.

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isString = (v: unknown): v is string => typeof v === 'string'
const isStringArray = (v: unknown): v is string[] => Array.isArray(v) && v.every(isString)

function fieldProblems(value: unknown, at: string, fields: Record<string, (v: unknown) => boolean>): string | null {
  if (!isObject(value)) return `${at} is not an object`
  for (const [key, ok] of Object.entries(fields)) {
    if (!ok(value[key])) return `${at}.${key} is missing or has the wrong type`
  }
  return null
}

function listProblem(value: unknown, at: string, each: (item: unknown, at: string) => string | null): string | null {
  if (!Array.isArray(value)) return `${at} is not an array`
  for (let i = 0; i < value.length; i++) {
    const problem = each(value[i], `${at}[${i}]`)
    if (problem) return problem
  }
  return null
}

const stringOrNull = (v: unknown) => v === null || isString(v)

function productProblem(product: unknown, at: string): string | null {
  return fieldProblems(product, at, {
    id: isString, handle: (v) => isString(v) && v.length > 0, title: isString, description: isString,
    productType: isString, tags: isStringArray, createdAt: isString, updatedAt: isString,
    availableForSale: (v) => typeof v === 'boolean', sizeText: isString,
    collections: Array.isArray, options: Array.isArray, images: Array.isArray,
    variants: (v) => Array.isArray(v) && v.length > 0,
  })
    ?? listProblem((product as FeedProduct).collections, `${at}.collections`, (c, cat) =>
      fieldProblems(c, cat, { handle: isString, title: isString }))
    ?? listProblem((product as FeedProduct).options, `${at}.options`, (o, oat) =>
      fieldProblems(o, oat, { id: isString, name: isString, values: isStringArray }))
    ?? listProblem((product as FeedProduct).variants, `${at}.variants`, (v, vat) =>
      fieldProblems(v, vat, {
        id: (x) => isString(x) && x.length > 0, title: isString, availableForSale: (x) => typeof x === 'boolean',
        priceCents: (x) => Number.isInteger(x) && (x as number) >= 0, imageId: stringOrNull,
        selectedOptions: (x) => Array.isArray(x) && x.every((o) => isObject(o) && isString(o.name) && isString(o.value)),
      }))
    ?? listProblem((product as FeedProduct).images, `${at}.images`, (img, iat) =>
      fieldProblems(img, iat, {
        id: isString, src: (x) => isString(x) && /^https?:\/\//.test(x), alt: isString,
        width: (x) => typeof x === 'number' && Number.isFinite(x), height: (x) => typeof x === 'number' && Number.isFinite(x),
        role: (x) => x === 'photo' || x === 'dimensions', variantId: stringOrNull, optionValues: isStringArray,
      }))
}

export function feedProblem(feed: unknown): string | null {
  return fieldProblems(feed, 'feed', {
    version: (v) => v === 1,
    collections: Array.isArray,
    products: (v) => Array.isArray(v) && v.length > 0,
  })
    ?? listProblem((feed as StoreFeed).collections, 'feed.collections', (c, at) =>
      fieldProblems(c, at, { handle: isString, title: isString, productHandles: isStringArray }))
    ?? listProblem((feed as StoreFeed).products, 'feed.products', productProblem)
}

// Today's pages find the dimension drawing, a Warped finish or size photo and a Tiled colour
// photo by searching altText (and only when it is empty, the file name). So altText is, joined
// by single spaces and skipping empties: "dimensions" for the drawing, each option value the
// photo shows, then admin's alt. The pages' rules then work unchanged.
export function legacyAltText(image: FeedImage): string {
  return [image.role === 'dimensions' ? 'dimensions' : '', ...image.optionValues, image.alt]
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
    .join(' ')
}

/** A photo's address as the pages may hold it. The feed's own when none is given (lib/sitePhoto.ts has the site's). */
export type PhotoSrc = (src: string) => string

export function adaptProduct(product: FeedProduct, photoSrc: PhotoSrc = (src) => src): ProductRecord {
  const imagesById = new Map(product.images.map((image) => [image.id, image]))
  return {
    id: product.id,
    title: product.title,
    handle: product.handle,
    description: product.description,
    descriptionHtml: '',
    availableForSale: product.availableForSale,
    createdAt: product.createdAt,
    updatedAt: product.updatedAt,
    productType: product.productType,
    vendor: 'Squarage',
    tags: [...product.tags],
    options: product.options.map((option) => ({ id: option.id, name: option.name, values: [...option.values] })),
    variants: product.variants.map((variant) => {
      const image = variant.imageId === null ? undefined : imagesById.get(variant.imageId)
      return {
        id: variant.id,
        title: variant.title,
        availableForSale: variant.availableForSale,
        price: { amount: (variant.priceCents / 100).toFixed(2), currencyCode: 'USD' },
        compareAtPrice: null,
        selectedOptions: variant.selectedOptions.map((o) => ({ name: o.name, value: o.value })),
        image: image ? { id: image.id, src: photoSrc(image.src), altText: legacyAltText(image) } : null,
      }
    }),
    images: product.images.map((image) => ({
      id: image.id,
      src: photoSrc(image.src),
      altText: legacyAltText(image),
      width: image.width,
      height: image.height,
    })),
    // The pages read the size text from the custom.size metafield, as Shopify served it.
    metafields: product.sizeText
      ? [{ id: 'size', namespace: 'custom', key: 'size', value: product.sizeText, type: 'multi_line_text_field' }]
      : [],
    collections: product.collections.map((c) => ({ handle: c.handle, title: c.title })),
  }
}

export function adaptFeed(feed: StoreFeed, photoSrc?: PhotoSrc): Catalog {
  return {
    products: feed.products.map((product) => adaptProduct(product, photoSrc)),
    collections: feed.collections.map((c) => ({ handle: c.handle, title: c.title, productHandles: [...c.productHandles] })),
  }
}

// The products of a collection in its display order; a handle the feed lacks is skipped.
export function productsInCollection(catalog: Catalog, handle: string): ProductRecord[] {
  const collection = catalog.collections.find((c) => c.handle === handle)
  if (!collection) return []
  const byHandle = new Map(catalog.products.map((p) => [p.handle, p]))
  return collection.productHandles.flatMap((h) => {
    const product = byHandle.get(h)
    return product ? [product] : []
  })
}

// Lowest variant price per handle, like Shopify's priceRange.minVariantPrice. A handle the
// feed does not know is left out.
export function minPrices(catalog: Catalog, handles: string[]): Record<string, { amount: string; currencyCode: string }> {
  const prices: Record<string, { amount: string; currencyCode: string }> = {}
  for (const handle of handles) {
    const product = catalog.products.find((p) => p.handle === handle)
    if (!product || product.variants.length === 0) continue
    const lowest = product.variants.reduce((min, v) =>
      parseFloat(v.price.amount) < parseFloat(min.price.amount) ? v : min)
    prices[handle] = { ...lowest.price }
  }
  return prices
}
