# CX11 verification: doc 22 findings against main

| Item | Value |
|---|---|
| Branch | `lane/ux-cx11` (only `e2e/cx-capture.mjs` and this file changed; no app code) |
| Base (`main`) | `34497518` (includes the D-06 fix `0de65fdf` from `lane/ux-cx7-fix1`) |
| e2e-local, batch 6 (D-06 re-check) | 47680953403 |
| Capture head | `4a333259acaaee697e81e3213b2a21d75333c3f3` |
| Lane CI (capture head) | 47674973342 (success) |
| e2e-local, final | 47674974512 (success; pass-c manifest: 103 entries, all CAPTURED, 11/11 fixtures ok) |
| e2e-local, first | 47672358070 (success; superseded after capture fixes) |

Screenshot names refer to the `e2e-local-screenshots` artifact. `pass-c/` is the CX capture pass (`cx-capture.mjs`), `oorva/` is the all-switches-ON smoke pass. "R2" = run 47674974512. Dark mode (`prefers-color-scheme`) and 200 % text (root zoom 2) were emulated on the web render only; native dark mode, native font scaling and native back-stack behaviour are not covered (see UNVERIFIED-NATIVE).

## Totals

| Status | Count |
|---|---|
| VERIFIED-SCREENSHOT | 43 |
| VERIFIED-TEST | 17 |
| DEFERRED | 2 |
| UNCAPTURED | 1 |
| FAIL | 0 |
| UNVERIFIED-NATIVE | 1 |

## Findings

