---
name: changelog
description: Running log of significant changes to the Squarage site, newest first. Use to understand recent history, why something changed, or what shipped when.
---

# Changelog

## 2026-12-22 — Privacy policy, admin mode: the shipping service and the email service

On `storefront` (not shipped). Admin mode only; with the switch unset the policy is byte for byte the file.

- The privacy policy's paragraph on who gets delivery details now also names "the shipping service we buy labels through" and says order updates go through an email service that receives the email address. The words are Dylan's. The file in `public/policies/` does not change: `policyText` (`lib/storeWording.ts`) swaps the sentence, for the page and for the policy's own address.

## 2026-12-22 — Checkout: a changed address is always asked

On `storefront` (not shipped). Admin mode only. Seen on Production the morning the site went live on admin and Stripe.

- **The bug**: Austin priced, then the address changed to Los Angeles field by field. Each field left posted the address as it stood (`Los Angeles, CA 78701`), admin answered "no rates" and ended the session, and the page said "We couldn't price shipping to this address." with the form and Pay gone. The finished address, left while that post was out, was never asked until a field was touched again.
- **Where it was lost**: the queued ask ran in the same breath as the answer, before the page had drawn it. The guard (`canPostAddress`) read the drawn state, still `working`, with the form already dropped, and turned the ask away. Nothing else asks after "no rates": no form loads until an address prices.
- **The fix**: every ask goes through `createAddressAsks`. The form is read again after every answer. The dropped form is told by its own ref. An address is asked only when its fields are left or the customer has paused about a second (it was 600 ms after a keystroke, or any field left). An open State list starts no pause; a state chosen on it does. Half of a change can still go out after a pause (admin then ends the session); it is recovered by itself, never left.
- An edit back to the priced address while a retry waited left the page on "Finding delivery options..." for ever. The edit now owes its ask. A press on Pay makes an ask the gate still holds. The "no rates" sentence is said for the address in the form only.
- Checks: the asks in their real order in `scripts/verifyCheckoutPage.ts` (ask A, change to B while A is out, A answers "no rates", priced, a failure or a replaced session, B is asked once).

## 2026-12-22 — Review round: pay on site and admin's host

On `storefront` (not shipped). Admin mode only.

- **A regex lookbehind stopped the checkout on Safari before 16.4** (`lib/orderReceipt.ts`): such a browser refuses the whole script, so `/checkout`, `/pay/<token>` and the done page never started. The clearing words are now a list. `scripts/verifyOldSafari.ts` fails if such a pattern returns.
- `/pay/<token>` has the checkout's error page. An order the office changed while the page was open says "Your order changed."
- The done page offers "View your order" only for a bank payment made in that tab.
- `/media/<id>`: an id the catalog does not name is asked for 20 times a minute per visitor.
- A photo has one address (`/media/<id>`, lower case, no query). A pickup's page asks for the email alone, and a changed order reads one way.
- A pickup whose typed amount admin charges as a line of the session (`shipping.asLine`, with Stripe working the tax out) can be paid: the pay rule and the Subtotal row read it.

## 2026-12-22 — Admin's host never reaches a browser

On `storefront` (not shipped). Dylan: "i dont want anyone to even see admin.squarage.com even exsits". Admin mode only; details in the architecture skill, "Admin's host".

- **Product photos** that live on admin are shown from `/media/<id>` on this site. The site's server fetches them. Pages, the catalog the browser reads, share images and structured data hold no address of admin.
- **The welcome popup** posts to `/api/subscribe` on this site, and the server relays it. The browser holds no key.
- **The order emails' wordmark** is at `/images/email/wordmark.png`, so admin can point its emails at www.
- A pickup the office typed a charge for is paid and shown with that charge (the pay page and the receipt).
- With the switch unset both routes are 404 and the popup posts as it always did. Check: `scripts/verifyAdminHost.ts`.

## 2026-12-21 — Pay on site: an office order is paid on /pay/<token>

On `storefront` (not shipped). Dylan: "payments should all be made on squarage.com". Admin mode only; details in the architecture skill, "Pay on site".

- **`/pay/<token>`** pays one order typed in the office in the checkout's own design: the order's lines, no cart, no Deliver / Pick up choice, no discount box. A delivered order asks for the email, a name and the address and gets the order's one delivery option; a pickup asks for the email only. With the switch unset the page redirects to `/products`.
- **A tax typed in the office** is a line of Stripe's session, so the pay rule adds it and the rows show it as Tax. **A paid order** opens its receipt; **a payment being confirmed** opens the done page.
- **A bank payment** is not paid for days. The done page and the receipt say "We are waiting for your bank." in plain words, never "is confirmed", and the Purchase is sent only once admin says paid (as a link's: "Custom order").
- **The token is a bearer**: the page has every privacy rule of `/custom/<token>`, and storage holds only a stamp.
- Not proven: bank debit in the site's card form (needs admin's side). Check: `scripts/verifyOrderCheckout.ts`; the dev mock serves one made-up order per shape.

## 2026-12-21 — The corrective round (after the fix wave's re-review and a live proof)

On `storefront` (not shipped). Six items, all admin mode; details in the architecture skill, "The corrective round".

- **Pay no longer goes off when a code is applied or removed after the card is typed.** Stripe.js answers the code call with a session that says `canConfirm: false`, after its change events have said `true`; the page now holds the card form's live session after every code call. Seen on the sandbox: card, Apply, Pay on at the discounted total; Remove, Pay on at the full total.
- **A reload on Pick up** takes the name from the start answer's `contact` when admin sends one (it does not yet). **Google's `purchase`** keeps its item names for a cart's order paid by card on the page (the kind rides in the paid-here note). **The paid code** is read before the confirm and cannot throw. **The kept Deliver / Pick up word** is used only with a stored checkout id and removed when the first start is not ok. **`aria-describedby`** names the hint only while it shows.

## 2026-12-21 — The final fix wave (after the whole-branch review)

On `storefront` (not shipped). Fourteen items from five final reviews; details in the architecture skill, "The final fix wave".

