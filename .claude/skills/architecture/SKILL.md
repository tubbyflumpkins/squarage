---
name: architecture
description: Full project structure for the Squarage site — routes, components, lib modules, WASM crate, and active systems (preloading, e-commerce, Meta Pixel, SEO/OG, chair rendering). Use when navigating unfamiliar parts of the codebase or making structural changes.
---

# Squarage Architecture

## Routes

### Pages
| Route | Description |
|-------|-------------|
| `/` | Homepage (static hero, marquee banner, collections, the shelf designer hero + Get in Touch, about) |
| `/products` | All products grid (server-rendered catalog, ISR 10 min with Shopify, so an edit can take ~10 min to appear; with `NEXT_PUBLIC_CATALOG_SOURCE=admin` the feed's 60 s cache lowers the page's revalidate to 60 s). Featured order: Posé → Warped → Tiled; the 3 Mateo chair cards auto-cycle their color images (random start/order, 1.2s, pauses offscreen; touch swaps the single base image instead of mounting the crossfade stack) |
| `/products/[handle]` | Product page (ProductPage default, WarpedProductPage by `warped` collection, MateoProductPage for the virtual `mateo-chair` handle — backed by 3 Shopify products; the real handles `mateo-pose`/`mateo-tabouret`/`mateo-diner` 308-redirect to `/products/mateo-chair?style=…`) |
| `/collections/tiled` | Tiled collection (CarroHeroSection hero) |
| `/collections/warped` | Warped collection |
| `/collections/warped/designer` | 3D shelf designer (2026-10 redesign): Standard / Corner / Console, measurements drawn on the render, a Layout that sets the shelf count. `?design=<preset>` opens on a preset |
| `/collections/warped/designer/classic` | The designer as it was before the redesign, kept to compare. noindex, NOT in the sitemap, not linked from anywhere |
| `/collections/pose` | Posé collection (static poolside hero + blob title, 3 auto-rotating variant chairs) |
| `/custom` | Custom project request flow |
| `/checkout` | Admin mode: the cart's checkout (or, with `?link=<token>&option=<n>`, a custom link's: see "A custom link on /checkout") in the site's own design (Deliver or Pick up, contact, address, delivery choice from admin's offers, totals from Stripe's session, Stripe's card fields, Pay). Shopify mode: redirects to `/products`. noindex, not in the sitemap |
| `/checkout/done?t=<statusToken>` | Asks `/api/checkout/status/<token>` (gentle back-off, about 2 min): confirming, paid (clears the cart and the stored checkout), open (back to `/checkout`), expired, not found. noindex |
| `/order/[token]` | The customer's receipt, server-rendered from admin's order answer: number (`#0102`), day placed, tracker, tracking, lines, amounts, payment, where it goes. Also for an office order that is not paid. noindex, own canonical, not in the sitemap |
| `/custom/[token]` | A custom design Dylan shared with one customer: the designer's grid, read-only, with Place Order (Shopify draft-order checkout, or `/checkout?link=…&option=…` when labs says `checkout: 'site'`, chosen by `payAction` in `lib/sharedDesign.ts`); or an invoice for materials (the lines, a stack of sheets, Pay Now). Data from labs. noindex, NOT in the sitemap |
| `/contact` | Contact page |
| `/customer-service` | Customer service (shipping, returns, FAQ) |
| `/coming-soon` | Coming soon placeholder |
| `/easter-egg-game` | Easter egg game |

### API Routes
| Route | Method | Description |
|-------|--------|-------------|
| `/api/contact` | POST | Contact form via Zoho SMTP |
| `/api/quote` | POST | Quote request via Zoho SMTP: the studio's receipt (with the Load into Squarage Labs button) and, best effort, the customer's confirmation |
| `/api/meta-events` | POST | Relay for browser-initiated Meta CAPI events |
| `/api/catalog` | GET | `NEXT_PUBLIC_CATALOG_SOURCE=admin` only (404 otherwise): admin's feed, adapted, from the server's 60 s cache, for browser-side catalog reads |

## Project Structure

