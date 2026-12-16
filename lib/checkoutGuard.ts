// Server only: what the three checkout routes check before they call admin. With the catalog
// switch on shopify every route answers 404, so Shopify mode exposes nothing new.
import 'server-only'
import { NextResponse, type NextRequest } from 'next/server'
import { catalogSource } from '@/lib/catalog'
import { rateLimit, clientIp } from '@/lib/email'
import { MAX_BODY_BYTES } from '@/lib/checkout'
import { isSameOrigin, readJsonBody } from '@/lib/requestGuards'
import { forwardedIp } from '@/lib/checkoutServer'

const NO_STORE = { 'Cache-Control': 'no-store' }

export const answer = (status: number, body: unknown, extra: Record<string, string> = {}) =>
  NextResponse.json(body, { status, headers: { ...NO_STORE, ...extra } })

export const notFound = () => answer(404, { problem: 'not_found' })
export const retry = () => answer(503, { problem: 'retry' })

/** The switch, then the rate limit. A refusal is the response to send. */
export function openAndLimited(request: NextRequest, bucket: string, limit: number): { response: NextResponse } | { ip: string | null } {
  if (catalogSource() !== 'admin') return { response: notFound() }
  const ip = clientIp(request.headers)
  if (!rateLimit(`checkout:${bucket}:${ip}`, limit)) return { response: answer(429, { problem: 'retry' }, { 'Retry-After': '60' }) }
  return { ip: forwardedIp(ip) }
}

/** A POST: same site only, a JSON body of a few kilobytes. */
export async function postedJson(request: NextRequest): Promise<{ response: NextResponse } | { json: unknown }> {
  if (!isSameOrigin(request.headers)) return { response: answer(403, { problem: 'invalid' }) }
  const body = await readJsonBody(request, MAX_BODY_BYTES)
  if (!body.ok) return { response: answer(body.status, { problem: 'invalid' }) }
  return { json: body.json }
}
