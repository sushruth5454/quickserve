# CX9 evidence: creators, proposals, recurring

Branch: `lane/ux-cx9` (from origin/main 4582f64d). Gate: `useCreatorCx()` = `oorva_brand && oorva_cx_creator`.

## Findings

| Finding | Status | Change | Files | Tests |
|---|---|---|---|---|
| F-01 Recurring plan detail: raw enums, no plan-level respond | Fixed (cx) | Human status and decision labels; "Respond to plan" block (decline reason, Decline/Accept) using existing `respondRecurringPlan` | `RecurringProviderDetailScreen.tsx`, `recurringPlanCopy.ts` | `recurringPlanCopy.test.ts` |
| F-02 Proposal delivery: silent context failure | Fixed (cx) | Retry InlineAlert on context failure; Send disabled until context loads | `ProposalDeliveryDetailScreen.tsx` | none (see gaps) |
| F-03 Creator drilldown 320 px: choices below cards | DEFERRED to CX6 | Not edited. Capture `img-creators-events-drilldown-${width}` (`e2e/web-smoke.mjs`) is rendered by `app/src/features/home/HomeV2.tsx`, owned by CX6 | none | none |
| F-04 Proposal comparison: terms hidden behind tap | Partial (cx) | Comparison cards show price, payments, valid-until and warnings, plus a "View / ask provider" action | `RequestDetailScreen.tsx` | none |
| F-05 Acceptance: total above CTA, breakdown elsewhere | Fixed (cx) | Breakdown card (service total, platform fee, total today) above the accept CTA | `ProposalDetailScreen.tsx` | none |
| F-07 Compose: Terms not labelled optional | Fixed (cx) | Label "Terms (optional)" | `ProposalComposeDetailScreen.tsx` | none |

Shared gate hook: `app/src/features/serviceScreens/creatorCx.ts`, with `__tests__/creatorCx.test.ts` (ON, OFF by switch, OFF by brand).

## Known gaps
- F-04 partial: the "lowest price" highlight (`excludedFromLowestIds`) is dropped under cx. Per-proposal delivery terms are not in the compare model, so they are not shown.
- Unit tests for the screen-level OFF/ON rendering are not written. The helper and gate hook are covered; screen changes are verified only through the e2e run.

## Verification
- Lane CI: 47627073229 FAIL (requestReadback.test.tsx, top-level useFeature import); fixed in 59422a37 with a lazy require; 47628373400 on 59422a37 PASS.
- e2e-local 47628408185 on 59422a37: FAIL at Pass B `proposal-flow-customer-sends-brief` (Deliver-by empty; "Add a date" alert). Pass A PASS.
  - Root-cause analysis: no changed file is in that path (RequestNewScreen, CalendarSheet, schedule lib, DateField are untouched). `proposalDay` in web-smoke.mjs is random (20 to 79 days ahead), so the day-cell lookup is date-dependent. Not proven to be branch-caused.
- Rebased onto origin/main e2f737fa; head 8c490b9c.
- e2e-local 47631477429 on 8c490b9c: conclusion SUCCESS (Pass A legacy 162 screens, 0 failed; Pass B redesigned smoke passed including proposal-flow steps).
- Integrate run 47630413046 (`integrate/ux-cx-batch-2`, no CX9 code): SUCCESS, same e2e step passed.
- Screenshots: before = e2e-local-screenshots of 47619527736 (`files\cx-screens\CX9\before`); after = 47631477429 (`files\cx-screens\CX9\after`).
  - Touched proposal-flow steps, before to after: pro offers (97 to 121), customer sends brief (99 to 123), pro sends proposal (100 to 124), customer compares (101 to 125), accept and checkout (102 to 126).
  - Recurring and creator screens (F-01, F-02, F-04, F-05, F-07): before and after captures are not step-matched in these artifacts; UNCAPTURED for side-by-side proof.
- UNCAPTURED: RecurringProviderDetail, ProposalDelivery, ProposalCompose, and the F-04 and F-05 states, with no dedicated capture step.
- UNVERIFIED-NATIVE: all layout checks are web-only.
- DEFERRED: F-03 (HomeV2.tsx, CX6).
- Type-check and tests: CI only (no npm on this machine).
