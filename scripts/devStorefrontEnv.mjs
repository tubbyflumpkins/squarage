// The pure part of `npm run dev:storefront` (scripts/devStorefront.mjs): what the dev server's environment
// holds, decided from the SHELL's environment alone. Checked by scripts/verifyDevStorefront.ts.
//
// The rule: the local test site never reads from or writes to production. The site's .env.local points at
// the LIVE admin and the LIVE labs, and holds the live key of the popup's sign-up. `next dev` keeps a value
// that is already in the process environment over the one in .env.local (an empty string counts as set),
// so every name below is set here, from the shell or from a local default, and .env.local cannot move it.

/** The local admin (the office), where products are read from and the popup's sign-ups are sent. */
export const LOCAL_ADMIN = 'http://127.0.0.1:3100'
/** The local labs, where custom links are read from. */
export const LOCAL_LABS = 'http://127.0.0.1:3200'
/** The popup's key on the local stack: made up, not a secret (the browser is sent it). The local admin is given the same one. */
export const LOCAL_CAPTURE_KEY = 'local-dev-capture-key'

/** The shell's opt-in for an address that is not this machine's: exactly `1`. Only the shell's copy is asked, never a file's. */
export const REMOTE_OPT_IN = 'LOCAL_ALLOW_REMOTE_ORIGIN'
/** The three addresses the shell may move. */
const SHELL_ORIGINS = ['ADMIN_STORE_URL', 'LABS_API_URL', 'NEXT_PUBLIC_ADMIN_API_URL']

/** True for an http(s) address of this machine: 127.x.x.x, localhost, a name under .localhost, or ::1. */
export function isLoopbackOrigin(value) {
  let url
  try {
    url = new URL(value)
  } catch {
    return false
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false
  if (url.username !== '' || url.password !== '') return false
  const host = url.hostname.toLowerCase()
  return host === 'localhost' || host.endsWith('.localhost') || host === '[::1]' || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)
}

/**
 * The shell may move the three addresses (to the mock, to another port), and a slip there, such as a
 * production address left exported in a terminal, would point the test site at production again. So an
 * address from the shell that is not this machine's is refused, unless the shell also sets the opt-in.
 * The refusal names the variable and never prints its value.
 */
function refuseRemote(shell) {
  if (shell[REMOTE_OPT_IN] === '1') return
  const remote = SHELL_ORIGINS.filter((name) => shell[name] && !isLoopbackOrigin(shell[name]))
  if (remote.length === 0) return
  throw new Error(`dev:storefront: ${remote.join(', ')} is not an address of this machine. The test site reads and writes only this machine. To allow it, set ${REMOTE_OPT_IN}=1.`)
}

/**
 * The names the start script sets, from the shell's environment as it was BEFORE .env.local was read.
 *  - ADMIN_STORE_URL: the shell's, else the local admin.
 *  - LABS_API_URL: the shell's, else the local labs.
 *  - The popup's sign-ups go to ADMIN_STORE_URL: this stack is admin mode, where the site's server relays
 *    them (lib/subscribeServer.ts; admin then writes a subscriber, makes a code and sends mail).
 *  - NEXT_PUBLIC_ADMIN_API_URL (where lib/emailCapture.ts posts from the browser outside admin mode): the
 *    shell's own value if given, else the same origin as ADMIN_STORE_URL. Never .env.local's.
 *  - NEXT_PUBLIC_EMAIL_API_KEY: the shell's LOCAL_EMAIL_CAPTURE_KEY, else the made-up local key. Never a
 *    value of this name from anywhere: the one in .env.local is the live key.
 *  - Tracking off: an empty value means nothing is sent (see CLAUDE.md, Environment Variables).
 * Throws when the shell names an address that is not this machine's without the opt-in (`refuseRemote`).
 */
export function storefrontEnv(shell) {
  refuseRemote(shell)
  const adminStoreUrl = shell.ADMIN_STORE_URL || LOCAL_ADMIN
  return {
    NEXT_PUBLIC_CATALOG_SOURCE: 'admin',
    ADMIN_STORE_URL: adminStoreUrl,
    LABS_API_URL: shell.LABS_API_URL || LOCAL_LABS,
    NEXT_PUBLIC_ADMIN_API_URL: shell.NEXT_PUBLIC_ADMIN_API_URL || adminStoreUrl,
    NEXT_PUBLIC_EMAIL_API_KEY: shell.LOCAL_EMAIL_CAPTURE_KEY || LOCAL_CAPTURE_KEY,
    NEXT_PUBLIC_META_PIXEL_ID: '',
    META_CONVERSIONS_API_ACCESS_TOKEN: '',
    NEXT_PUBLIC_GA_MEASUREMENT_ID: '',
  }
}

/**
 * The dev server's whole environment: the process environment after .env* was read (`afterFiles`), with
 * the pins on top. The pins come from `shell`, the environment before the files, so a file moves none.
 */
export function devServerEnv(shell, afterFiles) {
  return { ...afterFiles, ...storefrontEnv(shell) }
}

/** What the start script says: where custom links are read from and where sign-ups go. Never a key or a secret. */
export function startLines(env) {
  return [
    `dev:storefront: custom links are read from ${env.LABS_API_URL}`,
    `dev:storefront: the popup's sign-ups are sent to ${env.ADMIN_STORE_URL}`,
  ]
}
