// Checks that a customer's browser never meets admin's host (admin mode; Dylan: "i dont want anyone to
// even see admin.squarage.com even exsits"). Two things of the site's reached it: a product photo's address
// and the welcome popup's sign-up. Both now go through the site: a photo on admin's origin is shown from
// /media/<id>, and the popup posts to /api/subscribe, which the site's server relays.
// With the switch unset neither exists and the popup is as it was.
//
// Usage: npx tsx scripts/verifyAdminHost.ts
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { adaptFeed, type StoreFeed } from '../lib/storeFeed'
import { linePicture } from '../lib/checkoutPage'
import * as sitePhoto from '../lib/sitePhoto'
import * as relay from '../lib/subscribeRelay'
import { feedOnPhotoRoute, mockPhotoId, orderOnPhotoRoute } from './fixtures/mockPhotos'
import { MOCK_ORDERS } from './fixtures/mockOrders'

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
const root = join(__dirname, '..')
const read = (file: string) => (existsSync(join(root, file)) ? readFileSync(join(root, file), 'utf8') : '')
const code = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

const ADMIN = 'https://office.example.test'
const STORE = 'https://photos.example.test'
const ID = '0b9f6c1e-3a4d-4c2b-9e7f-1a2b3c4d5e6f'
const ID2 = '11111111-2222-4333-8444-555555555555'

