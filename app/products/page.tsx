import { isCatalogConfigured, type CatalogProduct } from '@/lib/catalog'
import { catalogApi } from '@/lib/catalogServer'
import ProductsPageClient from '@/components/ProductsPageClient'

// Regenerate at most every 10 minutes: keeps the catalog server-rendered
// for crawlers without hitting the product source on every request
export const revalidate = 600

const COLLECTION_NAMES = ['tiled', 'warped', 'pose']

async function fetchCatalog(): Promise<{
  products: CatalogProduct[]
  collections: Record<string, CatalogProduct[]>
}> {
  if (!isCatalogConfigured()) {
    return { products: [], collections: {} }
  }

  try {
    const [products, ...collectionLists] = await Promise.all([
      catalogApi.getProducts(),
      ...COLLECTION_NAMES.map((name) =>
        catalogApi.getProductsByCollection(name).catch(() => [] as CatalogProduct[])
      ),
    ])

    const collections: Record<string, CatalogProduct[]> = {}
    COLLECTION_NAMES.forEach((name, index) => {
      collections[name] = collectionLists[index]
    })

    // shopify-buy returns model instances; strip to plain objects so they
    // can cross the server -> client component boundary
    return JSON.parse(JSON.stringify({ products, collections }))
  } catch (error) {
    console.error('Error fetching catalog for /products:', error)
    return { products: [], collections: {} }
  }
}

export default async function ProductsPage() {
  const { products, collections } = await fetchCatalog()

  return (
    <ProductsPageClient
      initialProducts={products}
      initialCollectionProducts={collections}
    />
  )
}
