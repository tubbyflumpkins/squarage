// Server only: a product photo of admin's, fetched for /media/<id> (admin mode). The browser asks this
// site; this asks admin's photo route, which needs no secret (it serves only photos of products that are
// on the website). Nothing of the request goes along: no cookie, no header. Nothing of the address is logged.
import 'server-only'
import { adminPhotoAddress, mediaCacheControl, sitePhotoIds } from '@/lib/sitePhoto'
import { getAdminCatalog } from '@/lib/storeFeedServer'

const TIMEOUT_MS = 10_000
const refused = (status: number, extra: Record<string, string> = {}) =>
  new Response(null, { status, headers: { 'Cache-Control': 'no-store', ...extra } })

/** The photo, or a refusal that is never stored: 404 (no such photo), 429 (admin's own limit) or 503. */
export async function sitePhotoResponse(id: string): Promise<Response> {
  const address = adminPhotoAddress(process.env.ADMIN_STORE_URL, id)
  if (address === null) return refused(404)
  try {
    const answer = await fetch(address, { cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) })
    if (answer.status === 404) return refused(404)
    if (answer.status === 429) return refused(429, { 'Retry-After': '60' })
    const type = answer.headers.get('content-type') ?? ''
    if (answer.status !== 200 || !answer.body || !/^image\/(jpeg|png|webp|avif|gif)\b/i.test(type)) {
      console.error(`[media] admin answered ${answer.status}`)
      return refused(503)
    }
    const length = answer.headers.get('content-encoding') ? null : answer.headers.get('content-length')
    return new Response(answer.body, {
      status: 200,
      headers: {
        'Content-Type': type,
        ...(length ? { 'Content-Length': length } : {}),
        'Cache-Control': mediaCacheControl(answer.headers.get('cache-control')),
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch (error) {
    // The error's class only: a message can quote the address it tried
    console.error(`[media] the call failed (${error instanceof Error ? error.name : 'unknown'})`)
    return refused(503)
  }
}

// Per server instance: the photo ids the catalog names, for a minute (the catalog itself is kept that long)
const KNOWN_FOR_MS = 60_000
let known: { at: number; ids: ReadonlySet<string> } | null = null

/**
 * The ids of the photos the catalog names (lib/sitePhoto.ts `mediaStep`), from the cached catalog: admin is not
 * called for this. Null when the catalog cannot be read and never was on this instance: no photo is refused for that.
 */
export async function catalogPhotoIds(): Promise<ReadonlySet<string> | null> {
  if (known && Date.now() - known.at < KNOWN_FOR_MS) return known.ids
  try {
    known = { at: Date.now(), ids: sitePhotoIds(await getAdminCatalog()) }
    return known.ids
  } catch {
    return known ? known.ids : null
  }
}
