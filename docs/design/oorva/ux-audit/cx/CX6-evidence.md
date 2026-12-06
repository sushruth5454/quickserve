# CX6 evidence: Discovery and home

Scope: findings A-04, A-05, A-06, B-06, B-07, B-08, F-06 from `docs/22-Oorva-Screen-by-Screen-CX-Review.md`.
Gate: `cx = oorva_brand && oorva_cx_discovery`. With the gate OFF, rendering is unchanged from main.

## Findings and changes

| ID | Change | File |
|---|---|---|
| A-04 | Under `cx` with an active booking, the full card is replaced by a one-line strip below the search and assistant block. Same `/booking/[id]` destination and data. | `features/home/HomeV2.tsx` |
| A-05 | Location name allows two lines under `cx`. Search placeholder shortens to "Search services" when width < 360 under `cx`. | `features/home/HomeV2.tsx` |
| A-06 | Top-rated header gets `cx` and `subtitleLines={2}`. | `features/marketplaceScreens/TopRatedScreen.tsx` |
| B-06 | Turnaround and revisions chips are shown only when the value is > 0 under `cx`. Provider-profile inclusions and exclusions render as bullet lists under `cx`. | `features/booking/packages/PackageCard.tsx`, `features/catalogue/ArchetypeCategory.tsx`, `components/ProviderServicePackages.tsx` |
| B-07 | Creator proposal path is "Compare proposals" (primary) and the package section is "Choose a package" under `cx`. | `features/catalogue/ArchetypeCategory.tsx`, `features/marketplaceScreens/CategoryDetailScreen.tsx` |
| B-08 | Under `cx`, when a filter is active and results exist, a summary and "Clear filters" action appear above the list. Clear uses the same reset as the empty-state action. | `features/marketplaceScreens/CategoryDetailScreen.tsx` |
| F-06 | Under `cx`, quote-priced packages read "Price on request" with no "per <unit>" suffix. | `features/catalogue/ArchetypeCategory.tsx` |

## Tests

- `features/catalogue/__tests__/ArchetypeCategory.test.tsx`: legacy proposal label with the gate OFF; "Compare proposals" as the primary action with the gate ON.
- Not verified locally: no local test runs (policy). Results come from Lane CI and e2e-local.

## Open items

- Home: if `oorva_home_ux` is OFF but `cx` is ON, the full active card stays in its legacy position. The strip only renders when `oorva_home_ux` is ON.
- B-06: the zero-value rule is "hide when 0" and does not check the archetype's deliverable flag (not verified in the source).
- UNVERIFIED-NATIVE: the 320 px and 200 % text-scale behaviour (A-05) and the header subtitle wrap (A-06) need a device check. The e2e screenshots are web only.
