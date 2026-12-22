// Server only: this site's calls to admin's store checkout (POST /api/store/checkout, its
// shipping call, GET /api/store/order/<token>), with the bearer secret. The browser never calls
// admin; the routes under app/api/checkout call these. Kept out of client graphs like
// lib/catalogServer.ts.
//
// Every call has an 8 second limit and `no-store`. An answer that does not parse, a timeout or a
// refusal is `retry`, logged once with the status code only: never a body, a checkout id, a
// status token, a client secret or the bearer secret.
import 'server-only'
import {
  CHECKOUT_ID,
  PAY_TOKEN,
  ORDER_VERSION,
  ORDER_VERSION_HEADER,
  STATUS_TOKEN,
  adminOrderShippingBody,
  adminOrderStartBody,
  parseOrderShippingAnswer,
  parseOrderStartAnswer,
  parseShippingAnswer,
  parseStartAnswer,
  parseStatusAnswer,
  type OrderShippingRequest,
  type ShippingResult,
  type StartResult,
  type StatusResult,
} from '@/lib/checkout'
import { linesOnSite, pagePhotoOrigins } from '@/lib/sitePhoto'

const TIMEOUT_MS = 8_000
/**
 * The start call creates Stripe's session and can take longer on a loaded machine: it gets 15 seconds.
 * It must stay below the 20 seconds Stripe's SDK gives a server update (lib/checkoutPage.ts
 * SDK_UPDATE_LIMIT_MS): the page makes this call inside the SDK's wrapper, and an answer that came after
 * the SDK gave up would land beside a form that never read it. A retried start is safe (admin reuses the
 * open checkout for the same checkout id).
 */
export const START_TIMEOUT_MS = 15_000
/**
 * The shipping call: admin asks the carriers (its own budget for that is 8 seconds), then reads and
 * updates Stripe's session, so an honest answer can take 8 to 10 seconds. At 8 the site gave up at the
 * moment admin finished and told the customer it could not reach the shop. 12 seconds, still below the
 * SDK's 20 (the page makes this call inside the SDK's wrapper too) and below the browser's own limit
 * for it (lib/checkoutClient.ts SHIPPING_SEND_LIMIT_MS, 15 s).
 */
export const SHIPPING_TIMEOUT_MS = 12_000

type Called = { status: number; json: unknown; isJson: boolean } | null

