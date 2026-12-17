// The cart's rules when the catalog source is admin: pure, no React, no window. Checked by
// scripts/verifyCart.ts. The browser glue (localStorage, tabs, the provider) lives in
// context/AdminCartProvider.tsx.
//
// What is stored is only { version: 1, lines: [{ variantId, quantity }] }: never a price, a
// title or a photo. Everything shown is resolved against the catalog at the time.
import type { ProductRecord } from '@/lib/storeFeed'
import { POSE_FINISHES, sameColorName } from '@/lib/poseColors'
import { mateoStyleForHandle } from '@/lib/mateoProducts'

export const CART_STORAGE_KEY = 'squarage_cart_v1'
export const MIN_QUANTITY = 1
export const MAX_QUANTITY = 99
/** More lines than any real order; also Meta's limit on content ids per event. */
export const MAX_LINES = 50
const MAX_VARIANT_ID_LENGTH = 256

export const UNAVAILABLE_NOTICE = 'Something in your cart is no longer available. We took it out.'

export const CART_FULL_NOTICE = 'Your cart is full. Please check out before adding more.'
export const CART_MAX_NOTICE = 'That is the most we can add of this one.'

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

/**
 * What a line's minus does at this quantity, and what it is called for assistive tech. Above 1 it takes one
 * off. At 1 it takes the line out of the cart when `removesAtOne` (admin mode); otherwise it does nothing
 * (the Shopify cart's minus is off at 1, as it has always been).
 */
export function minusAt(quantity: number, removesAtOne: boolean): { does: 'decrease' | 'remove' | 'nothing'; label: string } {
  if (quantity > MIN_QUANTITY) return { does: 'decrease', label: 'Decrease quantity' }
  return removesAtOne ? { does: 'remove', label: 'Remove item' } : { does: 'nothing', label: 'Decrease quantity' }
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

// A Mateo colour is shown as the colour list spells it ("Rosé"), whichever way the data does.
function displayVariantTitle(product: ProductRecord, title: string): string {
  if (!mateoStyleForHandle(product.handle)) return title
  return POSE_FINISHES.find((f) => sameColorName(f.name, title))?.name ?? title
}

export function toCartLine(product: ProductRecord, variant: VariantRecord, quantity: number): CartLine {
  return {
    id: variant.id,
    quantity,
    title: product.title,
    variant: {
      id: variant.id,
      title: displayVariantTitle(product, variant.title),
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

/**
 * Adds a variant and says whether anything changed. Nothing changes when the cart already
 * holds MAX_LINES other lines (`full`) or the line is already at MAX_QUANTITY (`max`); the
 * caller then shows the message and does not open the drawer or fire the AddToCart event.
 */
export function tryAddLine(
  cart: StoredCart,
  variantId: string,
  quantity = 1
): { cart: StoredCart; added: boolean; notice: string | null } {
  // A blank id or a quantity that is not 1..99 is not a cap problem: nothing to add, no message
  if (!cleanVariantId(variantId) || !cleanQuantity(quantity)) return { cart, added: false, notice: null }
  const next = addLine(cart, variantId, quantity)
  if (storedQuantity(next) !== storedQuantity(cart) || next.lines.length !== cart.lines.length) {
    return { cart: next, added: true, notice: null }
  }
  const exists = cart.lines.some((l) => l.variantId === variantId)
  return { cart, added: false, notice: exists ? CART_MAX_NOTICE : CART_FULL_NOTICE }
}

/** The stored cart without these variants; other lines (and any newer change) are kept. */
export function dropVariants(cart: StoredCart, variantIds: string[]): StoredCart {
  if (variantIds.length === 0) return cart
  const gone = new Set(variantIds)
  return { version: 1, lines: cart.lines.filter((l) => !gone.has(l.variantId)) }
}

export type Resolved =
  | { kind: 'unreadable' }
  | { kind: 'ok'; lines: CartLine[]; droppedIds: string[]; notice: string | null }

/**
 * Resolves the stored lines against what the catalog read gave. `null` or an empty list means
 * the catalog could not be read: the cart is kept as it is (reconcile against nothing would
 * drop every line). Otherwise lines gone or not for sale are named in `droppedIds`, and the
 * notice is set only when something was dropped, so the next resolve of the cleaned cart is
 * silent.
 */
export function resolveCart(stored: StoredCart, products: ProductRecord[] | null): Resolved {
  if (!products || products.length === 0) return { kind: 'unreadable' }
  const { lines } = reconcile(stored, products)
  const kept = new Set(lines.map((l) => l.id))
  const droppedIds = stored.lines.filter((l) => !kept.has(l.variantId)).map((l) => l.variantId)
  return { kind: 'ok', lines, droppedIds, notice: droppedIds.length > 0 ? UNAVAILABLE_NOTICE : null }
}