// --- a photo's address: admin's own becomes the site's ---
{
  const p = sitePhoto as unknown as {
    MEDIA_PATH?: string
    PHOTO_ID?: RegExp
    sitePhotoAddress?: (src: string, adminOrigin: string | null | undefined) => string
    isSitePhoto?: (src: string) => boolean
    adminPhotoAddress?: (adminOrigin: string | null | undefined, id: string) => string | null
    absoluteSitePhoto?: (src: string) => string
    mediaCacheControl?: (adminValue: string | null) => string
    linesOnSite?: <T extends { imageSrc: string | null }>(lines: readonly T[], adminOrigin: string | null | undefined) => T[]
    pagePhotoOrigins?: (adminOrigin: string | null | undefined, photoOrigin: string | null | undefined) => string[]
  }
  check('photo: the steps exist', p.MEDIA_PATH === '/media/' && !!p.PHOTO_ID && typeof p.sitePhotoAddress === 'function' && typeof p.isSitePhoto === 'function' && typeof p.adminPhotoAddress === 'function' && typeof p.absoluteSitePhoto === 'function' && typeof p.mediaCacheControl === 'function' && typeof p.linesOnSite === 'function' && typeof p.pagePhotoOrigins === 'function')
  if (p.PHOTO_ID && p.sitePhotoAddress && p.isSitePhoto && p.adminPhotoAddress && p.absoluteSitePhoto && p.mediaCacheControl && p.linesOnSite && p.pagePhotoOrigins) {
    const to = p.sitePhotoAddress
    check('photo: admin\'s photo address becomes a path of this site, by the photo\'s id alone', to(`${ADMIN}/api/store/photo/${ID}`, ADMIN) === `/media/${ID}` && to(`${ADMIN}/api/store/photo/${ID}`, `${ADMIN}/`) === `/media/${ID}` && to(`http://127.0.0.1:3100/api/store/photo/${ID}`, 'http://127.0.0.1:3100') === `/media/${ID}`)
    check('photo: an address on the photo store\'s own origin stays as it is', to(`${STORE}/products/shelf.jpg`, ADMIN) === `${STORE}/products/shelf.jpg` && to(`${STORE}/api/store/photo/${ID}`, ADMIN) === `${STORE}/api/store/photo/${ID}` && to('https://cdn.shopify.com/s/files/1/a.jpg', ADMIN) === 'https://cdn.shopify.com/s/files/1/a.jpg')
    check('photo: the same host on another port or scheme is another origin', to(`http://office.example.test/api/store/photo/${ID}`, ADMIN) === `http://office.example.test/api/store/photo/${ID}` && to(`${ADMIN}:8443/api/store/photo/${ID}`, ADMIN) === `${ADMIN}:8443/api/store/photo/${ID}`)
    check('photo: only the photo route is mapped: no other path of admin, no id of another shape, no query, no fragment', [`${ADMIN}/api/store/catalog`, `${ADMIN}/api/store/photo/`, `${ADMIN}/api/store/photo/${ID}/x`, `${ADMIN}/api/store/photo/..%2Fsecret`, `${ADMIN}/api/store/photo/not-an-id`, `${ADMIN}/api/store/photo/${ID}?w=2`, `${ADMIN}/api/store/photo/${ID}#x`, `${ADMIN}/pay/${ID}`].every((src) => to(src, ADMIN) === src))
    check('photo: with no admin origin known, or one that is no address, nothing is mapped', [undefined, null, '', 'not an address'].every((o) => to(`${ADMIN}/api/store/photo/${ID}`, o) === `${ADMIN}/api/store/photo/${ID}`) && to('', ADMIN) === '' && to('/images/a.jpg', ADMIN) === '/images/a.jpg' && to('not an address', ADMIN) === 'not an address')
    check('photo: a site photo is /media/<id> and nothing else', p.isSitePhoto(`/media/${ID}`) && !p.isSitePhoto(`/media/${ID}/x`) && !p.isSitePhoto('/media/') && !p.isSitePhoto('/media/abc') && !p.isSitePhoto(`//media/${ID}`) && !p.isSitePhoto(`/images/${ID}`) && !p.isSitePhoto(`https://x.test/media/${ID}`) && !p.isSitePhoto(`/media/${ID}?a=1`))
    check('photo: the route asks admin for that one address, and for nothing when the id or the origin is wrong', p.adminPhotoAddress(ADMIN, ID) === `${ADMIN}/api/store/photo/${ID}` && p.adminPhotoAddress(`${ADMIN}/`, ID) === `${ADMIN}/api/store/photo/${ID}` && p.adminPhotoAddress(ADMIN, '../catalog') === null && p.adminPhotoAddress(ADMIN, `${ID}/../x`) === null && p.adminPhotoAddress(ADMIN, '') === null && p.adminPhotoAddress(undefined, ID) === null && p.adminPhotoAddress('ftp://x.test', ID) === null && p.adminPhotoAddress('nope', ID) === null)
    check('photo: there and back: what the adapter writes, the route reads', p.adminPhotoAddress(ADMIN, to(`${ADMIN}/api/store/photo/${ID}`, ADMIN).slice('/media/'.length)) === `${ADMIN}/api/store/photo/${ID}`)
    check('photo: in structured data a site photo is a full www address; anything else is left alone', p.absoluteSitePhoto(`/media/${ID}`) === `https://www.squarage.com/media/${ID}` && p.absoluteSitePhoto('/images/logo_main.png') === '/images/logo_main.png' && p.absoluteSitePhoto('https://cdn.shopify.com/a.jpg') === 'https://cdn.shopify.com/a.jpg')
    check('photo: admin\'s long cache header is kept, and the site\'s own edge keeps a photo for a day', p.mediaCacheControl('public, max-age=604800') === 'public, max-age=604800, s-maxage=86400' && p.mediaCacheControl('public, max-age=604800, s-maxage=60') === 'public, max-age=604800, s-maxage=60')
    check('photo: an answer that is private, not to be stored, or says nothing is never stored', ['no-store', 'private, max-age=600', 'no-cache', '', null, 'max-age=600'].every((v) => p.mediaCacheControl!(v) === 'no-store'))

    // the adapter
    const feed: StoreFeed = JSON.parse(readFileSync(join(__dirname, 'fixtures/storeFeed.sample.json'), 'utf8'))
    const srcs = [...new Set(feed.products.flatMap((pr) => pr.images.map((i) => i.src)))]
    const idOf = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
    // the feed as admin serves it with its photo backup on (every photo on admin's own route), but one photo in the store
    const onAdmin: StoreFeed = JSON.parse(JSON.stringify(feed))
    for (const product of onAdmin.products) for (const image of product.images) image.src = srcs.indexOf(image.src) === 0 ? `${STORE}/kept.jpg` : `${ADMIN}/api/store/photo/${idOf(srcs.indexOf(image.src))}`
    const mapped = adaptFeed(onAdmin, (src) => to(src, ADMIN))
    const plain = adaptFeed(onAdmin)
    const all = (catalog: ReturnType<typeof adaptFeed>) => catalog.products.flatMap((pr) => [...pr.images.map((i) => i.src), ...pr.variants.flatMap((v) => (v.image ? [v.image.src] : []))])
    check('adapter: with the map, no address of the adapted catalog is on admin\'s origin (products\' and variants\' photos)', srcs.length > 5 && all(mapped).length > 20 && !JSON.stringify(mapped).includes('office.example.test') && all(mapped).every((src) => p.isSitePhoto!(src) || src === `${STORE}/kept.jpg`) && all(mapped).some((src) => src === `${STORE}/kept.jpg`))
    check('adapter: the map changes addresses and nothing else', same(JSON.parse(JSON.stringify(mapped).replace(/\/media\/([0-9a-f-]{36})/g, `${ADMIN}/api/store/photo/$1`)), plain))
    check('adapter: with no map it is the adapter of before', same(adaptFeed(feed), adaptFeed(feed, undefined)) && all(plain).some((src) => src.startsWith(ADMIN)))
    const feedServer = read('lib/storeFeedServer.ts')
    check('adapter: the server\'s feed read maps with admin\'s own origin, and the cached catalog of before is not served again', /adaptFeed\(feed as Parameters<typeof adaptFeed>\[0\], \(src\) => sitePhotoAddress\(src, origin\)\)/.test(feedServer) && /\['store-feed-v2', /.test(feedServer) && !/store-feed-v1/.test(feedServer))

    // an order's and a checkout's lines
    const lines = [{ title: 'a', imageSrc: `${ADMIN}/api/store/photo/${ID}` }, { title: 'b', imageSrc: null }, { title: 'c', imageSrc: `${STORE}/x.jpg` }, { title: 'd', imageSrc: `${ADMIN}/api/store/photo/${ID2}` }]
    check('lines: a line\'s photo on admin\'s origin is the site\'s; the rest of the line, and other photos, are untouched', same(p.linesOnSite(lines, ADMIN), [{ title: 'a', imageSrc: `/media/${ID}` }, { title: 'b', imageSrc: null }, { title: 'c', imageSrc: `${STORE}/x.jpg` }, { title: 'd', imageSrc: `/media/${ID2}` }]) && same(p.linesOnSite(lines, undefined), lines))
    check('lines: a site photo on an order\'s line (no variant id) is drawn as a product photo, with no origin handed to the page', same(linePicture({ variantId: null, imageSrc: `/media/${ID}` }, []), { src: `/media/${ID}`, how: 'product' }) && same(linePicture({ variantId: 'v1', imageSrc: `/media/${ID}` }), { src: `/media/${ID}`, how: 'product' }) && same(linePicture({ variantId: null, imageSrc: '/images/x.jpg' }, []), { src: '/images/x.jpg', how: 'plain' }))
    check('lines: admin\'s own origin is never one of the origins handed to a page; the photo store\'s is', same(p.pagePhotoOrigins(ADMIN, STORE), [STORE]) && same(p.pagePhotoOrigins(ADMIN, undefined), []) && same(p.pagePhotoOrigins(ADMIN, `${ADMIN}/`), []) && same(p.pagePhotoOrigins(undefined, STORE), [STORE]) && same(p.pagePhotoOrigins(ADMIN, 'nope'), []))
    const server = read('lib/checkoutServer.ts')
    check('lines: the server maps the lines of a start answer and of an order answer before any page or route holds them', (server.match(/unparsed\('(start|order start|status)', called, result\.kind\)\n  return photoOnSite\(result\)/g) ?? []).length === 3 && /pagePhotoOrigins\(process\.env\.ADMIN_STORE_URL, process\.env\.ADMIN_PHOTO_ORIGIN\)/.test(server) && !/photoOriginsFrom\(\[process\.env\.ADMIN_STORE_URL/.test(server))
  }
}

// --- the route /media/<id> ---
{
  const route = read('app/media/[id]/route.ts')
  const server = read('lib/sitePhotoServer.ts')
  check('route: it exists, and with the switch unset it is the 404 of a route that is not there', route !== '' && /openAndLimited\(request, 'media', \d+\)/.test(route) && /if \(catalogSource\(\) !== 'admin'\) return \{ response: notFound\(\) \}/.test(read('lib/checkoutGuard.ts')))
  check('route: the id must be a photo id before anything is asked, and only admin\'s photo address is ever fetched', /adminPhotoAddress\(process\.env\.ADMIN_STORE_URL, id\)/.test(server) && (code(server).match(/fetch\(/g) ?? []).length === 1 && /fetch\(address, /.test(server))
  check('route: only an image is passed on, with admin\'s cache header by the site\'s rule, and never a cookie or a header of the request', /mediaCacheControl\(/.test(server) && /\^image\\\//.test(server) && /'X-Content-Type-Options': 'nosniff'/.test(server) && !/request\.headers|cookie/i.test(code(server)))
  check('route: a refusal is never stored, and nothing of the address is logged', /'Cache-Control': 'no-store'/.test(server) && !/console\.(log|error|warn)\([^)]*(address|id\b|origin)/.test(code(server)))
  check('route: not in the sitemap, and not hidden from crawlers (a product\'s share image lives there)', !/media/.test(read('app/sitemap.ts')) && !/\/media/.test(read('app/robots.ts')))
  // An id that names no photo is never kept by the edge: each one is a call to admin, whose limit counts the site
  // as one caller, everyone's photos together. So an id the catalog does not name is asked for a few times a minute.
  {
    const m = sitePhoto as unknown as {
      MEDIA_UNKNOWN_PER_MINUTE?: number
      sitePhotoIds?: (value: unknown) => Set<string>
      mediaStep?: (id: string, known: ReadonlySet<string> | null, allowUnknown: () => boolean) => 'ask' | 'not_found' | 'slow'
    }
    check('unknown ids: the steps exist, and the limit is a small part of admin\'s 1200 a minute', typeof m.mediaStep === 'function' && typeof m.sitePhotoIds === 'function' && typeof m.MEDIA_UNKNOWN_PER_MINUTE === 'number' && m.MEDIA_UNKNOWN_PER_MINUTE >= 5 && m.MEDIA_UNKNOWN_PER_MINUTE <= 30)
    if (m.mediaStep && m.sitePhotoIds && typeof m.MEDIA_UNKNOWN_PER_MINUTE === 'number') {
      const step = m.mediaStep
      const feed: StoreFeed = JSON.parse(readFileSync(join(__dirname, 'fixtures/storeFeed.sample.json'), 'utf8'))
      const catalog = adaptFeed(feedOnPhotoRoute(feed, ADMIN).feed, (src) => sitePhoto.sitePhotoAddress(src, ADMIN))
      const known = m.sitePhotoIds(catalog)
      const named = [...new Set(catalog.products.flatMap((pr) => [...pr.images.map((i) => i.src), ...pr.variants.flatMap((v) => (v.image ? [v.image.src] : []))]))]
      check('unknown ids: the catalog\'s own photos are all known, by their ids alone', known.size > 5 && named.length === known.size && named.every((src) => known.has(src.slice('/media/'.length))) && m.sitePhotoIds({ a: [`/media/${ID.toUpperCase()}`, '/media/abc', `x/media/${ID2}y`] }).has(ID) && m.sitePhotoIds(null).size === 0 && m.sitePhotoIds({ a: 'nothing' }).size === 0)
      // one visitor, one minute: a limiter that lets `limit` calls through
      const visitor = (limit: number) => { let n = 0; return { allow: () => n++ < limit, asked: () => n } }
      const flood = visitor(m.MEDIA_UNKNOWN_PER_MINUTE)
      const random = (n: number) => `ffffffff-0000-4000-8000-${String(n).padStart(12, '0')}`
      const answers = Array.from({ length: 1000 }, (_, n) => step(random(n), known, flood.allow))
      check('unknown ids: a flood of ids that name no photo reaches admin only a few times, then is told to slow down', answers.filter((a) => a === 'ask').length === m.MEDIA_UNKNOWN_PER_MINUTE && answers.slice(m.MEDIA_UNKNOWN_PER_MINUTE).every((a) => a === 'slow'))
      const calm = visitor(m.MEDIA_UNKNOWN_PER_MINUTE)
      check('unknown ids: a photo the catalog names is always asked for and costs no count, the flood or not', [...known].every((id) => step(id, known, calm.allow) === 'ask' && step(id, known, flood.allow) === 'ask') && calm.asked() === 0)
      check('unknown ids: an id of another shape is not a photo: admin is not asked and no count is spent', ['abc', '', `${ID}/x`, `${ID}?a=1`, '../x'].every((id) => step(id, known, calm.allow) === 'not_found' && step(id, null, calm.allow) === 'not_found') && calm.asked() === 0)
      check('unknown ids: an id the catalog does not name may still be a photo (an order\'s line, a catalog a minute old): asked, within the count', step(ID, known, calm.allow) === 'ask' && calm.asked() === 1)
      check('unknown ids: with no catalog to read every id is asked for, as before, and no count is spent', (() => { const v = visitor(0); return step(ID, null, v.allow) === 'ask' && v.asked() === 0 })())
    }
    // One photo, one address. The edge keeps an answer per full address, so a catalog photo asked for with a query,
    // in other letters or with a character written as %xx would be a new call to admin each time, at no count.
    {
      const plain = (sitePhoto as unknown as { plainMediaAddress?: (url: string, id: string) => boolean }).plainMediaAddress
      const SITE = 'https://www.squarage.com'
      check('one address: the step exists', typeof plain === 'function')
      if (plain && m.mediaStep) {
        check('one address: /media/<id> in lower case with nothing after it is the photo\'s address, on any host', plain(`${SITE}/media/${ID}`, ID) && plain(`http://127.0.0.1:3361/media/${ID}`, ID) && plain(`http://localhost:3000/media/${ID2}`, ID2) && plain(`/media/${ID}`, ID))
        check('one address: a query of any kind is not it (also an empty one)', [`?n=1`, `?`, `?n=1&m=2`, `?${ID}`, `#x`, `?#`].every((tail) => !plain(`${SITE}/media/${ID}${tail}`, ID)))
        check('one address: other letters, a character written as %xx, a slash more, another path are not it', !plain(`${SITE}/media/${ID.toUpperCase()}`, ID.toUpperCase()) && !plain(`${SITE}/media/${ID.toUpperCase()}`, ID) && !plain(`${SITE}/media/%30${ID.slice(1)}`, ID) && !plain(`${SITE}/media/${ID}/`, ID) && !plain(`${SITE}//media/${ID}`, ID) && !plain(`${SITE}/x/media/${ID}`, ID) && !plain(`${SITE}/media/${ID2}`, ID) && !plain('', ID) && !plain(`${SITE}`, ID))
        const v = { n: 0, allow() { v.n++; return true } }
        check('one address: an id in other letters is not a photo, known to the catalog or not, and costs no count', m.mediaStep(ID.toUpperCase(), new Set([ID]), () => v.allow()) === 'not_found' && m.mediaStep(ID.toUpperCase(), null, () => v.allow()) === 'not_found' && m.mediaStep(ID.slice(0, -1) + 'F', new Set([ID]), () => v.allow()) === 'not_found' && v.n === 0)
      }
      check('one address: the route refuses any other address first, 404 never stored, with nothing asked and no count spent', /const \{ id \} = await params\n\s*(?:\/\/[^\n]*\n\s*)*if \(!plainMediaAddress\(request\.url, id\)\) return new Response\(null, \{ status: 404, headers: \{ 'Cache-Control': 'no-store' \} \}\)\n\s*const step = mediaStep\(/.test(route))
      const to = sitePhoto.sitePhotoAddress
      check('one address: every address the site builds is that one: lower case, no query, whatever letters admin wrote', to(`${ADMIN}/api/store/photo/${ID.toUpperCase()}`, ADMIN) === `/media/${ID}` && to(`${ADMIN}/api/store/photo/${ID}?v=2`, ADMIN) === `${ADMIN}/api/store/photo/${ID}?v=2` && !sitePhoto.isSitePhoto(`/media/${ID.toUpperCase()}`) && sitePhoto.isSitePhoto(`/media/${ID}`) && sitePhoto.absoluteSitePhoto(`/media/${ID}`) === `${SITE}/media/${ID}`)
      const feed: StoreFeed = JSON.parse(readFileSync(join(__dirname, 'fixtures/storeFeed.sample.json'), 'utf8'))
      const shouted: StoreFeed = JSON.parse(JSON.stringify(feedOnPhotoRoute(feed, ADMIN).feed).replace(/\/api\/store\/photo\/([0-9a-f-]{36})/g, (_all: string, id: string) => `/api/store/photo/${id.toUpperCase()}`))
      const drawn = [...new Set(adaptFeed(shouted, (src) => to(src, ADMIN)).products.flatMap((pr) => [...pr.images.map((i) => i.src), ...pr.variants.flatMap((v) => (v.image ? [v.image.src] : []))]))]
      check('one address: the catalog\'s photos, and with them what the optimizer is handed, are all that one address', drawn.length > 5 && drawn.every((src) => /^\/media\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(src)))
      check('one address: no file of the site adds a query or a fragment to a photo\'s address', (() => { const hits: string[] = []; const walk = (dir: string) => { for (const entry of readdirSync(join(root, dir))) { if (entry === 'node_modules' || entry.startsWith('.')) continue; const rel = `${dir}/${entry}`; if (statSync(join(root, rel)).isDirectory()) walk(rel); else if (/\.(ts|tsx)$/.test(entry) && /MEDIA_PATH\}?[^\n]*[?#]|\/media\/[^\n'"`]*\$\{[^}]*\}[?#]/.test(code(readFileSync(join(root, rel), 'utf8')).replace(/includes\('[?#]'\)/g, ''))) hits.push(rel) } }; for (const dir of ['app', 'components', 'lib', 'context', 'hooks', 'stores']) walk(dir); return hits.length === 0 })())
    }
    check('unknown ids: the route takes the step before admin is asked, with the visitor\'s own count, and a refusal is never stored', /const step = mediaStep\(id, await catalogPhotoIds\(\), \(\) => rateLimit\(`checkout:media-unknown:\$\{gate\.ip \?\? 'local'\}`, MEDIA_UNKNOWN_PER_MINUTE\)\)\n  if \(step === 'slow'\) return new Response\(null, \{ status: 429, headers: \{ 'Cache-Control': 'no-store', 'Retry-After': '60' \} \}\)\n  if \(step === 'not_found'\) return new Response\(null, \{ status: 404, headers: \{ 'Cache-Control': 'no-store' \} \}\)\n  return sitePhotoResponse\(id\)/.test(route))
    check('unknown ids: the known ids are the cached catalog\'s, read at most once a minute, and a catalog that cannot be read stops no photo', /sitePhotoIds\(await getAdminCatalog\(\)\)/.test(server) && /KNOWN_FOR_MS = 60_000/.test(server) && /catch \{\n\s*return known \? known\.ids : null/.test(server))
  }
  const productPage = read('app/products/[handle]/page.tsx')
  check('structured data: both product schemas write a site photo as a full www address', (productPage.match(/image: absoluteSitePhoto\(/g) ?? []).length === 2 && !/image: (serializedProduct|schemaProduct)\.images\[0\]\?\.src \|\|/.test(productPage))
}

// --- the welcome popup's sign-up ---
{
  const r = relay as unknown as {
    SUBSCRIBE_PATH?: string
    ADMIN_SUBSCRIBE_PATH?: string
    subscribeRequest?: (json: unknown) => { email: string; consentMarketing: boolean } | null
    relayAnswer?: (status: number, json: unknown) => { status: number; body: Record<string, unknown> }
  }
  check('popup: the steps exist', r.SUBSCRIBE_PATH === '/api/subscribe' && r.ADMIN_SUBSCRIBE_PATH === '/api/email-capture/public/subscribe' && typeof r.subscribeRequest === 'function' && typeof r.relayAnswer === 'function')
  if (r.subscribeRequest && r.relayAnswer) {
    check('popup: the browser sends an address and the consent, and nothing else is passed on', same(r.subscribeRequest({ email: 'a@example.com', consentMarketing: true }), { email: 'a@example.com', consentMarketing: true }) && same(r.subscribeRequest({ email: 'a@example.com', consentMarketing: false, discountCode: 'X', apiKey: 'k' }), { email: 'a@example.com', consentMarketing: false }))
    check('popup: a body that is not that is refused before admin is asked', [null, 'x', [], {}, { email: 1, consentMarketing: true }, { email: 'a@example.com' }, { email: 'a@example.com', consentMarketing: 'yes' }, { email: 'x'.repeat(321), consentMarketing: true }, { email: '', consentMarketing: true }].every((b) => r.subscribeRequest!(b) === null))
    const ok = r.relayAnswer(200, { success: true, message: 'Welcome!', discountCode: 'WELCOME10-ABC123', isExisting: false, data: { id: 'sub_1', email: 'a@example.com', discountCode: 'WELCOME10-ABC123' } })
    check('popup: a good answer comes back with what the popup reads, and never admin\'s row id or the address echoed', ok.status === 200 && same(ok.body, { success: true, message: 'Welcome!', discountCode: 'WELCOME10-ABC123', isExisting: false }))
    check('popup: a code that is only inside `data` is still found (the popup read it there too)', same(r.relayAnswer(200, { success: true, message: 'Hi', data: { discountCode: 'WELCOME10-XYZ789' } }).body, { success: true, message: 'Hi', discountCode: 'WELCOME10-XYZ789' }))
    check('popup: admin\'s refusals keep their status and their words (400, 429), so the popup says what it said', same(r.relayAnswer(400, { success: false, message: 'Please enter a valid email address.' }), { status: 400, body: { success: false, message: 'Please enter a valid email address.' } }) && r.relayAnswer(429, { success: false, message: 'Slow down' }).status === 429 && r.relayAnswer(401, { success: false, message: 'Invalid API key' }).status === 503)
    check('popup: an answer that is not JSON, or a server error, is one plain refusal that names nothing', same(r.relayAnswer(500, null), r.relayAnswer(502, '<html>')) && r.relayAnswer(500, null).status === 503 && r.relayAnswer(500, null).body.success === false && !/admin|office/i.test(JSON.stringify(r.relayAnswer(500, { message: 'https://office.example.test failed' }))))
    check('popup: words that are not short plain text are not passed on', (() => { const a = r.relayAnswer!(200, { success: true, message: { a: 1 }, discountCode: 5 }); return a.body.success === true && typeof a.body.message === 'string' && !('discountCode' in a.body) })() && (r.relayAnswer(400, { success: false, message: 'x'.repeat(500) }).body.message as string).length <= 300)
  }
  const sender = read('lib/emailCapture.ts')
  const route = read('app/api/subscribe/route.ts')
  const relayServer = read('lib/subscribeServer.ts')
  check('popup: in admin mode the browser posts to this site, with no key and no address of admin', /if \(process\.env\.NEXT_PUBLIC_CATALOG_SOURCE === 'admin'\) return submitThroughSite\(\{ email, consentMarketing \}\)/.test(sender) && /fetch\(SUBSCRIBE_PATH, /.test(sender) && (() => { const through = sender.slice(sender.indexOf('async function submitThroughSite')); return through.length > 100 && !/apiKey|X-API-Key|NEXT_PUBLIC_|https?:\/\//.test(through) })())
  {
    // with the switch unset: the function of before, line for line, after the one line that leaves for admin mode
    let before = ''
    try { before = execFileSync('git', ['show', '943764f:lib/emailCapture.ts'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }) } catch { before = '' }
    const now = sender.slice(0, sender.indexOf('\n// --- admin mode'))
    const without = now.split('\n').filter((l) => !/NEXT_PUBLIC_CATALOG_SOURCE === 'admin'|^import \{ SUBSCRIBE_PATH \}|^\s*\/\/ Admin mode:/.test(l)).join('\n').trim()
    check('popup: with the switch unset the sender is the code of before (943764f), every line', before.length > 500 && without === before.trim() && now.split('\n').length - before.trim().split('\n').length <= 5)
  }
  check('popup route: admin mode or 404, this site\'s own pages only, a small JSON body, a limit per visitor', /openAndLimited\(request, 'subscribe', \d+, true\)/.test(route) && /postedJson\(request\)/.test(route) && /subscribeRequest\(/.test(route))
  check('popup route: the server holds the key and sends the visitor\'s address in the header admin reads for the checkout', /process\.env\.NEXT_PUBLIC_EMAIL_API_KEY/.test(relayServer) && /'X-API-Key': key/.test(relayServer) && /'x-store-client-ip': clientIp/.test(relayServer) && /process\.env\.ADMIN_STORE_URL/.test(relayServer) && /Authorization: `Bearer \$\{secret\}`/.test(relayServer) && !/NEXT_PUBLIC_ADMIN_API_URL/.test(relayServer))
  check('popup route: no address, code or body in a log: a label and a status or an error\'s class, nothing else', (() => { const logs = (code(route) + code(relayServer)).match(/console\.\w+\([^\n]*\)/g) ?? []; return logs.length >= 1 && logs.every((l) => !/email|code|body|json|message\b(?!\))|origin|\$\{(?!called\.status|error instanceof)/.test(l.replace(/'\[subscribe\][^']*'|`\[subscribe\][^`$]*/g, ''))) })())
}

// --- the dev mock serves its photos as admin does ---
{
  const feed: StoreFeed = JSON.parse(readFileSync(join(__dirname, 'fixtures/storeFeed.sample.json'), 'utf8'))
  const MOCK = 'http://127.0.0.1:3199'
  const { feed: onRoute, files } = feedOnPhotoRoute(feed, MOCK)
  const addresses = onRoute.products.flatMap((pr) => pr.images.map((i) => i.src))
  const before = feed.products.flatMap((pr) => pr.images.map((i) => i.src))
  check('mock: every photo of the feed is on the photo route, by an id of the real shape, and the sample file is not changed', addresses.length === before.length && addresses.every((src) => src.startsWith(`${MOCK}/api/store/photo/`) && sitePhoto.PHOTO_ID.test(src.slice(`${MOCK}/api/store/photo/`.length))) && before.every((src) => src.startsWith(`${MOCK}/photos/`)))
  check('mock: each id finds its own file, and two photos never share an id', files.size === new Set(before).size && addresses.every((src, i) => files.get(src.slice(`${MOCK}/api/store/photo/`.length)) === before[i]) && mockPhotoId(before[0]) === mockPhotoId(before[0]))
  check('mock: the site shows every one of them from its own path', addresses.every((src) => sitePhoto.isSitePhoto(sitePhoto.sitePhotoAddress(src, MOCK))) && !JSON.stringify(adaptFeed(onRoute, (src) => sitePhoto.sitePhotoAddress(src, MOCK))).includes('127.0.0.1'))
  {
    const orderFiles = new Map<string, string>()
    const order = orderOnPhotoRoute(MOCK_ORDERS['paid-online'], MOCK, orderFiles) as { lines: { imageSrc: string | null }[]; number: unknown }
    const pictured = order.lines.filter((l) => l.imageSrc !== null)
    check('mock: an order\'s line photos are on the photo route too, and the site shows them from its own path', pictured.length > 0 && pictured.every((l) => sitePhoto.isSitePhoto(sitePhoto.sitePhotoAddress(l.imageSrc as string, MOCK))) && orderFiles.size > 0 && order.number === MOCK_ORDERS['paid-online'].number && same(orderOnPhotoRoute({ state: 'open' }, MOCK, new Map()), { state: 'open' }))
  }
  const mock = read('scripts/mockStoreFeed.ts')
  check('mock: it answers the photo route and the sign-up, and logs no id, no address typed and no key', /url\.pathname\.startsWith\('\/api\/store\/photo\/'\)/.test(mock) && /url\.pathname === '\/api\/email-capture\/public\/subscribe'/.test(mock) && !/console\.log\([^\n]*(email|body\.|x-api-key|\$\{id\}|\$\{src\})/i.test(code(mock)))
}

// --- nothing a browser is sent names admin ---
{
  const walk = (dir: string): string[] => (existsSync(join(root, dir)) ? readdirSync(join(root, dir)).flatMap((name) => { const at = `${dir}/${name}`; return statSync(join(root, at)).isDirectory() ? walk(at) : /\.(ts|tsx|js|mjs)$/.test(name) ? [at] : [] }) : [])
  const sources = [...walk('app'), ...walk('components'), ...walk('context'), ...walk('lib'), ...walk('hooks'), ...walk('stores')]
  const naming = sources.filter((f) => /admin\.squarage\.com/.test(read(f)))
  check('source: the one literal of admin\'s host is the popup\'s sender of before, which admin mode leaves at its first line', same(naming, ['lib/emailCapture.ts']), naming.join())
  const clientFiles = sources.filter((f) => /^['"]use client['"]/m.test(read(f)))
  const serverOnlyNames = clientFiles.filter((f) => /process\.env\.(ADMIN_STORE_URL|ADMIN_STORE_SECRET|ADMIN_PHOTO_ORIGIN)/.test(read(f)))
  check('source: no client file reads admin\'s origin, its secret or the photo origin', clientFiles.length > 20 && serverOnlyNames.length === 0, serverOnlyNames.join())
  check('source: the two server files that call admin for these are server-only', /^import 'server-only'/m.test(read('lib/sitePhotoServer.ts')) && /^import 'server-only'/m.test(read('lib/subscribeServer.ts')))
  check('the wordmark of the order emails is on the site', existsSync(join(root, 'public/images/email/wordmark.png')) && statSync(join(root, 'public/images/email/wordmark.png')).size > 10_000)
}

console.log(failures === 0 ? `OK: ${checks} checks passed` : `${failures} of ${checks} checks failed`)
process.exit(failures === 0 ? 0 : 1)
