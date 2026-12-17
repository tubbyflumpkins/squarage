// Checks for the cart's rules in admin mode (lib/cart.ts): what is stored, adding, setting a
// quantity, removing, loading bad stored data, reconciling against the catalog, and totals.
//
// Usage: npx tsx scripts/verifyCart.ts
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { adaptFeed, type StoreFeed } from '../lib/storeFeed'
import {
  CART_STORAGE_KEY,
  MAX_LINES,
  UNAVAILABLE_NOTICE,
  CART_FULL_NOTICE,
  CART_MAX_NOTICE,
  dropVariants,
  minusAt,
  resolveCart,
  tryAddLine,
  addLine,
  cartTotals,
  emptyCart,
  parseStoredCart,
  reconcile,
  removeLine,
  serializeCart,
  setQuantity,
  storedQuantity,
  type StoredCart,
} from '../lib/cart'

let checks = 0
let failures = 0
function check(name: string, ok: boolean, detail?: string) {
  checks++
  if (!ok) {
    failures++
    console.log(`  FAIL ${name}${detail ? `: ${detail}` : ''}`)
  }
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
function noThrow<T>(name: string, fn: () => T): T | undefined {
  try {
    return fn()
  } catch (error) {
    check(`${name} does not throw`, false, String(error))
    return undefined
  }
}

const feed: StoreFeed = JSON.parse(readFileSync(join(__dirname, 'fixtures/storeFeed.sample.json'), 'utf8'))
const { products } = adaptFeed(feed)
const BLUE = 'var_harper_blue' // Harper Side Table, $1200, own photo
const OAK48 = 'var_wms_oak_48in' // Wall Mounted Shelf, $1095.50, no variant photo
const SAMPLE = 'var_sample_default' // Tile Sample Set, no options, $25
const MERLOT_TABOURET = 'var_tabouret_7' // not for sale in the fixture

// --- The fixture has what these checks assume ---
check('fixture: Merlot Tabouret is not for sale',
  products.find((p) => p.handle === 'mateo-tabouret')!.variants.find((v) => v.id === MERLOT_TABOURET)?.availableForSale === false)

// --- Storage ---
check('the storage key is squarage_cart_v1', CART_STORAGE_KEY === 'squarage_cart_v1')
{
  const cart = addLine(addLine(emptyCart(), BLUE), OAK48, 2)
  const stored = JSON.parse(serializeCart(cart))
  check('stored as { version: 1, lines: [{ variantId, quantity }] } only',
    same(stored, { version: 1, lines: [{ variantId: BLUE, quantity: 1 }, { variantId: OAK48, quantity: 2 }] }), JSON.stringify(stored))
  check('a stored cart reads back the same', same(parseStoredCart(serializeCart(cart)), cart))
}

// --- Add, set, remove ---
{
  let cart = addLine(emptyCart(), BLUE)
  cart = addLine(cart, BLUE)
  check('adding a variant already there raises its quantity', same(cart.lines, [{ variantId: BLUE, quantity: 2 }]))
  cart = addLine(cart, BLUE, 500)
  check('quantity never goes past 99', cart.lines[0].quantity === 99)
  check('adding 0, a negative or a fraction under 1 adds nothing',
    same(addLine(emptyCart(), BLUE, 0), emptyCart()) && same(addLine(emptyCart(), BLUE, -3), emptyCart()) && same(addLine(emptyCart(), BLUE, 0.4), emptyCart()))
  check('adding an empty variant id adds nothing', same(addLine(emptyCart(), ''), emptyCart()))
  check('a fractional add counts whole items', addLine(emptyCart(), BLUE, 2.7).lines[0].quantity === 2)

  cart = addLine(addLine(emptyCart(), BLUE), OAK48)
  check('set quantity', same(setQuantity(cart, OAK48, 5).lines, [{ variantId: BLUE, quantity: 1 }, { variantId: OAK48, quantity: 5 }]))
  check('set quantity caps at 99', setQuantity(cart, OAK48, 1000).lines[1].quantity === 99)
  check('set quantity 0 removes the line', same(setQuantity(cart, OAK48, 0).lines, [{ variantId: BLUE, quantity: 1 }]))
  check('set a negative quantity removes the line', same(setQuantity(cart, OAK48, -1).lines, [{ variantId: BLUE, quantity: 1 }]))
  check('set NaN changes nothing', same(setQuantity(cart, OAK48, NaN), cart))
  check('set on a line not in the cart changes nothing', same(setQuantity(cart, SAMPLE, 3), cart))
  check('remove', same(removeLine(cart, BLUE).lines, [{ variantId: OAK48, quantity: 1 }]))
  check('remove a line not there changes nothing', same(removeLine(cart, SAMPLE), cart))
  check('a line id is its variant id', reconcile(cart, products).lines.every((l) => l.id === l.variant.id))
}
{
  let cart = emptyCart()
  for (let i = 0; i < MAX_LINES + 10; i++) cart = addLine(cart, `v${i}`)
  check(`no more than ${MAX_LINES} lines`, cart.lines.length === MAX_LINES)
}

// --- Bad stored data loads as a sane cart and never throws ---
const isSane = (cart: StoredCart | undefined) =>
  !!cart && cart.version === 1 && Array.isArray(cart.lines) && cart.lines.length <= MAX_LINES
  && cart.lines.every((l) => typeof l.variantId === 'string' && l.variantId.length > 0
    && Number.isInteger(l.quantity) && l.quantity >= 1 && l.quantity <= 99)
  && new Set(cart.lines.map((l) => l.variantId)).size === cart.lines.length
const badInputs: Array<[string, string | null | undefined, number]> = [
  ['null', null, 0],
  ['undefined', undefined, 0],
  ['empty string', '', 0],
  ['not JSON', '{nope', 0],
  ['JSON null', 'null', 0],
  ['a number', '42', 0],
  ['an array', '[1,2]', 0],
  ['wrong version', JSON.stringify({ version: 2, lines: [{ variantId: BLUE, quantity: 1 }] }), 0],
  ['no version', JSON.stringify({ lines: [{ variantId: BLUE, quantity: 1 }] }), 0],
  ['lines not an array', JSON.stringify({ version: 1, lines: 'x' }), 0],
  ['a negative quantity', JSON.stringify({ version: 1, lines: [{ variantId: BLUE, quantity: -2 }] }), 0],
  ['a zero quantity', JSON.stringify({ version: 1, lines: [{ variantId: BLUE, quantity: 0 }] }), 0],
  ['a fractional quantity', JSON.stringify({ version: 1, lines: [{ variantId: BLUE, quantity: 2.5 }] }), 2],
  ['a huge quantity', JSON.stringify({ version: 1, lines: [{ variantId: BLUE, quantity: 1e12 }] }), 99],
  ['a quantity as a string', JSON.stringify({ version: 1, lines: [{ variantId: BLUE, quantity: '3' }] }), 0],
  ['a missing variant id', JSON.stringify({ version: 1, lines: [{ quantity: 1 }] }), 0],
  ['a numeric variant id', JSON.stringify({ version: 1, lines: [{ variantId: 7, quantity: 1 }] }), 0],
  ['a null line', JSON.stringify({ version: 1, lines: [null, { variantId: BLUE, quantity: 1 }] }), 1],
  ['duplicate lines', JSON.stringify({ version: 1, lines: [{ variantId: BLUE, quantity: 60 }, { variantId: BLUE, quantity: 60 }] }), 99],
  ['200 lines', JSON.stringify({ version: 1, lines: Array.from({ length: 200 }, (_, i) => ({ variantId: `v${i}`, quantity: 1 })) }), MAX_LINES],
  ['extra fields (a price, a title)', JSON.stringify({ version: 1, lines: [{ variantId: BLUE, quantity: 1, price: '0.01', title: 'x' }] }), 1],
]
for (const [name, raw, quantity] of badInputs) {
  const cart = noThrow(`loading ${name}`, () => parseStoredCart(raw))
  check(`loading ${name} gives a sane cart`, isSane(cart), JSON.stringify(cart)?.slice(0, 200))
  check(`loading ${name} keeps ${quantity} item(s)`, cart !== undefined && storedQuantity(cart) === quantity, String(cart && storedQuantity(cart)))
}
{
  const cart = parseStoredCart(JSON.stringify({ version: 1, lines: [{ variantId: BLUE, quantity: 1, price: '0.01', title: 'x' }] }))
  check('extra stored fields are not kept', same(JSON.parse(serializeCart(cart)), { version: 1, lines: [{ variantId: BLUE, quantity: 1 }] }))
}

// --- Reconcile against the catalog ---
{
  const stored = parseStoredCart(JSON.stringify({ version: 1, lines: [
    { variantId: BLUE, quantity: 2 },
    { variantId: 'var_gone', quantity: 1 },
    { variantId: OAK48, quantity: 1 },
    { variantId: MERLOT_TABOURET, quantity: 1 },
    { variantId: SAMPLE, quantity: 3 },
  ] }))
  const result = noThrow('reconcile', () => reconcile(stored, products))!
  check('a variant no longer in the catalog, or not for sale, is dropped', result.dropped === 2
    && same(result.cart.lines.map((l) => l.variantId), [BLUE, OAK48, SAMPLE]), JSON.stringify(result.cart))
  check('the drawer shows one line per kept variant, in order', same(result.lines.map((l) => l.id), [BLUE, OAK48, SAMPLE]))

  const [blue, oak, sample] = result.lines
  check('title is the product title', blue.title === 'Harper Side Table' && oak.title === 'Wall Mounted Shelf')
  check("variant.title is the variant's", blue.variant.title === 'Blue' && oak.variant.title === 'Oak / 48"' && sample.variant.title === 'Default Title')
  check("price is the catalog's, a decimal string", same(blue.variant.price, { amount: '1200.00', currencyCode: 'USD' })
    && same(oak.variant.price, { amount: '1095.50', currencyCode: 'USD' }))
  check("photo is the variant's own", blue.variant.image?.src.includes('photo=harper-blue') === true, blue.variant.image?.src)
  check("without its own photo, the product's first photo that is not the drawing",
    oak.variant.image?.src.includes('photo=wms-birch-36in') === true && !oak.variant.image!.altText.includes('dimensions'), oak.variant.image?.src)
  check('quantities kept', blue.quantity === 2 && sample.quantity === 3)

  const totals = cartTotals(result.lines)
  check('total quantity', totals.totalQuantity === 6)
  check('subtotal in whole cents: 2 x 1200 + 1095.50 + 3 x 25 = 3570.50', same(totals.subtotal, { amount: '3570.50', currencyCode: 'USD' }), JSON.stringify(totals))
  check('an empty cart totals 0.00', same(cartTotals([]), { totalQuantity: 0, subtotal: { amount: '0.00', currencyCode: 'USD' } }))

  const again = reconcile(result.cart, products)
  check('reconciling a reconciled cart drops nothing', again.dropped === 0)
  check('reconciling against an empty catalog drops every line (the caller keeps the cart if the catalog could not be read)',
    reconcile(stored, []).dropped === stored.lines.length)
}
{
  // A drawing-only product: never shown as the line's photo.
  const drawingOnly = JSON.parse(JSON.stringify(products.find((p) => p.handle === 'tile-sample-set')))
  drawingOnly.images = [{ id: 'd', src: 'http://127.0.0.1:3199/photos/d.png', altText: 'dimensions', width: 1, height: 1 }]
  const line = reconcile(addLine(emptyCart(), SAMPLE), [drawingOnly]).lines[0]
  check('a product whose only image is the drawing shows no photo', line.variant.image === null)
}
// --- What the provider decides (kept pure here) ---
{
  const stored = addLine(addLine(emptyCart(), BLUE, 2), MERLOT_TABOURET)
  // Catalog unreadable: null, or an empty list, keeps the cart and reconciles nothing.
  check('a catalog that could not be read (null) is unreadable', resolveCart(stored, null).kind === 'unreadable')
  check('an empty catalog is unreadable, never a reason to drop every line', resolveCart(stored, []).kind === 'unreadable')

  const before = JSON.stringify(stored)
  const first = resolveCart(stored, products)
  check('a readable catalog gives lines, the dropped ids and the notice once',
    first.kind === 'ok' && same(first.droppedIds, [MERLOT_TABOURET]) && first.notice === UNAVAILABLE_NOTICE && first.lines.length === 1)
  check('resolving does not change the stored cart', JSON.stringify(stored) === before)
  const cleaned = dropVariants(stored, first.kind === 'ok' ? first.droppedIds : [])
  const second = resolveCart(cleaned, products)
  check('after the drop is written the notice does not show again',
    second.kind === 'ok' && second.droppedIds.length === 0 && second.notice === null)
  check('nothing dropped, no notice',
    (() => { const r = resolveCart(addLine(emptyCart(), BLUE), products); return r.kind === 'ok' && r.notice === null })())
}
{
  // Another tab added a line while this one waited for the catalog: dropping merges, never overwrites.
  const readBefore = addLine(emptyCart(), MERLOT_TABOURET)
  const droppedIds = (() => { const r = resolveCart(readBefore, products); return r.kind === 'ok' ? r.droppedIds : [] })()
  const storageNow = addLine(readBefore, BLUE, 3) // the other tab's change
  const merged = dropVariants(storageNow, droppedIds)
  check('a drop keeps a line another tab added in the meantime', same(merged.lines, [{ variantId: BLUE, quantity: 3 }]), JSON.stringify(merged))
  check('dropping nothing returns the same cart', dropVariants(storageNow, []) === storageNow)
  check('dropping an id that is already gone changes nothing', same(dropVariants(emptyCart(), [BLUE]), emptyCart()))
}
{
  // The 50-line cap and the 99 cap: nothing is added, and the caller says so.
  let full = emptyCart()
  for (let i = 0; i < MAX_LINES; i++) full = addLine(full, `v${i}`)
  const blocked = tryAddLine(full, 'one_more')
  check('a new line past the cap is not added and says the cart is full',
    !blocked.added && blocked.cart === full && blocked.notice === CART_FULL_NOTICE)
  const more = tryAddLine(full, 'v3', 2)
  check('raising a line in a full cart still works', more.added && more.notice === null && more.cart.lines.find((l) => l.variantId === 'v3')!.quantity === 3)
  const atMax = tryAddLine(addLine(emptyCart(), BLUE, 99), BLUE)
  check('a line already at 99 is not raised and says so', !atMax.added && atMax.notice === CART_MAX_NOTICE)
  for (const [label, id, qty] of [['zero', BLUE, 0], ['NaN', BLUE, NaN], ['negative', BLUE, -1], ['blank id', '', 1]] as const) {
    const r = tryAddLine(full, id, qty)
    check(`a ${label} add is not added and gives no cap message`, !r.added && r.notice === null && r.cart === full)
  }
  const ok = tryAddLine(emptyCart(), BLUE, 2)
  check('a normal add reports added', ok.added && ok.notice === null && ok.cart.lines[0].quantity === 2)
  check('the cart notices have no em dash', !CART_FULL_NOTICE.includes('\u2014') && !CART_MAX_NOTICE.includes('\u2014'))
}
{
  // A Mateo colour reads as the list spells it, whichever way the data does; other products are left as they are.
  const tab = JSON.parse(JSON.stringify(products.find((p) => p.handle === 'mateo-tabouret')))
  tab.variants[1].title = 'Rose'
  const line = reconcile(addLine(emptyCart(), tab.variants[1].id), [tab]).lines[0]
  check('a Mateo variant titled Rose shows as Rosé in the cart line', line.variant.title === 'Rosé', line?.variant.title)
  const harper = JSON.parse(JSON.stringify(products.find((p) => p.handle === 'harper-side-table')))
  harper.variants[0].title = 'Rose'
  check('a non-Mateo variant titled Rose is left as it is',
    reconcile(addLine(emptyCart(), harper.variants[0].id), [harper]).lines[0].variant.title === 'Rose')
}
check('the notice is in the site voice, no em dash',
  UNAVAILABLE_NOTICE === 'Something in your cart is no longer available. We took it out.' && !UNAVAILABLE_NOTICE.includes('—'))
{
  const src = readFileSync(join(__dirname, '../lib/cart.ts'), 'utf8')
  check('lib/cart.ts uses no window, no localStorage, no React',
    !/\bwindow\b|localStorage|from 'react'/.test(src.replace(/\/\/.*$/gm, '')))
}

// the minus button
check('minus above 1 takes one off, in both modes', minusAt(2, true).does === 'decrease' && minusAt(2, false).does === 'decrease' && minusAt(99, true).label === 'Decrease quantity')
check('minus at 1 removes the line in admin mode, and says so to assistive tech', minusAt(1, true).does === 'remove' && minusAt(1, true).label === 'Remove item')
check('minus at 1 does nothing with the catalog on Shopify, and keeps its old name', minusAt(1, false).does === 'nothing' && minusAt(1, false).label === 'Decrease quantity')
{
  const src = readFileSync(join(__dirname, '../components/CartItem.tsx'), 'utf8')
  check('the drawer turns minus-removes on only in admin mode, and the X stays (source)',
    /const MINUS_REMOVES_AT_ONE = catalogSource\(\) === 'admin'/.test(src) && /minusAt\(item\.quantity, MINUS_REMOVES_AT_ONE\)/.test(src) && /disabled=\{isUpdating \|\| minus\.does === 'nothing'\}/.test(src) && /onClick=\{handleRemove\}/.test(src))
}

console.log(failures === 0 ? `OK: ${checks} checks passed` : `${failures} of ${checks} checks failed`)
process.exit(failures === 0 ? 0 : 1)
