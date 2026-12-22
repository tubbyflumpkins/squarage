'use client'

// The browser's calls to this site's own checkout routes (never to admin), read with the same
// pure parsers the routes use. A network failure or an answer that does not parse is `retry`.
// Two start calls are never in flight at once: one at module level, so React's strict mode (which
// runs effects twice) and a quick double click share one call or take turns.
import {
  parseOrderStartAnswer,
  parseShippingAnswer,
  parseStartAnswer,
  parseStatusAnswer,
  type ShippingRequest,
  type ShippingResult,
  type StartResult,
  type StatusResult,
} from '@/lib/checkout'

type StartCommon = {
  checkoutId?: string | null
  delivery: 'ship' | 'pickup'
  contact?: { name?: string; email?: string; phone?: string }
}
/** A cart's start (its lines), a custom link's (its token and option number) or an office order's (its pay token alone): exactly one. */
export type StartRequest =
  | (StartCommon & { lines: { variantId: string; quantity: number; unitCents?: number }[]; link?: undefined })
  | (StartCommon & { link: { token: string; option: number }; lines?: undefined })
  | { order: { token: string } }

/**
 * How long the browser waits for one of this site's routes before it gives the call up as not reached.
 * Above the server's own limits (the start route gives admin 15 s, the shipping route 12 s, the
 * status read 8 s), below the SDK's limit on our function (20 s, so ours always ends first) and the
 * turn chain's (TURN_LIMIT_MS, 25 s): a stalled connection ends as `retry`, never as a call that
 * does not come back.
 */
export const START_SEND_LIMIT_MS = 18_000
export const SHIPPING_SEND_LIMIT_MS = 15_000
export const SEND_LIMIT_MS = 12_000

/** One call to this site, given up (null) when it fails or has not answered in `limitMs`. Exported for its check only. */
export async function send(url: string, init: RequestInit, limitMs: number): Promise<{ status: number; json: unknown } | null> {
  const abort = new AbortController()
  const timer = setTimeout(() => abort.abort(), limitMs)
  try {
    const response = await fetch(url, { ...init, cache: 'no-store', signal: abort.signal })
    let json: unknown = null
    try {
      json = await response.json()
    } catch {
      if (abort.signal.aborted) return null // the body never arrived: not reached
      // otherwise judged by status alone
    }
    return { status: response.status, json }
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

let inFlight: { key: string; promise: Promise<StartResult> } | null = null

/** The start call. The same request while one is in flight shares it; a different one waits its turn. */
export async function postStart(request: StartRequest): Promise<StartResult> {
  const key = JSON.stringify(request)
  while (inFlight && inFlight.key !== key) await inFlight.promise.catch(() => undefined)
  if (inFlight) return inFlight.promise
  const promise = (async (): Promise<StartResult> => {
    // An office order has its own route and its own answer; its token goes in the body, never in an address
    const order = 'order' in request ? request.order : null
    const answered = await send('order' in request ? '/api/checkout/order' : '/api/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(order ?? request),
    }, START_SEND_LIMIT_MS)
    if (!answered) return { kind: 'retry' }
    return order ? parseOrderStartAnswer(answered.status, answered.json) : parseStartAnswer(answered.status, answered.json)
  })()
  const mine = { key, promise }
  inFlight = mine
  try {
    return await promise
  } finally {
    if (inFlight === mine) inFlight = null
  }
}

export async function postShipping(checkoutId: string, body: ShippingRequest): Promise<ShippingResult> {
  const answered = await send(`/api/checkout/${encodeURIComponent(checkoutId)}/shipping`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }, SHIPPING_SEND_LIMIT_MS)
  return answered ? parseShippingAnswer(answered.status, answered.json) : { kind: 'retry' }
}

/** An office order's address: the same body as a checkout's, with the pay token in it, and the same answer. */
export async function postOrderShipping(token: string, body: ShippingRequest): Promise<ShippingResult> {
  const answered = await send('/api/checkout/order/shipping', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, ...body }),
  }, SHIPPING_SEND_LIMIT_MS)
  return answered ? parseShippingAnswer(answered.status, answered.json) : { kind: 'retry' }
}

export async function getStatus(token: string): Promise<StatusResult> {
  const answered = await send(`/api/checkout/status/${encodeURIComponent(token)}`, { method: 'GET' }, SEND_LIMIT_MS)
  return answered ? parseStatusAnswer(answered.status, answered.json) : { kind: 'retry' }
}
