// Pure. The welcome popup's sign-up in admin mode: the browser posts to this site (SUBSCRIBE_PATH) and the
// site's server relays to admin, so a browser never meets admin's host and never holds its key. What goes
// in and what comes back is decided here; the route and the server call are thin. Checked by
// scripts/verifyAdminHost.ts.

/** Where the popup posts in admin mode: a route of this site. */
export const SUBSCRIBE_PATH = '/api/subscribe'
/** Admin's sign-up endpoint, asked by the site's server alone. */
export const ADMIN_SUBSCRIBE_PATH = '/api/email-capture/public/subscribe'

const UNAVAILABLE = 'Service temporarily unavailable. Please try again later.'
const text = (value: unknown, max: number): string | null => (typeof value === 'string' && value.trim() !== '' ? value.slice(0, max) : null)

/** The popup's body: an address and the consent. Anything else in it is dropped; anything else instead of it is refused. */
export function subscribeRequest(json: unknown): { email: string; consentMarketing: boolean } | null {
  if (typeof json !== 'object' || json === null || Array.isArray(json)) return null
  const { email, consentMarketing } = json as { email?: unknown; consentMarketing?: unknown }
  if (typeof email !== 'string' || email.length === 0 || email.length > 320 || typeof consentMarketing !== 'boolean') return null
  return { email, consentMarketing }
}

/**
 * What the popup is told for admin's answer: its status and its words where the popup reads them (a
 * welcome, a bad address, too many tries), the code, and whether the address was already signed up. Never
 * admin's row, never the address echoed, never words that could name a server: an answer that is not one
 * of admin's own is one plain refusal.
 */
export function relayAnswer(status: number, json: unknown): { status: number; body: Record<string, unknown> } {
  const body = (typeof json === 'object' && json !== null && !Array.isArray(json) ? json : {}) as { success?: unknown; message?: unknown; discountCode?: unknown; isExisting?: unknown; data?: { discountCode?: unknown } | null }
  if (status === 200 && body.success === true) {
    const code = text(body.discountCode, 64) ?? text(body.data?.discountCode, 64)
    return {
      status: 200,
      body: {
        success: true,
        message: text(body.message, 300) ?? 'Successfully subscribed!',
        ...(code ? { discountCode: code } : {}),
        ...(typeof body.isExisting === 'boolean' ? { isExisting: body.isExisting } : {}),
      },
    }
  }
  if (status === 400) return { status: 400, body: { success: false, message: text(body.message, 300) ?? 'Please enter a valid email address.' } }
  if (status === 429) return { status: 429, body: { success: false, message: 'Too many attempts. Please try again later.' } }
  return { status: 503, body: { success: false, message: UNAVAILABLE } }
}