```
app/                          # Next.js App Router
  layout.tsx                  # Root layout (SimplePreloader, providers, nav, footer, site metadata)
  page.tsx                    # Homepage
  products/                   # page.tsx = server component reading the catalog through lib/catalog.ts
                              #   (revalidate 600; 60 in admin mode, from the feed's cache)
  collections/                # tiled, warped (+ designer), pose
  api/                        # contact, quote, meta-events, catalog (admin mode only)

components/
  Navigation.tsx              # Main nav + mobile menu (z-[9980..10005])
  HeroStatic.tsx              # Homepage hero (static image + sr-only h1)
  CollectionsSection.tsx      # Marquee banner ("made in los angeles • …", 60s loop,
                              #   keyframes in globals.css) + collections grid
  CustomProjectSection.tsx    # Bottom of the homepage (2026-11-07): /custom folded in.
                              #   Desktop: green "Want a Custom Piece?" band (hidden on
                              #   phones) → custom/DesignerHero (Try Our Warped Shelf
                              #   Designer, shelf/BreathingShelf, Start Designing; the
                              #   whole block links to the designer) →
                              #   custom/MoreSpecificSection (yellow, green Get in Touch)
  shelf/BreathingShelf.tsx    # The custom card's turn-and-grow shelf loop as a standalone
                              #   view: loads the 3D a screen early, animates only while on
                              #   screen, holds still for reduced motion. CustomDesignCard
                              #   still has its own copy of the loop
  ProductPage.tsx             # Tiled product detail page
  WarpedProductPage.tsx       # Warped product detail; pulls the "dimensions" image out of
                              #   the Shopify image list (filename/alt contains "dimensions")
  MateoProductPage.tsx        # Mateo chair page: 3D morphing chair, photo gallery with
                              #   lightbox (posegallery/, mobile order 1-2/4-3/5-6),
                              #   per-style dimension drawing in the Dimensions tab.
                              #   Takes products: Record<PoseVariantId, SerializedProduct|null>
                              #   — the Style toggle switches Shopify PRODUCTS (color-only
                              #   variant matching); null product = disabled style button
  ProductDetailsAccordion.tsx # Dimensions/Details/Responsible Design/Care tabs;
                              #   optional dimensionsImage prop (Warped: from Shopify,
                              #   Mateo: local per-style drawing keyed by selectedStyle)
  PoseHeroSection.tsx         # Posé hero: static /images/pose/posehero.png full-bleed
                              #   + PoseBlob title straddling the bottom edge
  PoseVariantsStack.tsx       # Posé variant rows (Posé / Tabouret / Dîner, alternating)
  PoseBlob.tsx                # SVG-path organic title blob
  FastProductImage.tsx        # Instant-render cached product images
  SimplePreloader.tsx         # Route-based image preloader (in layout)
  CartDrawer/CartIcon/CartItem/CartSummary, StickyAddToCart
  ProductFAQ / ProductTrustBadges / ShippingEstimator
  CookieBanner / ManageCookiesModal / CookieConsentWrapper
  GoogleAnalytics / ConsentAwareAnalytics / MetaPixel
  EmailCapturePopup, AnimatedLogo, StructuredData
  Warped* / Carro*            # Warped & Carro collection components
  shelf/                      # Warped shelf geometry + rendering. Synced from labs by file copy:
    ShelfVisualizer/          #   geometry.ts is labs' file verbatim (2026-09-20), types.ts too
    CornerShelfVisualizer/    #   corner geometry (code-identical to labs')
    RenderedShelfView/        #   R3F Canvas; slotGeometry.ts = labs' with import paths rewritten.
                              #   Meshes, materials, BoomerangCamera and buildExtrudedGeometry are
                              #   this site's own (ahead of labs in places): never overwrite them
                              #   DimensionOverlay.tsx = the measurements and their drag dots;
                              #   ShelfFloor.tsx = the slight shadow floor (the `floor` prop)
    designer/                 #   The designer page's parts: ShelfDesigner.tsx (shell), useDesign.ts
                              #   (state + the rules), controls.tsx (Panel, Segmented, DimensionField,
                              #   Dialog), QuoteSheet.tsx (one-page Get Quote), svgPreview.ts
    QuoteFlow.tsx             #   The four-step Get Quote overlay: the classic designer only
    SharedDesignView.tsx      #   /custom/[token], a shelf link: the designer's grid with nothing to edit
    SharedInvoiceView.tsx     #   /custom/[token], an invoice: the order lines, the sheet stack, Pay Now
    sharedViewParts.tsx       #   What the two share: headings, rows, the pay box, the mobile bar
    RenderedShelfView/RenderedSheetView.tsx + SheetStackMeshes.tsx  # the shelf scene around a stack of
                              #   sheets (buildFlatShelfGeo with straight edges); useCanvasPause.ts is the
                              #   offscreen frameloop pause both views use
  chair/                      # Posé chair geometry + rendering (parallel to shelf/)
    ChairVisualizer/          # Pure TS: types + generateChairGeometry()
    RenderedChairView/        # R3F Canvas wrapper, ChairMeshes, ChairFloor,
                              #   CameraOrbitingLight, HeroChairTrio (UNUSED since the
                              #   Posé hero went static — kept for possible revival)

lib/
  catalog.ts                  # catalogApi: the one import for product data (getProducts, getProductByHandle
                              #   → ProductRecord with collections, getProductsByCollection, getProductPrices);
                              #   Shopify or admin by NEXT_PUBLIC_CATALOG_SOURCE
  catalogServer.ts            # Server only (server-only): catalogApi over the cached feed reader; server pages import this
  cart.ts                     # Pure: the admin-mode cart's rules (squarage_cart_v1, add/set/remove, load, reconcile, resolveCart, totals); scripts/verifyCart.ts
  storeFeed.ts                # Pure: admin's feed types + adaptFeed → SerializedProduct + collections
                              #   (legacy altText), productsInCollection, minPrices
  storeFeedServer.ts          # Server only: GET ADMIN_STORE_URL/api/store/catalog (bearer ADMIN_STORE_SECRET),
                              #   unstable_cache 60 s, failures not cached
  shopify.ts                  # Buy SDK client + raw GraphQL; SHOPIFY_API_VERSION constant. Catalog reads
                              #   reach it only through catalog.ts; the Shopify cart (context/CartContext.tsx) imports it directly
  email.ts                    # Zoho SMTP transport (pooled, timeouts), escaping, rate limiting; sendStudioMail / sendCustomerMail
  quoteEmails.ts              # Pure: the studio's quote receipt (specs, customer, Load into Squarage Labs button) and the customer's confirmation; labsImportUrl encodes the design for labs' /design?import=
  productTypes.ts             # SerializedProduct shape shared by serializer + templates
  formatPrice.ts              # Whole-dollar price formatter
  useStickyCartVisibility.ts  # Sticky add-to-cart scroll hook
  productImagePreload.ts      # Grid/card preloading over window.__simpleImageCache
  simplePreloader.ts          # Core preloading (preloadImage, preloadImages, isImageCached)
  shopifyPreloader.ts         # Shopify product image caching
  shelfGeometryWasm.ts        # WASM wrapper — lazy loading, useShelfWasm() hook
  warped/shelfLayout.ts       # Where a flat shelf's pieces sit (standard + console): labs' file
                              #   minus its production-only tenon helpers
  warped/flatSvgPreview.ts    # TS thumbnail for console designs (the WASM projection
                              #   does not know the console)
  warped/shelfFit.ts          # The designer's fit line: what stands in a shelf opening (site-own)
  warped/catalogDesigns.ts    # Which designer preset is which Shopify product, and the product
                              #   page's link into the designer (site-own, no thumbnails)
  warped/derivedParams.ts     # labs' amplitude / offset / column angle formulas (from its designParams.ts).
                              #   The designer uses these, not the WASM ones (WASM stays for the
                              #   price estimate and corner thumbnails)
  warped/shelfStyles.ts       # labs' file verbatim: Small books / Large books / Vinyl as opening
                              #   ranges, and autoShelfCount(style, height, offset)
  warped/autoColumns.ts       # labs' file verbatim: autoColumnCount(isCorner, width, length)
  warped/shelfFit.ts          # The fit sentence ("Fits books up to 9 in tall."): classic designer only now
  warped/catalogDesigns.ts    # Preset ↔ Shopify product mapping, designerLinkForProduct
  sharedDesign.ts             # Shared-design contract v2 (mirrors labs' src/lib/shares/types.ts): shelf
                              #   options and the invoice (materials) kind; classifyShare; formatMoney
                              #   (keeps cents). Client-safe
  sharedDesignServer.ts       # Server only: zod schema, parseSharedPayload (pure, checked by
                              #   scripts/verifySharedContract.ts) + fetchSharedDesign(token) from LABS_API_URL
  wasm-pkg/                   # Committed WASM build output (no Rust needed on Vercel)
  metaPixel.ts / metaCapi.ts  # Meta Pixel client half / Conversions API server half
  cookieCategories.ts         # Consent categories + CONSENT_STORAGE_KEY/CONSENT_VERSION
  emailCapture.ts, policies.ts
  posePresets.ts              # Posé params; PoseVariantId = 'pose' | 'tabouret' | 'dine'
  poseColors.ts               # COLOR_FINISH_HEX palette + random picker (names match the
                              #   Mateo products' Shopify Color option values, incl. "Rosé")
  mateoProducts.ts            # style<->handle map for the 3 Mateo Shopify products +
                              #   mateoUnifiedUrl(); used by the product route, ProductCard,
                              #   and sitemap

wasm-shelf-geometry/          # Rust crate → WASM (rebuild: npm run wasm:build)
  src/lib.rs                  # 4 wasm_bindgen exports: generate_flat_mesh_data,
                              #   generate_corner_mesh_data, generate_svg_projection,
                              #   compute_derived_params
  src/{types,catmull_rom,flat,corner,mesh_builder,projection,derived_params}.rs

hooks/useBoomerangRotation.ts # The idle sweep + drag rotation, parameterised; `paused` holds it while a
                              #   measurement dot is dragged (the classic designer keeps an inline copy)
scripts/verifyShelfGeometry.ts   # npx tsx … write|check <baseline.json>: fingerprints flat + corner
                                 #   render pieces so a labs sync can prove what moved
scripts/verifyConsoleGeometry.ts # npx tsx …: the console's render structure
scripts/verifyCatalogAdapter.ts  # npx tsx …: the store-feed adapter against fixtures/storeFeed.sample.json
scripts/mockStoreFeed.ts         # npx tsx …: the sample feed on 127.0.0.1:3199 (401 without the secret),
                                 #   photos from public/images under /photos/, and made-up orders at
                                 #   /api/store/order/<token> (fixtures/mockOrders.ts: one per shape of admin's
                                 #   order answer; the /order/<token> addresses are printed at start)
scripts/devStorefront.mjs        # npm run dev:storefront: admin mode on 127.0.0.1:3000 on the local stack only, tracking ids blanked
scripts/devStorefrontEnv.mjs     # its pure part: what the dev server's environment holds, from the shell alone (never .env.local)
scripts/verifyDevStorefront.ts   # checks it: products, links and the popup's sign-ups stay local, the key is a made-up one
context/                      # CartContext (switch + Shopify cart), AdminCartProvider (browser cart), cartContextValue (the shared context object and types),
                              #   CookieConsentContext, EmailCaptureContext
stores/useSavedDesigns.ts     # Zustand store for saved shelf designs
```

