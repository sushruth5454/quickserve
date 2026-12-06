# WP-CX8 Shops and merchant - evidence

Branch `lane/ux-cx8`. Every change is gated by `cx = useFeature('oorva_brand') && useFeature('oorva_cx_merchant')`.
With the switch OFF the legacy rendering is unchanged. No switch was registered or flipped.

## Findings

| Id | What changed (cx ON) | Files | Tests |
|---|---|---|---|
| E-01 | Sticky primary "Ask shop" footer opens the existing enquiry composer in a bottom sheet. Existing submit logic and auth handoff reused. Legacy inline composer untouched. | `marketplaceScreens/ProductDetailScreen.tsx` | `customerCx.test.tsx` (CX8-E01 OFF/ON) |
| E-02 | Browse (categories, nearby shops) first. "Your product enquiries" is a compact link row. | `marketplaceScreens/ShopIndexScreen.tsx` | `customerCx.test.tsx` (CX8-E02 OFF/ON) |
| E-03 | Enquiries grouped "Needs reply" / "Waiting" / "Closed". Human status label instead of the raw value. | `MerchantEnquiriesScreen.tsx`, `merchantQueues.ts`, `merchantCx.ts` | `merchantQueues.test.ts`, `merchantScreensCx.test.tsx` (CX8-E03 OFF/ON) |
| E-04 | RFQs grouped "Quote needed" / "Quoted" / "Closed". | `MerchantRfqsScreen.tsx`, `merchantQueues.ts` | `merchantQueues.test.ts`, `merchantScreensCx.test.tsx` (CX8-E04 OFF/ON) |
| E-05 | Work queues (enquiries, RFQs) shown before catalogue and details. | `MerchantShopScreen.tsx`, `MerchantWorkQueues.tsx` | `merchantScreensCx.test.tsx` (CX8-E05-ON; the OFF legacy path is covered by the unchanged `shopManageModel.test`) |
| E-06 | No-access state explains who can grant access and offers a back action. | `identityScreens/MerchantWorkScreen.tsx` (note: lives in identityScreens) | `merchantScreensCx.test.tsx` (CX8-E06 OFF/ON) |
| E-07 | Add staff by phone via new RPC `add_business_member_by_phone` (migration 0158). Returns only `added` / `already_member` / `no_account`. App shows "They need an Oorva account first" for `no_account`. UUID path kept when the switch is OFF. | `identityScreens/MerchantStaffScreen.tsx`, `merchantStaffPhone.ts`, `supabase/migrations/0158_cx8_merchant_staff_lookup.sql` | `merchantScreensCx.test.tsx` (CX8-E07 OFF/ON), `merchantStaffPhone.test.ts`, `supabase/tests/cx8_staff_phone.test.mjs` (authorised, unauthorised, unknown phone, switch off, validation, rate limit) |
| E-08 | Calendar opens on today with a Today control. | `serviceScreens/MerchantCalendarScreen.tsx` | `merchantCalendarToday.test.tsx` (CX8-E08 OFF/ON) |

RPC server checks, in order: signed in, `oorva_cx_merchant` on, `merchant_staff` on, caller acts for the owner as owner, role is manager/staff, business exists, phone normalised like `normalizeIndianPhone`, rate limit 20 per hour per actor. The result is audited. The phone is resolved only inside the function. Forward-only, rollback note in the migration comment. No `feature_flags` row is touched.

## Files outside the ownership list (minimal, necessary)

- `supabase/tests/package.json` - registers the pg test.
- `.github/workflows/deploy-backend.yml` - adds 0158 to the migration list (required by the brief).
- `app/src/features/rfq/__tests__/readStates.test.tsx` - one featureFlags mock line.
- `e2e/all-services.mjs` - the product browse/enquiry steps assumed the inline composer; with cx ON they now wait for the "Ask shop" button and open the sheet. The legacy path is unchanged (Pass A still passes).

## Runs

| Run | Result |
|---|---|
| Lane CI 47628677063 | success (bce83303) |
| Lane CI 47631790504 | success |
| Lane CI 47634394312 | success (head b8a4c6fa) |
| e2e-local 47629372897 | failed, e2e step assumed the inline composer (fixed) |
| e2e-local 47631791675 | failed, `fill` on the sheet textarea timed out (selector fixed) |
| e2e-local 47634409470 | **success** (head b8a4c6fa), Pass A and Pass B |

## Screenshots (Pass B, Oorva ON)

Before: run 47626998479 (main plus an e2e-only fix, my screens untouched). After: run 47634409470.
Local copies: `...\files\cx-screens\CX8\{before,after}\pass-b\`. Pass A (legacy) is in `pass-a\` for both.

| Screen | Before | After |
|---|---|---|
| /product/[id] browse (E-01) | `23-phase-7a-shop-and-product-browse.png` | same name |
| Enquiry thread after submit (E-01) | `24-phase-7a-product-enquiry.png` | same name |
| /shop index (E-02), indirect | `23-phase-7a-shop-and-product-browse.png`, `146-MK-SHOPS-sixth-enquiry-view-all.png` | same names |
| /merchant-work (E-06 entry), indirect | `294-ux-merchant-workspace.png`, `303-ux-320-merchant-workspace.png`, `306-ux-200-text-merchant-workspace.png` | same names |
| Shop detail | `145-MK-SHOPS-detail-before-after.png` | same name |

## UNCAPTURED

The e2e suite has no dedicated capture for these screens, so no before/after screenshot is claimed:

- /merchant-enquiries (E-03)
- /merchant-rfqs (E-04)
- /merchant-shop (E-05)
- /merchant-work no-access state (E-06; only the access-granted workspace is captured)
- /merchant-staff (E-07)
- /merchant-calendar (E-08)
- The product-page sticky footer and the Ask shop sheet itself (E-01): the captures show the browse screen and the thread after submit, not the open sheet.

These are covered by the Jest ON/OFF tests only.

## UNVERIFIED-NATIVE

Sheet keyboard behaviour (E-01), the sticky footer on iOS and Android, and the calendar Today scroll (E-08) were verified on web only.

## Known nit

In the cx product sheet the page-level alert also shows `actionError` while the sheet is open (a duplicate message).
