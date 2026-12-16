// Checks for the store-feed adapter (lib/storeFeed.ts): admin's product feed, adapted to the
// SerializedProduct shape (plus collections) every page reads, line by line against the
// contract's mapping table, and the rules the pages rely on.
//
// Usage: npx tsx scripts/verifyCatalogAdapter.ts
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  adaptFeed,
  feedProblem,
  legacyAltText,
  productsInCollection,
  minPrices,
  type StoreFeed,
  type FeedProduct,
  type ProductRecord,
} from '../lib/storeFeed'
import { POSE_FINISHES } from '../lib/poseColors'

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

const feed: StoreFeed = JSON.parse(readFileSync(join(__dirname, 'fixtures/storeFeed.sample.json'), 'utf8'))
const feedCopy = JSON.stringify(feed)
const catalog = adaptFeed(feed)
check('the adapter does not change its input', JSON.stringify(feed) === feedCopy)
check('adapting twice gives the same answer', same(adaptFeed(feed), catalog))

// --- The fixture covers what the brief asks for ---
const byHandle = (h: string) => catalog.products.find((p) => p.handle === h)!
const feedByHandle = (h: string) => feed.products.find((p) => p.handle === h)!
const tiled = byHandle('harper-side-table')
const warped = byHandle('wall-mounted-shelf')
check('fixture: a Tiled table with seven colours', tiled?.options.find((o) => o.name === 'Color')?.values.length === 7)
check('fixture: a Warped shelf with Finish and Size',
  same(warped?.options.map((o) => o.name), ['Finish', 'Size'])
  && same(warped.options[0].values, ['Birch', 'Oak', 'Walnut']))
check('fixture: the three Mateo products', ['mateo-pose', 'mateo-tabouret', 'mateo-diner'].every((h) => byHandle(h)))
check('fixture: a product with no options', catalog.products.some((p) => p.options.length === 0))
check('fixture: no product is the virtual mateo-chair', !catalog.products.some((p) => p.handle === 'mateo-chair'))

// --- The mapping table, product by product ---
check('one record per feed product, in feed order', same(catalog.products.map((p) => p.handle), feed.products.map((p) => p.handle)))
check('collections pass through with their display order', same(catalog.collections, feed.collections))

for (const fp of feed.products) {
  const p = byHandle(fp.handle)
  const at = `${fp.handle}:`
  for (const key of ['id', 'title', 'handle', 'description', 'productType', 'createdAt', 'updatedAt', 'availableForSale'] as const) {
    check(`${at} ${key} is the same-named field`, p[key] === fp[key], `${String(p[key])} vs ${String(fp[key])}`)
  }
  check(`${at} tags as given`, same(p.tags, fp.tags))
  check(`${at} descriptionHtml is ''`, p.descriptionHtml === '')
  check(`${at} vendor is 'Squarage'`, p.vendor === 'Squarage')
  check(`${at} options as given`, same(p.options, fp.options))
  check(`${at} collections as given`, same(p.collections, fp.collections))

  check(`${at} one variant per feed variant`, p.variants.length === fp.variants.length)
  fp.variants.forEach((fv, i) => {
    const v = p.variants[i]
    check(`${at} variant ${i} id/title/availableForSale/selectedOptions as given`,
      v.id === fv.id && v.title === fv.title && v.availableForSale === fv.availableForSale
      && same(v.selectedOptions, fv.selectedOptions))
    check(`${at} variant ${i} price is a decimal string in USD`,
      v.price.amount === (fv.priceCents / 100).toFixed(2) && /^\d+\.\d{2}$/.test(v.price.amount)
      && v.price.currencyCode === 'USD', JSON.stringify(v.price))
    check(`${at} variant ${i} compareAtPrice is null`, v.compareAtPrice === null)
    const linked = fp.images.find((img) => img.id === fv.imageId)
    if (fv.imageId === null) {
      check(`${at} variant ${i} without imageId has image null`, v.image === null)
    } else {
      check(`${at} variant ${i} image is the photo its imageId names, with legacy altText`,
        same(v.image, { id: linked!.id, src: linked!.src, altText: legacyAltText(linked!) }), JSON.stringify(v.image))
    }
  })

  check(`${at} images in feed order`, same(p.images.map((i) => i.id), fp.images.map((i) => i.id)))
  fp.images.forEach((fi, i) => {
    check(`${at} image ${i} is { id, src, altText, width, height }`,
      same(p.images[i], { id: fi.id, src: fi.src, altText: legacyAltText(fi), width: fi.width, height: fi.height }),
      JSON.stringify(p.images[i]))
  })

  if (fp.sizeText) {
    check(`${at} sizeText becomes the custom.size metafield`, same(p.metafields,
      [{ id: 'size', namespace: 'custom', key: 'size', value: fp.sizeText, type: 'multi_line_text_field' }]))
  } else {
    check(`${at} no sizeText, no metafields`, same(p.metafields, []))
  }
}

