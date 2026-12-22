// A stand-in for admin's store feed until the real one exists.
//
//   npx tsx scripts/mockStoreFeed.ts
//   ADMIN_STORE_URL=http://127.0.0.1:3199 npm run dev:storefront
//
// Serves scripts/fixtures/storeFeed.sample.json at GET /api/store/catalog on 127.0.0.1:3199,
// 401 without `Authorization: Bearer <ADMIN_STORE_SECRET>` (the same variable the site reads,
// from the shell or .env.local). The fixture's photos point back here: GET /photos/<path>
// serves public/images/<path>, without sign-in, as admin's photo addresses will be.
//
// It also answers GET /api/store/order/<token> (same bearer) for the made-up orders of
// scripts/fixtures/mockOrders.ts: one per shape of admin's order answer (paid each way, a part refund,
// refunded, cancelled, not paid, a step set by hand, an office order, an answer from before the
// receipt's keys). An order that is not paid is answered only with `X-Store-Order-Version: 2`, as
// admin does. The addresses to open are printed at start.
//
// The feed's photos are served as admin serves them with its photo backup on: at /api/store/photo/<id>,
// by a made-up id (scripts/fixtures/mockPhotos.ts), so the site shows them from its own /media/<id>.
// And POST /api/email-capture/public/subscribe answers the welcome popup's sign-up with a made-up code
// (nothing is kept, no mail is sent): in admin mode the site's server relays the popup there.
//
// And it answers the two calls of an office order paid on the site, /pay/<token>
// (scripts/fixtures/mockPayLinks.ts: one made-up order per shape): POST /api/store/checkout with
// `source: { kind: 'order', token }` and POST /api/store/checkout/order/shipping. The client secret it
// gives is no secret, so Stripe's card fields do not load: the page shows everything but them. Any
// other start (a cart's, a link's) is answered "retry": the mock has no checkout.
import { createServer, type IncomingMessage } from 'node:http'
import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize, sep } from 'node:path'
import { timingSafeEqual } from 'node:crypto'
import { loadEnvConfig } from '@next/env'
import { MOCK_ORDERS, mockOrderAnswer, mockOrderToken } from './fixtures/mockOrders'
import { MOCK_PAY, mockPayShipping, mockPayStart, mockPayToken } from './fixtures/mockPayLinks'
import { feedOnPhotoRoute, orderOnPhotoRoute } from './fixtures/mockPhotos'

const HOST = '127.0.0.1'
const PORT = 3199
const root = join(__dirname, '..')
const imagesDir = join(root, 'public', 'images')
const fixturePath = join(__dirname, 'fixtures', 'storeFeed.sample.json')

loadEnvConfig(root, true, { info: () => {}, error: console.error })
const secret = process.env.ADMIN_STORE_SECRET
if (!secret) {
  console.error('mockStoreFeed: ADMIN_STORE_SECRET is not set (put it in .env.local or the shell).')
  process.exit(1)
}
const expected = Buffer.from(`Bearer ${secret}`)

// The feed as admin serves it with its photo backup on: every photo on the mock's own photo route, by a made-up id
// (scripts/fixtures/mockPhotos.ts). MOCK_PHOTO_STORE=1 serves the file as it is: photos by their own addresses.
const sample = JSON.parse(readFileSync(fixturePath, 'utf8'))
const served = process.env.MOCK_PHOTO_STORE === '1' ? { feed: sample, files: new Map<string, string>() } : feedOnPhotoRoute(sample, `http://${HOST}:${PORT}`)
const MOCK_WELCOME_CODE = 'WELCOME10-MOCK01'

function authorized(header: string | undefined): boolean {
  if (!header) return false
  const given = Buffer.from(header)
  return given.length === expected.length && timingSafeEqual(given, expected)
}

const TYPES: Record<string, string> = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp',
}

