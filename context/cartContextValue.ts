// The cart's types and the one context object. The Shopify provider (CartContext.tsx) and the
// admin provider (AdminCartProvider.tsx) both fill it; neither imports the other's file for it.
import { createContext } from 'react'

// Cart types
export interface CartLineItem {
  id: string
  variantId: string
  productId: string
  title: string
  variantTitle: string
  quantity: number
  price: {
    amount: string
    currencyCode: string
  }
  image?: {
    url: string
    altText?: string
  }
}

export interface CartState {
  isOpen: boolean
  lineItems: CartLineItem[]
  checkoutId: string | null
  checkoutUrl: string | null
  totalPrice: {
    amount: string
    currencyCode: string
  }
  subtotalPrice: {
    amount: string
    currencyCode: string
  }
  totalQuantity: number
  isLoading: boolean
  error: string | null
}

export interface CartContextType {
  state: CartState
  addToCart: (variantId: string, quantity?: number) => Promise<void>
  updateCartItem: (lineItemId: string, quantity: number) => Promise<void>
  removeFromCart: (lineItemId: string) => Promise<void>
  clearCart: () => void
  /**
   * Admin mode only (the Shopify cart has none): makes these lines the cart. For the checkout page, which
   * puts the cart back as the open checkout holds it when an update of the order failed.
   */
  replaceLines?: (lines: { variantId: string; quantity: number }[]) => Promise<void>
  toggleCart: () => void
  openCart: () => void
  closeCart: () => void
}

export const CartContext = createContext<CartContextType | undefined>(undefined)