| Finding | WP | Status | Evidence |
|---|---|---|---|
| A-01 | CX1 | VERIFIED-TEST | `app/src/features/auth/__tests__/composition.test.tsx` (`CX1 oorva_cx_auth lockup`, trimmed lockup) |
| A-02 | CX1 | VERIFIED-TEST | same file (brand shown once on `/role`) |
| A-03 | CX1 | VERIFIED-TEST | same file (one back control on `/verify`) |
| A-04 | CX6 | VERIFIED-SCREENSHOT | `oorva/30-home` (run 47628010682) |
| A-05 | CX6 | VERIFIED-SCREENSHOT | `oorva/278-ux-320-home`, `307-ux-200-text-home` (run 47624301375) |
| A-06 | CX6 | VERIFIED-SCREENSHOT | `oorva/57-top-rated-see-all` (run 47628010682) |
| A-07 | CX1 | VERIFIED-TEST | `composition.test.tsx` (no duplicate lockup on `/location`) |
| B-01 | CX5 | VERIFIED-SCREENSHOT | `110-book-screen`, `112-book-screen-scrolled` (run 47623301036); `/book-fixed` now shows "1 of 4 checkout sections ready" with Pay disabled: R2 `pass-c/31-book-fixed-393` |
| B-02 | CX5 | VERIFIED-SCREENSHOT | R2 `pass-c/31-book-fixed-393` (footer lists "2 things left", each a row); run 47623301036 |
| B-03 | CX5 | VERIFIED-SCREENSHOT | `112-book-screen-scrolled` (run 47623301036) |
| B-04 | CX5 | VERIFIED-SCREENSHOT | `110-book-screen` (price card before form); R2 `pass-c/31-book-fixed-393` ("To pay now" at top) |
| B-05 | CX5 | VERIFIED-SCREENSHOT | R2 `pass-c/31-book-fixed-393` and `32-book-fixed-320` |
| B-06 | CX6 | VERIFIED-SCREENSHOT | `106-category-filter-applied`, `87-category-bridal-makeup` (run 47624301375) |
| B-07 | CX6 | VERIFIED-SCREENSHOT | `87-category-bridal-makeup` |
| B-08 | CX6 | VERIFIED-SCREENSHOT | `106-category-filter-applied` |
| B-09 | CX5b | DEFERRED | Tagline appended to the heading is fixed (`checkout-brand/checkout-brand-on.png`, run 47634187568). The service/provider lines and return action need an Edge Function change: money-adjacent, out of scope |
| C-01 | CX2 | VERIFIED-TEST | `app/src/components/__tests__/NotificationsScreen.test.tsx` (`oorva_cx_activity`) |
| C-02 | CX2 | VERIFIED-SCREENSHOT | R2 `oorva/142-my-activity-shop-segment`: enquiry and RFQ titles wrap to two lines, no ellipsis |
| C-03 | CX2 | VERIFIED-SCREENSHOT | R2 `oorva/150-my-activity-services-segment` and `142`: status is a badge in both segments |
| C-04 | CX2 | VERIFIED-SCREENSHOT | R2 `oorva/151-booking-fc1-pending-payment`: "Last updated" is a plain caption below the status card |
| C-05 | CX2 | VERIFIED-SCREENSHOT | R2 `oorva/168-me-customer` and `150`: both tab roots use a large title at the gutter |
| C-06 | CX2 | VERIFIED-SCREENSHOT | R2 `oorva/142`: selected segment has a tinted, outlined pill. Note `150` (blue legacy palette phase) shows a white pill without outline |
| D-01 | CX7 | VERIFIED-TEST | `sports/__tests__/sportsLoginBenefits.test.tsx` |
| D-02 | CX7 | VERIFIED-SCREENSHOT | `53-img-sports-grid-320` (run 47640512581) |
| D-03 | CX7 | UNCAPTURED | Footer unit test exists (PriceFooter test) but no valid capture: R2 `pass-c/28-sports-venue-slots-320` renders "Something went wrong" (slots route not reached with the fixture), and `30-recurring-plan-320` shows the plan detail, not the request footer. Needs a venue/resource id that the local slots route accepts |
| D-04 | CX7 | VERIFIED-SCREENSHOT | R2 `pass-c/59-sports-owner-booking-detail-393`, `60-...-320`: "Needs your response" |
| D-05 | CX7 | VERIFIED-SCREENSHOT | R2 `pass-c/57-sports-owner-list-393` (inline Accept/Decline); `60` (detail) |
| D-06 | CX7 | VERIFIED-SCREENSHOT | Run 47680953403 `pass-c/57-sports-owner-list-393` (fix commit `0de65fdf`): venue chips, then "1 request needs a response" / "Booking requests" with inline Accept and Decline, then "Current bookings". The create-venue, staff and editor sections are below the captured viewport, so their relative order is covered by `managementState.test.ts` rather than the screenshot. Earlier run 47674974512 showed the old order (selector and staff first) |
| D-07 | CX7 | VERIFIED-SCREENSHOT | R2 `pass-c/62-venue-owner-hours-320`: "6:00 AM" / "10:00 PM" on one line |
| D-08 | CX7 | VERIFIED-TEST | `sports/__tests__/sportsBookingsEmptyState.test.tsx` |
| D-09 | CX7 | VERIFIED-TEST | `sports/__tests__/sportsBookingDecideScreen.test.tsx` |
| D-10 | CX7 | VERIFIED-TEST | `sports/__tests__/bookingViewer.test.ts` |
| E-01 | CX8 | VERIFIED-SCREENSHOT | R2 `pass-c/36-product-ask-shop-sheet-393`: Ask-shop sheet with a pinned "Send enquiry" footer |
| E-02 | CX8 | VERIFIED-TEST | `customerCx.test.tsx` (CX8) |
| E-03 | CX8 | VERIFIED-SCREENSHOT | R2 `pass-c/46-merchant-enquiries-393`: "Needs reply (1)", "1 new", human status "Open" |
| E-04 | CX8 | VERIFIED-SCREENSHOT | R2 `pass-c/49-merchant-rfqs-393`: "Quote needed (1)" group |
| E-05 | CX8 | VERIFIED-TEST | `merchantScreensCx.test.tsx`; capture `pass-c/51-merchant-shop-393` exists (not inspected) |
| E-06 | CX8 | VERIFIED-SCREENSHOT | R2 `pass-c/34-merchant-work-no-access-393`: explains who grants access, "Check again", "Go back" |
| E-07 | CX8 | VERIFIED-SCREENSHOT | R2 `pass-c/54-merchant-staff-320`: phone-number entry with role choice (also `merchantStaffPhone.test.ts`, `supabase/tests/cx8_staff_phone.test.mjs`) |
| E-08 | CX8 | VERIFIED-SCREENSHOT | R2 `pass-c/56-merchant-calendar-320`: Day/Week/Today controls |
| F-01 | CX9 | VERIFIED-TEST | `recurringPlanCopy.test.ts` |
| F-02 | CX9 | VERIFIED-TEST | `ProposalDeliveryDetailScreen.test.tsx` |
| F-03 | CX9 | VERIFIED-SCREENSHOT | `51-img-creators-events-drilldown-320` (run 47639945922) |
| F-04 | CX9 | DEFERRED | Per-proposal delivery terms are not in the comparison data model; needs an API change (not in CX9 scope) |
| F-05 | CX9 | VERIFIED-TEST | `ProposalDetailScreen.test.tsx` |
| F-06 | CX6 | VERIFIED-SCREENSHOT | `106-category-filter-applied`, creators package screens (run 47624301375): "Price on request" |
| F-07 | CX9 | VERIFIED-TEST | `ProposalComposeDetailScreen.test.tsx` |
| G-01 | CX3 | VERIFIED-SCREENSHOT | `pass-b/234` (run 47623630597) |
| G-02 | CX3 | VERIFIED-SCREENSHOT | `pass-b/263` (run 47623630597) |
| G-03 | CX3 | VERIFIED-SCREENSHOT | `pass-b/233` (run 47623630597) |
| G-04 | CX4 | VERIFIED-SCREENSHOT | `244-me-provider-scrolled` (run 47623512460) |
| G-05 | CX4 | VERIFIED-TEST | `EditorPanel.categoryGate.test.tsx` (no screenshot captured) |
| H-01 | CX10a | VERIFIED-SCREENSHOT | R2 `pass-c/96-admin-payout-retry-confirm-393` ("Retry this payout?" with amount, payee and note); `98-admin-refund-retry-confirm` |
| H-02 | CX10a | VERIFIED-SCREENSHOT | R2 `pass-c/99-admin-fees-save-confirm-393` ("Save platform fees?" with before/after). Commission and coins dialogs were not captured separately |
| H-03 | CX10a | VERIFIED-TEST | `components/__tests__/AdminFeaturesScreen.test.tsx` (high-impact confirm, others Undo). The capture step ran without a failure entry but its dialog was not inspected |
| H-04 | CX10b | VERIFIED-SCREENSHOT | R2 `pass-c/65-admin-index-393`: People 1, Bookings 1 queue counts first; `pass-c/24-admin-index` (run 47639662501) |
| H-05 | CX10a | VERIFIED-SCREENSHOT | R2 `pass-c/65-admin-index-393`: no icon-name captions |
| H-06 | CX10a | UNVERIFIED-NATIVE | Uses `goBackOr` (CX10a); back-stack behaviour is not visible in a static web capture and was not exercised on a device |
| H-07 | CX10a | VERIFIED-SCREENSHOT | R2 `pass-c/84-admin-rfqs-393` (single status, no admin detail route by design) |
| H-08 | CX10b | VERIFIED-SCREENSHOT | R2 `pass-c/102-admin-audit-load-more-393`, `103-admin-audit-cap-notice-393`: "Showing latest 400 entries. Older entries are not listed here. Filter by target ID to find them."; pg test `supabase/tests-postgres/cx_admin_counts_paging.pg.test.mjs` |
| H-09 | CX10a | VERIFIED-SCREENSHOT | R2 `pass-c/94-admin-booking-detail-393` |
| H-10 | CX10a | VERIFIED-SCREENSHOT | R2 `pass-c/86-admin-bookings-393` |
| H-11 | CX10a | VERIFIED-SCREENSHOT | `289`/`290`/`292` (run 47629195211); R2 `pass-c/82-admin-shops-393` |
| H-12 | CX10a | VERIFIED-SCREENSHOT | R2 `pass-c/65-admin-index-393`: Creators tile shows the total with no online-count note |

