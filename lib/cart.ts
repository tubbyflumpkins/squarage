// The cart's rules when the catalog source is admin: pure, no React, no window. Checked by
// scripts/verifyCart.ts. The browser glue (localStorage, tabs, the provider) lives in
// context/AdminCartProvider.tsx.
//
// What is stored is only { version: 1, lines: [{ variantId, quantity }] }: never a price, a
// title or a photo. Everything shown is resolved against the catalog at the time.
import type { ProductRecord } from '@/lib/storeFeed'

export const CART_STORAGE_KEY = 'squarage_cart_v1'
export const MIN_QUANTITY = 1
export const MAX_QUANTITY = 99
/** More lines than any real order; also Meta's limit on content ids per event. */
export const MAX_LINES = 50
const MAX_VARIANT_ID_LENGTH = 256

export const UNAVAILABLE_NOTICE = 'Something in your cart is no longer available. We took it out.'

export type StoredLine = { variantId: string; quantity: number }
export type StoredCart = { version: 1; lines: StoredLine[] }

type Money = { amount: string; currencyCode: string }

/** A line as the drawer reads it: item.id, quantity, title, variant.{id, title, price, image}. */
export type CartLine = {
  id: string
  quantity: number
  title: string
  variant: {
    id: string
    title: string
    price: Money
    image: { src: string; altText: string } | null
    product: { title: string; handle: string }
  }
}

export const emptyCart = (): StoredCart => ({ version: 1, lines: [] })

// A quantity as a whole number in 1..99, or null when the line should go.
function cleanQuantity(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  const whole = Math.floor(value)
  if (whole < MIN_QUANTITY) return null
  return Math.min(whole, MAX_QUANTITY)
}

function cleanVariantId(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 && value.length <= MAX_VARIANT_ID_LENGTH ? value : null
}

/** Merges duplicate variants (quantities added, then capped) and keeps at most MAX_LINES. */
function normalizeLines(lines: StoredLine[]): StoredLine[] {
  const out: StoredLine[] = []
  for (const line of lines) {
    const existing = out.find((l) => l.variantId === line.variantId)
    if (existing) existing.quantity = Math.min(existing.quantity + line.quantity, MAX_QUANTITY)
    else if (out.length < MAX_LINES) out.push({ variantId: line.variantId, quantity: line.quantity })
  }
  return out
}

/** Reads whatever is stored. Never throws: anything unreadable gives an empty or trimmed cart. */
export function parseStoredCart(raw: string | null | undefined): StoredCart {
  if (typeof raw !== 'string' || raw.length === 0) return emptyCart()
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return emptyCart()
  }
  if (typeof data !== 'object' || data === null) return emptyCart()
  const { version, lines } = data as { version?: unknown; lines?: unknown }
  if (version !== 1 || !Array.isArray(lines)) return emptyCart()
  const clean: StoredLine[] = []
  for (const line of lines) {
    if (typeof line !== 'object' || line === null) continue
    const variantId = cleanVariantId((line as { variantId?: unknown }).variantId)
    const quantity = cleanQuantity((line as { quantity?: unknown }).quantity)
    if (variantId && quantity) clean.push({ variantId, quantity })
  }
  return { version: 1, lines: normalizeLines(clean) }
}

export function serializeCart(cart: StoredCart): string {
  return JSON.stringify({ version: 1, lines: cart.lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity })) })
}

/** Adds a variant; one already in the cart has its quantity raised (capped at 99). */
export function addLine(cart: StoredCart, variantId: string, quantity = 1): StoredCart {
  const id = cleanVariantId(variantId)
  const qty = cleanQuantity(quantity)
  if (!id || !qty) return cart
  return { version: 1, lines: normalizeLines([...cart.lines, { variantId: id, quantity: qty }]) }
}

/** Sets a line's quantity: a whole number up to 99; 0 or less removes the line. */
export function setQuantity(cart: StoredCart, variantId: string, quantity: number): StoredCart {
  if (!cart.lines.some((l) => l.variantId === variantId)) return cart
  if (typeof quantity === 'number' && quantity <= 0) return removeLine(cart, variantId)
  const qty = cleanQuantity(quantity)
  if (!qty) return cart
  return { version: 1, lines: cart.lines.map((l) => (l.variantId === variantId ? { ...l, quantity: qty } : l)) }
}

export function removeLine(cart: StoredCart, variantId: string): StoredCart {
  return { version: 1, lines: cart.lines.filter((l) => l.variantId !== variantId) }
}

type VariantRecord = ProductRecord['variants'][number]

/** Finds a variant and its product in the catalog by the variant's id. */
export function findVariant(
  products: ProductRecord[],
  variantId: string
): { product: ProductRecord; variant: VariantRecord } | null {
  for (const product of products) {
    const variant = product.variants.find((v) => v.id === variantId)
    if (variant) return { product, variant }
  }
  return null
}

// The variant's own photo, else the product's first photo that is not the dimension drawing.
function lineImage(product: ProductRecord, variant: VariantRecord): CartLine['variant']['image'] {
  if (variant.image) return { src: variant.image.src, altText: variant.image.altText }
  const photo = product.images.find((img) => !img.altText.toLowerCase().includes('dimensions'))
  return photo ? { src: photo.src, altText: photo.altText } : null
}

export function toCartLine(product: ProductRecord, variant: VariantRecord, quantity: number): CartLine {
  return {
    id: variant.id,
    quantity,
    title: product.title,
    variant: {
      id: variant.id,
      title: variant.title,
      price: { amount: variant.price.amount, currencyCode: variant.price.currencyCode },
      image: lineImage(product, variant),
      product: { title: product.title, handle: product.handle },
    },
  }
}

/**
 * Resolves the stored lines against the catalog. A line whose variant is gone or not for sale
 * is dropped: `cart` is what should be stored now, and `dropped` says how many went.
 */
export function reconcile(
  stored: StoredCart,
  products: ProductRecord[]
): { cart: StoredCart; lines: CartLine[]; dropped: number } {
  const kept: StoredLine[] = []
  const lines: CartLine[] = []
  for (const line of stored.lines) {
    const found = findVariant(products, line.variantId)
    if (!found || !found.variant.availableForSale) continue
    kept.push(line)
    lines.push(toCartLine(found.product, found.variant, line.quantity))
  }
  return { cart: { version: 1, lines: kept }, lines, dropped: stored.lines.length - kept.length }
}

const toCents = (amount: string) => Math.round(parseFloat(amount) * 100)

/** Total quantity and subtotal, added in whole cents, as a decimal string. */
export function cartTotals(lines: CartLine[]): { totalQuantity: number; subtotal: Money } {
  let cents = 0
  let totalQuantity = 0
  for (const line of lines) {
    const unit = toCents(line.variant.price.amount)
    if (Number.isFinite(unit)) cents += unit * line.quantity
    totalQuantity += line.quantity
  }
  return {
    totalQuantity,
    subtotal: { amount: (cents / 100).toFixed(2), currencyCode: lines[0]?.variant.price.currencyCode ?? 'USD' },
  }
}

/** Quantity of the stored lines, for the badge when the catalog cannot be read. */
export const storedQuantity = (cart: StoredCart) => cart.lines.reduce((n, l) => n + l.quantity, 0)
