// Checks for `npm run dev:storefront` (scripts/devStorefront.mjs, its pure part scripts/devStorefrontEnv.mjs):
// the local test site never reads from or writes to production. Whatever .env.local holds (it points at
// the LIVE admin and the LIVE labs, with the live key), the dev server gets local addresses and a local,
// made-up key; only the shell may move them.
//
// Usage: npx tsx scripts/verifyDevStorefront.ts
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

let checks = 0
let failures = 0
function check(name: string, ok: boolean, detail?: string) {
  checks++
  if (!ok) {
    failures++
    console.log(`  FAIL ${name}${detail ? `: ${detail}` : ''}`)
  }
}
const root = join(__dirname, '..')
const read = (f: string) => readFileSync(join(root, f), 'utf8')
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

type Env = Record<string, string | undefined>
type Pure = {
  storefrontEnv: (shell: Env) => Record<string, string>
  devServerEnv: (shell: Env, afterFiles: Env) => Env
  startLines: (env: Env) => string[]
  LOCAL_ADMIN: string
  LOCAL_LABS: string
  LOCAL_CAPTURE_KEY: string
}

// What the site's .env.local holds today, by kind (the real values are never read here)
const LIVE_ADMIN = 'https://admin.squarage.com'
const LIVE_LABS = 'https://labs.squarage.com'
const LIVE_KEY: string = 'the-live-key-from-env-local'
const files: Env = {
  NEXT_PUBLIC_ADMIN_API_URL: LIVE_ADMIN,
  NEXT_PUBLIC_EMAIL_API_KEY: LIVE_KEY,
  LABS_API_URL: LIVE_LABS,
  ADMIN_STORE_URL: LIVE_ADMIN,
  ADMIN_STORE_SECRET: 'a-secret',
  NEXT_PUBLIC_META_PIXEL_ID: '123',
  META_CONVERSIONS_API_ACCESS_TOKEN: 'token',
  NEXT_PUBLIC_GA_MEASUREMENT_ID: 'G-1',
  SMTP_USER: 'someone',
}