- **With the switch unset the site is exactly what is live again**: the Mateo colour match is `===` (Rosé stays "Unavailable" until the switch; ruled), `/custom/<token>` has no `pageshow` listener, a link that says `checkout: 'site'` has no checkout unless the site is in admin mode.
- **Privacy, admin mode**: the Meta browser pixel never loads on a checkout or order page (the relay still sends); token pages get `Referrer-Policy: origin` and `X-Robots-Tag` as response headers; Google's `purchase` sends "Custom order" for anything not known to be a cart's order; `.gitignore` ignores every `.env*`.
- **Checkout**: the Deliver / Pick up word is kept for the tab, so a reload of a Pick up checkout keeps its session and its discount; "Press Apply to use this code." under an unapplied code; the popup's spent code is removed after a card order paid with it; a failed delivery switch no longer strands "Finding delivery options."; "closed" with no token forgets the stored checkout; the shipping call waits 12 s (browser 15 s).
- **Receipt**: an office order of up to 300 lines and a state typed in full loads; no "Shipping Free" on an order not paid yet.
- **`dev:storefront`** refuses an address from the shell that is not this machine's unless `LOCAL_ALLOW_REMOTE_ORIGIN=1`.

## 2026-12-21 — Checkout: discount codes (admin mode)

On `storefront` (not shipped). The last feature before go-live; admin makes the codes at Stripe.

- **A "Discount code" box above the totals of a cart's checkout**, never a link's. Apply and Remove are Stripe.js's own calls, made in the page's one queue, so Pay is refused while one is out. The typed string goes to Stripe.js and nowhere else; the browser sends no price and no discount amount. Words: "Code applied.", "That code doesn't work." (any refusal), "We could not check that code. Try again.", "We could not remove the code. Try again."
- **A session that takes no codes** (one made before admin allowed them: Stripe.js throws) reads as a refusal, "That code doesn't work."; the box is still drawn. Only that throw does: an `IntegrationError` whose message names `allow_promotion_codes` (`thrownDiscountAnswer`). Any other throw, that class's others included, reads "We could not check that code. Try again." and forgets nothing.
- **A "Discount" row**, a negative amount above Shipping, from Stripe's figure on the checkout page and from admin's `discountCents` on the done page and `/order/<token>` (`amountRows`, `lib/orderReceipt.ts`).
- **The pay rule knows a discount**: pre-tax = subtotal - Stripe's discount + the drawn offer, 0 <= discount <= subtotal, the session's subtotal equal to ours, never a discount on a link. A discount that changed between the press and the start call stops Pay once.
- **The code is remembered in the page's memory only**, with the session it was applied on. Stripe keeps a code through every update of one session; a session admin replaces starts without one, so the page applies it again there, once, with Pay waiting (`settleCode`: one decision, one effect).
- **Review round 1 (same day).** A code the customer applied is on the session Stripe will charge, or the page says it is not: never silence. (1) An Apply or Remove queued behind a start call that replaces the session ran on the old session's object and the code was remembered under the new secret; now the call remembers the secret of the object it was made on, and no call of the box is made while another call of the queue is out (Apply and Remove are off). (2) A refused re-apply, and a code Stripe took off at the Pay press or dropped, clear the field ("That code doesn't work."); the code is never put back. (3) A re-apply that got no answer keeps Pay off with "We could not check that code. Try again." beside it; the box holds the code with Apply and Remove, and the page never tries again by itself. A code counts as lost only when no call is out, and the line under the box goes when the session names the code again. (4) The box's decisions are pure steps (`mayChangeCode`, `runCodeCall`, `afterCodeCall`, `settleCode`) that the checks run in their real order with the real turn chain.
- **A code refused at the Pay press** (Stripe charges nothing and takes the discount off the session) is not a card decline: the session is read again, the code forgotten, "That code doesn't work. The total changed. Check it, then pay.", a fresh press.
- **The box starts with the popup's stored code or a code from the address**: `#discount=<code>` (the welcome email's form: a fragment reaches no server, no Referer and no page data) or `?discount=<code>` (older emails). Nothing is applied until Apply is pressed. Either form is taken off the address by a script in the document's head, before React and so before any analytics tool exists (and again on `popstate` and `hashchange`, as the first capture listeners, for a fragment that changes with no page load); `safeAnalyticsAddress` takes it out as well. The arrived code waits in `sessionStorage` (`squarage_discount_arrival`, this tab) until a code is applied. With the switch unset the script is not rendered.
- **Purchase** is unchanged: the value is admin's total (what was paid); no code, coupon or discount key in any event.
- **Policies (G16)**: a policy asked for by its own address (`/policies/<name>.md`) now answers with admin mode's wording too (a rewrite to `/api/policy/<name>`, built for the five files). The files and Shopify mode are unchanged.
- The dev mock gains `paid-discount`.

## 2026-12-20 — The order page is a receipt, with the tracker (admin mode)

On `storefront` (not shipped). The website's side of admin's orders redesign; it ships together with admin's (an unpaid order's link is a 404 until the site asks the new way).

