import type { NextRequest } from 'next/server'
import { adminOrderStart } from '@/lib/checkoutServer'
import { orderStartRequestSchema, startWire } from '@/lib/checkout'
import { answer, openAndLimited, postedJson } from '@/lib/checkoutGuard'

// An office order paid on the site (/pay/<token>): the browser sends the pay token, in the body, and admin
// answers with the order's one Stripe session. This route is the only caller of admin for it; the answer
// carries clientSecret to the browser that asked, and nowhere else. Nothing here is written to a log.
export const dynamic = 'force-dynamic'
// The start call may wait up to 15 s for admin (lib/checkoutServer.ts START_TIMEOUT_MS): the function may run that long
export const maxDuration = 30

export async function POST(request: NextRequest) {
  const gate = openAndLimited(request, 'order-start', 30)
  if ('response' in gate) return gate.response
  const posted = await postedJson(request)
  if ('response' in posted) return posted.response

  const parsed = orderStartRequestSchema.safeParse(posted.json)
  if (!parsed.success) return answer(422, { problem: 'invalid' })

  const wire = startWire(await adminOrderStart(parsed.data.token, gate.ip))
  return answer(wire.status, wire.body)
}
