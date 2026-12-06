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

- `features/home/__tests__/HomeV2.test.tsx`: "HomeV2 CX discovery" block covers gate ON (default) and OFF, search placeholder at width < 360, and strip order.
- `features/booking/packages/__tests__/PackageCard.test.tsx` (new): zero-value chips hidden under `cx`; inclusions and exclusions as lists.
- `components/__tests__/ProviderServicePackages.test.tsx` (new): same chip and list rules.
- `features/catalogue/__tests__/ArchetypeCategory.test.tsx`: legacy label with the gate OFF; "Compare proposals" primary with the gate ON; "Price on request" without "per <unit>".
- Not covered by unit tests: `TopRatedScreen.tsx` and `CategoryDetailScreen.tsx` (B-08 filter summary and clear action).
- Lane CI run 47624071770 (head 8a4022e8): pass. e2e-local run 47624301375 (head 8a4022e8): pass.

## Screenshot evidence

Before = baseline run 47619527736 (main 1232fe43). After = e2e-local run 47624301375, Pass B (all Oorva ON). Files under `files\cx-screens\CX6\{before,after}\pass-b\`.

| Finding | Before | After | Result |
|---|---|---|---|
| A-04 home order | `30-home.png` (active card full, above search) | `30-home.png` (search, assistant, then one-line "Active booking" strip, then categories) | Confirmed |
| A-05 320 px search | `278-ux-320-home.png` ("Search services, shops, venu…") | `278-ux-320-home.png` ("Search services") | Confirmed |
| A-05 location at 200 % text | `307-ux-200-text-home.png` ("Benz Circle, / Vijayawad…") | `307-ux-200-text-home.png` (location wraps in full: "Benz Circle, / Vijayawada / Demo") | Confirmed (e2e run 47628010682); native check still UNVERIFIED-NATIVE |
| A-06 top-rated subtitle | `57-top-rated-see-all.png` (one line, cut) | `57-top-rated-see-all.png` (two lines, readable) | Confirmed |
| B-07 creator category | `87-category-bridal-makeup.png` | `87-category-bridal-makeup.png` ("Compare proposals" primary, "Choose a package" section, "Price on request", bulleted Includes) | Confirmed |
| B-08 filtered list | `106-category-filter-applied.png` | `106-category-filter-applied.png` ("1 filter applied · 1 pro" and "Clear filters" above the list) | Confirmed |

## Open items

- Home: if `oorva_home_ux` is OFF but `cx` is ON, the full active card stays in its legacy position. The strip only renders when `oorva_home_ux` is ON.
- B-06: the zero-value rule is "hide when 0" and does not check the archetype's deliverable flag (not verified in the source).
- F-06: "Price on request" appears in the price slot on the title row, not on its own line as the finding asked for. Behaviour is correct (no "per <unit>"), placement is not changed.
- UNVERIFIED-NATIVE: the header subtitle wrap (A-06) and the 200 % location wrap (A-05) need a native-device check. The e2e screenshots are web only.
- Unit tests cover ON and OFF states for `TopRatedScreen.tsx` and `CategoryDetailScreen.tsx`, plus `HomeV2.tsx`, `PackageCard`, `ProviderServicePackages` and `ArchetypeCategory`.
- Screenshot file names: the e2e run 47628010682 file `283-new-pro-portfolio.png` is a mis-capture (provider payouts screen). The home 200 % image is `307-ux-200-text-home.png`.
- Final run IDs: Lane CI 47627785359 (a033d427, green). e2e-local 47628010682 (a033d427, green). Screenshots in `files\cx-screens\CX6\after-final\`.
