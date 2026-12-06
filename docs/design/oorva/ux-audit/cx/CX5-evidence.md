# CX5 Booking and checkout: evidence

Gate: `oorva_brand` AND `oorva_cx_booking` (default ON, kill switch in admin). OFF renders the previous tree (unit tests `SV-UI-CX5-OFF-*`, `SV-UI-FIXED-CX5-01`). No pricing, fee, payment or Pay enabled/disabled logic changed.

| Finding | Status | Where |
|---|---|---|
| B-01 | Shipped | Progress counts the issue step (4 -> 5 sections in cx on /book; 3 -> 4 on /book-fixed) and the review step is ready only with no blocker; `BookScreenContent.tsx`, `BookFixedDetailScreen.tsx` |
| B-02 | Shipped | Footer checklist of all open requirements (44 px rows, `accessibilityRole="button"`, label, hint); tap scrolls to and focuses the field (`useFieldScroll.ts`, `BookingChecklist.tsx`, `bookRequirements.ts`). Native accessibility focus: UNVERIFIED-NATIVE |
| B-03 | Shipped | "Required" badge on the issue, "Optional" badge on photos, empty helper removed |
| B-04 | Shipped | Compact "To pay now" summary under the provider card; full breakdown kept below |
| B-05 | Shipped | "To pay now" is the emphasised band; minimum total shown as "Estimated total (minimum)" with its reason |
| B-09 | BLOCKED | `web/checkout/brand-display.js` accepts exactly two flags (`oorva_brand`, `oorva_external_brand`) from the `verify-payment` function (`outbound-brand-get.ts` returns only those two). Reading `oorva_cx_booking` needs a server (Edge Function) change, which this lane may not make; shipping ungated is not allowed. `d05-outbound-copy.md` unchanged |

Not changed: `PackageBookingScreen.tsx` (single-string blocker, no B-01..B-05 finding applies).
Note: with three open items the footer is about 140 px taller than before.

## Screenshots (Pass B, all Oorva ON)
Before: run 47619527736 (main 1232fe43). After: e2e-local run 47623301036 (head 136caaf8).
- `pass-b/110-book-screen.png`: after shows progress "3 of 5"/checklist "1 thing left" + Required badge + pay-now summary. Viewed, confirmed.
- `pass-b/111-book-screen-ready.png`, `pass-b/112-book-screen-scrolled.png`: 112 after viewed; shows Estimated total (minimum) muted and emphasised To pay now.
- `/book-fixed`: no valid capture (`pass-b/16-archetype-fixed-package-book-mocked-payment.png` is mis-captured on the post-booking page). Verified by unit tests only.
- Checkout web page: unchanged (B-09 blocked).