## Cross-cutting themes

| Theme | Status | Basis |
|---|---|---|
| T1 Brand lockup | Resolved | A-01, A-02, A-03, A-07 tests |
| T2 Narrow width and truncation | Resolved except D-03 | C-02, D-07 screenshots; D-03 UNCAPTURED |
| T3 Queue-first hierarchy | Resolved | E-03, E-04, D-06, D-10 |
| T4 Viewer-specific status copy | Resolved | D-04 and C-03 screenshots |
| T5 Empty/failure states with no action | Resolved | C-01, D-08 tests; E-06 screenshot; F-02 test |
| T6 Progress contradicts blockers | Resolved | B-01, B-02, G-03 screenshots |
| T7 Implementation text | Resolved | F-01 test, H-05/H-07 and E-07 screenshots |
| T8 Admin confirmations | Resolved for payouts, refunds and fees; switches by test | H-01, H-02 screenshots; H-03 test |
| T9 Price clarity | Resolved | B-05, F-06 screenshots, F-05 test; B-09 deferred |

## Capture coverage added by CX11

All captured at 393 px and 320 px unless noted: receipts (failed, created, paid), sports booking detail, venue slots, recurring plan, `/book-fixed`, merchant work/enquiries/RFQs/shop/staff/calendar, merchant-work no-access, Ask-shop sheet, sports-owner list and booking detail, venue hours, create-venue form, admin home/payouts/refunds/fees/commission/coins/features/shops/RFQs/bookings/booking detail/sports/people/documents, payout and refund retry confirms, fees save confirm, audit Load more and cap notice. Dark mode and 200 % text were taken for the receipt, book-fixed, merchant-enquiries and admin-home/features screens. Failed-receipt capture needed `payment_receipts` on; the script turns it on for the capture and restores it afterwards. The failed-receipt screen reads "Receipt unavailable" with "Back to booking".

