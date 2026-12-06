# WP-CX5b: payment page copy (B-09)

## Finding
Doc 22 B-09 (P2): the tagline "Your world, closer." repeated four times on the confirmed payment page (heading, description, confirmation, badge, error). The page showed amount and reference only.

## Change (gated on existing `oorva_brand` AND `oorva_external_brand`; flags OFF output unchanged)
- Tagline now appears once, in the heading: `Oorva — Your world, closer.`
- Title: `Oorva · Secure payment`
- Badge: `Payments are processed by Razorpay. Oorva never sees your card or UPI PIN.`
- Invalid link: `This payment link is invalid. Go back to Oorva and tap Pay again.`
- Missing-description display fallback: `Oorva payment`
- Display description for generated `Nearo · QS-… · <label>` descriptions: `Oorva · QS-… · <label>` (no tagline)
- Confirmed message: `Payment confirmed. You can close this page and return to Oorva.`
- Gateway `desc`, Razorpay name/description bytes, order payload and HMAC path are unchanged.

## Deferred (not implemented)
- **Service and provider lines: DEFERRED.** The verify-payment response is `{ok, status, outcome}` only (`supabase/functions/verify-payment/index.ts`). No service or provider field exists, so none is rendered. Adding one needs an Edge Function change, which is out of scope.
- **Return action: DEFERRED.** The checkout page has no return or redirect URL. The confirmation text tells the user to return to Oorva. No URL was invented.

## Files touched
- `web/checkout/brand-display.js`
- `web/checkout/payment-status.js`
- `supabase/functions/verify-payment/brand-display_test.ts`
- `supabase/functions/verify-payment/checkout-status_test.ts`
- `e2e/checkout-brand-smoke.mjs` (pins the same strings; ownership was ambiguous, updated because CI would otherwise fail)
- `docs/design/oorva/d05-outbound-copy.md` (approved copy rows 20, 22, 23, 24, 75)
- `docs/design/oorva/ux-audit/cx/CX5b-evidence.md` (this file)

Not touched: Edge Functions (including `outbound-brand-get.ts`), migrations, switches, `e2e/e2e-flags.json`, `scripts/ci/e2e-flags.py`, `app/src/**`.

## Known residual
- d05 row 25 (`create-payment` customer checkout description template) still carries the tagline. It is server-side and out of scope. The checkout page does not render that template, so the page shows the tagline once.

## Verification
- Local npm/npx tests were not run (worker rule: CI only). Lane CI and the e2e-local run are the verification.
- Head SHA: `44573a02325a2b9c70e414ff2c0c060725b8405f`
- Lane CI run ID: `47633586268` (success)
- e2e-local run ID: `47634187568` (success)
- Before capture: run `47630413046`, artifact `e2e-local-screenshots`, `checkout-brand/checkout-brand-on.png` (old tagline repeated in description, confirmation and badge)
- After capture: run `47634187568`, artifact `e2e-local-screenshots`, `checkout-brand/checkout-brand-on.png` (tagline once, in heading)
- Legacy check: `checkout-brand-both-off.png` is byte-size identical before and after (25628 bytes)
- Local copies: `files\cx-screens\CX5b\{before,after}`