async function call(path: string, init: { method: 'GET' | 'POST'; body?: unknown; clientIp?: string | null; timeoutMs?: number; headers?: Record<string, string> }, label: string): Promise<Called> {
  const origin = process.env.ADMIN_STORE_URL
  const secret = process.env.ADMIN_STORE_SECRET
  if (!origin || !secret) {
    console.error(`[checkout] ${label}: the store address or secret is not set`)
    return null
  }
  try {
    const response = await fetch(`${origin.replace(/\/+$/, '')}${path}`, {
      method: init.method,
      headers: {
        Authorization: `Bearer ${secret}`,
        Accept: 'application/json',
        ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(init.clientIp ? { 'x-store-client-ip': init.clientIp } : {}),
        ...(init.headers ?? {}),
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      cache: 'no-store',
      signal: AbortSignal.timeout(init.timeoutMs ?? TIMEOUT_MS),
    })
    let json: unknown = null
    try {
      json = await response.json()
    } catch {
      // an answer with no JSON body is judged by its status alone
    }
    return { status: response.status, json, isJson: (response.headers.get('content-type') ?? '').includes('json') }
  } catch (error) {
    // The error's class only: a message can quote the address it tried
    console.error(`[checkout] ${label}: the call failed (${error instanceof Error ? error.name : 'unknown'})`)
    return null
  }
}

/** One log line per answer that is not a contract answer: its status code and nothing else. */
function unparsed(label: string, called: Called, kind: string): void {
  if (kind === 'retry' && called) console.error(`[checkout] ${label}: admin answered ${called.status}`)
}

/** An address as admin's check wants it: digits, hex, dots and colons only, never the literal "unknown". */
export function forwardedIp(address: string): string | null {
  return /^[0-9a-fA-F.:]{2,45}$/.test(address) ? address : null
}

export async function adminStart(body: Record<string, unknown>, clientIp: string | null): Promise<StartResult> {
  const called = await call('/api/store/checkout', { method: 'POST', body, clientIp, timeoutMs: START_TIMEOUT_MS }, 'start')
  if (!called) return { kind: 'retry' }
  const result = parseStartAnswer(called.status, called.json)
  unparsed('start', called, result.kind)
  return photoOnSite(result)
}

export async function adminShipping(checkoutId: string, body: Record<string, unknown>, clientIp: string | null): Promise<ShippingResult> {
  if (!CHECKOUT_ID.test(checkoutId)) return { kind: 'retry' }
  const called = await call(`/api/store/checkout/${checkoutId}/shipping`, { method: 'POST', body, clientIp, timeoutMs: SHIPPING_TIMEOUT_MS }, 'shipping')
  if (!called) return { kind: 'retry' }
  const result = parseShippingAnswer(called.status, called.json)
  unparsed('shipping', called, result.kind)
  return result
}

/**
 * An office order paid on the site (/pay/<token>): admin's one start address, asked with the order
 * source. The pay token is the key of both calls and is never in an address or a log line.
 */
export async function adminOrderStart(token: string, clientIp: string | null): Promise<StartResult> {
  if (!PAY_TOKEN.test(token)) return { kind: 'not_found' }
  const called = await call('/api/store/checkout', { method: 'POST', body: adminOrderStartBody(token), clientIp, timeoutMs: START_TIMEOUT_MS }, 'order start')
  if (!called) return { kind: 'retry' }
  const result = parseOrderStartAnswer(called.status, called.json)
  unparsed('order start', called, result.kind)
  return photoOnSite(result)
}

/** The order's address: admin writes it and the order's one delivery option to the Stripe session. */
export async function adminOrderShipping(request: OrderShippingRequest, clientIp: string | null): Promise<ShippingResult> {
  const called = await call('/api/store/checkout/order/shipping', { method: 'POST', body: adminOrderShippingBody(request), clientIp, timeoutMs: SHIPPING_TIMEOUT_MS }, 'order shipping')
  if (!called) return { kind: 'retry' }
  const result = parseOrderShippingAnswer(called.status, called.json)
  unparsed('order shipping', called, result.kind)
  return result
}

/**
 * `clientIp`: the visitor's address, by the same trust rule as the start and shipping calls
 * (`trustedClientIp`). Admin limits this route per visitor; without it every customer would count as one.
 */
export async function adminStatus(token: string, clientIp: string | null): Promise<StatusResult> {
  return readOrder(token, clientIp, false)
}

/**
 * The order page's read, and only its: the same call, asked the new way (`X-Store-Order-Version: 2`), so
 * admin also answers about an order that is not paid yet (one made in the office, whose receipt link the
 * office sent), with `state: 'unpaid'`. The done page's status call and the purchase event keep
 * `adminStatus`: they are about a payment that was made, and for them such an order stays "not found".
 */
export async function adminReceipt(token: string, clientIp: string | null): Promise<StatusResult> {
  return readOrder(token, clientIp, true)
}

async function readOrder(token: string, clientIp: string | null, asksUnpaid: boolean): Promise<StatusResult> {
  if (!STATUS_TOKEN.test(token)) return { kind: 'not_found' }
  const called = await call(`/api/store/order/${token}`, { method: 'GET', clientIp, ...(asksUnpaid ? { headers: { [ORDER_VERSION_HEADER]: ORDER_VERSION } } : {}) }, 'status')
  if (!called) return { kind: 'retry' }
  // A 404 is "no such order" only when admin itself says so, in JSON. A page-not-found from the
  // server (HTML: the route is not there, or the server is mid-restart) is no answer at all.
  const result = called.status === 404 && !called.isJson ? ({ kind: 'retry' } as const) : parseStatusAnswer(called.status, called.json, asksUnpaid)
  unparsed('status', called, result.kind)
  return photoOnSite(result)
}

/**
 * The lines of a start answer or of an order answer, with their photos as a page may hold them: a photo on
 * admin's own origin becomes this site's /media/<id> (lib/sitePhoto.ts) before any page or route has the answer.
 */
function photoOnSite<T extends StartResult | StatusResult>(result: T): T {
  const origin = process.env.ADMIN_STORE_URL
  if (result.kind === 'ok') return { ...result, data: { ...result.data, lines: linesOnSite(result.data.lines, origin) } }
  if (result.kind === 'order') return { ...result, order: { ...result.order, lines: linesOnSite(result.order.lines, origin) } }
  return result
}

/**
 * The photo origins a page is told about, to know a product photo on an order's line (the done page and the
 * order page take them as a prop): the photo store's own, when there is one. Never admin's: a browser is not
 * told that origin, and admin's photos reach a page as /media/<id>.
 */
export function photoOrigins(): string[] {
  return pagePhotoOrigins(process.env.ADMIN_STORE_URL, process.env.ADMIN_PHOTO_ORIGIN)
}