- **`/order/<token>` reads as a receipt**: number and day placed, the tracker (admin's steps as sent; done, current, not yet), tracking under it, lines, amounts, the payment in words ("Paid Dec 5, 2026 in cash", "Refunded $X", "Refunded in full"), where it goes ("Delivery to City, ST", "Local delivery to City, ST", "Pickup"). A cancelled or refunded order says so and has no tracker.
- **An order that is not paid has a page** (an office order): "Not paid yet.", "Total due", "Questions? Reply to your order email.", no pay button. Only the order page asks admin for such orders (`X-Store-Order-Version: 2`); the done page and the purchase event cannot hold one.
- **The order number is written `#0102`** on the order page and the done page; analytics ids are unchanged.
- **The done page's line under the heading** reads from admin's steps when they come ("Order placed. Next: In production."). Nothing else on the done page changed.
- An answer from before the redesign draws the short way, with no tracker. The dev mock serves one made-up order per shape.
- After the review: the done page says where the order goes in the receipt's words ("Delivery to City, ST", "Pickup"; "Pick up in Los Angeles" is gone from the pages that show an order), a cancelled or refunded order's done page is headed "Order #0102" with "This order was cancelled." / "This order was refunded." instead of "is confirmed.", no Purchase is sent for an order whose payment says unpaid, a day must exist on the calendar, and the tracker's list says its role for Safari.

## 2026-12-20 — Checkout: after the sandbox proof (admin mode)

On `storefront` (not shipped). Thirteen sandbox orders were paid through the pages; these are what they and the last re-review found.

- **A cart's paid lines leave the cart on the checkout page**, the moment Stripe's confirm succeeds, before the page leaves (a done tab closed in its first second left a bought cart). Only what was paid for: a line added in another tab meanwhile stays. The done page still empties after a redirect's return.
- **A confirm error that is not a card decline asks admin first.** When only Stripe's answer was lost the page showed its connection line with Pay on beside a paid session. Read from the error's code (`paymentFailed` is the card's), never its words.
- **The done page does not believe "open" after a payment its tab saw made.** Admin remembers Stripe's word for about five seconds, so the ask above could make a paid customer's done page bounce to an emptied cart. Seen and fixed in the same round (the `squarage_paid_here` note, written by the one exit every way to the done page takes, `leaveForDone`).
- **Email**: Stripe's object keeps the email itself (no request), so the page hands a valid email over whenever the form does not hold it and the customer is not in the field. Autofill started from another field never blurs the email: Pay stayed off. A refused press now points at the email in that case, and its red line goes once a press would say something else.
- "We could not update your order. Try again." no longer stands beside an enabled Pay (a send whose answer was lost had landed), and a return to the tab retries by itself once the page's own repair has given up.
- New words: "We could not save your email. Check it and try again." (only after three sends that did not take; not produced with any real address).

## 2026-12-17 — Checkout: after the review of the order controls (admin mode)

On `storefront` (not shipped). The review's one Important finding and its small items.

- **The card form's total is checked against the page.** Pay is off ("Updating your order.") unless the session's pre-tax amount is the subtotal of the lines shown plus the delivery offer drawn. Before, a start call that ran outside Stripe's wrapper could leave the form holding the total for the old lines while the page showed the new ones.
- **One session update at a time, for every path**: the start, the address, the email, the delivery choice and the restarts take turns. The start call's limit is 15 s (was 20 s, the same as the SDK's own limit).
- **A form that did not read the session is made to** (one no-op update), and a total that still disagrees is repaired on its own: read again, send the order again, then say so with Try again.
- **An edit keeps the delivery choice** where the same kind and name is still offered ("Delivery was priced again."); otherwise the first offer and "Check your delivery choice."
- **An edit that replaces the session** says "Enter your card again. Your order changed." by the payment box to a customer who had typed a card, and a quantity the carriers will not rate says so instead of blaming the address.
- Small: status calls send the visitor's address to admin; a confirm that throws asks admin before saying anything; an error page for the checkout; a forced address post is no longer lost behind another; a stopped press posts this form's address again; the done page empties the cart as soon as admin says "confirming"; a link's page no longer reads the stored cart.
- After the re-review: a session call that never comes back is given up after 25 s (the page no longer waits behind it until a reload; Pay stays off until the form has read the session again), the browser's own calls are aborted at 20 s and 12 s, and the three money guards (the reread after a fallback, the unread gate, the question to admin after a confirm that throws) live in `lib/checkoutPage.ts` and are checked with fakes. A forced resend gets its second try; "Delivery was priced again." is said only when it was.
- Last small round: Pay also needs the session's own email to be the one on screen (admin takes the order's email from the session; "Updating your email." meanwhile, and the page sends it again by itself); a delivery pick's error line goes when the drawn option changes; "Check your delivery choice." when the option drawn is not the one last picked; the browser's start call ends at 18 s.
- **A rule to keep**: the done page empties the cart on admin's `confirming`, which means Stripe's session is complete. That is "paid" only while no later-settling payment method is offered. Before switching one on in Stripe's Dashboard, change the done page.
- Not seen with a real payment (a proof run does that): the SDK's behaviour when two updates overlap and at its 20 s limit, a typed card surviving an edit, the card line, a link's checkout.

## 2026-12-17 — Dylan's first notes on the checkout (admin mode)

On `storefront` (not shipped). Four changes, all in admin mode only; Shopify mode is as before.

