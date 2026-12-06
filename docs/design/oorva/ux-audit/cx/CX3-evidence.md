# CX3 evidence: Provider profile hub (G-01, G-02, G-03)

Branch `lane/ux-cx3`. Gate: `oorva_brand` AND `oorva_cx_provider` (registered in migration 0157, default ON). With either OFF the previous tree renders; `providerCx.test.tsx` proves it.

## Runs

| Check | Run | Result |
|---|---|---|
| Lane CI (tests only) | 47623414958 | green |
| E2E web (local Supabase) | 47623630597 | green |
| Baseline | 47619527736 (main 1232fe43) | n/a |

## Findings

| ID | Fix | Verified by |
|---|---|---|
| G-01 | Short action title, uncut tip (`subtitleLines` 4), text chip "Required" / "Recommended" / "Done" on every row | after 234 |
| G-02 | Order: header with one live line, Set up to go live (open required items, completed ones collapsed into "N done"), Grow your profile, Manage (destructive last). Section rows show a state chip instead of "To do" | after 234, 263 |
| G-03 | Onboarding review shows one statement ("Live — N required steps left", "Not live — ...") derived from `completeness()` and the go-live state | after 233 |

All actions stay reachable (Preview, Share profile, Holiday mode, Reviews when `review_replies` is on, Deactivate with its confirmation). `oorva_onboarding_ux` credential repairs still render first.

## Screenshots (Pass B, all Oorva switches ON; artifact `e2e-local-screenshots`)

| Screen | Before (run 47619527736) | After (run 47623630597) |
|---|---|---|
| Provider profile hub | pass-b/234-provider-profile-hub.png | pass-b/234-provider-profile-hub.png |
| Onboarding review | pass-b/233-onboarding-resume-review.png | pass-b/233-onboarding-resume-review.png |
| New provider hub (under review) | pass-b/263-new-pro-hub.png | pass-b/263-new-pro-hub.png |

Names were confirmed by viewing the images. The seeded demo provider is live with two required items open, so the statement reads "Live — 2 required steps left" (taken from the data, no new live logic).

## Not verified

- UNVERIFIED-NATIVE: layout on iOS and Android devices (web screenshots only).
