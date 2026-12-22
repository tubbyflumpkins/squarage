// Server only: the popup's sign-up, relayed to admin (admin mode). The key the browser used to send is
// held here; the visitor's address goes in the header admin reads for the checkout, beside the store's
// secret, which is what makes that header one admin can believe. Admin is asked at ADMIN_STORE_URL, the
// origin every other call of the site's server goes to (`npm run dev:storefront` pins it to the local
// stack). Never a typed address, a code or an answer's body in a log.
import 'server-only'
import { ADMIN_SUBSCRIBE_PATH, relayAnswer } from '@/lib/subscribeRelay'

/** Admin makes the welcome code (15 s at most) and sends the welcome email (10 s) before it answers. */
const TIMEOUT_MS = 27_000

export async function relaySubscribe(
  request: { email: string; consentMarketing: boolean },
  clientIp: string | null,
  userAgent: string | null,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const origin = process.env.ADMIN_STORE_URL
  const secret = process.env.ADMIN_STORE_SECRET
  const key = process.env.NEXT_PUBLIC_EMAIL_API_KEY
  if (!origin || !secret || !key) {
    console.error('[subscribe] the store address, its secret or the sign-up key is not set')
    return relayAnswer(503, null)
  }
  try {
    const called = await fetch(`${origin.replace(/\/+$/, '')}${ADMIN_SUBSCRIBE_PATH}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-API-Key': key,
        Authorization: `Bearer ${secret}`,
        ...(clientIp ? { 'x-store-client-ip': clientIp } : {}),
        ...(userAgent ? { 'User-Agent': userAgent.slice(0, 500) } : {}),
      },
      body: JSON.stringify(request),
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    let json: unknown = null
    try {
      json = await called.json()
    } catch {
      // an answer with no JSON body is judged by its status alone
    }
    const answer = relayAnswer(called.status, json)
    if (answer.status === 503) console.error(`[subscribe] admin answered ${called.status}`)
    return answer
  } catch (error) {
    // The error's class only: a message can quote the address it tried
    console.error(`[subscribe] the call failed (${error instanceof Error ? error.name : 'unknown'})`)
    return relayAnswer(503, null)
  }
}
