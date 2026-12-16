// On a page whose address holds a token, every way out is a full page load, so no document ever
// holds an analytics script and a token page together (Back then loads fresh, or restores from the
// back/forward cache). Pure: the click handler in components/FullLoadExits.tsx hands it the facts.

export type ClickFacts = {
  /** The link's resolved absolute href (anchor.href), or null when the click was not on a link. */
  href: string | null
  /** This page's origin and address. */
  origin: string
  current: string
  button: number
  modifiers: boolean
  defaultPrevented: boolean
  target: string | null
  download: boolean
}

/** The address to load in full, or null to leave the click alone. */
export function fullLoadTarget(c: ClickFacts): string | null {
  if (c.href === null || c.defaultPrevented || c.button !== 0 || c.modifiers || c.download) return null
  if (c.target && c.target !== '_self') return null
  let url: URL
  let here: URL
  try {
    url = new URL(c.href)
    here = new URL(c.current)
  } catch {
    return null
  }
  if (url.origin !== c.origin || (url.protocol !== 'http:' && url.protocol !== 'https:')) return null
  // An in-page anchor on this very address
  if (url.hash !== '' && url.pathname === here.pathname && url.search === here.search) return null
  return url.href
}
