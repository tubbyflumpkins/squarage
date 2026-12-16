// Server only: what the three checkout routes check before they call admin. With the catalog
// switch on shopify every route answers 404, so Shopify mode exposes nothing new.
import 'server-only'
import { NextResponse, type NextRequest } from 'next/server'
import { catalogSource } from '@/lib/catalog'
import { rateLimit } from '@/lib/email'
import { MAX_BODY_BYTES } from '@/lib/checkout'
import { isSameOrigin, readJsonBody } from '@/lib/requestGuards'
import { forwardedIp } from '@/lib/checkoutServer'

const NO_STORE = { 'Cache-Control': 'no-store' }

export const answer = (status: number, body: unknown, extra: Record<string, string> = {}) =>
  NextResponse.json(body, { status, headers: { ...NO_STORE, ...extra } })

export const notFound = () => answer(404, { problem: 'not_found' })
export const retry = () => answer(503, { problem: 'retry' })

/**
 * The customer's address for admin's rate limits. On Vercel the platform sets `x-vercel-forwarded-for`
 * (the same as `x-forwarded-for`, which a proxy in front could rewrite) and overwrites anything a
 * client sends, so it is the one to take (Vercel's request-headers documentation). Anywhere else
 * no header can be trusted, so none is sent and admin uses the address the call came from.
 */
export function trustedClientIp(headers: Headers): string | null {
  if (!process.env.VERCEL) return null
  const value = headers.get('x-vercel-forwarded-for') ?? headers.get('x-forwarded-for')
  return value ? forwardedIp(value.split(',')[0].trim()) : null
}

/** The switch, then the rate limit. A refusal is the response to send. */
export function openAndLimited(request: NextRequest, bucket: string, limit: number, sameSiteOnly = false): { response: NextResponse } | { ip: string | null } {
  if (catalogSource() !== 'admin') return { response: notFound() }
  if (sameSiteOnly && !isSameOrigin(request.headers)) return { response: answer(403, { problem: 'invalid' }) }
  // The site's own limiter keys on the same trusted address (none off Vercel: one shared bucket, as admin has)
  const trusted = trustedClientIp(request.headers)
  if (!rateLimit(`checkout:${bucket}:${trusted ?? 'local'}`, limit)) return { response: answer(429, { problem: 'retry' }, { 'Retry-After': '60' }) }
  return { ip: trusted }
}

/** A POST: same site only, a JSON body of a few kilobytes. */
export async function postedJson(request: NextRequest): Promise<{ response: NextResponse } | { json: unknown }> {
  if (!isSameOrigin(request.headers)) return { response: answer(403, { problem: 'invalid' }) }
  const body = await readJsonBody(request, MAX_BODY_BYTES)
  if (!body.ok) return { response: answer(body.status, { problem: 'invalid' }) }
  return { json: body.json }
}
