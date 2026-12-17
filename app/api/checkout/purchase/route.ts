import type { NextRequest } from 'next/server'
import { z } from 'zod'
import { adminStatus } from '@/lib/checkoutServer'
import { STATUS_TOKEN } from '@/lib/checkout'
import { answer, notFound, openAndLimited, postedJson, retry } from '@/lib/checkoutGuard'
import { hasMarketingConsentCookie, sendMetaCapiEvent } from '@/lib/metaCapi'
import { buildPurchase, metaAnswer, purchaseSourceUrl } from '@/lib/purchaseEvent'

// The done page asks here, once per order, after its status poll first showed one. The server asks
// admin itself and sends Meta ONE Purchase from admin's answer: the value never comes from the
// browser. The answer is only `{ sent }` (true only when Meta answered ok) or `{ state }`: Google Analytics' event is the page's own, built from the status answer it already holds. The token is read, passed to admin and dropped: never logged, never sent on.
export const dynamic = 'force-dynamic'

const bodySchema = z.object({ token: z.string().max(100) }).strict()

export async function POST(request: NextRequest) {
  const gate = openAndLimited(request, 'purchase', 20, true)
  if ('response' in gate) return gate.response
  const posted = await postedJson(request)
  if ('response' in posted) return posted.response
  const parsed = bodySchema.safeParse(posted.json)
  if (!parsed.success || !STATUS_TOKEN.test(parsed.data.token)) return notFound()

  const status = await adminStatus(parsed.data.token, gate.ip)
  if (status.kind === 'not_found') return notFound()
  if (status.kind === 'retry') return retry()
  if (status.kind !== 'order') return answer(200, { state: status.kind })

  const built = buildPurchase(status.order)
  if (!built) return answer(200, { state: status.order.state })

  // Rejected marketing consent (the cookie mirror of the stored choice): nothing goes to Meta
  if (!hasMarketingConsentCookie(request)) return answer(200, { state: status.order.state })
  const handedOver = await sendMetaCapiEvent({
    request,
    eventName: 'Purchase',
    eventId: built.capi.eventId,
    eventSourceUrl: purchaseSourceUrl(request.nextUrl.origin),
    customData: built.capi.customData,
  })
  return answer(200, metaAnswer(handedOver))
}