- **The cart's minus removes at 1** (`minusAt`, `lib/cart.ts`; "Remove item" for assistive tech). The X stays. One constant in `components/CartItem.tsx` (`MINUS_REMOVES_AT_ONE`) would turn it on for Shopify too.
- **Quantity and remove on the checkout's Your order panel** (a cart's checkout, never a link's). A press changes the one browser cart at once and goes out by the page's existing cart sync (the start call with the stored checkout id), one call after 400 ms of quiet. Admin updates the open Stripe session in place and prices the delivery again in the same call, so the typed card, contact and address stay. Until the answer, Pay is refused with "Updating your order." at both looks of the press, the totals read "Updating" and no delivery offer shows. A failed update puts the counts back and says so in the panel. The answer of a call never undoes a press made while it was out (`cartAfterStart`'s `sent`). The rules are pure in `lib/checkoutPage.ts` (`orderSettled`, `summaryLines`, `rowsWhileOrderUpdates`, `cartPutBack`, `mayUpdateOrder`, `repriceAfterEdit`, `choiceMoved`).
- **Photos on the done page and `/order/<token>`**: one component (`OrderLines`, `components/checkout/parts.tsx`) draws the lines in all three places. An order's line has no variant id, so the server hands the pages the photo origins (`photoOrigins()`, `lib/checkoutServer.ts`) and a line on one of them is drawn as a product photo. A line with no picture has no picture box.
- **Placeholders while loading** (`components/checkout/skeleton.tsx`): the checkout's own two columns as pale pulsing shapes with the headings in their final places, "Loading your checkout" for screen readers, no pulse with reduced motion; the same on the done page while it confirms. `/order/<token>` is rendered whole by the server and has none.
- Checked: `scripts/verifyCheckoutPage.ts`, `verifyCart.ts`, `verifyLinkCheckout.ts`, both builds; in a headless browser at 1440 and 390 wide against local admin and Stripe's test mode, up to the card fields. Nothing was typed into Stripe's fields and nothing was paid.

## 2026-12-17 — A custom link pays on /checkout (admin mode)

On `storefront` (not shipped). `/checkout?link=<token>&option=<n>`, where a link with `checkout: 'site'` sends Place Order and Pay Now, is now that link's checkout: the same page and Stripe card fields, the start call sends `{ link: { token, option } }` with `delivery: 'ship'`, and admin's `shipping.mode` decides the address step (calculated, fixed, free, or pickup for an invoice with no delivery). The cart is never read, shown or cleared; a link's stored record is its own and holds a hash of the token, never the token; the done page empties the cart only for a cart's order. A link that is not available, malformed or paid has its own plain pages. Shopify mode is as before.

## 2026-12-16 — The website checkout (admin mode)

On `storefront` (not shipped). `/checkout` (Stripe's card fields in the site's own page), `/checkout/done`, `/order/[token]`, three server routes under `/api/checkout`, and one new dependency, `@stripe/stripe-js` (pure loader). Also, in admin mode only: `Permissions-Policy` allows `payment` for Stripe's frames on `/checkout` only; a scrubber keeps status tokens and a custom link's token out of Meta and GA (addresses and referrers), Clarity is not loaded on checkout and order pages, the pixel is off on token pages, and exits from token pages are full page loads. Fix round 1 (2026-12-16): Pay confirms only an order the customer has seen, the cart changing under the page re-runs start, shipping failures are shown and retried, and the Shopify-mode site is exactly as before (checked against `ee08c5a`: same script tags, same header). Pay Now on a link page leaves by a full page load and is re-enabled after Back (both modes).

## 2026-12-15 — The cart in admin mode lives in the browser

On `storefront` (not shipped). With `NEXT_PUBLIC_CATALOG_SOURCE=admin`, `CartProvider` renders `AdminCartProvider` instead of the Shopify cart; `useCart()` and the line shape the drawer reads are the same. localStorage `squarage_cart_v1` holds only variant ids and quantities (1 to 99); the drawer shows each line resolved against the catalog, drops a line no longer for sale with "Something in your cart is no longer available. We took it out.", keeps stored lines and shows the error when the catalog cannot be read, and follows other tabs. Checkout URL is `/checkout` (page not built yet); the cart is cleared only by `clearCart()`. The product pages say "Secure checkout" without Shopify's name. The rules are pure in `lib/cart.ts` (`scripts/verifyCart.ts`). Also fixed: `import 'server-only'` had broken every build because client components reached the feed reader; server code now imports `catalogApi` from `lib/catalogServer.ts`. With `shopify` nothing changes.

## 2026-12-15 — Product data behind a switch: Shopify or the new admin

The studio is leaving Shopify for its own admin app. First step, on the local branch `storefront` (not shipped): where product data comes from is now a switch, so the site can run exactly as before or read admin's store feed.

- **`NEXT_PUBLIC_CATALOG_SOURCE`**: `shopify` (default, unset) or `admin`, one name for server and browser, inlined at build. Every catalog read goes through `lib/catalog.ts` (`catalogApi`); with `shopify` each makes the same Shopify call as before (`lib/shopify.ts` is untouched). That is the rollback.
- **Admin's feed** (`GET <ADMIN_STORE_URL>/api/store/catalog`, bearer `ADMIN_STORE_SECRET`, server only): checked for shape and adapted by the pure `lib/storeFeed.ts` to the `SerializedProduct` the pages read, with a legacy `altText` (`dimensions`, option values, alt) so the pages' image rules work unchanged. `lib/storeFeedServer.ts` (`server-only`) caches it 60 s, keeps the last good feed when admin fails, holds off 30 s after a failure and logs `[store-feed]`. The browser reads `/api/catalog`, never admin, and refreshes it after a minute.
- **Local test run**: `npx tsx scripts/mockStoreFeed.ts` (sample feed on 127.0.0.1:3199) and `ADMIN_STORE_URL=http://127.0.0.1:3199 npm run dev:storefront`, which also blanks the Meta pixel id, the CAPI token and the GA id so nothing real is sent. An explicitly empty `NEXT_PUBLIC_GA_MEASUREMENT_ID` turns GA and Clarity off.
- **Photos**: `next.config.js` allows `ADMIN_STORE_URL` and `ADMIN_PHOTO_ORIGIN` for `next/image` when set (a malformed one is ignored in Shopify mode).
- Checked: `scripts/verifyCatalogAdapter.ts` (the mapping table, the page rules, the shape check), lint, both builds; in a headless browser against the mock feed.

## 2026-11-07 — The shelf designer lives on the homepage

Dylan reopened the parked homepage project ("Tonight is that point in the future"). The three October versions (A swap, B feature band, C split row, on branch `homepage-redesign`) came back behind a Current · A · B · C pill at `/?v=`; he liked none of them and described a fourth, built live: today's layout kept, and `/custom`'s two sections folded in under "Want a Custom Piece?" in place of its Start Designing button. Three rounds of phone colours followed (yellow hero, then green lower band, then cream under the collections' yellow bar) before he dropped the title on phones altogether: "That's the one."

- **`CustomProjectSection`** is now: on desktop the green "Want a Custom Piece?" band (hidden on phones, where the hero stands alone under the collections' thin yellow bar) → `components/custom/DesignerHero` (Try Our Warped Shelf Designer, `BreathingShelf`, a green Start Designing that hovers blue; the whole block is one link to the designer) → `components/custom/MoreSpecificSection` (the workshop photo and "Need Something More Specific?" in white on yellow, green Get in Touch) → About Us.
- **`BreathingShelf`** (`components/shelf/`), from the October branch: the custom card's turn-and-grow loop as a standalone view that loads a screen early, animates only on screen and holds still for reduced motion. `CustomDesignCard` keeps its own copy for now.
- `/custom` and the nav's Custom link are unchanged. Versions A, B, C, the switcher and the `?v=` switch were deleted before shipping, so `/` is prerendered static again.
- Checked: `tsc`, lint, build (`/` static); in a browser at desktop and phone widths by Dylan. Not yet seen on a real phone.

## 2026-10-07 — Invoice links: a customer share for materials, with Pay Now

Dylan bought ten sheets of 12mm 4×8 Baltic Birch from Royal Plywood for the International School of Los Angeles (Sales Order 3283665: 10 × $63.36, a $45 handling charge, the supplier's 2% card fee of $13.56, $692.16 with no tax to Squarage) and needed to invoice the school with a pay link, at cost, with sales tax added. Rather than a new system, an **invoice** became the second kind of customer link on `/custom/[token]`, built with labs in the same pass (its changelog has that half).

- **The contract** (`lib/sharedDesign.ts`, still version 2): a link is a shelf link (one or more shelf options) or an invoice (one option whose design is `collection: 'materials'`: a title, the lines as description / quantity / unitCents, and the sheet to draw), with a `none` shipping mode when nothing ships. `parseSharedPayload` (`lib/sharedDesignServer.ts`, pure) refuses a link mixing the two, so `classifyShare` narrows once in the page. New `scripts/verifySharedContract.ts` (27 checks: the three link forms and what is refused).
- **`SharedInvoiceView`**: the Shelf Builder's grid again. Order lines (quantity × unit price and the line's total, cents always) and the Sheet's size on the left; the sheets in the middle; "Baltic Birch Plywood prepared for …" and the notes on the right; Subtotal, Tax "At checkout" and **Pay Now** (the phone's bar reads `Pay Now · $692.16`). Paid and no-checkout states as on a shelf link. Metadata reads "Your Order".
- **A stack of sheets** (`RenderedSheetView`, `SheetStackMeshes`): the shelf scene (canvas, environment, lights, floor, camera) around `count` slabs built with `buildFlatShelfGeo` and a straight edge, so they get the shelves' Birch faces, ply edges and grain scale; each sheet sits a little off the one below. No measurements. Geometries are disposed on change.
- **Shared parts** (`sharedViewParts.tsx`): the headings, rows, pay box and mobile bar the two pages share; the shelf page is otherwise as it was, typed on `SharedShelfLink`, and now stands its shelf on the slight floor (the 2026-10-04 floor commit had reached `/custom` and the collection card, not this page). The viewer's offscreen frameloop pause became `useCanvasPause` so both views use it.
- **Tax is Shopify's**: labs marks every draft line taxable and nothing requires shipping, so the checkout asks for a billing address and applies the rate for it. Nothing here hard-codes a rate.
- Checked: `tsc`, lint, build, the contract script; in a browser against local labs and the site's dev server, with the real database and Shopify: the invoice created in labs' new dialog, its public JSON, the customer page at 1440 and 390 wide (the stack, the lines, the bar), a shelf link unchanged, and the real Shopify checkout: Contact, Payment and Billing address with no shipping step, the three lines, and with the school's address typed as billing an estimated tax of $70.95 (10.25%, Los Angeles' rate) on $692.16, total $763.11. Nothing was paid; the draft was rebuilt afterwards.

## 2026-10-06 — Quote emails: a button into labs, and a confirmation for the customer

Dylan on the quote email: "I get an email with a really long string. It's just kind of frustrating … I would love to receive an email that just has a button at the bottom that says load into Squarage Labs." He had also assumed the customer got a "thanks, we'll be in touch" email; nobody did. Both fixed in one pass.

- **The studio's receipt** keeps the specs, the customer and their message, and swaps the JSON block for a green **Load into Squarage Labs** button. Its link is labs' `/design?import=<design>`: the designer's saved-design object (the shape labs' Import button already reads) as url-safe base64 of compact JSON, built on `LABS_API_URL`. Labs decodes it, loads the design into its editor unsaved and opens the save box under the design's name; its sign-in now carries the link through (`callbackUrl`). Without `LABS_API_URL` the raw design data is kept, so nothing is lost.
- **The customer's confirmation**: same Zoho account, the studio as reply-to, sent best-effort after the studio's copy so the request succeeds on that alone. It greets by first name and gives the design's name, type, size and finish, and that the studio will be in touch. It never carries the labs link, the design data or the free-text message: the form is public, and echoing typed text to a typed-in address would make the site a relay for anyone.
- Both emails are built in `lib/quoteEmails.ts`, pure, checked by `scripts/verifyQuoteEmails.ts` (50 checks). The quote sheet and the classic designer's quote flow both post through the same route.

