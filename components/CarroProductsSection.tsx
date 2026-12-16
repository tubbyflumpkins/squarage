'use client'

import { useState, useEffect } from 'react'
import { catalogApi, isCatalogConfigured, type CatalogProduct as Product } from '@/lib/catalog'
import ProductGrid from '@/components/ProductGrid'
import MobileCollectionPreloader from '@/components/MobileCollectionPreloader'

export default function CarroProductsSection() {
  const [products, setProducts] = useState<Product[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const fetchProducts = async () => {
      try {
        // Check if the product source is configured
        if (!isCatalogConfigured()) {
          console.log('Shopify not configured yet - showing placeholder state')
          setProducts([])
          setLoading(false)
          return
        }
        
        // Fetch products by collection handle 'tiled' 
        const tiledProducts = await catalogApi.getProductsByCollection('tiled')
        setProducts(tiledProducts)
      } catch (error) {
        console.error('Error fetching Tiled products:', error)
        setProducts([])
      } finally {
        setLoading(false)
      }
    }

    fetchProducts()
  }, [])

  return (
    <section className="pt-8 lg:pt-12 pb-20 px-6 bg-cream">
      <div>
        {/* Mobile-only preloader - won't affect desktop */}
        <MobileCollectionPreloader products={products} />

        {/* Products Grid - no title */}
        <ProductGrid 
          products={products}
          loading={loading}
          emptyMessage="Products coming soon! We&apos;re currently setting up our Shopify integration."
        />
      </div>
    </section>
  )
}