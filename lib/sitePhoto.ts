// Pure. In admin mode a customer's browser never meets admin's host: a product photo whose address is on
// admin's own origin (admin's photo route, `/api/store/photo/<id>`, while its photo backup is on) is shown
// from this site, at /media/<id>, which the site's server answers by asking admin (app/media/[id]/route.ts).
// A photo on the photo store's own origin stays where it is. Checked by scripts/verifyAdminHost.ts.

/** The path of a product photo on this site. */
export const MEDIA_PATH = '/media/'
/** A photo's id as admin's photo route accepts it: a uuid, and nothing else. */
export const PHOTO_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** The path of a photo on admin, built from the photo's id only. */
const ADMIN_PHOTO_PATH = '/api/store/photo/'

function originOf(value: string | null | undefined): string | null {
  if (!value) return null
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : null
  } catch {
    return null
  }
}

/**
 * A photo's address as a page may hold it: admin's own photo address becomes `/media/<id>`; every other
 * address is returned as it came (the photo store's, Shopify's, a path of this site, anything unreadable).
 * Only the photo route is mapped, by its id: no other path of admin can be reached through this site.
 */
export function sitePhotoAddress(src: string, adminOrigin: string | null | undefined): string {
  const admin = originOf(adminOrigin)
  if (admin === null) return src
  let url: URL
  try {
    url = new URL(src)
  } catch {
    return src
  }
  if (url.origin !== admin || url.search !== '' || url.hash !== '' || src.includes('#') || src.includes('?')) return src
  if (!url.pathname.startsWith(ADMIN_PHOTO_PATH)) return src
  const id = url.pathname.slice(ADMIN_PHOTO_PATH.length)
  return PHOTO_ID.test(id) ? `${MEDIA_PATH}${id}` : src
}

/** `/media/<id>`, exactly. */
export function isSitePhoto(src: string): boolean {
  return src.startsWith(MEDIA_PATH) && PHOTO_ID.test(src.slice(MEDIA_PATH.length))
}

/** The one address the site's server asks admin for a photo, or null when the id or admin's origin is not right. */
export function adminPhotoAddress(adminOrigin: string | null | undefined, id: string): string | null {
  const admin = originOf(adminOrigin)
  if (admin === null || !PHOTO_ID.test(id)) return null
  return `${admin}${ADMIN_PHOTO_PATH}${id}`
}

/** For structured data, which wants a full address: a site photo on the canonical host. Anything else as it came. */
export function absoluteSitePhoto(src: string): string {
  return isSitePhoto(src) ? `https://www.squarage.com${src}` : src
}

/**
 * The cache header of a photo the site passes on. Admin's own is kept when it lets anyone store the photo
 * (`public` with a `max-age`: a week today), and the site's edge may then keep it for a day, so a photo is
 * asked of admin about once a day and not once a visitor. Anything else is never stored.
 */
export function mediaCacheControl(adminValue: string | null): string {
  const value = (adminValue ?? '').trim()
  if (!/(^|,)\s*public\s*(,|$)/i.test(value) || !/max-age=\d+/i.test(value) || /no-store|no-cache|private/i.test(value)) return 'no-store'
  return /s-maxage=/i.test(value) ? value : `${value}, s-maxage=86400`
}

/** The lines of a checkout or an order with their photos as a page may hold them (see sitePhotoAddress). */
export function linesOnSite<T extends { imageSrc: string | null }>(lines: readonly T[], adminOrigin: string | null | undefined): T[] {
  return lines.map((line) => (line.imageSrc ? { ...line, imageSrc: sitePhotoAddress(line.imageSrc, adminOrigin) } : line))
}

/**
 * The photo origins a page is told about, to know a product photo on an order's line: the photo store's own,
 * when there is one. Never admin's: its photos reach a page as /media/<id>, and its origin is not for a browser.
 */
export function pagePhotoOrigins(adminOrigin: string | null | undefined, photoOrigin: string | null | undefined): string[] {
  const store = originOf(photoOrigin)
  return store !== null && store !== originOf(adminOrigin) ? [store] : []
}