## 2026-10-04 — Shelf designer redesigned

The larger redesign from the review, built with Dylan giving notes live over one day. The old page is kept at `/collections/warped/designer/classic` (noindex, unlinked; tag `designer-v1`).

- **Look**: his first reaction to the rebuild was "too boxy... I hate the black lines dividing everything". It became rounded floating cards that open one at a time, thin gray lines, pills, the title centred over the render.
- **Measurements in the render**, always on: dashed lines with plain labels, and a dot at each line's end that drags to resize.
- **Layout (Small books / Large books / Vinyl) sets the shelf count** from the height; **the width sets the column count**. Both rules live in labs and are copied here (`lib/warped/shelfStyles.ts`, `autoColumns.ts`). They started as optional modes with counters beside them; by the end of the day Dylan removed the counters from this site altogether ("I don't want to confuse potential customers"). labs keeps auto / reset overrides.
- **Defaults per shape**, Dylan's: Standard 74 × 75 × 12 large books, Console 48 × 32 × 14 vinyl, Corner 45 × 36 × 24 small books.
- **labs' formulas** for wave and overhangs replace the WASM ones in the designer (`lib/warped/derivedParams.ts`): the two had drifted, so one imported quote was two slightly different shelves inside labs.
- **A slight shadow floor** under the shelf (labs' effect, made small, never clipped), also on `/custom` and the Warped collection's custom card.
- **Save and Load** moved out of the cards to two buttons above Get Quote; each opens a small pop-up.
- **Get Quote is one page**: name, email, optional design name and notes, Submit, then Thank You and the receipt. The four-step flow was "too many clicks".
- **Shared links** (`/custom/[token]`) draw their measurements too, and accept an optional height per row from labs (`rowHeights`; nothing sends it yet).
- Removed along the way: the Start From panel and prices in the designer, the fit sentence, the Dimensions toggle, the text around the layout options.
- Not built from the approved plan: a different layout per row / clicking a row (labs has the `rowHeights` plumbing), and a shareable design link.
- Checked: `tsc` and lint throughout; `scripts/verifyShelfGeometry.ts` IDENTICAL across the labs sync, `verifyConsoleGeometry.ts` 109; in a browser at 1440 and 390 wide: counts across sizes for all three shapes, save / load / delete, the quote form with the request stubbed (nothing sent), the floor on all three pages.

## 2026-10-04 — Shelf designer: six small fixes from the review

From the designer review (a Claude Doc: "Warped Shelf Designer: Review and Redesign Proposal"). These are its step 1, the changes worth making whatever happens with the larger redesign. No geometry, WASM or labs change.

- **Opens on Standard**, not Corner.
- **Shelf Opening and a fit line** in the summary, and above Get Quote on a phone: the clear gap between shelves and one plain sentence about it ("Fits books up to 9 in tall.", "Tall enough for 12 in records."). The gap used to be the unshown by-product of Height and Shelves. New `lib/warped/shelfFit.ts`.
- **cm works**: the arrows did nothing in cm because each value was converted, stepped and rounded back to the same inch. Sliders now always step in inches and only the read-out converts. Size, Surface Height and the opening follow the unit.
- **Presets are "Start From"**, with Our Designs and Saved tabs (was "Saved Designs" with Preset and Custom; on a phone the button reads Designs, was Load). The Short Standard preset shows its catalog price, $450, read from Shopify.
- **Only the Short Standard is priced, by Dylan's choice.** The other three catalog-named presets do not match their listings (Tall Standard 76 × 76 vs 75 × 75; Short Corner 47 × 31 vs 48 × 32; Tall Corner 75" and 6 shelves vs 70" and 7). Offered the choice, he kept the presets as they are, so they stay unpriced. The mapping is `PRESET_PRODUCT_HANDLES` in the new `lib/warped/catalogDesigns.ts`.
- **Warped product pages link to the designer** under Add to Cart and in the Dimensions note: "Customize this design" (opens the designer on that product through `?design=`) for the Short Standard, "Design your own" for the rest. They used to say custom sizes were on request and never mentioned the designer.
- **No newsletter popup over the designer.** It waits until the customer leaves the page.
- Checked: `tsc`, lint, production build. In Playwright against the dev server at 1440 and 390 wide: default shape, cm arrows up and down, the fit line across books, records and too-tight cases, the priced preset, `?design=short-corner`, the product links on three Warped pages and an unchanged Tiled page, and the popup held on the designer then shown on the next page (from a cleared dismissed flag).

## 2026-09-22 — Shared design page: the button reads Place Order

Dylan's wording: "Pay Now" became **Place Order** on `/custom/[token]` (desktop button, and the mobile bar's `Place Order · Option 2 · $2,400`). Older entries below still say Pay Now; it is the same button.

