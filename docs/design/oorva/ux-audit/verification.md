# UX audit verification (WP9)

Checklist source: `docs/20-Oorva-UX-Audit-and-Redesign-Blueprint.md` section 8.
Evidence runs: E2E web (local Supabase) run `47514045798` on `9527df60` (Pass A `PASS`, Pass B `PASS`, 0 failed steps) and Lane CI run `47515212624` on the branch head (green, includes the new SQL test).
Screenshot names refer to the `e2e-local-screenshots` artifact of run `47514045798` (`pass-a/`, `pass-b/`).

| Area | Result | Evidence |
|---|---|---|
| Header: one header, at most one back control per screen | PASS (code + sampled screenshots) | `app/src/lib/__tests__/oorvaNavigation.test.ts:50,67` (`headerShown` false from `tabOptions`). Screens render one `Header`; Pass B `207-ux-provider-reviews.png` and `212-ux-320-provider-reviews.png` show a single header with one back control. Not every Pass B tab root was inspected pixel by pixel; there is no automated per-screen header-count assertion. |
| Back: every row of section 4.3 asserts the URL after Back | PASS (contract tests + e2e rows 1-2; bare-back fallbacks fixed in WP2b) | Unit: `app/src/lib/__tests__/backContract.test.tsx` covers all six rows (default `Header` back = `router.back()` when `canGoBack()`, else `router.replace('/')`; entry points use `router.push`, so history exists; Me > Provider profile > section > hub; Services > Portfolio `returnTo=services`; Sports > Activity > Venue; Login > OTP `Edit phone number` = `router.back()` with the phone pushed as a param; Home > Category > Provider). `UX-NAV-002` (`providerOnboarding/__tests__/composition.test.tsx:163`) covers `leaveProfileSection`. E2E asserts the URL after Back for rows 1 and 2 (`e2e/web-smoke.mjs` step `provider-profile-editor-back-to-hub`: section > `/provider-profile` > `/pro-account`), and for admin > account. Most of these are source-contract assertions, not rendered navigation; row 5 keeping the typed phone on Login relies on the stack keeping Login mounted and is not runtime-asserted; rows 3, 4 and 6 have no URL-after-Back E2E. Deviations from the section 4.3 rule (not blocking the six rows): (a) `features/sportsScreens/SportsDetailScreen.tsx:47` uses bare `router.back()` with no `canGoBack()`/`replace` fallback, so a deep link to `/sports/<activity>` has no working Back; (b) `features/communicationScreens/AdminIndexScreen.tsx:23` uses `router.dismissTo(...)`, which the rule forbids for routes that may not be in the stack. `AuthVerifyScreen.tsx:189` also uses bare `router.back()` for Edit. |
| Services: 3-service provider stays fully visible; deletes confirm | PASS (unit) / E2E gap | Visible: `app/src/features/providerOnboarding/__tests__/ServicesSection.test.tsx:123`. Delete confirm and cancel: `.../services/__tests__/ServiceCard.test.tsx:83,94`. No E2E has a seeded multi-service provider. |
| Reviews: reply create and edit persist, non-owner denied, hidden with the switch off | PASS | Private-Postgres test `supabase/tests/oorva_ux_wp5_wp8.test.mjs` (switch off refuses, non-owner and customer denied, 1 to 1000 length, create, edit keeps the 7-day anchor, edit after 7 days refused, stored replies still readable). UI hidden while off: `app/src/features/providerReviews/__tests__/ProviderReviewsScreen.test.tsx:42`. E2E visit with `review_replies` ON: `pass-b/207-ux-provider-reviews.png` (empty state only, no seeded reviews). |
| Loading: no pull spinner on focus; a hung request clears in 20 s | PASS (unit) | `app/src/lib/__tests__/useEntityRefresh.test.tsx:413` (focus, resume and timer loads never set `refreshing`), `:469` and `:503` (20 s timeout clears a hung read and a hung pull). |
| Layout: no clipped or overlapping text at 320 px and 200 % | PASS with notes | Re-captured in run `47535911173` (Pass B `164`-`165`, `212`-`218`); viewed `165-ux-200-text-dashboard` (provider dashboard readable, status card wraps normally), `217-ux-200-text-home` (tab labels full, location wraps; area name still ends in an ellipsis on line two) and `215-ux-320-sports` (no truncation). The 200 % capture is CSS zoom, not a native font scale, so `maxFontSizeMultiplier` is exercised on device only (UNVERIFIED-NATIVE). The sports chip row is only shown with the family composition; this capture shows the cards. |
| Regression: Pass A (switches off) unchanged | PASS with explained differences | Compared Pass A of run `47523779389` (main `a07b43c1`) against Pass A of e2e-local run `47183342833` (integrate/ui-batch-138, 3 Dec, before the UX lanes), matched by screen name without the numeric prefix: 145 old screens, all present now; 76 byte-identical (login, guest gate, role, home, home family/marketplace/top-rated, assistant, dark-home, logout-login, new-pro-login/role); 69 differ and 18 are new (`ux-*`, `ux-otp-paste`, which are Pass B/WP9 additions). Viewed the differing key screens: provider dashboard (`dashboard-next-job`) differs only in the date line (Friday 4 > Saturday 5 December), the request countdown (`11:17` vs `12:06`, `8:00` vs `8:59`) and the bell count (3 > 8 unread); booking detail `unread-badge-on-booking` differs by date and by a transient `New message` toast; `archetype-fixed-package-browse` shows `Pay & book` enabled where the old run showed it disabled with `Choose a day and available future time` (time-of-day dependent slot availability, not proven to be the cause). The other ~60 diffs are 0.1-2.8 % size changes in date/time and seeded-count screens; I did not view each one, so a non-date difference in them is not excluded. No merchant screen exists in the old Pass A set. No legacy layout change seen. This is a size/hash plus sampled visual comparison, not a pixel diff. |
| Brand: no "QuickServe" text with `oorva_brand` ON | PASS | Static gating by WP6b/WP6c/WP6d; runtime: Pass B `report.json` of e2e-local run `47535911173` (main `5a2885a0`) has no `softFailures`, so the `ux:brand-text-scan` found no "QuickServe" text on the scanned screens. Justified skips: `lib/supabaseApi.ts:103` mail subject (governed by `oorva_external_brand`), `support@quickserve.app` addresses, legacy-name maps, storage keys and comments. |
| Native: iOS and Android screenshots for home, login, OTP, dashboard | UNVERIFIED-NATIVE | Needs a device check. Also native-only: iOS `oneTimeCode` suggestion and Android SMS retrieval for `OTPInput`, and sports list flicker on device. Web paste is covered by the `ux-otp-paste` smoke step (`08-ux-otp-paste.png`). |

