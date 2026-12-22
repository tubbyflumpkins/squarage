# CLAUDE.md

## Image Handling Rules

1. **READ [PRELOADING.md](./PRELOADING.md) FIRST** before touching any image code
2. **USE `FastProductImage`** for ALL product images (never regular `Image` for color-switching)
3. **NEVER preload local `/images/` paths** — they render via the Next.js optimizer, so raw preloads never match and blow iOS Safari's memory budget; only the product source's photo addresses go in the preload cache (Shopify CDN; with `NEXT_PUBLIC_CATALOG_SOURCE=admin` the feed's, which is `/media/<id>` on this site for a photo that lives on admin and the photo store's own address otherwise)
4. **TEST on mobile AND desktop** — different optimizations apply
5. **NEVER remove SimplePreloader** from layout.tsx
6. **Generate crops with sharp** (already in node_modules) — macOS `sips --cropOffset` fails silently and a follow-up resize squishes instead of cropping

## Tech Stack

- **Next.js 15** (App Router) + **React 19** + **TypeScript** + **Tailwind CSS**
- **Shopify Buy SDK** for storefront/checkout (Cart API under the hood)
- **React Three Fiber** + **drei** + **Three.js** — 3D shelf designer + Posé chair renders
- **Rust/WASM** (`wasm-shelf-geometry`) for shelf geometry; chair geometry is pure TS
- **Zustand** (saved designs); React Context for cart, cookie consent, email capture
- **react-hook-form** + **zod**; **Nodemailer** (Zoho SMTP); **Swiper.js** (Warped carousels)
- **Google Analytics** + **Meta Pixel/CAPI**; cookie consent is opt-out — tracking fires by default, an explicit rejection stops it

## Key Conventions

