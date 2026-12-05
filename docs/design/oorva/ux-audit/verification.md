# UX audit verification (WP9)

Checklist source: `docs/20-Oorva-UX-Audit-and-Redesign-Blueprint.md` section 8.
Evidence runs: E2E web (local Supabase) run `47514045798` on `9527df60` (Pass A `PASS`, Pass B `PASS`, 0 failed steps) and Lane CI run `47515212624` on the branch head (green, includes the new SQL test).
Screenshot names refer to the `e2e-local-screenshots` artifact of run `47514045798` (`pass-a/`, `pass-b/`).

| Area | Result | Evidence |
|---|---|---|
| Header: one header, at most one back control per screen | PASS (code + sampled screenshots) | `app/src/lib/__tests__/oorvaNavigation.test.ts:50,67` (`headerShown` false from `tabOptions`). Screens render one `Header`; Pass B `207-ux-provider-reviews.png` and `212-ux-320-provider-reviews.png` show a single header with one back control. Not every Pass B tab root was inspected pixel by pixel; there is no automated per-screen header-count assertion. |
| Back: every row of section 4.3 asserts the URL after Back | UNVERIFIED | Only `UX-NAV-002` has a test (`app/src/features/providerOnboarding/__tests__/composition.test.tsx:163`). No E2E asserts the URL after Back for the section 4.3 rows. |
| Services: 3-service provider stays fully visible; deletes confirm | PASS (unit) / E2E gap | Visible: `app/src/features/providerOnboarding/__tests__/ServicesSection.test.tsx:123`. Delete confirm and cancel: `.../services/__tests__/ServiceCard.test.tsx:83,94`. No E2E has a seeded multi-service provider. |
| Reviews: reply create and edit persist, non-owner denied, hidden with the switch off | PASS | Private-Postgres test `supabase/tests/oorva_ux_wp5_wp8.test.mjs` (switch off refuses, non-owner and customer denied, 1 to 1000 length, create, edit keeps the 7-day anchor, edit after 7 days refused, stored replies still readable). UI hidden while off: `app/src/features/providerReviews/__tests__/ProviderReviewsScreen.test.tsx:42`. E2E visit with `review_replies` ON: `pass-b/207-ux-provider-reviews.png` (empty state only, no seeded reviews). |
| Loading: no pull spinner on focus; a hung request clears in 20 s | PASS (unit) | `app/src/lib/__tests__/useEntityRefresh.test.tsx:413` (focus, resume and timer loads never set `refreshing`), `:469` and `:503` (20 s timeout clears a hung read and a hung pull). |
| Brand: no "QuickServe" text with `oorva_brand` ON | FAIL | Pass B `report.json` soft failure `ux:brand-text-scan` (`/merchant-work`) was fixed on main: `MerchantWorkScreen.tsx` and `MerchantStaffScreen.tsx` now use `brandName`. `CoinsScreen.tsx` footer now uses `brandName` (was hard-coded). Static grep of `app/src` (non-test) still finds ungated QuickServe literals under brand ON: `i18n/en.ts` and `i18n/te.ts` (`account.nameFallback`, `account.switchToProvider.offerServices`, `account.support.subtitle`, `location.search.unavailable`, `ai.busy`); `components/assistant/TextComposer.tsx:33` and `Composer.tsx:20` (`'QuickServe AI'` defaults); `components/assistant/ChatBits.tsx:149,179,187`; `features/booking/book/BookAddressPriceSections.tsx:103`; `components/RouteErrorBoundary.tsx:13`; `components/StatusTimeline.tsx:22,32,39,47,51`; `features/identityScreens/InfoDetailScreen.tsx:31`; `features/bookingDetail/model.ts:126`; `features/sports/model.ts:320`; `lib/assistant/parse.ts:324,326`; `lib/onboarding/copy.ts:50,114`; `lib/payments.tsx:42`; `lib/supabaseApi.ts:103` (support mail subject). Share text in `ProviderBusinessToolsScreen.tsx` and `ProviderProfileScreen.tsx` is already brand-gated. Not runtime-verified; a new Pass B brand scan is needed. |
| Layout: no clipped or overlapping text at 320 px and 200 % | UNVERIFIED (captured) | Captured in Pass B: `210-ux-320-home`, `211-ux-320-merchant-workspace`, `212-ux-320-provider-reviews`, `213-ux-320-dashboard`, `214-ux-320-sports`, `215`..`218-ux-200-text-*`. Only the provider reviews captures were inspected; the rest need a human look. |
| Regression: Pass A (switches off) unchanged | UNVERIFIED (smoke green) | Pass A `report.json`: `PASS`, 0 failures. `review_replies` stays OFF in Pass A (the e2e flag JSON is unchanged and the Pass B toggle is local-stack only). No pixel diff against an earlier Pass A was run. |
| Native: iOS and Android screenshots for home, login, OTP, dashboard | UNVERIFIED-NATIVE | Needs a device check. Also native-only: iOS `oneTimeCode` suggestion and Android SMS retrieval for `OTPInput`, and sports list flicker on device. Web paste is covered by the `ux-otp-paste` smoke step (`08-ux-otp-paste.png`). |

## New automated checks added in WP9

- SQL: `supabase/tests/oorva_ux_wp5_wp8.test.mjs`, with `0154` and `0155` parse checks, registered in `supabase/tests/package.json`.
- Smoke (`e2e/web-smoke.mjs`): `ux-otp-paste` now asserts a formatted partial paste (`12 34`) is normalised to `1234` without submitting; `/provider-reviews` visit with `review_replies` toggled ON for Pass B on the private local stack only (restored OFF afterwards); brand text scan; dark captures; extra 320 px and 200 % captures. Checks that can miss are soft (`report.json` `softFailures`) so they cannot break login.

## Known gaps

- Me-tab Reviews row (UX-PRO-007): `app/src/components/ProviderMeSections.tsx` is not wired to `/provider-reviews`; its "Reviews received" group still renders inline.
- `ProposalComposeDetailScreen` and `ProposalDeliveryDetailScreen` are deferred pending the unmerged doc-18 batches.
- Category photos are not sourced: `0155` only adds the nullable `categories.image_path`, the bucket and policies; no rows are seeded.
- The category RPCs do not return `image_path`, so `CategoryTile` `imageUri` is not fed from the database yet.
- Brand leaks listed in the brand row above still need brand-aware strings (the merchant-work and staff leaks are fixed; the `CoinsScreen` footer is fixed in this lane).
- E2E has no seeded multi-service provider, Back-navigation URL assertions or delete-confirm flow; coverage is unit-level.