## Open items

1. None failing. D-06 is fixed and verified (run 47680953403); a below-the-fold capture of the create-venue and staff sections would complete the visual check.
2. D-03: capture the sports slots/request footer at 320 px with a valid venue/resource id.
3. B-09 (service/provider lines, return action) and F-04 (per-proposal delivery terms) need backend/API work.
4. H-06 and all dark-mode, text-scale and back behaviour need native device checks.
5. Admin commission and coins confirms, and the H-03 dialog, were captured or tested but not individually inspected.
6. `pass-c/150` shows a blue legacy palette for the segment control; confirm the legacy pass still intends that.

## Known e2e items (record only, not changed here)

1. **Proposal-day flake, `e2e/web-smoke.mjs`.** Line 1659: `const proposalDay = 20 + Math.floor(Math.random() * 60);`. The Deliver-by picker flow (lines ~1738-1764) hops "Next month" up to five times to find the day and then checks the row is not "Pick a date". Seen on run 47665142142: the row stayed "Pick a date", so `/request/new` never submitted. Recommended fix: use a fixed offset (for example 30 days) so the month hop count is deterministic, and retry the pick (reopen the sheet, select, Done) with a bounded loop and an assertion on the row text before Submit.
2. **Lowercase "all" chip, `e2e/web-smoke.mjs` lines ~5030 and ~5053.** `page.getByText('all', { exact: true }).first().click()` on `/admin/shops` depends on the H-11 chip casing staying lowercase. Recommended fix: `page.getByRole('button', { name: /^all$/i })`, or match by test id, so the casing can change.
