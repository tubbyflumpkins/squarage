// A stand-in for admin's store feed until the real one exists.
//
//   npx tsx scripts/mockStoreFeed.ts
//   ADMIN_STORE_URL=http://127.0.0.1:3199 npm run dev:storefront
//
// Serves scripts/fixtures/storeFeed.sample.json at GET /api/store/catalog on 127.0.0.1:3199,
// 401 without `Authorization: Bearer <ADMIN_STORE_SECRET>` (the same variable the site reads,
// from the shell or .env.local). The fixture's photos point back here: GET /photos/<path>
// serves public/images/<path>, without sign-in, as admin's photo addresses will be.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize, sep } from 'node:path'
import { timingSafeEqual } from 'node:crypto'
import { loadEnvConfig } from '@next/env'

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

function authorized(header: string | undefined): boolean {
  if (!header) return false
  const given = Buffer.from(header)
  return given.length === expected.length && timingSafeEqual(given, expected)
}

const TYPES: Record<string, string> = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp',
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
    const body = await readFile(fixturePath)
    console.log(`${stamp} 200`)
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(body)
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
})
