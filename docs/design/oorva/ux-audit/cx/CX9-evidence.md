# CX9 evidence: creators, proposals, recurring

Branch: `lane/ux-cx9`. Gate: `useCreatorCx()` = `oorva_brand && oorva_cx_creator`. OFF renders the legacy UI.

## Findings

| Finding | Status | Change | Files | Tests |
|---|---|---|---|---|
| F-01 Recurring plan detail: raw enums, no plan-level respond | Fixed (cx) | Human status and decision labels; "Respond to plan" block (decline reason, Decline/Accept) using existing `respondRecurringPlan` | `RecurringProviderDetailScreen.tsx`, `recurringPlanCopy.ts` | `recurringPlanCopy.test.ts` |
| F-02 Proposal delivery: silent context failure | Fixed (cx) | Retry InlineAlert on context failure; Send disabled until the booking context loads | `ProposalDeliveryDetailScreen.tsx` | `ProposalDeliveryDetailScreen.test.tsx` (ON/OFF, brand OFF, retry) |
| F-03 Creator drilldown 320 px: choices below cards | Fixed (cx) | "Choose a service" choices come first; active booking (card, or strip under cx discovery), search and AI entry follow | `HomeV2.tsx` | `HomeV2.test.tsx` (F-03, ON/OFF, with and without cx discovery) |
| F-04 Proposal comparison: terms hidden behind tap | Fixed (cx) | Comparison cards show price, payments, valid-until, warnings, "Lowest price" marker (still honours `excludedFromLowestIds`) and the "View / ask provider" action. Per-proposal delivery terms are not in the compare model and are not shown | `RequestDetailScreen.tsx` | `RequestDetailScreen.test.tsx` ("Lowest price marker sits on the cheapest row that is not excluded from lowest", OFF keeps `QuoteCompareTable`) |
| F-05 Acceptance: total above CTA, breakdown elsewhere | Fixed (cx) | Breakdown card (service total, platform fee, total today) above the accept CTA | `ProposalDetailScreen.tsx` | `ProposalDetailScreen.test.tsx` |
| F-07 Compose: Terms not labelled optional | Fixed (cx) | Label "Terms (optional)" | `ProposalComposeDetailScreen.tsx` | `ProposalComposeDetailScreen.test.tsx` |

Gate hook: `app/src/features/serviceScreens/creatorCx.ts`, with `__tests__/creatorCx.test.ts`.

## Verification (final code head 95c1d6d1)
- Lane CI: push 47639756644 PASS, pull_request 47639763122 PASS.
- e2e-local 47639945922: SUCCESS.
- F-03 capture 51 (`img-creators-events-drilldown-320`): before = integrate run 47630413046 (active booking, search and AI above the choices; first service row at about y=1470 of 2540); after = 47639945922 (header, then "Choose a service" and the Creators list directly; active booking, search and AI follow below the choices).
- UNCAPTURED: RecurringProviderDetail, ProposalDelivery, ProposalCompose, F-04 and F-05 states have no dedicated capture step; covered by unit tests.
- UNVERIFIED-NATIVE: all layout checks are web-only.
- Type-check and tests run in CI only.
