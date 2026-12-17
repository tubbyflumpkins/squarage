import type { NextRequest } from 'next/server'
import { adminStatus } from '@/lib/checkoutServer'
import { STATUS_TOKEN, statusWire } from '@/lib/checkout'
import { answer, notFound, openAndLimited } from '@/lib/checkoutGuard'

// The done page asks here whether a checkout was paid. The token is the customer's own.
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const gate = openAndLimited(request, 'status', 90, true)
  if ('response' in gate) return gate.response
  const { token } = await params
  if (!STATUS_TOKEN.test(token)) return notFound()
  const wire = statusWire(await adminStatus(token, gate.ip))
  return answer(wire.status, wire.body)
}
