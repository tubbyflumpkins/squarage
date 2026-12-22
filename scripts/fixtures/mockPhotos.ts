// The dev mock's photos as admin serves them while its photo backup is on: every photo of the feed at
// `<the mock>/api/store/photo/<uuid>`, built from the photo's id only. The sample feed's own addresses
// (`/photos/<file>?photo=<name>`) are kept, so each made-up uuid still finds its file. The site then shows
// them from /media/<uuid> (lib/sitePhoto.ts), and its server asks the mock for the bytes.
import { createHash } from 'node:crypto'

type Feed = { products: Array<{ images: Array<{ src: string }> }> }

/** A stable made-up uuid for a photo's address in the sample feed. */
export function mockPhotoId(src: string): string {
  const hex = createHash('sha256').update(src).digest('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}

/** The feed with every photo on the mock's photo route, and where each id's file is (the sample feed's own address). */
export function feedOnPhotoRoute<T extends Feed>(feed: T, origin: string): { feed: T; files: Map<string, string> } {
  const out: T = JSON.parse(JSON.stringify(feed))
  const files = new Map<string, string>()
  for (const product of out.products) {
    for (const image of product.images) {
      const id = mockPhotoId(image.src)
      files.set(id, image.src)
      image.src = `${origin}/api/store/photo/${id}`
    }
  }
  return { feed: out, files }
}

/** An order answer with its lines' photos on the mock's photo route too (admin names an order's photos the same way). */
export function orderOnPhotoRoute(body: unknown, origin: string, files: Map<string, string>): unknown {
  const lines = (body as { lines?: unknown } | null)?.lines
  if (!Array.isArray(lines)) return body
  return {
    ...(body as object),
    lines: lines.map((line: { imageSrc?: unknown }) => {
      if (typeof line.imageSrc !== 'string' || !line.imageSrc.startsWith(`${origin}/photos/`)) return line
      const id = mockPhotoId(line.imageSrc)
      files.set(id, line.imageSrc)
      return { ...line, imageSrc: `${origin}/api/store/photo/${id}` }
    }),
  }
}
