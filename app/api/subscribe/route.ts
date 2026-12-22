import type { NextRequest } from 'next/server'
import { answer, openAndLimited, postedJson } from '@/lib/checkoutGuard'
import { subscribeRequest } from '@/lib/subscribeRelay'
import { relaySubscribe } from '@/lib/subscribeServer'

// The welcome popup's sign-up, in admin mode: the browser posts here and the site's server relays to admin
// (lib/subscribeServer.ts), so a browser never meets admin's host or holds its key. With the switch on
// shopify this route is a 404 and the popup posts where it always did. Only this site's own pages may post,
// a few times a minute per visitor; admin keeps its own limit.
export const dynamic = 'force-dynamic'
// Admin makes the code and sends the welcome email before it answers
export const maxDuration = 30

export async function POST(request: NextRequest) {
  const gate = openAndLimited(request, 'subscribe', 5, true)
  if ('response' in gate) return gate.response
  const posted = await postedJson(request)
  if ('response' in posted) return posted.response
  const body = subscribeRequest(posted.json)
  if (!body) return answer(400, { success: false, message: 'Please enter a valid email address.' })
  const relayed = await relaySubscribe(body, gate.ip, request.headers.get('user-agent'))
  return answer(relayed.status, relayed.body)
}
