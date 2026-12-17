// `npm run dev:storefront`: the dev server on 127.0.0.1:3000 reading products from admin,
// with every tracking id blanked so a test run sends nothing real.
//
// Values set here are in the process environment, which Next.js keeps over .env.local
// (an empty string counts as set). ADMIN_STORE_URL may be overridden from the shell, e.g.
// `ADMIN_STORE_URL=http://127.0.0.1:3199 npm run dev:storefront` against scripts/mockStoreFeed.ts.
// ADMIN_STORE_SECRET comes from the shell or .env.local; it is never printed.
//
// Custom links (/custom/<token>, the link's checkout) are read from LABS_API_URL. Here it defaults to the
// local labs, http://127.0.0.1:3200, and only the shell may move it (`LABS_API_URL=... npm run dev:storefront`),
// never .env.local: otherwise the site would read the LIVE labs. One line at start says where links come from.
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { loadEnvConfig } = require('@next/env')

// Only the shell may move ADMIN_STORE_URL off admin's local port, not .env.local.
const adminStoreUrl = process.env.ADMIN_STORE_URL || 'http://127.0.0.1:3100'
const port = process.env.PORT || '3000'
// Only the shell may move links off the local labs, not .env.local (which points at live labs).
const labsUrl = process.env.LABS_API_URL || 'http://127.0.0.1:3200'

// Reads .env* the way `next dev` will, only to check the secret is there.
loadEnvConfig(process.cwd(), true, { info: () => {}, error: console.error })

if (!process.env.ADMIN_STORE_SECRET) {
  console.error('dev:storefront: ADMIN_STORE_SECRET is not set (put it in .env.local or the shell).')
  process.exit(1)
}

const env = {
  ...process.env,
  NEXT_PUBLIC_CATALOG_SOURCE: 'admin',
  ADMIN_STORE_URL: adminStoreUrl,
  LABS_API_URL: labsUrl,
  // Tracking off: an empty value means nothing is sent (see CLAUDE.md, Environment Variables)
  NEXT_PUBLIC_META_PIXEL_ID: '',
  META_CONVERSIONS_API_ACCESS_TOKEN: '',
  NEXT_PUBLIC_GA_MEASUREMENT_ID: '',
}

console.log(`dev:storefront: custom links are read from ${labsUrl}`)
const child = spawn('npx', ['next', 'dev', '-H', '127.0.0.1', '-p', port], { env, stdio: 'inherit' })
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal))
child.on('exit', (code) => process.exit(code ?? 0))
