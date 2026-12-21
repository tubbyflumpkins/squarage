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

/**
 * The names the start script sets, from the shell's environment as it was BEFORE .env.local was read.
 *  - ADMIN_STORE_URL: the shell's, else the local admin.
 *  - LABS_API_URL: the shell's, else the local labs.
 *  - NEXT_PUBLIC_ADMIN_API_URL (lib/emailCapture.ts posts the popup's sign-up there in development; admin
 *    then writes a subscriber, makes a code and sends mail): the shell's own value if given, else the same
 *    origin as ADMIN_STORE_URL.
 *  - NEXT_PUBLIC_EMAIL_API_KEY: the shell's LOCAL_EMAIL_CAPTURE_KEY, else the made-up local key. Never a
 *    value of this name from anywhere: the one in .env.local is the live key.
 *  - Tracking off: an empty value means nothing is sent (see CLAUDE.md, Environment Variables).
 */
export function storefrontEnv(shell) {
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
    `dev:storefront: the popup's sign-ups are sent to ${env.NEXT_PUBLIC_ADMIN_API_URL}`,
  ]
}