## 2026-09-21 — Shared designs can carry a moved middle shelf

In labs Dylan can now move the middle of three shelves up or down on a flat shelf (console or standard), trading height between the two openings. Customers cannot: **the public Shelf Builder has no control for it and its output is unchanged** (`scripts/verifyShelfGeometry.ts` byte-identical before and after).

- Re-synced from labs: `lib/warped/shelfLayout.ts` (`middleShelfShift`, `resolveMiddleShelfShift`, `shelfSpacings`; still minus labs' production helpers) and one line of `ShelfVisualizer/types.ts`. `geometry.ts` and `slotGeometry.ts` did not change: they already read shelf heights from `shelfLayout`, so the shelf's wave and the columns' slots follow on their own.
- `/custom/[token]`: the option's flat params carry `middleShelfShift` (labs sends it already held inside its limit; absent on older links, which default to 0) and `SharedDesignView` passes it to the viewer. The Dimensions box shows **Top Shelf Height** and **Bottom Shelf Height** in place of Shelf Height whenever the openings differ.
- `scripts/verifyConsoleGeometry.ts` gained the render checks for it (109 checks).

## 2026-09-21 — Shared design links carry several options

Dylan can now put more than one design on a customer's link (labs' Share dialog has an "Add to" picker; its changelog has that half). On `/custom/[token]`:

- **Option buttons** over the viewer's top left, labs' wireframe on each. Picking one swaps the shelf (the viewer is keyed by option, so a corner and a flat shelf each open at their own angle), the numbers, the title ("Warped Console prepared for …" follows the option's variant) and the price. The notes, the name and the email belong to the link and do not change. The pay box is headed **"Option 2 selected"** and the mobile bar reads `Pay Now · Option 2 · $2,400`; Pay Now opens that option's own Shopify checkout. With one option none of this appears and the page is as it was.
- **`?option=2`** opens on that option (labs links its draft orders this way) and the URL follows the pick through `history.replaceState`, so a refresh or a forwarded link keeps it.
- **Option numbers are permanent** on labs' side: if Option 1 is removed the other stays "Option 2". Once one option is paid, labs closes the rest and sends only what was bought, so the paid page has no option UI.
- **Wireframes are never injected as markup**: they render through `<img src="data:image/svg+xml…">`, where an SVG cannot run script. That is why `svgPreview` was kept out of the first contract and is fine in this one.
- **Contract v2** (`lib/sharedDesign.ts`: a link with `options[]`). `lib/sharedDesignServer.ts` still accepts v1 and normalises it to a one-option link, so nothing broke while the two sites deployed at different moments (this site shipped first). The v1 branch can go once no one remembers it.
- **Dimensions box** (Dylan): Width, (Length,) Depth first, then the heights — a console shows **Surface Height** and **Column Height** instead of one Height — then a gap and **Shelf Height / Shelf Width**, moved up from Layout because they read as dimensions.
- Checked in Playwright against local labs and real Shopify drafts: both options render and swap both ways, the URL persists across reload, a one-option link shows no option UI, mobile, and marking one option paid closed the other (its draft deleted in Shopify) and turned the page to "Paid. Thank you."

## 2026-09-20 — Console in the Shelf Builder, and customer links for custom designs

Two pieces of work, built together with labs (its changelog has the other half).

**Console in the designer.** Standard / Corner / Console. The media console is the flat shelf with its top turned into a surface (`ShelfParams.consoleTop`): whole-defaults swap on the toggle (48 × 26 × 14), height from 16", depth to 20", Surface Height in the spec cell, a Console preset, console-aware Get Quote (review card, saved JSON with `collection` + `variant` so labs loads it as a console, email with Type and Surface Height; `specs.variant` is optional so old clients still validate). No Rust rebuild: the WASM has no input clamps, and only the console thumbnail is drawn in TypeScript (`lib/warped/flatSvgPreview.ts`).

- The flat render path was synced from labs first (last sync was 2026-03-07): `geometry.ts` verbatim, `slotGeometry.ts` with import paths rewritten, new `lib/warped/shelfLayout.ts`. Proven with the new `scripts/verifyShelfGeometry.ts`: corner byte-identical, flat front edges moved by up to 0.12" (0.39" near a rounded end) from labs' quadratic end ghost points — approved by Dylan, since labs is what gets cut — and the layout refactor itself changed nothing. `scripts/verifyConsoleGeometry.ts` (99 checks) covers the console. Meshes, materials, camera and `buildExtrudedGeometry` were left alone (this site is ahead of labs there).
- Checked in Playwright: toggle fits at 360 / 375, slider limits, defaults swap both ways, save → console thumbnail → reload, a pre-console saved design loads as standard, spec cell at a 700px-tall viewport.

**`/custom/[token]`.** Dylan shares a design from labs with a price, optional shipping and notes; the customer gets the designer's grid with nothing to edit — dimensions left (in / cm), the shelf in the middle (drag to rotate, `hooks/useBoomerangRotation.ts`), his notes right — and **Pay Now** where Get Quote sits, opening the Shopify draft-order checkout labs created. Paid and no-checkout states; bad, unknown and revoked tokens 404; mobile gets the notes and price under the numbers and a sticky `Pay Now · $price` bar. Data comes from labs server-to-server (`lib/sharedDesignServer.ts`, new env `LABS_API_URL`); this site still has no database and no Shopify Admin token. noindex, own canonical, not in the sitemap, and the email popup is suppressed there.