// --- Legacy altText ---
const img = (over: Partial<FeedProduct['images'][number]>): FeedProduct['images'][number] => ({
  id: 'i', src: 'https://example.test/a.jpg', alt: '', width: 1, height: 1, role: 'photo', variantId: null, optionValues: [], ...over,
})
check('altText: dimensions, then option values, then alt',
  legacyAltText(img({ role: 'dimensions', optionValues: ['Oak', '48"'], alt: 'Side view' })) === 'dimensions Oak 48" Side view')
check('altText: empties skipped, single spaces', legacyAltText(img({ optionValues: ['', 'Oak'], alt: '' })) === 'Oak')
check('altText: a plain photo with no alt is empty', legacyAltText(img({})) === '')
check('altText: a drawing with nothing else is "dimensions"', legacyAltText(img({ role: 'dimensions' })) === 'dimensions')

// --- What the pages rely on ---
// The dimension drawing is found by altText containing "dimensions" (ProductPage, WarpedProductPage,
// and the card, which looks at altText only).
for (const p of catalog.products) {
  const fp = feedByHandle(p.handle)
  const drawings = p.images.filter((i) => i.altText.toLowerCase().includes('dimensions'))
  const feedDrawings = fp.images.filter((i) => i.role === 'dimensions')
  check(`${p.handle}: the drawings are exactly the images whose altText says dimensions`,
    same(drawings.map((i) => i.id), feedDrawings.map((i) => i.id)))
}
check('the Tiled and Warped fixtures each have a drawing',
  [tiled, warped].every((p) => p.images.some((i) => i.altText.toLowerCase().includes('dimensions'))))

// A Warped finish photo's altText contains its finish (WarpedProductPage and the card match on
// altText || src, so altText must carry it), and its size.
const finishPhotos = feedByHandle('wall-mounted-shelf').images.filter((i) => i.optionValues.length > 0)
check('Warped: there are finish photos without a variantId', finishPhotos.length > 0 && finishPhotos.every((i) => i.variantId === null))
for (const fi of finishPhotos) {
  const alt = warped.images.find((i) => i.id === fi.id)!.altText.toLowerCase()
  check(`Warped ${fi.id}: altText contains its finish and size`,
    fi.optionValues.every((v) => alt.includes(v.toLowerCase())), alt)
}
// The page's own rule, run on the adapted data: picking Oak at 48" shows that photo first.
{
  const finish = 'Oak', size = '48"'
  const shown = warped.images.filter((i) => {
    const t = (i.altText || i.src).toLowerCase()
    return !t.includes('dimensions') && t.includes(finish.toLowerCase()) && t.includes(size.toLowerCase())
  })
  check('Warped: Oak 48" selects exactly one photo, the Oak 48" one',
    shown.length === 1 && same(feedByHandle('wall-mounted-shelf').images.find((i) => i.id === shown[0].id)!.optionValues, ['Oak', '48"']))
}

// A Tiled variant's image is its own photo (ProductPage matches it to the gallery by id).
for (const v of tiled.variants) {
  const color = v.selectedOptions.find((o) => o.name === 'Color')!.value
  const own = tiled.images.find((i) => i.id === v.image?.id)
  check(`Tiled ${color}: variant image is a gallery photo of that colour`,
    !!own && own.src === v.image!.src && own.altText.includes(color), JSON.stringify(v.image))
}
// The first non-dimensions image decides the Tiled default colour (ProductPage.getDefaultVariantIndex).
{
  const firstPhoto = tiled.images.filter((i) => !i.src.toLowerCase().includes('dimensions') && !i.altText.toLowerCase().includes('dimensions'))[0]
  const colorOption = tiled.options.find((o) => o.name === 'Color')!
  const defaultColor = colorOption.values.find((c) => {
    const v = tiled.variants.find((vv) => vv.selectedOptions.some((o) => o.name === 'Color' && o.value === c))
    return v?.image?.id === firstPhoto.id
  })
  check('Tiled: the first photo decides the default colour (Yellow in the fixture, not Blue)', defaultColor === 'Yellow', String(defaultColor))
}

// Mateo: Color variants named exactly as lib/poseColors.ts names them, all three in `pose`.
{
  for (const h of ['mateo-pose', 'mateo-tabouret', 'mateo-diner']) {
    const p = byHandle(h)
    const names = p.variants.map((v) => v.selectedOptions.find((o) => o.name === 'Color')?.value)
    check(`${h}: one Color variant per Posé finish, same names`, same(names, POSE_FINISHES.map((f) => f.name)), JSON.stringify(names))
    check(`${h}: in the pose collection`, p.collections.some((c) => c.handle === 'pose'))
  }
}

