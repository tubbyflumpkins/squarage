import type { NextRequest } from 'next/server'
import { adminShipping } from '@/lib/checkoutServer'
import { CHECKOUT_ID, shippingRequestSchema, shippingWire } from '@/lib/checkout'
import { answer, notFound, openAndLimited, postedJson } from '@/lib/checkoutGuard'

// The browser's address: admin prices it and writes it, with its offers, to the Stripe session.
export const dynamic = 'force-dynamic'
// Admin is given 12 seconds for this call (lib/checkoutServer.ts SHIPPING_TIMEOUT_MS): the route may run longer than that
export const maxDuration = 30

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = openAndLimited(request, 'shipping', 30)
  if ('response' in gate) return gate.response
  const { id } = await params
  if (!CHECKOUT_ID.test(id)) return notFound()
  const posted = await postedJson(request)
  if ('response' in posted) return posted.response

  const parsed = shippingRequestSchema.safeParse(posted.json)
  if (!parsed.success) return answer(422, { problem: 'address', fields: ['address'] })

  const wire = shippingWire(await adminShipping(id, parsed.data, gate.ip))
  return answer(wire.status, wire.body)
}