- Shipped to production 2026-09-21 and exercised against Shopify the same day (draft created with discounts off, reprice, fixed and free delivery lines, revoke deletes the draft). `LABS_API_URL` is set for Production and Preview.
- **Layout pass (2026-09-21, Dylan)**: the centre column is the viewer alone (the "Your Custom …" title bar is gone); the right column opens with its own bar, "[Warped Shelf / Warped Corner Shelf / Warped Console] prepared for [name]" as the page's one `<h1>` with the customer's email under it (labs now sends `customerEmail`), then the notes; Layout gained Shelf Height and Shelf Width — labs' Measurements numbers, centre to centre (`shelfSpacing`, and `(width - 2·columnOffset) / (columns - 1)`; no width on a corner, whose columns fan across two walls). On mobile the title bar leads the scrolling column as a `<p>`.

## 2026-07-27 — Cookie consent flipped to opt-out; fixes untracked Meta ad clicks

Day 2 of the Mateo ad test surfaced the smoking gun: Meta counted 30 link clicks but 0 Landing Page Views / 0 ViewContent. Root cause was NOT a missing pixel on the product page (it's in the root layout) — it was the opt-in consent defaults: the pixel, CAPI relay, GA, and Clarity were all blocked until a visitor clicked "Accept All", which cold ad traffic in the Instagram/Facebook in-app browser never does. The only recorded events came from already-consented sessions (Dylan + localhost dev). Meta was optimizing AddToCart against an event it could never see.

- `defaultConsentState` (lib/cookieCategories.ts) now grants functional/analytics/marketing by default; the banner still shows and "Reject All"/preferences still work, and stored rejections are respected. US-only rationale documented in the file — GDPR opt-in needed before selling into the EU.
- Every consent reader treats "no stored choice" as granted, only an explicit `marketing: false` blocks: `hasMarketingConsent()` (client blob, lib/metaPixel.ts), `hasMarketingConsentCookie()` (server cookie, lib/metaCapi.ts — the CAPI relay + contact/quote routes previously rejected first-time visitors who have no consent cookie at all), and the Google Consent Mode defaults in CookieConsentContext + ConsentAwareAnalytics (were hardcoded all-denied).
- No CONSENT_VERSION bump on purpose: bumping would wipe stored rejections.
- Verified via Playwright on localhost with cleared storage (the first pass was invalid — the browser profile had stored accept-all consent from 2026-07-21): fresh visitor with banner untouched → fbevents.js + 2× `/tr/` (PageView, ViewContent) + 2× `/api/meta-events` 200; after Reject All + reload → zero Meta requests. Build + lint clean (`4a0d6bf`).
- Note for reading ad metrics: all Meta data before this deploy undercounts landings/ViewContent to ~zero; judge the creative test only on post-deploy data.

Same day, follow-up (`fd5de3c`, `5cf879e`): the cookie banner was retired entirely — under opt-out it gated nothing, and it stacked with the email popup on paid landings. `CookieBanner.tsx` stays in the repo unmounted (EU pivot insurance); the footer "Cookie Preferences" modal is the opt-out path. The privacy policy was rewritten to actually disclose tracking: the old copy claimed "we do not track your activity" and "never provide your information to advertisers" while GA, Clarity, and the Meta Pixel were live — with no banner, the policy is the sole disclosure mechanism, so it now names the tools, explains hashed-email form events, and points to the footer opt-out. Dylan confirmed the US-only posture; small-business thresholds mean CCPA-family laws likely don't apply at current scale.

## 2026-07-23 — Catalog: Posé first + auto color-cycling Mateo cards

Shipped to production same day (`ebcf3ca`), ahead of the Mateo Meta ads launch (ad set optimizes for AddToCart; both pixel channels verified live on production with a shared dedupe eventID before launch).

- `/products` featured sort is now Posé → Warped → Tiled (`ProductsPageClient`).
- The three Mateo chair cards color-cycle on their own (`ProductCard`): every Shopify image is the chair in a different color, so each card starts on a random image and jumps to a random different one every 1.2s — the same `CYCLE_INTERVAL_MS` as the hover slideshow, shared so the rates can't drift. Hover on these cards keeps only the scale effect. Cycling pauses while a card is offscreen (IntersectionObserver).
- iOS guard: touch devices swap the single base image in place instead of mounting the 9-layer crossfade stack (the stack's decoded-image cost is the documented iPhone white-screen risk), so mobile cuts between colors rather than crossfading.
- Same day: the retired "Posé Collection" Shopify product was deleted (its interim catalog card disappeared once the 10-min ISR cache expired), and a dead Datahash CAPI Gateway that had every page logging a 422 console error was removed by cancelling the Datahash subscription — Meta-side config, no code change.

## 2026-07-23 — Mateo split into 3 Shopify products behind the unchanged unified page

Dylan split the single `mateo-chair` Shopify product (Style × Color variants) into three standalone products — `mateo-pose` "Mateo Posé", `mateo-tabouret` "Mateo Tabouret", `mateo-diner` "Mateo Diner" (each Color-only, 9 finishes, $650, all in the `pose` collection, each with its own image set) — so they show as individual catalog listings and for Shopify backend reasons (per-product weight etc.). Shipped to production same day (staging → main, `4b83ebc..8af6970`). The old master product ("Posé Collection") was then deleted from Shopify; the site must never fetch that handle.

- `/products/mateo-chair` is now a **virtual handle**: the route special-cases it, fetches the three real products (`Promise.all` over the cached `getProduct`), and passes `products: Record<PoseVariantId, SerializedProduct | null>` to `MateoProductPage`. The Style toggle switches products; color-only variant matching (`findMateoColorVariant`) picks the add-to-cart GID. A missing product = disabled style button; only all-three-missing 404s.
- New `lib/mateoProducts.ts` is the single source of truth for the style↔handle mapping (`MATEO_UNIFIED_HANDLE`, `MATEO_PRODUCT_HANDLES`, `mateoStyleForHandle`, `mateoUnifiedUrl`), used by the route, `ProductCard`, and the sitemap.
- Direct visits to the three real handles 308-redirect (`permanentRedirect`, kept OUTSIDE the route's try/catch — it works by throwing) to `/products/mateo-chair?style=…`, preserving `?color=`. Catalog cards link straight to the unified URL, so there's no hop from `/products`. `/collections/pose` deep links were already `?style=&color=` and needed no change.
- `generateMetadata` for `mateo-chair` no longer fetches by handle: title pinned to "Posé Collection | Squarage Studio", description borrowed from `mateo-pose`, OG crop `/images/og/mateo-chair.jpg` unchanged. JSON-LD reflects the `?style=` product (default Posé) with URLs pinned to the unified handle.
- Finish rename: `Rose` → `Rosé` in `lib/poseColors.ts` to byte-match the new products' Color option values (exact-match variant lookup; a mismatch renders that swatch "Unavailable").
- Serializer extracted from the route into `serializeShopifyProduct` (`lib/productTypes.ts`). `useMetaViewContent` guard is now a Set, so the Mateo page fires ViewContent once per distinct product viewed (per-product Meta IDs instead of the old first-variant-only event). Sticky bar label changed Style → Color (variant titles are color names now). Sitemap: static `mateo-chair` entry, three real handles filtered out.
- Verified on localhost and again on production: 308s (+color passthrough), per-style cart adds land distinct products/variant GIDs (incl. Rosé), pose deep links, metadata/JSON-LD/sitemap, Warped/Tiled pages unaffected; tsc + lint clean.

## 2026-07-21 — Mobile OOM crash fix: 3D geometry disposal + GPU/bandwidth diet

Shipped to production 2026-07-22 (staging → main, `fb01c7f..8f629ac`). Root cause of the Mateo-page crash (iOS Safari blank + auto-reload after repeated style switches, phone heat, 85MB Vercel transfer spikes): the style morph regenerated all ~40 chair BufferGeometries every animation frame for 2s per switch and nothing in the repo ever called `.dispose()` — WebGL buffers aren't GC'd, so six switches leaked ~10,400 GPU geometries (measured: 52 → 10,409 via `renderer.info.memory`) until iOS jetsam-killed the tab. The Vercel spike was the crash-reload loop re-downloading textures, not the switches themselves.

- `ChairMeshes` / `FlatShelfMeshes` / `CornerShelfMeshes`: effect-cleanup disposal of superseded geometry sets (after: 52 → 52 across ten rapid switches). Shelf designer slider drags had the same leak.
- Mateo page now mounts ONE chair canvas via a matchMedia(1024px) slot instead of two CSS-toggled copies (a breakpoint crossing used to spawn a second permanent WebGL context).
- Canvas dpr capped at `[1, 2]` everywhere (mobile was rendering at up to 3× — more pixels than desktop).
- Frameloop pauses (`'never'`) via IntersectionObserver + visibilitychange when a canvas is offscreen or the tab is hidden; resumes where it left off. Also stops QuoteFlow's always-mounted off-viewport shelf canvases (60fps → 0 measured).
- Textures load per finish on demand (`loadFinishTextures`/`loadEdgeTexture`; `preloadAll*` kept as designer idle warm-up). Mateo/Posé pages fetch only the Birch set: 4 files ≈ 2.4MB mobile, down from 12 files ≈ 12.8MB.
- New 1024px webp mobile edge textures generated with sharp (mobile previously downloaded the 1.8–2.1MB desktop edge PNGs — there was no mobile variant).
- Dev-only `window.__chairGL` / `__shelfGL` expose `renderer.info` for leak checks (also over USB Web Inspector against a LAN dev server).
- Deferred with Dylan's sign-off pending: recompressing the three 8MB desktop 2048² normal-map PNGs to near-lossless webp (needs a side-by-side look first).

## 2026-07-21 — Mateo page content, Posé hero swap, marquee banner, OG image overhaul

All shipped to production (staging → main, commits `daac236..e5bfc0b`).

**Mateo product page (`/products/mateo-chair`)**
- Added Gallery section: six lifestyle photos from `public/images/pose/posegallery/` in a tight 2-col (mobile) / 3-col (desktop) grid with a full-screen lightbox (X, backdrop click, or Escape to close; body scroll locked). Mobile grid order is 1-2 / 4-3 / 5-6; desktop is sequential.
- Dimensions accordion tab now shows an engineering drawing for the selected style (Posé / Tabouret / Dîner), swapping live with the style selector. Drawings live in `public/images/pose/dimensions/` (served locally, unlike Warped whose drawings come from Shopify media). Uses the accordion's existing single `dimensionsImage` prop.
- Details tab copy reworked: kept the intro sentence, replaced repetitive bullets with weight capacity (250 lbs), "Can be used outdoors. Keep stored indoors.", partial-disassembly + boxed instructions, 5-10 minute assembly. House style per Dylan: short sentences, no em dashes.
- FAQ durability question reworded to "How durable is the Mateo chair?" with the answer opening "The Mateo chair is made from Baltic birch plywood…".

**Posé collection page (`/collections/pose`)**
- Hero: replaced the 3D five-chair orbit (HeroChairTrio) with static `posehero.png` poolside panorama. HeroChairTrio is now dead code (kept in repo).
- Posé blob title enlarged (desktop scale 1.65, mobile 1.05 anchored bottom-left with 1rem margin) and positioned to poke slightly below the hero's bottom edge; heading section padding tightened.

**Homepage**
- "MADE IN LOS ANGELES" banner rebuilt: was a full-height bar with per-letter hover-bounce animation; now a half-height (24px/40px) infinite marquee of lowercase "made in los angeles • …" with bullet separators. CSS keyframes `marquee` in globals.css (60s linear loop, two identical chunks sliding -50%); the old `bounce-settle` keyframes and ~125 lines of letter-animation state were removed. Reduced-motion users get a static strip.

**OG / share images (all regenerated as real crops via sharp)**
- `og/mateo-chair.jpg` (new): 1200×1200 bottom-anchored square of gallery photo 1, special-cased for the mateo-chair handle in `app/products/[handle]/page.tsx`.
- `og/home.jpg`: Posé poolside hero crop. `og/pose.jpg`: same square as mateo-chair. `og/products.jpg`: orange chair at the LA River. `og/tiled.jpg`: Carro rainbow tables. `og/warped.jpg` = `og/designer.jpg`: homepage wavy-shelf hero.
- Gotcha discovered: macOS `sips --cropOffset` silently no-ops, so a follow-up `-z` resize squishes instead of cropping. Use sharp from node_modules for crops.

**Also in this push (from the prior session, was parked on staging)**
- Removed 64 unused images and stale local-image preloads; docs updated to note local images are never preloaded (`8b71576`, `daac236`).

## 2026-07-16 → 07-20 (prior sessions, summarized)
- Robustness overhaul (13 commits): security hardening, shared email transport with rate limiting, Shopify error propagation, API version pinning — merged to main.
- Meta Pixel + Conversions API implemented (dual-channel events, consent-gated).
- Posé collection launch: Mateo chair product page with real-time 3D morphing chair, collection page, presets, palette.
