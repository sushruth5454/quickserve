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

## Screenshots
Before: e2e-local-screenshots of run 47619527736. After: see the PR description. Admin screens with no capture are UNCAPTURED and covered by unit tests. Native-only behaviour (scrolling chip row, confirm dialog look): UNVERIFIED-NATIVE.
