import type { NextRequest } from 'next/server'
import { adminOrderShipping } from '@/lib/checkoutServer'
import { orderShippingRequestSchema, shippingWire } from '@/lib/checkout'
import { answer, openAndLimited, postedJson } from '@/lib/checkoutGuard'

// An office order's address (/pay/<token>): admin writes it, with the order's one delivery option, to the
// Stripe session. The pay token is in the body, never in this route's address. The answer goes to the
// browser in a checkout's own shape, without the status token admin may have sent.
export const dynamic = 'force-dynamic'
// Admin is given 12 seconds for this call (lib/checkoutServer.ts SHIPPING_TIMEOUT_MS): the route may run longer than that
export const maxDuration = 30

export async function POST(request: NextRequest) {
  const gate = openAndLimited(request, 'order-shipping', 30)
  if ('response' in gate) return gate.response
  const posted = await postedJson(request)
  if ('response' in posted) return posted.response

  const parsed = orderShippingRequestSchema.safeParse(posted.json)
  if (!parsed.success) return answer(422, { problem: 'address', fields: ['address'] })

  const wire = shippingWire(await adminOrderShipping(parsed.data, gate.ip))
  return answer(wire.status, wire.body)
}
