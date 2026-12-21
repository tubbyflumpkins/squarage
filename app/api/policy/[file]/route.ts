// A policy's text as admin mode reads it (lib/storeWording.ts: Stripe where the file names Shopify as the
// payment processor, nothing else changed). Admin mode only: next.config.js sends a request for the file's
// own address, /policies/<name>.md, here, so the file as it lies in public/ (which names Shopify) is never
// what a customer is served. With the switch unset this route does not exist: nothing is generated for it,
// every address under it is a 404, and /policies/<name>.md is the file itself, as before.
//
// The five answers are made when the site is built (the files are read from disk then, not on a request).
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { catalogSource } from '@/lib/catalog'
import { policyDocuments } from '@/lib/policies'
import { policyText } from '@/lib/storeWording'

export const dynamic = 'force-static'
export const dynamicParams = false

const names = (): string[] => (catalogSource() === 'admin' ? policyDocuments.map((doc) => doc.filename) : [])

export function generateStaticParams(): { file: string }[] {
  return names().map((file) => ({ file }))
}

export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }): Promise<Response> {
  const { file } = await params
  // Only a name from the list is ever joined to a path
  if (!names().includes(file)) return new Response('Not found', { status: 404 })
  const markdown = await readFile(join(process.cwd(), 'public', 'policies', file), 'utf8')
  return new Response(policyText(markdown, true), { headers: { 'Content-Type': 'text/markdown; charset=UTF-8' } })
}