- **Canonical host is `https://www.squarage.com`** — every absolute URL (canonicals, OG urls, sitemap, robots, JSON-LD) uses www; apex redirects to it
- **Social share images** are dedicated crops in `public/images/og/` (1200×630; `mateo-chair.jpg`/`pose.jpg` are 1200×1200 squares) — never point OG tags at full-res page images
- **Every route needs metadata** — server pages export `metadata`; `'use client'` pages use a sibling `layout.tsx`. **Add new routes to `app/sitemap.ts`**
- **Product pages keep exactly one `<h1>`** (responsive duplicates are `<p>` styled identically)
- **API versions pinned**: `SHOPIFY_API_VERSION` (lib/shopify.ts), `META_GRAPH_API_VERSION` (lib/metaCapi.ts) — bump within support windows
- **Product data goes through `lib/catalog.ts`** (`catalogApi`), never `lib/shopify.ts` directly (only `catalog.ts` and the Shopify cart import it). `NEXT_PUBLIC_CATALOG_SOURCE` picks `shopify` (default; unchanged, the rollback) or `admin` (admin's feed and a browser-side cart). Server code imports `catalogApi` from `lib/catalogServer.ts`. With `shopify` nothing may change. Details, checks and the dev mock: architecture skill, "Catalog switch"
- **Catalog fetches request 250 items** — the SDK silently defaults to 20; never call fetchAll/fetchAllWithProducts bare
- **Cart mutation failures throw** from lib/shopify.ts and surface via `state.error` in CartDrawer — don't reintroduce return-null-on-error
- **Meta events fire on BOTH channels** (browser `fbq` + CAPI) with a shared `eventID`; Purchase is tracked in Shopify admin, not here
- **Shelf geometry is synced from labs by file copy** (`~/code/labs`, which cuts the parts): `components/shelf/ShelfVisualizer/geometry.ts` + `types.ts` verbatim, `RenderedShelfView/slotGeometry.ts` with import paths rewritten, `lib/warped/shelfLayout.ts` minus labs' production helpers, and `lib/warped/shelfStyles.ts` + `lib/warped/autoColumns.ts` verbatim (the rules that set shelf and column counts, so both sites agree). Never edit those by hand; never overwrite the meshes, materials, `BoomerangCamera` or `buildExtrudedGeometry` from labs. Around a sync run `npx tsx scripts/verifyShelfGeometry.ts write|check <baseline>` and `npx tsx scripts/verifyConsoleGeometry.ts`
- **`/custom/[token]` is private by obscurity**: noindex, its own canonical, and deliberately NOT in `app/sitemap.ts` (an exception to the rule above, with `/collections/warped/designer/classic`, the old designer kept to compare). Its data comes from labs; never recompute a shared design's amplitude or offsets here. A link is one of two kinds, told apart once by `classifyShare` (`lib/sharedDesign.ts`): a shelf link (`SharedDesignView`, Place Order) or an **invoice** (`SharedInvoiceView`: materials bought for a customer as line items, a stack of sheets in the viewer, Pay Now). Pay goes through the option's Shopify `checkoutUrl`, or, when labs says `checkout: 'site'`, through `/checkout?link=…&option=…` (`payAction`; with the site not in admin mode such a link has no checkout and says "Checkout is not ready yet"). The contract is checked by `npx tsx scripts/verifySharedContract.ts`
- **`/checkout`, `/checkout/done` and `/order/[token]` (admin mode only)**: noindex, deliberately NOT in `app/sitemap.ts` (like `/custom/[token]`), no newsletter popup, `referrer: origin` (not `same-origin`: the next page of this site must not receive a token address; both also go out as response headers from `next.config.js`, with `/custom/<token>`); with the switch unset the pages redirect to `/products` and the three `/api/checkout` routes 404. Only the card fields are Stripe's (Stripe.js from js.stripe.com, one checkout object per client secret held outside React in `lib/stripeCheckoutClient.ts`); the site's server alone calls admin (`lib/checkoutServer.ts`, answers read by the pure parsers in `lib/checkout.ts`). The client secret, checkout id and status token are bearers: never logged, never in analytics or an address an analytics tool can read, `localStorage` holds only `checkoutId`, email and expiry, plus a link record's hash and the done page's cart-or-link marks (short stamps), never a token. In admin mode only, every address and referrer handed to Meta or GA goes through `safeAnalyticsAddress`/`safeReferrer` (`lib/analyticsAddress.ts`), Clarity is never loaded and the Meta browser pixel never loads on a checkout, order or token page (`recordingBlocked`; the relay still sends its events), and every exit from a token page is a full page load (`components/FullLoadExits.tsx`). With the switch unset tracking, headers and `/custom/<token>` are exactly as at `ee08c5a`; `Permissions-Policy` allows `payment` for Stripe only on `/checkout` in admin mode. `/checkout?link=<token>&option=<n>` (a link whose data says `checkout: 'site'`) pays a custom link on the same page: it never reads, shows or clears the cart, keeps its own stored record tied to the link by a hash (never the token), has no Deliver / Pick up choice (admin's `shipping.mode` sets the shape), and the done page empties the cart only for a cart's order. A cart's Deliver / Pick up word is kept for the tab (`sessionStorage` `squarage_checkout_delivery`, the word only, never a link's) and the page starts with it, so a reload asks admin the same way and keeps its session and its discount. A card payment made on the page takes its paid lines out of the cart itself when the confirm succeeds (`paidLeavesCart`: only what was paid for, never for a link) and leaves a sessionStorage note (`squarage_paid_here`: a stamp, a number and the word `cart` or `link`, never a token) so the done page does not believe a late "open"; the done page's own emptying is what is left for a return from a redirect. A confirm error that is not a card decline asks admin before Pay comes back (`confirmOrAsk`). The Your order panel of a cart's checkout has quantity and remove controls: they change the one browser cart and go out by the page's own cart sync (never a second path), and Pay is refused ("Updating your order.") until admin has priced the new lines. Pay is also off unless the card form's pre-tax total is the subtotal shown plus the delivery offer drawn (`sessionMatchesOrder`), and every call that changes the session takes its turn (`inTurn`: one at a time, a link given up after 25 s with the session marked unread; the start call's 15 s limit stays below the SDK's 20 s). A cart's checkout has a "Discount code" box (never a link's): the typed string goes to Stripe.js alone (`applyPromotionCode`, in the queue), every amount is Stripe's, the pay rule is pre-tax = subtotal - Stripe's discount + the drawn offer, the code is remembered in memory only, with the session it was applied on, and applied again once on a new session (`settleCode`); no call of the box is queued behind another call of the queue; a re-apply with no answer keeps Pay off ("We could not check that code. Try again.") until the customer applies or removes it; a refused code is cleared from the field, never put back; a code in the box that is not applied reads "Press Apply to use this code." (`applyHint`); and a code refused at the Pay press is not a card decline (`codeLostAtConfirm`). The page only carries out the pure steps (`mayChangeCode`, `runCodeCall`, `afterCodeCall`, `settleCode`), which `verifyCheckoutPage.ts` runs in their real order. After a code call the page holds the card form's live session (`getSession()`), never the call's own answer: Stripe.js answers with `canConfirm: false` after its change events have said otherwise. A code never goes into a log, an event or an address a tool reads: a code that arrives in an address, as `#discount=<code>` (the welcome email's form: a fragment never reaches a server, a Referer or Next's page data) or as `?discount=<code>` (older emails), is taken off it by a script in the document's head before any analytics tool exists (`lib/discountArrival.ts`, admin mode only; the rest of the query and the fragment is kept) and only fills the box. The one place the site keeps a code is `sessionStorage` `squarage_discount_arrival`: the code that arrived in the address, of the plain shape only, for this tab, until a code is applied with success on the checkout (admin mode only; never `localStorage`). The popup's own `email_popup_discount_code` is only read there, and removed when a card order paid with it leaves for the done page. Checks: `scripts/verifyCheckoutContract.ts`, `verifyCheckoutPage.ts`, `verifyLinkCheckout.ts`, `verifyAnalyticsAddress.ts`
- **A browser never meets admin's host (admin mode)**: a photo on admin's origin is shown from `/media/<id>` (`lib/sitePhoto.ts`: mapped in the catalog adapter and on a checkout's and an order's lines; `app/media/[id]` fetches it server-side), the popup posts to `/api/subscribe`, which the site's server relays with the key (`lib/subscribeServer.ts`), and `photoOrigins()` names only the photo store. Never hand `ADMIN_STORE_URL` or an address built on it to a page's props, a client component or a public variable. With the switch unset both routes are 404 and the popup posts as it always did. Details: architecture skill, "Admin's host"; check: `scripts/verifyAdminHost.ts`
- **`/pay/[token]` pays an order typed in the office, on the site** (admin mode only; switch unset: a redirect to `/products`): the checkout page with a third source beside the cart and a link (`payToken`, a prop held in memory; `Source`, `kindOfSource`). Every rule of a token page applies (the lists that name `/custom/<token>` name `/pay/<token>`: headers, `safeAnalyticsAddress`, `recordingBlocked`, no popup); no cart, no Deliver / Pick up choice, no discount box, no `InitiateCheckout`. Stored for an order: the kind mark (`localStorage`, a stamp) and, on the way to the done page, the paid-here note (`sessionStorage`: a stamp, a count, `order`, and `bank` for a bank payment); never a token. A tax typed in the office is a line of Stripe's session, so the pay rule adds it (`typedTaxCents`). A bank payment reads `confirming` for days: the done page (`kind=order`) and the receipt say so (`BANK_WAIT`, `PAYMENT_CLEARING`), never "is confirmed", never a Purchase until admin says paid. Details: architecture skill, "Pay on site"; check: `scripts/verifyOrderCheckout.ts`
- **`/order/[token]` is the customer's receipt** (admin mode; also an office order's, which may not be paid): its read alone asks admin with `X-Store-Order-Version: 2` (`adminReceipt`), so only it can hold `state: 'unpaid'` ("Not paid yet.", "Total due", no pay button); the done page's status call and the purchase event keep `adminStatus` and read such an order as not found. The tracker draws admin's `steps` as sent, never worked out from `delivery`; a pickup prints "Pickup" on the order page and the done page, never a place, an address or a phone number; an answer without the receipt's keys draws the short way, with no tracker. A cancelled or refunded order never reads "is confirmed.", and an order whose payment says unpaid is never a Purchase (`buildPurchase`). A customer reads an order number as `#0102` (`orderNumberText`), which never goes into analytics ids, their marks or an address. Words in `lib/orderReceipt.ts` (`scripts/verifyOrderReceipt.ts`); `scripts/mockStoreFeed.ts` serves one made-up order per shape
- **Purchase in admin mode is sent by the server** (`POST /api/checkout/purchase`, pure parts `lib/purchaseEvent.ts`, checked by `scripts/verifyPurchaseEvent.ts`): the done page calls it once per order, the route asks admin and sends Meta's CAPI `Purchase` (value and `num_items`, no `contents`) with the value from admin's answer, never the browser; the page sends its own GA `purchase` at once from the status answer it holds, with the lines' names only for an order known to be a cart's: by its mark, or by the kind in the checkout page's note when a card payment took the mark away (`purchaseKind`; a link's lines are typed text: one item, "Custom order"). One localStorage mark per channel, keyed by the order number, set only when that channel's send was handed over. No browser `fbq` there, none from `/order/<token>`. Shopify mode is unchanged (Shopify tracks Purchase). Admin-mode wording that named Shopify lives in `lib/storeWording.ts` (`scripts/verifyWording.ts`): the policy files in `public/policies/` never change, the page and, by a rewrite, their own addresses read through `policyText`
- **The shelf designer has no shelf or column counter**: the Layout (small books, large books, vinyl) sets the shelf count from the height and the width sets the columns, by labs' rules. Do not give customers count controls; labs has the overrides
- **A quote request sends two emails** (`app/api/quote/route.ts`, built in `lib/quoteEmails.ts`, pure, checked by `npx tsx scripts/verifyQuoteEmails.ts`): the studio's receipt, whose **Load into Squarage Labs** button links to labs' `/design?import=<design>` (the saved-design object as url-safe base64 of compact JSON; labs' `src/lib/designImport.ts` decodes it, keep the two agreeing), and the customer's confirmation, sent best-effort after the studio's copy. The confirmation carries only the design's name, type, size and finish: never the labs link, the design data or the free-text message, because the form is public and echoing typed text to a typed-in address would make the site a relay for anyone
- **No regex lookbehind (`(?<=`, `(?<!`), `v` or `d` flag, or `(?i:` anywhere in `app`, `components`, `lib`, `context`, `hooks`, `stores`**: Safari before 16.4 refuses the whole script and the page never starts. Check: `npx tsx scripts/verifyOldSafari.ts`
- **Copy style** (per Dylan): short sentences, no em dashes in customer-facing copy

## Design System

- Cream `#fffaf4` (`bg-cream`), orange `#ff962d` (`squarage-orange`), light orange `#f7a24d` (`squarage-yellow`), `squarage-green`, `squarage-blue`, `squarage-black`
- Neue Haas Grotesk self-hosted (`font-neue-haas`; Roman/Medium/Bold preloaded in layout.tsx); `font-soap` for accent words (e.g. "Mateo")

## Environment Variables

| Variable | Purpose |
|----------|---------|
| `NEXT_PUBLIC_SHOPIFY_DOMAIN` | Shopify store domain |
| `NEXT_PUBLIC_SHOPIFY_STOREFRONT_ACCESS_TOKEN` | Shopify Storefront API token |
| `NEXT_PUBLIC_GA_MEASUREMENT_ID` | Not read as an id (GA's id is fixed in `ConsentAwareAnalytics.tsx`); set to EMPTY it turns GA and Clarity off. Production must never hold it as an empty string |
| `NEXT_PUBLIC_ADMIN_API_URL` | Shopify mode, development only: where the browser posts the popup's sign-up (production posts to admin's fixed address). Not read in admin mode |
| `NEXT_PUBLIC_EMAIL_API_KEY` | The popup's sign-up key: sent by the browser in Shopify mode, by the site's server in admin mode (it is then in no bundle) |
| `SMTP_USER` / `SMTP_PASS` | Zoho SMTP credentials |
| `CONTACT_EMAIL` | Recipient for contact/quote forms; the reply-to on the customer's quote confirmation |
| `NEXT_PUBLIC_META_PIXEL_ID` | Meta Pixel / dataset ID; empty = no browser pixel, no relay post |
| `META_CONVERSIONS_API_ACCESS_TOKEN` | Meta CAPI token (server-side events); empty = CAPI sends nothing |
| `META_TEST_EVENT_CODE` | Optional — routes CAPI to Test Events; unset in production |
| `NEXT_PUBLIC_CATALOG_SOURCE` | `shopify` (default when unset) or `admin`: where product data comes from, server and browser alike. Inlined at build |
| `ADMIN_STORE_URL` / `ADMIN_STORE_SECRET` | Server only. Admin's origin and the bearer secret for its store feed (`/api/store/catalog`) |
| `ADMIN_PHOTO_ORIGIN` | Optional. Origin of product photos when it is not `ADMIN_STORE_URL` (allowed for `next/image`); the only photo origin a page is told |
| `LABS_API_URL` | Server only. Origin of labs (e.g. `https://labs.squarage.com`): `/custom/[token]` reads shared designs from it, and the quote email's "Load into Squarage Labs" button links into it. Set it for Preview too, pointing at labs production |

## Development Commands

```bash
npm run dev          # Dev server on http://localhost:3000
npm run dev:storefront  # 127.0.0.1:3000 on the local stack only: products and the popup's sign-ups go to the local admin, links to the local labs, tracking blanked (needs ADMIN_STORE_SECRET)
npm run build        # Production build
npm run lint         # Run ESLint
npm run wasm:build   # Rebuild WASM (release, requires Rust + wasm-pack)
```

## Project Skills

- `.claude/skills/architecture` — routes, project structure, key image assets, and active systems (preloading, e-commerce, Meta Pixel, SEO/OG inventory, chair rendering)
- `.claude/skills/changelog` — running log of significant changes

## Documentation

- [PRELOADING.md](./PRELOADING.md) — Image preloading system
- [CACHE_SYSTEM_DOCUMENTATION.md](./CACHE_SYSTEM_DOCUMENTATION.md) — Cache implementation details
- [COOKIE_CONSENT_DOCUMENTATION.md](./COOKIE_CONSENT_DOCUMENTATION.md) — Cookie consent system
- [CONTACT_SETUP.md](./CONTACT_SETUP.md) — Contact form & SMTP setup
- [WARPED_STYLE_GUIDE.md](./WARPED_STYLE_GUIDE.md) — Warped collection design guide
- [squarage-design-language.md](./squarage-design-language.md) — Brand design language

## Deployment

Live on Vercel; pushes to `main` deploy production. Ship flow: work on `staging` → push → wait for the green Vercel preview build → fast-forward `main` → push.
