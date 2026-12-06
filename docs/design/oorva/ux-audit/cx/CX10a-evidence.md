# CX10a evidence: Admin safety and clarity (UI)

Gate: `oorva_brand` AND `oorva_cx_admin` (default ON, admin kill switch). OFF = unchanged behaviour, except the ungated commission crash fix.

| Finding | Result |
|---|---|
| H-01 | Retry payout / refund ask for confirmation (amount, provider or payment, consequence) before the existing call; note requirement and pending lock kept. |
| H-02 | Fees, commission (policy and per-category) and coins saves confirm current -> draft and the effect first. |
| H-03 | High-impact switches (money, booking, brand, archetype keys) confirm; others show an Undo toast. Shops categories and sports activities show Undo. |
| H-05 / H-06 / H-12 | Admin home renders icons without the icon-name caption, uses `goBackOr`, and drops the mismatched Creators note (dashboard data has no creator online count). |
| H-07 | RFQs: single human status, attention-first order. No admin RFQ detail route exists, so rows stay non-interactive. |
| H-09 | Booking detail: unresolved/failed first, history collapsed with "Show all (n)". |
| H-10 | Bookings card: status, parties, one total; breakdown stays in detail. |
| H-11 | Shops filter: one horizontally scrolling chip row, Title Case labels. |
| Crash | `/admin/commission` `.replace()` on a missing `archetype` fixed for all gate states; regression test added. |

H-04 and H-08 belong to WP-CX10b.

## Added unit tests (tests-only follow-up)
Each runs for brand+cx_admin ON, cx_admin OFF, and brand OFF (OFF = legacy).
- Payout and refund retry confirmation (`money/__tests__/transactionPresentation.test.ts`): dialog names amount, party and consequence; Cancel does not call retry; Confirm calls it once; note requirement and pending lock unchanged.
- Features switch undo/confirm (`components/__tests__/AdminFeaturesScreen.test.tsx`): non-high-impact shows Undo that restores the previous value; high-impact confirms instead.
- Shops category undo (`features/shops/__tests__/shopReviewPresentation.test.ts`) and Sports activity undo (`features/sports/sports/__tests__/venueReviewPresentation.test.ts`).
- Lane CI for this push: see PR #23 (run id recorded there).


## Screenshots (Pass B, all Oorva ON)
Before = run 47619527736 (`before\pass-b`), after = run 47629195211 (`after\pass-b`):

| Screen | Before | After |
|---|---|---|
| /admin shell header | 264-admin-brand-header.png | 288-admin-brand-header.png |
| /admin/shops (error, recovered, approve) | 265/266/268 | 289/290/292 |
| /admin/features | 269-admin-feature-registry.png | 293-admin-feature-registry.png |

Confirmed by viewing 292: one horizontally scrolling chip row, Title Case labels. The "all" chip stays lowercase because `e2e/web-smoke.mjs` clicks `getByText('all', {exact: true})`; change it when the smoke pass is updated.

All other touched admin screens (home, payouts, refunds, fees, commission, coins, bookings, booking detail, RFQs, sports) have no capture in this run: UNCAPTURED, covered by unit tests. Native-only behaviour (scrolling chip row, confirm dialog look): UNVERIFIED-NATIVE.
