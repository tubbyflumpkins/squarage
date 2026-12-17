'use client'

// The browser's calls to this site's own checkout routes (never to admin), read with the same
// pure parsers the routes use. A network failure or an answer that does not parse is `retry`.
// Two start calls are never in flight at once: one at module level, so React's strict mode (which
// runs effects twice) and a quick double click share one call or take turns.
import {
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
/** A cart's start (its lines) or a custom link's (its token and option number): exactly one. */
export type StartRequest =
  | (StartCommon & { lines: { variantId: string; quantity: number; unitCents?: number }[]; link?: undefined })
  | (StartCommon & { link: { token: string; option: number }; lines?: undefined })

async function send(url: string, init: RequestInit): Promise<{ status: number; json: unknown } | null> {
  try {
    const response = await fetch(url, { ...init, cache: 'no-store' })
    let json: unknown = null
    try {
      json = await response.json()
    } catch {
      // judged by status alone
    }
    return { status: response.status, json }
  } catch {
    return null
  }
}

let inFlight: { key: string; promise: Promise<StartResult> } | null = null

/** The start call. The same request while one is in flight shares it; a different one waits its turn. */
export async function postStart(request: StartRequest): Promise<StartResult> {
  const key = JSON.stringify(request)
  while (inFlight && inFlight.key !== key) await inFlight.promise.catch(() => undefined)
  if (inFlight) return inFlight.promise
  const promise = (async (): Promise<StartResult> => {
    const answered = await send('/api/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
    })
    return answered ? parseStartAnswer(answered.status, answered.json) : { kind: 'retry' }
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
  })
  return answered ? parseShippingAnswer(answered.status, answered.json) : { kind: 'retry' }
}

export async function getStatus(token: string): Promise<StatusResult> {
  const answered = await send(`/api/checkout/status/${encodeURIComponent(token)}`, { method: 'GET' })
  return answered ? parseStatusAnswer(answered.status, answered.json) : { kind: 'retry' }
}
