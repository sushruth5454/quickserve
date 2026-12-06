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
- CI and e2e-local run IDs: pending (filled in after push).
- Screenshots: `files\cx-screens\CX9\{before,after}`. Pass A (legacy) is unchanged by construction: every change is behind `cx`.
- UNCAPTURED: no CX captures for these screens were found in `e2e/` in this worktree (`CX-CAP-captures.md` is not present on this branch). Screens to be confirmed against the e2e-local artifact: RecurringProviderDetail, ProposalDelivery, RequestDetail comparison, ProposalDetail acceptance, ProposalCompose.
- UNVERIFIED-NATIVE: all layout checks are web-only; native rendering is unverified.
- Type-check and tests: not run locally (no npm on this machine). CI is the only verification.

## Run log
- Lane CI 47627073229: FAIL (requestReadback.test.tsx, top-level useFeature import). Fixed in 59422a37 via lazy require.
- Lane CI 47628373400 on 59422a37: PASS.
- e2e-local 47628408185 on 59422a37: FAIL in Pass B proposal flow (customer brief submit on /request/new did not navigate). Pass A passed. Not yet proven as branch-caused; main baseline not run.
- Draft PR: https://github.com/sushruth5454/quickserve/pull/22
- Screenshots: after = e2e-local-screenshots of 47628408185 (session files/cx-screens/CX9/after). UNCAPTURED: before baseline.
- DEFERRED: F-03 (HomeV2.tsx, CX6).
- F-04 partial: lowest-price highlight and per-proposal delivery terms not shown under cx.
