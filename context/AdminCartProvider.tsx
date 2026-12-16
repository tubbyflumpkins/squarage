'use client'

// The cart when NEXT_PUBLIC_CATALOG_SOURCE=admin: it lives in the browser. localStorage holds
// only { version: 1, lines: [{ variantId, quantity }] } (lib/cart.ts); every title, price and
// photo shown is resolved against the catalog (/api/catalog, through lib/catalog.ts). No
// request goes to Shopify. It provides the same useCart() as the Shopify cart, with the same
// line shape, so the drawer, the summary and every Add to Cart button work unchanged.
import React, { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { CartContext, type CartContextType } from '@/context/cartContextValue'
import { catalogApi, type ProductRecord } from '@/lib/catalog'
import { trackMetaEvent } from '@/lib/metaPixel'
import {
  CART_STORAGE_KEY,
  UNAVAILABLE_NOTICE,
  addLine,
  cartTotals,
  emptyCart,
  findVariant,
  parseStoredCart,
  reconcile,
  removeLine,
  serializeCart,
  setQuantity,
  storedQuantity,
  type CartLine,
  type StoredCart,
} from '@/lib/cart'

const CHECKOUT_PATH = '/checkout'
const LOAD_ERROR = 'We could not load your cart. Please try again.'

function readStored(): StoredCart {
  try {
    return parseStoredCart(window.localStorage.getItem(CART_STORAGE_KEY))
  } catch {
    return emptyCart() // storage blocked (private mode, a sandboxed frame)
  }
}

function writeStored(cart: StoredCart) {
  try {
    if (cart.lines.length === 0) window.localStorage.removeItem(CART_STORAGE_KEY)
    else window.localStorage.setItem(CART_STORAGE_KEY, serializeCart(cart))
  } catch {
    // Storage full or blocked: the cart still works for this page view
  }
}

/** Empties the stored cart. For the checkout's paid page (next task); the drawer follows via the storage event in other tabs and clearCart() in this one. */
export function clearCart() {
  writeStored(emptyCart())
}

// Products in admin mode are always adapted records.
async function loadProducts(): Promise<ProductRecord[]> {
  const products = await catalogApi.getProducts()
  if (products.length === 0) throw new Error('The catalog is empty or could not be read')
  return products as ProductRecord[]
}

export function AdminCartProvider({ children }: { children: ReactNode }) {
  const [isOpen, setIsOpen] = useState(false)
  const [lineItems, setLineItems] = useState<CartLine[]>([])
  const [storedCount, setStoredCount] = useState(0)
  const [catalogReadable, setCatalogReadable] = useState(true)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const loadSeq = useRef(0)

  // Read storage, resolve against the catalog, and show it. A line that is gone or not for
  // sale is dropped from storage and the notice shows once. If the catalog cannot be read the
  // stored lines are kept untouched and the drawer shows the error.
  const refresh = useCallback(async (options: { open?: boolean } = {}) => {
    const seq = ++loadSeq.current
    const stored = readStored()
    setStoredCount(storedQuantity(stored))
    if (stored.lines.length === 0) {
      setLineItems([])
      setCatalogReadable(true)
      return
    }
    setIsLoading(true)
    try {
      const products = await loadProducts()
      if (seq !== loadSeq.current) return
      const result = reconcile(stored, products)
      if (result.dropped > 0) {
        writeStored(result.cart)
        setError(UNAVAILABLE_NOTICE)
        if (options.open) setIsOpen(true)
      }
      setLineItems(result.lines)
      setStoredCount(storedQuantity(result.cart))
      setCatalogReadable(true)
    } catch (err) {
      if (seq !== loadSeq.current) return
      console.error('Error loading the cart:', err)
      setCatalogReadable(false)
      setError(LOAD_ERROR)
    } finally {
      if (seq === loadSeq.current) setIsLoading(false)
    }
  }, [])

  // After mount only, so the server render and the first client render agree (empty cart).
  useEffect(() => {
    refresh()
  }, [refresh])

  // Another tab changed the cart.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === CART_STORAGE_KEY || event.key === null) refresh()
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [refresh])

  const addToCart = useCallback(async (variantId: string, quantity: number = 1) => {
    setError(null)
    setIsLoading(true)
    try {
      const products = await loadProducts()
      const found = findVariant(products, variantId)
      if (!found || !found.variant.availableForSale) throw new Error(`Variant not for sale: ${variantId}`)
      writeStored(addLine(readStored(), variantId, quantity))
      await refresh()
      setIsOpen(true)

      // Meta AddToCart, as the Shopify cart fires it (no-ops without marketing consent)
      const itemPrice = parseFloat(found.variant.price.amount)
      trackMetaEvent('AddToCart', {
        content_ids: [variantId],
        content_name: found.product.title,
        content_type: 'product',
        value: itemPrice * quantity,
        currency: found.variant.price.currencyCode || 'USD',
        contents: [{ id: variantId, quantity, item_price: itemPrice }],
      })
    } catch (err) {
      console.error('Error adding to cart:', err)
      setError('Failed to add item to cart. Please try again.')
      setIsOpen(true)
    } finally {
      setIsLoading(false)
    }
  }, [refresh])

  const updateCartItem = useCallback(async (lineItemId: string, quantity: number) => {
    setError(null)
    writeStored(setQuantity(readStored(), lineItemId, quantity))
    await refresh()
  }, [refresh])

  const removeFromCart = useCallback(async (lineItemId: string) => {
    setError(null)
    writeStored(removeLine(readStored(), lineItemId))
    await refresh()
  }, [refresh])

  const clear = useCallback(() => {
    clearCart()
    refresh()
  }, [refresh])

  const openCart = useCallback(() => {
    setIsOpen(true)
    if (!catalogReadable) refresh() // try again when the customer looks
  }, [catalogReadable, refresh])

  const toggleCart = useCallback(() => {
    if (!isOpen && !catalogReadable) refresh()
    setIsOpen(!isOpen)
  }, [isOpen, catalogReadable, refresh])

  const closeCart = useCallback(() => {
    setIsOpen(false)
    setError(null)
  }, [])

  const value = useMemo<CartContextType>(() => {
    const totals = cartTotals(lineItems)
    return {
      state: {
        isOpen,
        lineItems: lineItems as any,
        checkoutId: null,
        checkoutUrl: lineItems.length > 0 ? CHECKOUT_PATH : null,
        totalPrice: totals.subtotal,
        subtotalPrice: totals.subtotal,
        // While the catalog cannot be read, the badge still counts what is stored.
        totalQuantity: catalogReadable ? totals.totalQuantity : storedCount,
        isLoading,
        error,
      },
      addToCart,
      updateCartItem,
      removeFromCart,
      clearCart: clear,
      toggleCart,
      openCart,
      closeCart,
    }
  }, [isOpen, lineItems, catalogReadable, storedCount, isLoading, error, addToCart, updateCartItem, removeFromCart, clear, toggleCart, openCart, closeCart])

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>
}