## Key image assets

```
public/images/
  home_hero.png / home_hero_mobile.jpeg   # Homepage hero
  pose/posehero.png                       # Posé collection hero (3168×1344 panorama)
  pose/pose-homepage-v2.jpg               # Posé tile on homepage collections grid
  pose/posegallery/1..6.jpg               # Mateo product gallery (~2:3 portraits)
  pose/dimensions/{pose,tabouret,diner}_dimensions.png  # Per-style dimension drawings
  carro/header.jpg                        # Tiled collection hero
  og/                                     # Social share crops — see SEO below
```

## Active Systems

### Image Preloading
- SimplePreloader in layout.tsx preloads Shopify product images per route; local images are never preloaded (they render via the Next.js optimizer)
- FastProductImage uses native `<img>` for cached images, Next.js Image for uncached
- `window.__simpleImageCache` is the single global cache Set; ProductGrid/ProductCard preload through `lib/productImagePreload.ts` (no React-context cache layer; preload progress must never re-render the tree)
- `/products` seeds `window.__shopifyProducts` from server-fetched props
- Full details in PRELOADING.md

### E-commerce (Shopify)
- **Website checkout (2026-12-16)**: `components/checkout/CheckoutPage.tsx` is thin glue over `lib/checkoutPage.ts` (pure: address rules, stored record, state reducer, `payView`, totals words, done-page asking). Rules from the spike, all in code: one Stripe checkout object per client secret in a module map (`lib/stripeCheckoutClient.ts`; strict mode runs effects twice), `getPaymentElement() ?? createPaymentElement()`, every call that makes admin change the session inside `actions.runServerUpdate`, after a reload the stored address comes back from the start answer and is re-posted once, Pay only while `session.canConfirm` (which is also false until the card is complete and after a decline until the card changes) and, for a delivery, `session.shipping` set, `confirm()` both throws and answers `{type:'error'}`. Address posts are debounced (600 ms) and sent only when complete; two start calls are never in flight at once (`lib/checkoutClient.ts`). Routes: `POST /api/checkout`, `POST /api/checkout/[id]/shipping`, `GET /api/checkout/status/[token]` (same-origin only, 8 KB body, rate limited, `lib/checkoutGuard.ts`). A 404 from admin's order route counts as "no such order" only when it is JSON; an HTML 404 is no answer. `Permissions-Policy` allows `payment` for the site and Stripe's frames on `/checkout` and below only, in admin mode only (everywhere else, and in Shopify mode, it is `payment=()`); the site sends no CSP. Analytics (ADMIN MODE ONLY; every function takes the switch and returns its input untouched when it is unset): `lib/analyticsAddress.ts` turns `/checkout?link=…`, `/checkout/done?t=…`, `/order/…`, `/custom/…` into placeholders for Meta (browser relay and CAPI) and GA (`page_location`, `page_path`, and `page_referrer` through `safeReferrer`); the Meta pixel stays off on token pages and Clarity is never loaded on `/checkout` or `/order` pages (they read the address themselves); on every page where recording is blocked (`/checkout`, `/checkout/done`, `/order/…`, token pages) `components/FullLoadExits.tsx` (mounted in admin mode only) (pure rule in `lib/fullLoadExit.ts`) makes every same-site link a full page load, so no document holds a tool and a token together (Back loads fresh). Token pages and `/checkout` send `referrer: origin`. Pay never confirms an order the customer has not seen (`payGate`): it calls start first and stops with a notice on any change. The cart changing under an open page re-runs start (`cartDiffers`). The customer's IP goes to admin only from `x-vercel-forwarded-for` (Vercel overwrites it), none elsewhere. InitiateCheckout fires once on arrival at `/checkout` (admin mode; the cart button no longer fires it there). Purchase (admin mode only): `POST /api/checkout/purchase` (origin check, then rate limit; body `{token}`; asks admin's status; only for paid, shipped or delivered) sends ONE CAPI `Purchase` through `sendMetaCapiEvent` (event id `purchase-<number>`, value in exact dollars from admin's `totalCents`, `num_items`, NO `contents`: no content ids exist and Meta wants `{id, quantity}`; source url the done page without a query; user data as every other server event: IP, user agent, `_fbp`/`_fbc`, no email) and answers only `{sent:true}` or `{state}`. `DonePage` calls `reportPurchase` (`lib/purchaseClient.ts`) when its poll first shows an order: GA's `purchase` is built from the status answer the page holds and sent at once (waits up to 6 s for `gtag`), skipped on an analytics rejection; the Meta route is called unless marketing was rejected. Two marks, `squarage_purchase_sent_ga_<number>` and `..._meta_<number>`, each set only when its own send was handed over (`purchasePlan`), so a failed Meta call never repeats GA. Admin's order lines carry no `variantId` (the status schema accepts that); the contract script's fixtures are admin's own answers (`scripts/fixtures/adminAnswers.ts`, `adminOrderRecorded.json`). Admin-mode wording: `lib/storeWording.ts` (financing FAQ answer names Klarna; policy sentences naming Shopify as processor name Stripe, applied when the policy page loads the markdown). **Discount codes (2026-12-21, a cart's checkout only)**: `DiscountBox` (`components/checkout/parts.tsx`) above the totals in both layouts, drawn only when `discountBoxShown`; `changeCode` in the page is the one handler (Apply, Remove and the page's own re-apply) and decides nothing: it asks `mayChangeCode` (never for a link, while paying, beside another call of the box, or behind another call of the queue), runs `runCodeCall` (the turn in `inTurn`, Stripe.js's `applyPromotionCode` / `removePromotionCode` on the card form's object held when the turn comes, remembered with THAT object's client secret) and takes the `CodeStep` that `afterCodeCall` returns (`takeCodeStep`: memory, field, note, the stored arrival). Where the code stands for the session the page holds is `settleCode`, asked at render (Pay), in one effect (which carries it out) and fresh at a press: a new session gets the remembered code again once with Pay waiting (`owed`); a re-apply with no answer, or one that reached a session that was gone, leaves the code `unchecked` (Pay off with "We could not check that code. Try again." through `payView` and `pressGate`, the field holding the code, Apply and a second Remove in the box; never tried again by the page); a session that lost its code without this page's Remove is `lost` (`codeLostStep`: forgotten, "That code doesn't work.", the field cleared, also the step of a code refused at the Pay press), taken only with nothing out, since a session read without its discount in the middle of an update is not believed; a session that holds a discount the memory did not know of is `relearned`, and the effect clears the line under the box. `verifyCheckoutPage.ts` runs these with the real `createTurns` and a stand-in card form, as sequences of events. The other pure parts are in `lib/checkoutPage.ts` too (`typedCode`, `prefillCode`, `startingCode`, `sessionDiscount`, `afterDiscountCall`, `discountLine`, `reapplyStep`, `codeLostAtConfirm`, the Discount row in `totalRows`, the discount in `chargeFacts`, `sessionMatchesOrder` and `payGate`). The remembered code is one ref (`rememberedCode`, a `CodeMemory`: the code, the client secret of the session it was applied on or seen on, and `unchecked`), learned from the session, never stored. `lib/discountArrival.ts` holds `takeDiscount` and the head script's text (`DISCOUNT_ARRIVAL_SCRIPT`, rendered first in `app/layout.tsx`'s head only when `scrubbingEnabled()`): both take `discount` out of the fragment (`#discount=<code>`, the welcome email's form, which reaches no server) and out of the query (`?discount=<code>`, older emails), keeping the rest of each; a fragment can change with no page load, when the tools are already there, so the script also listens for `popstate` and `hashchange` as capture listeners (registered first, so they run before any tool's) and cleans with the browser's own `replaceState` kept from the head before it calls the page's present one. A reader of the Navigation API's events would still see such a change first. The arrived code waits in sessionStorage (`squarage_discount_arrival`) until a code is applied. An order's amount rows are `amountRows` (`lib/orderReceipt.ts`). **Policies by their own address**: `app/api/policy/[file]/route.ts` (static, five files, admin mode only) behind a `beforeFiles` rewrite in `next.config.js`.
- **Checkout, editing the order and loading (2026-12-17)**: `components/checkout/parts.tsx` holds `OrderLines`, the one drawing of an order's lines for the checkout's Your order panel, the done page and `/order/<token>` (photo by `linePicture`; an order's line has no variant id, so the server passes `photoOrigins()`), and the panel's quantity and remove controls (cart checkouts only). A press writes the browser cart (`AdminCartProvider`), `noteCart` reads it and arms one 400 ms timer, and `syncCart` (the only path for a cart that differs from the open checkout) sends the start call with the stored checkout id; admin updates the session in place and prices delivery again in that call. `orderSettled` is the gate's order reason ("Updating your order.", first in `pressGate` and in `payView`); `mayUpdateOrder` keeps the call off a card form that is still loading; `cartAfterStart(stored, answer, sent)` leaves a count pressed while the call was out; `cartPutBack` restores the counts when the update fails for good; `syncCart` and `postAddress` never run together. `replaceLines` exists on the admin cart only. `components/checkout/skeleton.tsx` is the loading placeholders (checkout and done page; heights must match the real rows, measured at 390 and 1440 wide).
- **Checkout, the card form and the page agree (2026-12-17)**: the page draws its lines from admin and its total from Stripe, so one pure check compares them: `sessionMatchesOrder` (`lib/checkoutPage.ts`), the session's pre-tax amount against the subtotal shown plus the offer drawn (a pickup, or no option yet: the subtotal alone; a session not in USD is not judged). False keeps Pay off at `payView` and at both looks of `pressGate`, and the totals read "Updating". Every call that changes the session (start, address, email, delivery choice, the restarts) runs through `inTurn` in `CheckoutPage.tsx`, which is `createTurns` (`lib/checkoutPage.ts`, tested with fakes): one at a time in the order asked, plus a count that the cart sync, the address post, the delivery toggle and the first look read. A link that has not settled `TURN_LIMIT_MS` (25 s) after it started is given up: the chain goes on and the session is marked unread, which is an input of `sessionMatchesOrder`, so Pay stays off until the form reads the session again. The browser's own calls are aborted first (`lib/checkoutClient.ts`: 18 s for start, 12 s for the rest). The call through Stripe's `runServerUpdate`, its direct fallback when the wrapper refuses, and the no-op update that makes the form read the session again afterwards are one function, `sessionUpdate`; the confirm and the question to admin after a throw are `confirmOrAsk`. Keep these three in the lib: they are the money guards the checks exercise by behaviour. The session's own email is the truth as well (`sessionEmailIs`: admin takes the order's email from Stripe's session): Pay is off and both looks refuse while it is not the one on screen, and the page sends it again (`emailStep`). The browser's start call ends at 18 s, under the SDK's 20 s on our function. Stripe's object keeps the email itself (`updateEmail` makes no request), so the page hands a valid email to the form whenever the form does not hold it and the customer is not in the field (`emailStep`: autofill never blurs the field). Paid: `confirmOrAsk` asks admin after a throw or an error whose code is not `paymentFailed` (the answer may have been lost with the payment made); every way from the page to the done page after a payment is `leaveForDone` (the paid-here note, then the address: the confirm's exits, a start answer of `closed`, the recovery; never write a done address in the page), and `leaveAsPaid` first takes a cart's paid lines out (`cartAfterPaid`) and drops the done page's mark, so the done page empties a cart only after a redirect's return and does not believe "open" from admin's five-second memory of the session (`doneView`'s third argument). The failure line ends by `failureOver` (only on a comparison really made, `sessionComparable`); a return to the tab retries by `retryOnReturn`. A total that still disagrees with nothing in flight is repaired by `healStep`: read again, send the order again, then the "We could not update your order." line with Try again, while reading again slowly. The cart sync's two decisions are pure (`syncStep`, `syncOutcome`). After an edit the customer's delivery choice is kept by kind and name (`choiceAfterEdit`), with one quiet line under the choice. `START_TIMEOUT_MS` (15 s, `lib/checkoutServer.ts`) must stay below `SDK_UPDATE_LIMIT_MS` (20 s). `app/checkout/error.tsx` is the error page for the checkout and its done page (a full reload; only the error's class is logged). The done page empties a cart's order as soon as admin's answer is the order or `confirming` (`doneEmptiesNow`). `confirming` means Stripe holds the session as complete, which is "paid" only while no later-settling payment method is offered (admin leaves ACH out, `EXCLUDED_METHODS`): switching one on in Stripe's Dashboard needs the done page changed first, or a customer who chose it loses their cart before the money has arrived.
- **The order page is a receipt (2026-12-20, admin mode)**: admin's order answer gained `placedDay`, `payment { status, day, how, refundedCents }` and `steps` (the whole tracker row, labels ready to show), and a sixth state, `unpaid`, sent only to a caller that asks with `X-Store-Order-Version: 2` (contract: admin's `docs/superpowers/specs/2026-12-15-storefront-design.md`, "The order answer since the orders redesign"). `lib/checkoutServer.ts` has two reads of the one call: `adminReceipt` (the order page, with the header) and `adminStatus` (the done page's status route and the purchase route, without). `parseStatusAnswer(status, json, asksUnpaid)` turns `unpaid` into `not_found` for a caller that did not ask, so the done page and the purchase event cannot hold an order that is not paid. The three keys are read tolerantly (absent: null, the page draws as before and the wire to the browser is unchanged) and strictly where a wrong value would show a wrong thing: an unknown payment status refuses the answer, a row with one bad step (`readOrderSteps`) is no row, and for the asking read a payment that says unpaid beside a paid word is refused (`orderMoneyAgrees`; a caller that did not ask keeps admin's old word for an order Stripe was paid for that the office marked not paid). Words and views are pure in `lib/orderReceipt.ts` (`receiptOf`, `trackerOf`, `paymentLines`, `whereWords`, `orderNumberText`, `startLine`), checked by `npx tsx scripts/verifyOrderReceipt.ts`; days are read from admin's `YYYY-MM-DD` text, never through a `Date`. `components/checkout/OrderView.tsx` draws the receipt only with its `receipt` prop (the order page) and only for an answer with a `payment` key; otherwise the short drawing (the done page's), whose one line under the heading is `underHeading`: "This order was cancelled." / "This order was refunded.", else `startLine` ("Order placed. Next: In production.") when steps came, else the state in words; it says where the order goes in the receipt's words (`whereWords`). The done page's heading is `doneHeading`: "is confirmed." only for paid, shipped or delivered, else the number alone; its title is `doneTitle`: "Thank you" while it waits and for those three, "Your order" for any other order. A day is kept only if it exists (`isOrderDay`, by arithmetic). `buildPurchase` returns null when the payment says unpaid, whatever the state: admin keeps the old word for an order Stripe took money for that the office later marked not paid (the mock's `held` order). The tracker is an `<ol>` with "Done", "Current step", "Not yet" for screen readers and no animation; the row is never worked out from `delivery`. A pickup prints "Pickup", never an address or a phone number. No pay button on the page. `orderNumberText` (`#0102`, at least four digits) is for words on a page only: analytics ids, their marks and addresses keep the plain number.
- **A custom link on /checkout (2026-12-17, admin mode)**: `/checkout?link=<22 chars>&option=<1..1000>` is a link's checkout in the same component and state machine (`readLinkParams`, `lib/checkoutPage.ts`). The browser's start call sends `{ link: { token, option }, delivery: 'ship' }` instead of `lines` (`startRequestSchema`: exactly one of the two; the token's shape `LINK_TOKEN` is checked before admin is called, so a malformed one makes no call; `adminStartBody` always sends `delivery: 'ship'` for a link, since admin decides the shape from the link). `option` is the option's NUMBER as the link page's address carries it (labs numbers from 1 and never renumbers). Differences from a cart: no catalog, cart or cart-sync read, shown or cleared (`linkRef`; `applyStart` skips the cart follow); the frozen lines have `variantId` null, so the summary has no product link and a plain `<img>` for a picture (`LineImage`), and Pay's `sameOrder` tells lines apart by title; no Deliver / Pick up choice; a line with no picture draws no picture box (`linePictureSrc`); Full name and Email start from the link's own customer, read by the server page `app/checkout/page.tsx` with `fetchSharedDesign` and passed as `linkCustomer` (`cleanPrefill`, never a phone; a stored email for the same link wins, `linkContactDefaults`); `shipping.mode` `pickup` shows "Pick up in Los Angeles." and no address, `calculated`, `fixed` and `free` ask for an address (fixed and free then return one offer); `changes` shows ONE notice ("The price of this design changed. Please check the total before you pay."); 404 `not_found` (its own `StartResult`, only admin's JSON 404) is "This link is not available. Contact us." and so is a malformed link, with no call; 409 `closed` with no token is "This link has been paid."; "Back to your design" is a plain link to `/custom/<token>?option=<n>`. Storage: `squarage_checkout_link_v1` holds `{checkoutId, email, expiresAt, link}` where `link` is the first 16 hex digits of a SHA-256 of the token and option (`linkStamp`), never the token, so the same link and option resume and another starts anew; the cart's record and its InitiateCheckout mark are separate keys. `squarage_checkout_kinds` holds the last 20 marks `[short stamp of a status token, 'cart' | 'link']`, written by the checkout page at every start answer (and at `closed` with a token) and removed by the done page when it uses one (`donePlan`): a cart's mark empties the cart and the cart's checkout record, a link's clears only the link's own record, and no mark clears nothing (the cart is emptied only when the page positively knows it was a cart's). The done page says "Open your link again to pay." when the payment did not finish (no address to return to: the token is never stored). Tracking: `/checkout?link=` already counts as a token page (pixel off, relay and GA scrubbed, no Clarity, full-load exits, `referrer: origin`); InitiateCheckout is the same once-per-checkout send without product ids. Checks: `scripts/verifyLinkCheckout.ts` and the link block of `verifyCheckoutContract.ts`.
- **Catalog switch (2026-12-15)**: product reads go through `lib/catalog.ts` (adapter checked by `npx tsx scripts/verifyCatalogAdapter.ts`, `lib/storeFeed.ts` pure, `lib/storeFeedServer.ts` caches 60 s, the browser reads `/api/catalog`, never admin). Develop against `npx tsx scripts/mockStoreFeed.ts` + `ADMIN_STORE_URL=http://127.0.0.1:3199 npm run dev:storefront`. That script also defaults `LABS_API_URL` (where `/custom/<token>` and a link's checkout read the link, and the checkout pre-fills Full name and Email from it) to the local labs `http://127.0.0.1:3200`, movable only from the shell, never `.env.local` (which points at the LIVE labs); it prints where links come from at start. The same script sends the welcome popup's sign-ups to the local admin: `lib/emailCapture.ts` (the only reader of the two names) posts in development to `NEXT_PUBLIC_ADMIN_API_URL` with `NEXT_PUBLIC_EMAIL_API_KEY`, and `.env.local` holds the LIVE admin and the live key, where a sign-up writes a real subscriber, makes a real code and sends real mail. So the script sets the address to the same origin as `ADMIN_STORE_URL` (the shell may name another) and the key to the shell's `LOCAL_EMAIL_CAPTURE_KEY`, else the made-up `local-dev-capture-key` (the local admin is given the same one); a value of `NEXT_PUBLIC_EMAIL_API_KEY` is never passed on, and a second line at start says where sign-ups go. The rule for every such name: the local test site never reads from or writes to production, the pins are made in `scripts/devStorefrontEnv.mjs` from the shell's environment as it was before `.env.local` was loaded, and `npx tsx scripts/verifyDevStorefront.ts` checks them. Two things it does not cover: plain `npm run dev` reads `.env.local` as before, and a production build run locally (`next start`) posts sign-ups to `https://admin.squarage.com`, which `lib/emailCapture.ts` fixes for `NODE_ENV=production`. `shopify` (default) makes the same Shopify calls as before; `admin` reads admin's store feed (contract: admin_rebuild's `.superpowers/sdd/2026-12-15-storefront/contract-feed.md`). The product route gets a `ProductRecord` (SerializedProduct + collections), picks Warped by collection, and hands the templates the product WITHOUT `collections` (they would relabel "Part of the … Collection"). With `admin`, photos come from `ADMIN_STORE_URL` (or `ADMIN_PHOTO_ORIGIN`), both added to `next.config.js` remotePatterns when set. With `admin` the cart is the browser's own (`context/AdminCartProvider.tsx`, rules in `lib/cart.ts`, checked by `scripts/verifyCart.ts`): localStorage `squarage_cart_v1` holds only `{version:1, lines:[{variantId, quantity}]}`, titles/prices/photos are resolved from the catalog, a line no longer for sale is dropped with a notice, `checkoutUrl` is `/checkout` (the page is a later task), and no request goes to Shopify. Server code imports `catalogApi` from `lib/catalogServer.ts` (`server-only`); client code from `lib/catalog.ts`. With `shopify` the cart and checkout are Shopify's, unchanged
- Buy SDK for products/collections/checkout (Cart API under the hood); raw GraphQL fetch for anything the SDK can't do — both use `SHOPIFY_API_VERSION`
- Catalog fetches request 250 items (SDK silently defaults to 20 — never call fetchAll bare)
- Cart persisted via localStorage (`shopify_checkout_id`); cleared on checkout handoff (Shopify mode; admin mode keeps `squarage_cart_v1` until a paid order clears it)
- Cart mutation failures throw and surface via `state.error` in CartDrawer
- Warped dimension drawings live in Shopify product media (filename contains "dimensions"); Mateo's live in the repo under `public/images/pose/dimensions/`
- **Mateo = 3 Shopify products, 1 page**: `mateo-pose`/`mateo-tabouret`/`mateo-diner` (Color-only variants, all in the `pose` collection) feed the unified `/products/mateo-chair` page — that handle is virtual (the old master product was deleted from Shopify 2026-07-23; never fetch it). Style/handle mapping lives in `lib/mateoProducts.ts`; catalog cards link to `/products/mateo-chair?style=…`; the real handles 308-redirect there (redirect must stay OUTSIDE the route's try/catch — it works by throwing)

### Shelf designer (`/collections/warped/designer`)
Rebuilt 2026-10-04 (`components/shelf/designer/`). The page before it is frozen at `/designer/classic` (`app/collections/warped/designer/classic/page.tsx`, tag `designer-v1`): do not maintain it, and delete it when Dylan says.

- **Layout of the page**: the render fills the space left of a 380px stack of floating cards (Shape, Layout, Size, Finish), one open at a time; on a phone the render is pinned on top and the cards scroll under it. Below the cards: Save, Load, Get Quote (a bar fixed to the bottom on a phone). Soft style throughout: rounded cards and pills, thin gray lines, no black rules.
- **The customer sets a shape, a layout, a size and a finish. Nothing else.** There is deliberately **no shelf or column counter** (Dylan: "it's auto-calculated and I don't want to confuse potential customers"); labs has the overrides.
  - **Layout** = Small books / Large books / Vinyl (`lib/warped/shelfStyles.ts`). It sets the shelf count from the height: the count whose even openings land in the layout's range, or between two counts the most shelves that keep its minimum. One is always picked. Picking Vinyl deepens the shelf to 13″; a shelf too short for a layout grows to the least height it needs.
  - **Columns** follow the size (`lib/warped/autoColumns.ts`): a bay for about every 15″ of width on a flat shelf; a corner counts both walls (4 on 81″, +1 per 12″, 3 at 69″ or less).
  - Both rules are labs' files, copied verbatim, so labs resolves a quote to the same counts. Quotes and saves carry `shelfStyle` and `autoColumns`.
- **Each shape opens on its own default** (`SHAPE_DEFAULTS` in `useDesign.ts`): Standard 74 × 75 × 12 large books (the page's opening design), Console 48 × 32 × 14 vinyl, Corner 45 × 36 × 24 small books. Switching shape loads that default.
- **Every change goes through `commit`** in `useDesign.ts`: inside the shape's limits (`fitToRanges`), then columns for the size, then shelves for the layout. Derived values (wave, overhangs, column angle) come from `lib/warped/derivedParams.ts`, labs' formulas.
- **A saved design or preset opens exactly as saved** (`designFromSaved`). One from before layouts takes the layout that leaves its height and shelves as they are; its columns re-fit when its width next changes. `?design=<preset id without "preset-">` still opens on a preset.
- **Measurements are always on** (`RenderedShelfView`'s `dimensionUnit` + `DimensionOverlay`): dashed lines for width, height, depth (width and length on a corner) and the clear height of each opening, plain text labels, in or cm. The round dot at a line's end drags to resize (whole inches, arrow keys too); the sweep pauses while dragging. Size fields also take typed values ("34.5", "34 1/2").
- **The floor** (`ShelfFloor`, the viewer's opt-in `floor` prop): labs' shadow floor made small, a soft oval a little past the footprint in the page's colour. Its two fades are in the shader: out from the centre, and towards every canvas edge so nothing can cut it off. On in the designer, on `/custom` and on the Warped collection's custom card.
- **Save / Load** are two buttons above Get Quote, each opening a `Dialog` (name the design; pick or delete a saved one). They are kept out of the cards on purpose: they are not a design step.
- **Get Quote is one page** (`QuoteSheet`): the green sheet slides in with Name, Email, Design name (optional), Notes (optional), Submit, then Thank You and the receipt. Same `/api/quote` request and Meta Lead event as before; an unnamed design is sent as e.g. "Standard 74 x 75 x 12". A phone gets the form alone (no second WebGL canvas).
- **Sizes are whole inches; cm is a read-out.** Product pages link in through `designerLinkForProduct(handle)`. No newsletter popup on the designer or `/classic` (`EmailCaptureContext`).

### Warped console + shared custom designs
- **Console** = the flat shelf with `ShelfParams.consoleTop` (first and last columns full height with the top slotted in, inner columns stopping under it; with two columns or fewer it is the standard shelf). In the designer it is `DesignParams.isConsole`: the toggle swaps whole defaults entering or leaving it (48 × 26 × 14), height runs from 16" and depth to 20" (`rangesFor`, labs' `warpedShelfRanges`), and the spec cell shows Surface Height (`consoleSurfaceHeight`). Derived values still come from WASM `computeDerivedParams({ isCorner: false })` — it has no input clamps, so no Rust rebuild. It saves as `shelfType: 'flat'` + `variant: 'console'` + `collection: 'warped'` (what labs' importer needs); saved designs without a `variant` predate it and load by `shelfType`. `/api/quote` takes an optional `specs.variant`.
- **Moved middle shelf**: `ShelfParams.middleShelfShift` (three shelves only, held `MIN_SHELF_GAP` from either neighbour by `lib/warped/shelfLayout.ts`) moves the middle shelf off centre. Only shared designs set it, from labs; the designer has no control for it and never passes it. `/custom/[token]` reads the two openings with `shelfSpacings` and shows Top / Bottom Shelf Height when they differ.
- **Geometry sync rule**: labs cuts the parts, so labs' flat geometry is the truth. To re-sync: write a baseline with `scripts/verifyShelfGeometry.ts`, copy the three geometry files listed under `components/shelf/` and `lib/warped/` above (and `lib/warped/shelfStyles.ts` / `autoColumns.ts` verbatim when labs changed them), `check` the baseline (it prints what moved), then run `scripts/verifyConsoleGeometry.ts`. The 2026-09-20 sync moved front edges by up to 0.12" (0.39" near a rounded end: labs' quadratic end ghost points) and nothing else. The WASM thumbnails still use the old ghost points (sub-pixel at tile size).
- **`/custom/[token]`** (a link with top-level `checkout: 'site'` has null `checkoutUrl`s and pays on `/checkout`; `payAction` decides, and ignores any Shopify address on such a link): labs (labs.squarage.com) owns the data — Dylan shares a design from its /design page with a customer name, price, optional shipping and notes, and labs creates a Shopify **draft order** (custom line item, discounts off). This site has no database and no Admin token: the server page calls `fetchSharedDesign` (labs' `GET /api/public/shares/[token]`, `cache: 'no-store'`, 8 s timeout, zod-bounded) and renders `SharedDesignView`; `not_found` → `notFound()` (outside any try/catch), `unavailable` → a try-again message. The payload carries **resolved** render params (never recompute amplitude or offsets here: the WASM ranges differ from labs'). A link carries one or more **options** (contract v2: `SharedDesign.options[]`, each with its own design, price, shipping, `checkoutUrl` and labs' `svgPreview`; name, email and notes belong to the link; `fetchSharedDesign` also accepts the old single-design v1 and normalises it). With more than one: option buttons over the viewer's top left (wireframes through `<img>` data URIs, never injected as markup), `ShelfViewer` keyed by option so each opens at its own angle, the numbers / title / price follow the pick, the pay box is headed "Option N selected", and `?option=N` (server `searchParams` → `initialOption`, then `history.replaceState`) keeps the pick. Option numbers are permanent; a paid link arrives with only the bought option. Layout: the viewer alone in the centre; the right column is a title bar (`SHARED_PRODUCT_NAMES[variant]` + "prepared for" + the name, the page's one `<h1>`, the customer's email under it; a `<p>` copy leads the mobile column) over the notes; the left column's Dimensions box runs Width, (Length,) Depth, then Height — or Surface Height + Column Height on a console — then, after a gap, Shelf Height / Shelf Width, labs' centre-to-centre Measurements (no width on a corner). Place Order fires `InitiateCheckout` then goes to the draft order's `invoiceUrl`; a paid share shows "Paid. Thank you." and one without a checkout points to /contact. The page sets its own canonical (the `/custom` layout's would be wrong), is noindex, is deliberately absent from `app/sitemap.ts`, and the email popup is suppressed on it (`EmailCaptureContext`: the welcome code is a discount against a quote).
- **Invoice links** (2026-10-07): the same route carries a second kind of share, an **invoice** for materials Dylan bought for a customer (the first: ten sheets of Baltic Birch for a school). Labs sends it on the same v2 contract as a link with one option whose design is `{ collection: 'materials', variant: 'materials', title, items[{ description, quantity, unitCents }], sheet | null }` and whose shipping mode is `none` when nothing ships (`fixed` otherwise). `parseSharedPayload` refuses a link mixing an invoice with shelf options, so `classifyShare` narrows once in `page.tsx`: `SharedInvoiceView` for an invoice, `SharedDesignView` (typed on `SharedShelfLink`) for the rest. The invoice page keeps the grid: the Order lines (quantity × unit, line total, cents always) and the Sheet's size on the left, `RenderedSheetView` in the middle (a stack of `sheet.count` sheets built with `buildFlatShelfGeo`'s straight edges, Birch faces and ply edges, on the floor, no measurements), the title bar ("Baltic Birch Plywood prepared for …", the one `<h1>`) and notes on the right, Subtotal / Delivery / Tax "At checkout" and **Pay Now** (the mobile bar `Pay Now · $692.16`). Tax is Shopify's: every draft line is taxable and, with nothing to ship, the checkout asks for a billing address and taxes from it. Metadata reads "Your Order" for an invoice.

### Meta Pixel + Conversions API
- `marketing` consent is opt-out (2026-07-27): pixel + CAPI fire by default, client and server; only an explicit banner/preferences rejection blocks them
- Every event goes out on BOTH channels (browser `fbq` + CAPI) sharing one `eventID` for dedupe — never fire one channel without the other
- Events: PageView (MetaPixel), ViewContent (product templates), AddToCart (CartContext), InitiateCheckout (CartSummary), Contact + Lead (contact/quote API routes, hashed email)
- Purchase in Shopify mode is NOT tracked here (Shopify tracks it; connect the pixel in Shopify admin). Admin mode: see the website checkout bullet

### SEO / Social share images
- Canonical host `https://www.squarage.com`; apex redirects to www
- `app/sitemap.ts` (static routes + Shopify products) and `app/robots.ts` — add new routes to the sitemap. The three Mateo product handles are filtered out (they redirect); `/products/mateo-chair` is a static entry
- OG crops in `public/images/og/` (all 1200×630 unless noted):
  - `home.jpg` — Posé poolside hero crop (homepage, contact, custom, customer-service)
  - `products.jpg` — orange Mateo chair at the LA River (Posé homepage tile source)
  - `pose.jpg` + `mateo-chair.jpg` — same 1200×1200 square bottom-anchored crop of gallery photo 1; `mateo-chair.jpg` is special-cased in `app/products/[handle]/page.tsx` generateMetadata (all other products use their first Shopify image)
  - `tiled.jpg` — Carro rainbow tables; `warped.jpg` = `designer.jpg` — homepage wavy-shelf hero
- Generate crops with sharp from node_modules (`node -e "require('sharp')(...).extract(...).resize(...)"`) — macOS `sips --cropOffset` fails silently and squishes instead of cropping
- JSON-LD in `components/StructuredData.tsx`; product pages keep exactly one `<h1>`

### Posé Chair Rendering (R3F, no WASM)
- Pure-TS parametric geometry in `components/chair/ChairVisualizer/geometry.ts` — closed-polygon outlines for sideFrame×2, crosspieces, seat + back slats
- `ChairMeshes.tsx` extrudes via `buildClosedPolygonGeo` (lives in `components/shelf/RenderedShelfView/buildExtrudedGeometry.ts`); colored finishes tint over Birch roughness/normal maps (`useColorChairMaterial`) so grain reads through paint; `ChairFloor` = shadow disc with radial alpha fade; `CameraOrbitingLight` keeps the key light screen-fixed during orbit; `BoomerangCamera` (in shelf/) takes `autoRotate`/`autoRotateSpeed`; wood textures are `.webp` color/roughness + `.png` normal, shared with shelves via `useWoodMaterial`/`useEdgeMaterial`
- Used on: `/collections/pose` variant stack (3 chairs) and `/products/mateo-chair` (morphing between presets via `useChairMorph`; the page mounts exactly ONE canvas, slotted into the mobile or desktop layout branch by matchMedia — never render the chair in both CSS-toggled branches)
- The 5-chair orbit scene `HeroChairTrio.tsx` is no longer mounted anywhere (hero is a static photo since 2026-07-20)
- **Geometry lifecycle (2026-07-21 crash fix)**: the morph regenerates every BufferGeometry per animation frame, so `ChairMeshes`/`FlatShelfMeshes`/`CornerShelfMeshes` dispose superseded sets in an effect cleanup — R3F never disposes `geometry=` props and WebGL buffers aren't GC'd; removing that cleanup re-introduces the iOS OOM crash. Verify with dev-only `__chairGL.info.memory.geometries` (must stay flat across style switches)
- Canvas hygiene: dpr capped `[1, 2]`; frameloop flips to `'never'` while offscreen/tab-hidden (IntersectionObserver + visibilitychange in both `RenderedChairView` and `RenderedShelfView`); wood/edge textures load per finish on demand (`loadFinishTextures`/`loadEdgeTexture`), color-finish chairs pull only the Birch set, `/textures/mobile/` has 1024px variants of everything incl. `*_edge.webp`, and the designer idle-warms all finishes via `preloadAllTextures()`/`preloadAllEdgeTextures()`

### Cookie Consent
- CookieConsentContext manages consent; opt-out model — everything granted by default, tracking stops on explicit rejection (US audience; GDPR opt-in needed before selling into the EU)
- No banner (retired 2026-07-27, `CookieBanner.tsx` kept unmounted): disclosure lives in the privacy policy (`public/policies/privacy-policy.md`, names GA/Clarity/Meta Pixel + hashed-email form events), opt-out via the footer "Cookie Preferences" → ManageCookiesModal
- See COOKIE_CONSENT_DOCUMENTATION.md
