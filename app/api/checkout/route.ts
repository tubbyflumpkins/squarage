import type { NextRequest } from 'next/server'
import { adminStart } from '@/lib/checkoutServer'
import { adminStartBody, startRequestSchema, startWire } from '@/lib/checkout'
import { answer, openAndLimited, postedJson } from '@/lib/checkoutGuard'

// The browser's start call: its cart, or a custom link's token and option, becomes admin's checkout. This route is the
// only caller of admin; the answer carries clientSecret to the browser that asked, and nowhere else.
export const dynamic = 'force-dynamic'
// The start call may wait up to 20 s for admin (lib/checkoutServer.ts START_TIMEOUT_MS): the function may run that long
export const maxDuration = 30

export async function POST(request: NextRequest) {
  const gate = openAndLimited(request, 'start', 30)
  if ('response' in gate) return gate.response
  const posted = await postedJson(request)
  if ('response' in posted) return posted.response

  const parsed = startRequestSchema.safeParse(posted.json)
  const body = parsed.success ? adminStartBody(parsed.data) : null
  if (!body) return answer(422, { problem: 'invalid' })

  const wire = startWire(await adminStart(body, gate.ip))
  return answer(wire.status, wire.body)
}
