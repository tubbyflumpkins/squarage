'use client'

import { useEffect } from 'react'
import { recordingBlocked } from '@/lib/analyticsAddress'
import { fullLoadTarget } from '@/lib/fullLoadExit'

/**
 * Admin mode, on every page where recording is blocked (all of /checkout, /checkout/done, /order/…, and any token page): a same-site link click becomes a full page load (capture phase,
 * before Next's router sees it). See lib/fullLoadExit.ts and lib/analyticsAddress.ts.
 */
export default function FullLoadExits() {
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (!recordingBlocked(window.location.href)) return // true only in admin mode, on a checkout, order or token page
      const anchor = event.target instanceof Element ? event.target.closest('a') : null
      const href = fullLoadTarget({
        href: anchor ? anchor.href : null,
        origin: window.location.origin,
        current: window.location.href,
        button: event.button,
        modifiers: event.metaKey || event.ctrlKey || event.shiftKey || event.altKey,
        defaultPrevented: event.defaultPrevented,
        target: anchor?.getAttribute('target') ?? null,
        download: anchor?.hasAttribute('download') ?? false,
      })
      if (href === null) return
      event.preventDefault()
      event.stopPropagation()
      window.location.assign(href)
    }
    document.addEventListener('click', onClick, true)
    return () => document.removeEventListener('click', onClick, true)
  }, [])
  return null
}
