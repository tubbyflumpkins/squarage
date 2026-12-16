// Small checks the checkout's routes share. Pure: they take headers and text, so
// scripts/verifyCheckoutContract.ts can run them without a server.

/**
 * A browser POST names its page in `Origin`. It must be this site's own host. With no `Origin`,
 * `Sec-Fetch-Site` must not say another site. A caller that sends neither is not a browser (a
 * cross-site page cannot send a POST without one of them), and the route's own limits apply.
 */
export function isSameOrigin(headers: Headers): boolean {
  const host = (headers.get('x-forwarded-host') ?? headers.get('host') ?? '').split(',')[0].trim().toLowerCase()
  const origin = headers.get('origin')
  if (origin) {
    if (!host) return false
    try {
      return new URL(origin).host.toLowerCase() === host
    } catch {
      return false
    }
  }
  const site = headers.get('sec-fetch-site')
  return site === null || site === 'same-origin' || site === 'none'
}

export type BodyRead = { ok: true; json: unknown } | { ok: false; status: 400 | 413 | 415 }

/** Reads a JSON body of at most `maxBytes` (counted in bytes of the text, not trusted from a header). */
export async function readJsonBody(request: Request, maxBytes: number): Promise<BodyRead> {
  if (!(request.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json')) return { ok: false, status: 415 }
  const declared = Number(request.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > maxBytes) return { ok: false, status: 413 }
  const reader = request.body?.getReader()
  if (!reader) return { ok: false, status: 400 }
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > maxBytes) {
      await reader.cancel().catch(() => {})
      return { ok: false, status: 413 }
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(size)
  let at = 0
  for (const chunk of chunks) { bytes.set(chunk, at); at += chunk.byteLength }
  try {
    return { ok: true, json: JSON.parse(new TextDecoder().decode(bytes)) }
  } catch {
    return { ok: false, status: 400 }
  }
}