## New automated checks added in WP9

- SQL: `supabase/tests/oorva_ux_wp5_wp8.test.mjs`, with `0154` and `0155` parse checks, registered in `supabase/tests/package.json`.
- Smoke (`e2e/web-smoke.mjs`): `ux-otp-paste` now asserts a formatted partial paste (`12 34`) is normalised to `1234` without submitting; `/provider-reviews` visit with `review_replies` toggled ON for Pass B on the private local stack only (restored OFF afterwards); brand text scan; dark captures; extra 320 px and 200 % captures. Checks that can miss are soft (`report.json` `softFailures`) so they cannot break login.

## Catalogue photo grid (layout B) evidence

- Switch: `supabase/migrations/0171_catalogue_grid_switch.sql` registers `oorva_catalogue_grid_ux` (default ON, parent `oorva_brand`). The same file redefines `_oorva_feature_enabled` (copy of the 0097 definition plus the new parent entry) so the parent link is enforced. This is the only SQL change in this lane. Parse and private-Postgres checks: pending CI on the final SHA.
- Unit: `app/src/components/ui/__tests__/categoryGrid.test.tsx` (3 columns at 393 px, 2 at 320 px and at fontScale 1.3, incomplete row left-aligned, short-name label, two-line label, accessibility label, photo versus icon fallback). `app/src/features/catalogue/__tests__/catalogueSections.test.tsx` (grid by default for `home` and `creative-events`, six-item preview, See all only above six, search keeps rows, switch OFF keeps rows, other families keep rows). Pending CI.
- E2E: `IMG-category-display-format` in `e2e/web-smoke.mjs` counts grid tiles at 393 and 320 px for Home services and Creators & events and checks the See all link for sections above six items. Pending CI on the final SHA.
- Known limits: `CATALOGUE_GRID_FAMILIES` is a code constant (no client `app_config` reader exists). Label clipping on Android with `adjustsFontSizeToFit` is UNVERIFIED-NATIVE.

## Known gaps

