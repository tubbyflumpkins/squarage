// `npm run dev:storefront`: the dev server on 127.0.0.1:3000 reading products from admin,
// with every tracking id blanked so a test run sends nothing real.
//
// The local test site never reads from or writes to production. What the dev server's environment
// holds is decided in scripts/devStorefrontEnv.mjs (pure, checked by scripts/verifyDevStorefront.ts),
// from the SHELL's environment alone: values set there are in the process environment, which Next.js
// keeps over .env.local (an empty string counts as set).
//  - Products: ADMIN_STORE_URL, the local admin unless the shell moves it, e.g.
//    `ADMIN_STORE_URL=<the mock's origin> npm run dev:storefront` against scripts/mockStoreFeed.ts.
//    ADMIN_STORE_SECRET comes from the shell or .env.local; it is never printed.
//  - Custom links (/custom/<token>, the link's checkout): LABS_API_URL, the local labs unless the shell
//    moves it. Never .env.local, which points at the LIVE labs.
//  - The popup's sign-ups: in admin mode, which this is, the browser posts to this site and its server
//    relays to ADMIN_STORE_URL (lib/subscribeServer.ts) with NEXT_PUBLIC_EMAIL_API_KEY, a local made-up key
//    (the shell's LOCAL_EMAIL_CAPTURE_KEY, else a fixed one). NEXT_PUBLIC_ADMIN_API_URL (the browser's own
//    target outside admin mode, lib/emailCapture.ts) is pinned to this machine too. Never .env.local, which points at the LIVE
//    admin with the live key: a sign-up there writes a real subscriber, makes a real code and sends mail.
//  - An address the shell names must be this machine's (127.x, localhost, ::1): anything else is refused before
//    a server starts, unless the shell also sets LOCAL_ALLOW_REMOTE_ORIGIN=1.
// Two lines at start say where links come from and where sign-ups go.
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { devServerEnv, startLines } from './devStorefrontEnv.mjs'

const require = createRequire(import.meta.url)
const { loadEnvConfig } = require('@next/env')

// The shell's environment as it is NOW, before .env.local is read: the pins are made from this copy alone.
const shell = { ...process.env }
const port = shell.PORT || '3000'

// Reads .env* the way `next dev` will, only to check the secret is there.
loadEnvConfig(process.cwd(), true, { info: () => {}, error: console.error })

if (!process.env.ADMIN_STORE_SECRET) {
  console.error('dev:storefront: ADMIN_STORE_SECRET is not set (put it in .env.local or the shell).')
  process.exit(1)
}

// An address from the shell that is not this machine's stops here, before any server starts (LOCAL_ALLOW_REMOTE_ORIGIN=1 allows it)
let env
try {
  env = devServerEnv(shell, process.env)
} catch (error) {
  console.error(error instanceof Error ? error.message : 'dev:storefront: the environment could not be made.')
  process.exit(1)
}

for (const line of startLines(env)) console.log(line)
const child = spawn('npx', ['next', 'dev', '-H', '127.0.0.1', '-p', port], { env, stdio: 'inherit' })
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal))
child.on('exit', (code) => process.exit(code ?? 0))
