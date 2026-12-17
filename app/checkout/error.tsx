'use client'

import { useEffect } from 'react'

// The checkout and its done page, when a render fails: the page's own frame and one way on, instead of
// the framework's bare screen over a payment that may still complete. Reload is a full page load: a paid
// checkout then goes to its done page (the start call answers "closed"), and the done page asks for the
// order again. Only the error's class is logged: a message could carry an address.
export default function CheckoutError({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => {
    console.error('[checkout] the page failed', error instanceof Error ? error.name : 'unknown')
  }, [error])

  return (
    <main className="min-h-[100dvh] bg-cream pt-[60px] md:pt-[90px] lg:pt-[98px]">
      <div className="mx-auto max-w-6xl px-4 py-8 md:px-8 md:py-12">
        <h1 className="mb-8 font-neue-haas text-3xl font-bold text-squarage-black md:text-4xl">Checkout</h1>
        <div role="alert" className="max-w-xl">
          <p className="font-neue-haas text-base text-squarage-black">Something went wrong. Reload the page.</p>
          <p className="mt-2 font-neue-haas text-base text-squarage-black/70">If you already paid, the page will show your order.</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-5 rounded-full border border-gray-300 bg-white px-5 py-2 font-neue-haas text-base font-medium text-squarage-black hover:border-gray-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-squarage-green"
          >
            Reload
          </button>
        </div>
      </div>
    </main>
  )
}