;(async () => {
  let pure: Pure | null = null
  try {
    pure = (await import(pathToFileURL(join(root, 'scripts/devStorefrontEnv.mjs')).href)) as Pure
  } catch {
    pure = null
  }
  check('the pure part exists: scripts/devStorefrontEnv.mjs', pure !== null)
  // `next dev` loads .env.local into the process WITHOUT replacing what is already set: so "after the files" is the files under the shell
  const run = (shell: Env): Env => (pure ? pure.devServerEnv(shell, { ...files, ...shell }) : {})

  // --- the popup's sign-up (lib/emailCapture.ts posts it to NEXT_PUBLIC_ADMIN_API_URL with NEXT_PUBLIC_EMAIL_API_KEY) ---
  {
    const env = run({})
    check('sign-ups: with .env.local pointing at the live admin, the dev server is given the LOCAL admin', env.NEXT_PUBLIC_ADMIN_API_URL === 'http://127.0.0.1:3100', String(env.NEXT_PUBLIC_ADMIN_API_URL))
    check('sign-ups: the key is the local made-up one, never the one in .env.local', env.NEXT_PUBLIC_EMAIL_API_KEY === 'local-dev-capture-key' && env.NEXT_PUBLIC_EMAIL_API_KEY !== LIVE_KEY)
    check('sign-ups: they go where the products come from: the same origin as ADMIN_STORE_URL', env.NEXT_PUBLIC_ADMIN_API_URL === env.ADMIN_STORE_URL && run({ ADMIN_STORE_URL: 'http://127.0.0.1:3199' }).NEXT_PUBLIC_ADMIN_API_URL === 'http://127.0.0.1:3199')
    check('sign-ups: only the shell may move them, by ADMIN_STORE_URL (the server relays there); the browser\'s own name stays pinned to this machine', run({ ADMIN_STORE_URL: 'http://127.0.0.1:3199' }).ADMIN_STORE_URL === 'http://127.0.0.1:3199' && run({ NEXT_PUBLIC_ADMIN_API_URL: 'http://127.0.0.1:3111' }).NEXT_PUBLIC_ADMIN_API_URL === 'http://127.0.0.1:3111' && run({ NEXT_PUBLIC_ADMIN_API_URL: 'http://127.0.0.1:3111' }).ADMIN_STORE_URL === 'http://127.0.0.1:3100' && run({ NEXT_PUBLIC_ADMIN_API_URL: 'http://127.0.0.1:3111', ADMIN_STORE_URL: 'http://127.0.0.1:3199' }).NEXT_PUBLIC_ADMIN_API_URL === 'http://127.0.0.1:3111')
    check('sign-ups: the key is the shell\'s LOCAL_EMAIL_CAPTURE_KEY when given, and never taken from NEXT_PUBLIC_EMAIL_API_KEY, the shell\'s either', run({ LOCAL_EMAIL_CAPTURE_KEY: 'mine' }).NEXT_PUBLIC_EMAIL_API_KEY === 'mine' && run({ NEXT_PUBLIC_EMAIL_API_KEY: 'from-the-shell' }).NEXT_PUBLIC_EMAIL_API_KEY === 'local-dev-capture-key' && run({ LOCAL_EMAIL_CAPTURE_KEY: '' }).NEXT_PUBLIC_EMAIL_API_KEY === 'local-dev-capture-key')
    const everyShell: Env[] = [{}, { ADMIN_STORE_URL: 'http://127.0.0.1:3199' }, { LABS_API_URL: 'http://127.0.0.1:3299' }, { LOCAL_EMAIL_CAPTURE_KEY: 'mine' }, { PORT: '3361' }, { NEXT_PUBLIC_EMAIL_API_KEY: 'x' }]
    check('nothing of production survives, whatever else the shell sets: no live origin and no live key in what the dev server is given', everyShell.every((shell) => { const out = JSON.stringify(run(shell)); return !out.includes('admin.squarage.com') && !out.includes('labs.squarage.com') && !out.includes(LIVE_KEY) && !out.includes('squarage.com') }))
  }

  // --- what was pinned before stays pinned ---
  {
    const env = run({})
    check('products: read from the local admin unless the shell says otherwise; .env.local cannot move them', env.ADMIN_STORE_URL === 'http://127.0.0.1:3100' && env.NEXT_PUBLIC_CATALOG_SOURCE === 'admin' && run({ ADMIN_STORE_URL: 'http://127.0.0.1:3199' }).ADMIN_STORE_URL === 'http://127.0.0.1:3199')
    check('custom links: read from the local labs unless the shell says otherwise; .env.local cannot move them', env.LABS_API_URL === 'http://127.0.0.1:3200' && run({ LABS_API_URL: 'http://127.0.0.1:3299' }).LABS_API_URL === 'http://127.0.0.1:3299')
    check('tracking: every id is blanked, whatever the files or the shell hold', ['NEXT_PUBLIC_META_PIXEL_ID', 'META_CONVERSIONS_API_ACCESS_TOKEN', 'NEXT_PUBLIC_GA_MEASUREMENT_ID'].every((name) => env[name] === '' && run({ [name]: 'from-the-shell' })[name] === ''))
    check('the rest of the environment passes through untouched (the feed\'s secret, the mail settings, the port)', env.ADMIN_STORE_SECRET === 'a-secret' && env.SMTP_USER === 'someone' && run({ PORT: '3361' }).PORT === '3361')
    check('the pins are these and no others', pure !== null && same(Object.keys(pure.storefrontEnv({})).sort(), ['ADMIN_STORE_URL', 'LABS_API_URL', 'META_CONVERSIONS_API_ACCESS_TOKEN', 'NEXT_PUBLIC_ADMIN_API_URL', 'NEXT_PUBLIC_CATALOG_SOURCE', 'NEXT_PUBLIC_EMAIL_API_KEY', 'NEXT_PUBLIC_GA_MEASUREMENT_ID', 'NEXT_PUBLIC_META_PIXEL_ID']) && pure.LOCAL_ADMIN === 'http://127.0.0.1:3100' && pure.LOCAL_LABS === 'http://127.0.0.1:3200' && pure.LOCAL_CAPTURE_KEY === 'local-dev-capture-key')
  }

  // --- an address from the shell must be this machine's, unless the shell says otherwise in so many words ---
  // The shell may move the three addresses (the mock, another port). A slip (a production address left exported in a
  // terminal) would point the test site at production again, so anything that is not a loopback address is refused.
  {
    const OPT_IN = 'LOCAL_ALLOW_REMOTE_ORIGIN'
    const names = ['ADMIN_STORE_URL', 'LABS_API_URL', 'NEXT_PUBLIC_ADMIN_API_URL'] as const
    const refusal = (shell: Env): string | null => { try { pure!.storefrontEnv(shell); return null } catch (error) { return error instanceof Error ? error.message : 'threw' } }
    const local = ['http://127.0.0.1:3199', 'http://localhost:3100', 'http://127.0.0.2:80', 'http://[::1]:3100', 'http://admin.localhost:3100', 'https://127.0.0.1']
    const remote = ['https://admin.squarage.com', 'https://labs.squarage.com', 'http://192.168.1.20:3100', 'http://10.0.0.5:3100', 'https://127.0.0.1.example.com', 'https://localhost.example.com', 'http://0.0.0.0:3100', 'not an address', 'ftp://127.0.0.1', '//127.0.0.1:3100', 'http://127.0.0.1@admin.squarage.com']
    check('shell addresses: every loopback form is taken, for each of the three names', pure !== null && names.every((name) => local.every((value) => refusal({ [name]: value }) === null && pure!.storefrontEnv({ [name]: value })[name] === value)))
    check('shell addresses: anything that is not this machine is refused, for each of the three names', pure !== null && names.every((name) => remote.every((value) => refusal({ [name]: value }) !== null)), pure === null ? '' : names.flatMap((name) => remote.filter((value) => refusal({ [name]: value }) === null).map((value) => `${name} took a remote value`)).slice(0, 3).join('; '))
    check('shell addresses: the refusal names the variable and the opt-in, and never prints the value', pure !== null && names.every((name) => { const said = refusal({ [name]: 'https://admin.squarage.com' }) ?? ''; return said.includes(name) && said.includes(`${OPT_IN}=1`) && !said.includes('squarage.com') && names.filter((other) => other !== name).every((other) => !said.includes(other)) }))
    check('shell addresses: with the opt-in set to 1 a remote address is taken (the shell asked for it in so many words); any other value of it is not an opt-in', pure !== null && names.every((name) => refusal({ [name]: 'https://admin.squarage.com', [OPT_IN]: '1' }) === null && pure!.storefrontEnv({ [name]: 'https://admin.squarage.com', [OPT_IN]: '1' })[name] === 'https://admin.squarage.com' && ['0', '', 'true', 'yes', ' 1'].every((word) => refusal({ [name]: 'https://admin.squarage.com', [OPT_IN]: word }) !== null)))
    check('shell addresses: the opt-in cannot come from .env.local (only the shell\'s copy is asked), and it lets no file address through', pure !== null && (() => { try { pure!.devServerEnv({ ADMIN_STORE_URL: 'https://admin.squarage.com' }, { ...files, [OPT_IN]: '1', ADMIN_STORE_URL: 'https://admin.squarage.com' }); return false } catch { return true } })() && run({ [OPT_IN]: '1' }).ADMIN_STORE_URL === 'http://127.0.0.1:3100' && run({ [OPT_IN]: '1' }).NEXT_PUBLIC_ADMIN_API_URL === 'http://127.0.0.1:3100' && run({ [OPT_IN]: '1' }).LABS_API_URL === 'http://127.0.0.1:3200')
    check('shell addresses: nothing set in the shell is never refused (the defaults are this machine)', pure !== null && refusal({}) === null && refusal({ PORT: '3361', LOCAL_EMAIL_CAPTURE_KEY: 'mine' }) === null)
    let script = ''
    try { script = read('scripts/devStorefront.mjs') } catch { script = '' }
    check('shell addresses: the start script stops with that sentence and starts no server', /let env\s*try \{\s*env = devServerEnv\(shell, process\.env\)\s*\} catch \(error\) \{\s*console\.error\(error instanceof Error \? error\.message : 'dev:storefront: the environment could not be made\.'\)\s*process\.exit\(1\)\s*\}/.test(script) && script.indexOf('process.exit(1)\n}\n\nfor (const line of startLines(env))') !== -1 && script.indexOf("spawn('npx'") > script.lastIndexOf('process.exit(1)'))
  }

  // --- the lines said at start: where links come from and where sign-ups go; never the key ---
  {
    const lines = pure ? pure.startLines(run({ LOCAL_EMAIL_CAPTURE_KEY: 'mine-do-not-print' })) : []
    check('start: one line says where custom links are read from, one where the popup\'s sign-ups are sent', same(lines, ['dev:storefront: custom links are read from http://127.0.0.1:3200', 'dev:storefront: the popup\'s sign-ups are sent to http://127.0.0.1:3100']), JSON.stringify(lines))
    check('start: the sign-ups line names where the server relays them (ADMIN_STORE_URL), whatever the browser\'s own name is set to', pure !== null && pure.startLines(run({ ADMIN_STORE_URL: 'http://127.0.0.1:3199', NEXT_PUBLIC_ADMIN_API_URL: 'http://127.0.0.1:3111' }))[1] === 'dev:storefront: the popup\'s sign-ups are sent to http://127.0.0.1:3199')
    check('start: no key and no secret is ever in a line', lines.every((line) => !line.includes('mine-do-not-print') && !line.includes('a-secret') && !line.includes('local-dev-capture-key')))
  }

  // --- the script itself: it uses the pure part, with the shell as it was BEFORE .env.local was loaded ---
  {
    let script = ''
    try { script = read('scripts/devStorefront.mjs') } catch { script = '' }
    const snapshot = script.indexOf('const shell = { ...process.env }')
    const load = script.indexOf('loadEnvConfig(process.cwd()')
    check('script: the shell\'s environment is copied before .env.local is loaded, and the pins are made from that copy', snapshot !== -1 && load !== -1 && snapshot < load && /env = devServerEnv\(shell, process\.env\)/.test(script) && script.indexOf('env = devServerEnv(shell, process.env)') > load)
    check('script: the dev server is started with that environment, and nothing is set in it afterwards', /spawn\('npx', \['next', 'dev', '-H', '127\.0\.0\.1', '-p', port\], \{ env, stdio: 'inherit' \}\)/.test(script) && !/env\.[A-Z_]+ = |env\[[^\]]+\] = |Object\.assign\(env/.test(script))
    check('script: it says the start lines, and prints no value of its own (no key, no secret)', /for \(const line of startLines\(env\)\) console\.log\(line\)/.test(script) && (script.match(/console\.(log|error)\(/g) ?? []).length === 3 && !/console\.(log|error)\([^)]*(KEY|SECRET\b[^ ]|process\.env)/.test(script.replace("'dev:storefront: ADMIN_STORE_SECRET is not set (put it in .env.local or the shell).'", "''")))
    check('script: no address and no key is written in it: they all come from the pure part', !/https?:\/\//.test(script.replace(/^\s*\/\/.*$/gm, '')) && !/local-dev-capture-key/.test(script.replace(/^\s*\/\/.*$/gm, '')))
    const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> }
    check('commands: dev:storefront runs the script; `npm run dev` (Shopify mode) is plain `next dev`, untouched', pkg.scripts['dev:storefront'] === 'node scripts/devStorefront.mjs' && pkg.scripts.dev === 'next dev')
  }

  // --- who reads the two names: the popup's sender alone ---
  {
    const walk = (dir: string): string[] => readdirSync(join(root, dir)).flatMap((name) => { const p = `${dir}/${name}`; return statSync(join(root, p)).isDirectory() ? walk(p) : /\.(ts|tsx|js|mjs)$/.test(name) ? [p] : [] })
    const sources = [...walk('app'), ...walk('components'), ...walk('context'), ...walk('lib'), ...walk('hooks'), ...walk('stores'), 'next.config.js', 'instrumentation.ts']
    const readers = sources.filter((f) => /NEXT_PUBLIC_ADMIN_API_URL|NEXT_PUBLIC_EMAIL_API_KEY/.test(read(f)))
    check('readers: two files of the site read the names: the browser\'s sender (outside admin mode) and the server\'s relay (admin mode), so the pins can break nothing else', same(readers, ['lib/emailCapture.ts', 'lib/subscribeServer.ts']), readers.join())
    const relayServer = read('lib/subscribeServer.ts')
    check('readers: the relay asks ADMIN_STORE_URL (pinned to this machine here) with NEXT_PUBLIC_EMAIL_API_KEY (pinned to the local key), and never reads the browser\'s address name', /const origin = process\.env\.ADMIN_STORE_URL/.test(relayServer) && /const key = process\.env\.NEXT_PUBLIC_EMAIL_API_KEY/.test(relayServer) && !/NEXT_PUBLIC_ADMIN_API_URL/.test(relayServer) && /fetch\(`\$\{origin\.replace\(\/\\\/\+\$\/, ''\)\}\$\{ADMIN_SUBSCRIBE_PATH\}`/.test(relayServer))
    const sender = read('lib/emailCapture.ts')
    check('readers: in development it posts to NEXT_PUBLIC_ADMIN_API_URL with NEXT_PUBLIC_EMAIL_API_KEY (the two names pinned)', /: \(process\.env\.NEXT_PUBLIC_ADMIN_API_URL \|\| 'http:\/\/localhost:3000'\)/.test(sender) && /const apiKey = process\.env\.NEXT_PUBLIC_EMAIL_API_KEY/.test(sender) && /'X-API-Key': apiKey/.test(sender) && /fetch\(`\$\{apiUrl\}\/api\/email-capture\/public\/subscribe`/.test(sender))
  }

  // --- no env file can be committed: .gitignore ignores `.env*` and keeps only the tracked example files ---
  {
    const lines = read('.gitignore').split('\n').map((l) => l.trim())
    const at = (line: string) => lines.indexOf(line)
    check('.gitignore: every `.env*` file is ignored, and the two example files are un-ignored after that line', at('.env*') !== -1 && at('!.env.example') > at('.env*') && at('!.env.local.example') > at('.env*'))
    // Git's own answer, where there is a repository (a copy without .git cannot ask)
    let ignored: string[] | null = null
    try {
      const { spawnSync } = require('node:child_process') as typeof import('node:child_process')
      const names = ['.env', '.env.production', '.env.local', '.env.development.local', '.env.vercel', '.env.example', '.env.local.example']
      const asked = spawnSync('git', ['check-ignore', '--no-index', ...names], { cwd: root, encoding: 'utf8' })
      ignored = asked.status === 0 || asked.status === 1 ? asked.stdout.split('\n').filter(Boolean) : null
    } catch { ignored = null }
    if (ignored === null) console.log('  SKIPPED (git cannot be asked here) .gitignore: git\'s own answer')
    else check('.gitignore: git itself ignores .env, .env.production, .env.local, .env.development.local and .env.vercel, and not the two example files', same(ignored, ['.env', '.env.production', '.env.local', '.env.development.local', '.env.vercel']), ignored.join())
  }

  // --- the rules file says it ---
  {
    const rules = read('CLAUDE.md')
    const line = rules.split('\n').find((l) => l.startsWith('npm run dev:storefront')) ?? ''
    check('rules: CLAUDE.md\'s line for dev:storefront says the popup\'s sign-ups go to the local admin', /sign-ups/.test(line) && /local admin/.test(line), line)
  }

  console.log(failures === 0 ? `OK: ${checks} checks passed` : `${failures} of ${checks} checks failed`)
  process.exit(failures === 0 ? 0 : 1)
})()
