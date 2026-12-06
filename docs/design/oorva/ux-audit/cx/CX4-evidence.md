# CX4 evidence: Provider Me tab (G-04) and services step (G-05)

Branch: `lane/ux-cx4`. Gate: `oorva_brand` AND `oorva_cx_provider` (both must be ON).

## Findings

| ID | Finding | Status |
|---|---|---|
| G-04 | Me tab "Reviews received" group rendered inline | Fixed when gate ON: one "All reviews" row (rating + count from loaded data) routes to `/provider-reviews`. OFF = original inline group. |
| G-05 | "Electrician" breaks mid-word in two-column service cards at 393 px | Fixed when gate ON: `EditorPanel` renders a single-column category list (full-width, no `numberOfLines`). OFF = existing `CategoryStep`. |

## Screenshot evidence

Pass B (all Oorva ON) artifacts from run 47623512460 (after) and main baseline run 47619527736 (before), in `files\cx-screens\CX4\{before,after}\pass-b\`:

| Screen | Before file | After file | Observed |
|---|---|---|---|
| Me tab, scrolled | `before\pass-b\244-me-provider-scrolled.png` | `after\pass-b\244-me-provider-scrolled.png` | Before: inline "Reviews received" 4.8 / 4 ratings with review text. After: single "All reviews 4.8, 4 ratings" row. G-04 confirmed. |
| Me tab, top | `before\pass-b\242-me-provider.png` | `after\pass-b\242-me-provider.png` | Identical (expected; change is lower on the page). |

Capture notes:
- `256-new-pro-services.png` (both before and after) shows the "Where do you work?" Area step, not the services step. The file name is mis-captured.
- `236-provider-profile-services.png` shows the Services & skills editor, not the category picker. It is not the G-05 surface.
- No existing e2e capture shows the onboarding services category step at 393 or 320 px. G-05 visual before/after is therefore NOT captured. The G-05 behaviour is covered by the unit test `EditorPanel.categoryGate.test.tsx`.

## Deviations from the WP spec

- The gate hooks are two unconditional `useFeature` calls combined with `&&` (`cx = brandedFlag && cxFlag`). The literal `branded && useFeature(...)` would call a hook conditionally.
- G-05 is fixed in `EditorPanel.tsx`, not `CategoryStep.tsx`, because `CategoryStep.tsx` is not owned by this WP. Root cause in `CategoryStep`: `flexBasis '45%'`, `minWidth 148`, and `numberOfLines`.

## Verification

- Lane CI green: run 47623293883 on 65bb008c (UI lint, typecheck, unit tests). Earlier failing run 47623034764 on 8857b393 failed typecheck; fixed in 65bb008c.
- e2e-local green: run 47623512460 on 65bb008c.
- Tests cover: Reviews row routes to `/provider-reviews` with gate ON; inline group with gate OFF; category list ON; `CategoryStep` with gate OFF; ON by default assertion.

## UNVERIFIED-NATIVE

- Back gesture / hardware back from `/provider-reviews` returns to the Me tab. Verified by route config only, not on a device.
- "Electrician" wrapping at 320 px in the single-column list. Estimated to fit; not captured in any artifact.
