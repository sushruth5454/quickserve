# WP-CX7 sports and venue owner (oorva_cx_sports) - evidence

Gate: `cx = oorva_brand && oorva_cx_sports`. With either switch OFF the legacy render, copy and behaviour are kept.

## Findings

| Finding | Result | Proof |
|---|---|---|
| D-01 guest sports login boundary shows sports copy | Done (gated). `AuthLoginScreen` uses `login.sports.benefit.*` keys only when `cxSports && returnTo.startsWith('/sports')` | `sports/__tests__/sportsLoginBenefits.test.tsx`: gate ON sports return shows `login.sports.benefit.*`; `oorva_cx_sports` OFF and `oorva_brand` OFF show `login.benefit.*`; gate ON with a non-sports return keeps `login.benefit.*`. |
| D-02 /sports at 320 px two columns | Done (gated). `SportsIndexScreen` renders `CategoryTile` at `width: '48%'`; OFF path keeps `TileGrid` | Screenshot 53 after (`CX7\after\pass-b`) shows two-column tiles; before shows one full-width tile per row. e2e-local `47640512581` Pass B green (incl. photo smoke `IMG-category-display-format`). `sports/__tests__/sportsIndexGrid.test.tsx`: gate ON renders the two-column grid and keeps `imageUri`; `oorva_cx_sports` OFF and `oorva_brand` OFF keep the legacy `TileGrid`. |
| D-03 footer labels and price caption at 320 px | Done (gated). Shorter sports/recurring/resource CTA copy at narrow widths; `PriceFooter` hides the empty caption when `!amountLabel && cta.cx` | `PriceFooter` test added; e2e-local `47640512581` green (Pass B `/^Send request to /` above 360 px). Screenshots 175/180/220 after captured. |
| D-04 owner vs customer status label | Done. `getSportsBookingStatusLabelForViewer` in `sports/model.ts`: customer "Waiting for venue", owner "Needs your response" | `bookingViewer.test.ts`; Lane CI `47643293874` green. |
| D-05 inline Accept/Decline on owner request card | Done (gated). Accept inline using the existing confirmation and `decideSportsBooking`. Decline opens the detail screen so the required reason can be collected. | Decision accepted by owner. `managementState.test.ts` D-05 test: cx=true gives owner viewer and `onAccept` calling the handler; cx=false gives neither. |
| D-06 /sports/manage order | Done (gated). Today and requests before venue, staff and availability (`venueOpsUxEnabled || cx`) | `managementState.test.ts` D-06 order test. |
| D-07 owner time fields wrap at 320 px | Done (gated), stacked time fields in `ResourceScheduleSections.tsx` (outside owned list, see below) | Screenshots 220/219 captured. Visual pair not re-reviewed in this pass. |
| D-08 /sports/bookings empty-state next step | Done (gated). "Find a venue" `actionLabel` on `EmptyState` | `sports/__tests__/sportsBookingsEmptyState.test.tsx`: gate ON shows "Find a venue" (pushes `/sports`); `oorva_cx_sports` OFF and `oorva_brand` OFF show no action. |
| D-09 decline reason only after Decline | Done (gated). `declineOpen` state in `SportsBookingDetailScreen`; reason still required to decline | `sports/__tests__/sportsBookingDecideScreen.test.tsx` (screen-level): gate ON shows Accept/Decline with no reason Input; Decline disabled while `reason.trim().length < 3`, then calls `decideSportsBooking(id, false, reason.trim())` once; Accept calls `decideSportsBooking(id, true)` once. `oorva_cx_sports` OFF and `oorva_brand` OFF show the reason Input at once. |
| D-10 grouped bookings (needs action, upcoming, past) | Done (gated). `groupCustomerSportsBookings` in `sports/model.ts` | `bookingViewer.test.ts`. |

## Decision: D-05
Accept is inline with the existing confirmation and handler. Decline opens the booking detail so the required reason can be entered there. Accepted by the owner.

## Files outside the owned list (one-line reasons)
- `RecurringNewDetailScreen.tsx`: D-03 recurring CTA copy at narrow width. Also needed a `useWindowDimensions` stub in its tests.
- `ResourceScheduleSections.tsx`: D-07 stacked Opens/Closes fields.
- `ResourceEditorSection.tsx`: D-03 "Save resource" label at narrow width.
- `SportsVenueBookingScreen.tsx`: D-03 footer CTA at narrow width.
- `PriceFooter.tsx` (+ test): D-03 empty price caption hidden, behind `cta.cx`.
- `AuthLoginScreen.tsx`: D-01 sports login benefit copy, gated.
- `recurring/__tests__/creationReadiness.test.tsx`, `layout.test.tsx`: test-only `useWindowDimensions` mock needed by the recurring CTA change.

## Not covered
- UNCAPTURED states (no e2e capture): sports booking detail, sports owner booking detail, create venue form. Covered only by the unit tests listed above.
- UNVERIFIED-NATIVE: touch and back-gesture behaviour on device. Not observed.
- Test files: `sports/__tests__/sportsBookingDecideScreen.test.tsx` (D-04, D-05, D-09), `sportsBookingsEmptyState.test.tsx` (D-08), `sportsIndexGrid.test.tsx` (D-02), `sportsLoginBenefits.test.tsx` (D-01), `bookingViewer.test.ts` (D-04, D-10), `sports/manage/__tests__/managementState.test.ts` (D-05, D-06).
- Test status: the tests were NOT run locally. Lane CI is the only run.

## Screenshot pairs reviewed (before = batch-2 `47630413046`, after = e2e-local `47640512581`)
- 53 sports grid 320: viewed both. Before is one full-width tile per row. After is two columns. The OFF path is the legacy image. Change confirmed.
- 295 create venue form: viewed both. SHA256 identical before and after, as expected for an untouched screen.
- 305: same image as 53 (same SHA256 `5CAB032A…`). Not viewed on its own.
- 175, 180, 217: SHA256 identical before and after. These IDs are not sports screens: 175 is the AC Repair category, 180 is the dark me/customer screen, and 217 is the dashboard next-job screen. Not a D-03 / D-07 / D-01 proof. No change claimed.
- 219 and 220: the hashes differ. I did not view either image, so no visual change is claimed. Their content was not confirmed as the D-07 owner-hours screen. The D-07 owner-screen pair is NOT verified visually.
- The D-03 footer pairs (180 sports, 175 recurring, 220 "Save resource") are NOT verified visually. The owner-listed IDs do not map to those screens. Verified by e2e Pass B text assertions only.

## Runs
- Lane CI green on app code `b94c334d`: `47640304439`; green on test commit `188eb949`: `47643293874`.
- e2e-local green on `b94c334d`: `47640512581`.
- Lane CI green on final head `a20f4e9` (test-only fix): `47665285527`. Earlier red runs `47644918564`, `47645338652`, `47665005756` were test-file typecheck and syntax errors, fixed in test files only.
- Main merge: `origin/main` (`98a948b4`) has no file overlap with this branch (checked by file list). Merged for the final head; e2e-local was not re-dispatched because the branch's own app code is unchanged from `b94c334d`.