- Me-tab Reviews row (UX-PRO-007): `app/src/components/ProviderMeSections.tsx` is not wired to `/provider-reviews`; its "Reviews received" group still renders inline.
- `ProposalComposeDetailScreen` and `ProposalDeliveryDetailScreen` are deferred pending the unmerged doc-18 batches.
- Category photos: wired by `0156` (image_path on categories, sports_activities, product_categories, backfill, RPCs, Storage upload in deploy-backend) behind `category_images`. UX-CUST-010/011 are fixed by the shared `CategoryRow` (catalogue, search, Creators) behind `oorva_brand` plus the area switch; E2E step `IMG-category-display-format` captures 393/320 px in Pass B. See `category-display-format.md`.
- Brand leaks: fixed in WP6d; a new Pass B brand scan is still needed to confirm at runtime.
- E2E has no seeded multi-service provider, Back-navigation URL assertions or delete-confirm flow; coverage is unit-level.

## Interaction consistency (doc 21)

Pass B runs with `oorva_brand` plus `oorva_booking_ux`, `oorva_recurring_ux`, `oorva_sports_ux`, `oorva_venue_ops_ux`, `oorva_rfq_ux`, `oorva_creators_ux` and `category_images` ON (set by `scripts/ci/e2e-flags.py`, mode `oorva-brand-on`); Pass A keeps them OFF. Each CX6 step (`e2e/web-smoke.mjs`, helpers in `e2e/schedule-ux.mjs`) asserts: a CalendarSheet opens from the DateField, no `\n` in chip labels, slot chips in a row have equal width, and no label with `scrollWidth > clientWidth`.

Confirmations grep: no `Alert.alert(` or `window.confirm(` in `app/src` outside `__tests__` (checked on this branch).

CX6c results (supersedes the CX6b table; screenshots are in the e2e-local `pass-b` artifact, files named `NNN-<step>-393.png` / `-320.png`):

| Doc 21 §4 row | Result | Evidence (step names) |
|---|---|---|
| One date pattern | Pass: Book, package, recurring start date, sports, RFQ needed-by, request-new date, provider reschedule "New date", proposal "I will deliver by", venue-owner block date each open `CalendarSheet` | `cx6-book-calendar`, `cx6-package-calendar`, `cx6-recurring-start-date`, `cx6-sports-calendar`, `cx6-rfq-needed-by`, `cx6-request-new-date`, `cx6-recurring-reschedule`, `cx6-proposal-deliver-by`, `cx6-venue-owner-block-date` |
| Availability | Unit tests only; e2e confirms calendar and slot enabled states render | `app/src/features/booking/__tests__` |
| One slot pattern | Pass: equal chip widths, no wrapped chip at 393 or 320 | `cx6-book-slots`, `cx6-package-slots`, `cx6-recurring-visit-time`, `cx6-sports-slots`, `cx6-recurring-reschedule-time` |
| Summary | Pass: booking detail and assistant "When" use `formatSchedule` (unit tests); RFQ summary asserted | `cx6-rfq-needed-by` |
| Prices | Pass: 'To pay now'/'Total' row asserted on book, package and sports checkout; quote asserts the breakdown lines and the footer 'Send quote · ₹N' (no Total row in the workflow-layout editor) | `cx6-book-prices`, `cx6-package-prices`, `cx6-sports-checkout-prices`, `cx6-quote-price-breakdown` |
| Owner inputs | Pass: no typed hours/date inputs with the switches ON; Opens/Closes/From/Until open the time list | `cx6-venue-owner-hours-timefield`, `cx6-venue-owner-price-timefield`, `cx6-venue-owner-hours` |
| Confirmations | Pass (grep clean) | n/a |
| Legacy | Pass: Pass A runs with the switches OFF | Pass A report |
| Layout | Pass (see decision and fix below) | all steps above |

Decision (sports slot label): a priced slot shows only its start time ("6:00 PM") on line 1 and the price on line 2; the full range stays in `ScheduleSummary`. Service windows keep "10 AM – 12 PM". The audit now fails on any chip text that spans two lines.

Previously skipped steps now run: the CX6b soft steps ran as the wrong user (the main page is the E2E customer). They now use the seeded Ravi login. Local-only fixtures (a temporary manager membership, the `creator_delivery_deadline` switch, the demo venue owner, a `awaiting_payment` sports booking) are applied through the disposable local Management API inside the e2e script and reverted in `finally`; no production path changed.

App fix found by the venue-owner step: two half-width `TimeField` rows (Opens/Closes, From/Until) clipped "6:00 AM" because of the trailing "Change ›". `FieldRow`/`TimeField` take `compact` and the venue schedule rows use it.

Test-harness fix: the 320 px audit now waits for the re-render after the viewport change.