// --- Selections the site makes ---
check('collection products follow productHandles, not feed order',
  same(productsInCollection(catalog, 'pose').map((p) => p.handle), ['mateo-pose', 'mateo-tabouret', 'mateo-diner']))
check('an unknown collection is empty', productsInCollection(catalog, 'nope').length === 0)
{
  const withMissing = { ...catalog, collections: [{ handle: 'x', title: 'X', productHandles: ['gone', 'harper-side-table'] }] }
  check('a collection handle the feed lacks is skipped', same(productsInCollection(withMissing, 'x').map((p) => p.handle), ['harper-side-table']))
}
{
  const prices = minPrices(catalog, ['wall-mounted-shelf', 'harper-side-table', 'not-a-product'])
  check('minimum prices: the lowest variant, as a decimal string', same(prices['wall-mounted-shelf'], { amount: '895.00', currencyCode: 'USD' }), JSON.stringify(prices))
  check('minimum prices: another handle', same(prices['harper-side-table'], { amount: '1200.00', currencyCode: 'USD' }))
  check('minimum prices: an unknown handle is left out', !('not-a-product' in prices))
}

// --- No id is parsed: opaque ids pass through untouched, whatever they look like ---
{
  const odd = JSON.parse(feedCopy) as StoreFeed
  const p = odd.products[0]
  p.id = 'gid://not/really/42'
  p.variants[0].id = '  spaces and / slashes  '
  p.variants[0].imageId = p.images[0].id = '0'
  const out = adaptFeed(odd).products[0]
  check('ids are opaque strings, kept verbatim', out.id === 'gid://not/really/42' && out.variants[0].id === '  spaces and / slashes  ')
  check('an imageId of "0" still links', out.variants[0].image?.id === '0')
}
{
  const odd = JSON.parse(feedCopy) as StoreFeed
  odd.products[0].variants[0].imageId = 'no-such-image'
  check('an imageId naming no image gives image null', adaptFeed(odd).products[0].variants[0].image === null)
}
{
  const src = readFileSync(join(__dirname, '../lib/storeFeed.ts'), 'utf8')
  check('the adapter never parses an id', !/gid:\/\/|\.split\(['"]\/['"]\)|parseInt\(|Number\(\s*\w*[iI]d\b/.test(src))
  check('the adapter does not fetch', !/\bfetch\(/.test(src))
}

// --- The shape check (ruling 8): what is not a good feed never replaces one ---
check('the fixture is a good feed', feedProblem(feed) === null, String(feedProblem(feed)))
{
  const bad = (mutate: (f: any) => void) => { const f = JSON.parse(feedCopy); mutate(f); return feedProblem(f) }
  const cases: Array<[string, string | null]> = [
    ['not an object', feedProblem('nope')],
    ['null', feedProblem(null)],
    ['wrong version', bad((f) => { f.version = 2 })],
    ['no products', bad((f) => { f.products = [] })],
    ['products not an array', bad((f) => { f.products = {} })],
    ['a product without a handle', bad((f) => { delete f.products[1].handle })],
    ['a product with no variants', bad((f) => { f.products[0].variants = [] })],
    ['a price in dollars, not whole cents', bad((f) => { f.products[0].variants[0].priceCents = 12.5 })],
    ['a price as a string', bad((f) => { f.products[0].variants[0].priceCents = '1200' })],
    ['an image with a relative src', bad((f) => { f.products[0].images[0].src = '/images/x.png' })],
    ['an unknown image role', bad((f) => { f.products[0].images[0].role = 'drawing' })],
    ['optionValues not strings', bad((f) => { f.products[0].images[0].optionValues = [1] })],
    ['a collection without productHandles', bad((f) => { delete f.collections[0].productHandles })],
  ]
  for (const [name, problem] of cases) check(`shape check refuses: ${name}`, problem !== null)
}

// --- A product with no options (ruling 1): options [], one variant 'Default Title' with selectedOptions [] ---
{
  const fp = feed.products.find((p) => p.options.length === 0)!
  const p = byHandle(fp.handle)
  check('no-options product: one variant titled Default Title with selectedOptions []',
    fp.variants.length === 1 && fp.variants[0].title === 'Default Title' && fp.variants[0].selectedOptions.length === 0
    && p.variants.length === 1 && p.variants[0].title === 'Default Title' && same(p.variants[0].selectedOptions, []) && same(p.options, []))
}

// Type-level: a record is a SerializedProduct with collections.
const _typed: ProductRecord = catalog.products[0]
void _typed

console.log(failures === 0 ? `OK: ${checks} checks passed` : `${failures} of ${checks} checks failed`)
process.exit(failures === 0 ? 0 : 1)