/** A small JSON body, or null when it is not one. */
async function postedJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += (chunk as Buffer).length
    if (size > 20_000) return null
    chunks.push(chunk as Buffer)
  }
  try {
    const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    return typeof parsed === 'object' && parsed !== null ? parsed : null
  } catch {
    return null
  }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${HOST}:${PORT}`)
  const stamp = `${req.method} ${url.pathname}`

  if (req.method === 'GET' && url.pathname === '/api/store/catalog') {
    if (!authorized(req.headers.authorization)) {
      console.log(`${stamp} 401`)
      res.writeHead(401, { 'Content-Type': 'application/json' }).end(JSON.stringify({ problem: 'unauthorized' }))
      return
    }
    console.log(`${stamp} 200`)
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(served.feed))
    return
  }

  if (req.method === 'GET' && url.pathname.startsWith('/api/store/photo/')) {
    // Admin's photo route: no sign-in, a photo by its id and nothing else, a week's cache
    const src = served.files.get(url.pathname.slice('/api/store/photo/'.length))
    const file = src ? normalize(join(imagesDir, decodeURIComponent(new URL(src).pathname.slice('/photos/'.length)))) : null
    const type = file ? TYPES[extname(file).toLowerCase()] : undefined
    if (!file || !file.startsWith(imagesDir + sep) || !type) {
      console.log('GET /api/store/photo/<id> 404')
      res.writeHead(404, { 'Cache-Control': 'no-store' }).end('Not found')
      return
    }
    try {
      const body = await readFile(file)
      console.log('GET /api/store/photo/<id> 200')
      res.writeHead(200, { 'Content-Type': type, 'Content-Length': String(body.byteLength), 'Cache-Control': 'public, max-age=604800', 'X-Content-Type-Options': 'nosniff' }).end(body)
    } catch {
      res.writeHead(404, { 'Cache-Control': 'no-store' }).end('Not found')
    }
    return
  }

  if (req.method === 'POST' && url.pathname === '/api/email-capture/public/subscribe') {
    // Admin's sign-up endpoint, as the site's server calls it in admin mode: any key is taken, nothing is kept, no
    // mail is sent, and the code is made up. The log says whether the visitor's address came along, never what it was,
    // and never the address typed.
    const sentIp = req.headers['x-store-client-ip'] ? 'with' : 'without'
    if (!req.headers['x-api-key']) {
      console.log(`${stamp} 401`)
      res.writeHead(401, { 'Content-Type': 'application/json' }).end(JSON.stringify({ success: false, message: 'Invalid API key' }))
      return
    }
    const body = (await postedJson(req)) as { email?: unknown } | null
    const email = typeof body?.email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email) ? body.email : null
    const answer = email === null
      ? { status: 400, body: { success: false, message: 'Please enter a valid email address.' } }
      : { status: 200, body: { success: true, message: 'Welcome! Here is your code.', discountCode: MOCK_WELCOME_CODE, isExisting: false, data: { id: 'mock-subscriber', email, discountCode: MOCK_WELCOME_CODE } } }
    console.log(`${stamp} ${answer.status} (${sentIp} the visitor's address, ${authorized(req.headers.authorization) ? 'with' : 'without'} the store's secret)`)
    res.writeHead(answer.status, { 'Content-Type': 'application/json' }).end(JSON.stringify(answer.body))
    return
  }

  if (req.method === 'GET' && url.pathname.startsWith('/api/store/order/')) {
    // The token is made up (see the fixtures), but a log line still never carries one
    if (!authorized(req.headers.authorization)) {
      console.log('GET /api/store/order/<token> 401')
      res.writeHead(401, { 'Content-Type': 'application/json' }).end(JSON.stringify({ problem: 'unauthorized' }))
      return
    }
    const version = req.headers['x-store-order-version']
    const answer = mockOrderAnswer(url.pathname.slice('/api/store/order/'.length), Array.isArray(version) ? version[0] : version)
    console.log(`GET /api/store/order/<token> ${answer.status}${version ? ` (version ${version})` : ''}`)
    // (an order's photos are named as the feed's are: on the photo route while the backup is on)
    const orderBody = process.env.MOCK_PHOTO_STORE === '1' ? answer.body : orderOnPhotoRoute(answer.body, `http://${HOST}:${PORT}`, served.files)
    res.writeHead(answer.status, { 'Content-Type': 'application/json' }).end(JSON.stringify(orderBody))
    return
  }

  if (req.method === 'POST' && (url.pathname === '/api/store/checkout' || url.pathname === '/api/store/checkout/order/shipping')) {
    // A pay token is made up here too, and a log line still never carries one (nor a name or an address)
    if (!authorized(req.headers.authorization)) {
      console.log(`${stamp} 401`)
      res.writeHead(401, { 'Content-Type': 'application/json' }).end(JSON.stringify({ problem: 'unauthorized' }))
      return
    }
    const body = await postedJson(req)
    const source = (body as { source?: { kind?: unknown; token?: unknown } } | null)?.source
    const answer = body === null ? { status: 422, body: { problem: 'invalid' } }
      : url.pathname.endsWith('/shipping') ? mockPayShipping(body)
      : source?.kind === 'order' ? mockPayStart(source.token)
      : { status: 503, body: { problem: 'retry' } }
    console.log(`${stamp} ${answer.status}`)
    res.writeHead(answer.status, { 'Content-Type': 'application/json' }).end(JSON.stringify(answer.body))
    return
  }

  if (req.method === 'GET' && url.pathname.startsWith('/photos/')) {
    const file = normalize(join(imagesDir, decodeURIComponent(url.pathname.slice('/photos/'.length))))
    const type = TYPES[extname(file).toLowerCase()]
    if (!file.startsWith(imagesDir + sep) || !type) {
      res.writeHead(404).end()
      return
    }
    try {
      const body = await readFile(file)
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'public, max-age=3600' }).end(body)
    } catch {
      res.writeHead(404).end()
    }
    return
  }

  res.writeHead(404).end()
})

server.listen(PORT, HOST, () => {
  console.log(`Mock store feed on http://${HOST}:${PORT}/api/store/catalog`)
  console.log('Mock orders (open on the site, e.g. http://127.0.0.1:3000):')
  for (const name of Object.keys(MOCK_ORDERS)) console.log(`  /order/${mockOrderToken(name)}`)
  console.log('Mock office orders to pay (the card fields do not load: the client secret is made up):')
  for (const name of Object.keys(MOCK_PAY)) console.log(`  /pay/${mockPayToken(name)}`)
})
