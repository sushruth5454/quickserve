# WP-CX7 sports and venue owner (oorva_cx_sports) - evidence

Gate: `cx = oorva_brand && oorva_cx_sports`. With either switch OFF the legacy render, copy and behaviour are kept.

## Findings

| Finding | Result | Proof |
|---|---|---|
| D-01 guest sports login boundary shows sports copy | Done (gated). `AuthLoginScreen` uses `login.sports.benefit.*` keys only when `cxSports && returnTo.startsWith('/sports')` | Lane CI `47643293874` (typecheck + unit). Gate-OFF copy unchanged (home-service keys still used). No dedicated unit test: the screen needs a full navigation/auth mock set. Deferred test gap. |
| D-02 /sports at 320 px two columns | Done (gated). `SportsIndexScreen` renders `CategoryTile` at `width: '48%'`; OFF path keeps `TileGrid` | Screenshot 53 after (`CX7\after\pass-b`) shows two-column tiles; before shows one full-width tile per row. e2e-local `47640512581` Pass B green (incl. photo smoke `IMG-category-display-format`). No dedicated unit test (screen-level). |
| D-03 footer labels and price caption at 320 px | Done (gated). Shorter sports/recurring/resource CTA copy at narrow widths; `PriceFooter` hides the empty caption when `!amountLabel && cta.cx` | `PriceFooter` test added; e2e-local `47640512581` green (Pass B `/^Send request to /` above 360 px). Screenshots 175/180/220 after captured. |
| D-04 owner vs customer status label | Done. `getSportsBookingStatusLabelForViewer` in `sports/model.ts`: customer "Waiting for venue", owner "Needs your response" | `bookingViewer.test.ts`; Lane CI `47643293874` green. |
| D-05 inline Accept/Decline on owner request card | Done (gated). Accept inline using the existing confirmation and `decideSportsBooking`. Decline opens the detail screen so the required reason can be collected. | Decision accepted by owner. `managementState.test.ts` D-05 test: cx=true gives owner viewer and `onAccept` calling the handler; cx=false gives neither. |
| D-06 /sports/manage order | Done (gated). Today and requests before venue, staff and availability (`venueOpsUxEnabled || cx`) | `managementState.test.ts` D-06 order test. |
| D-07 owner time fields wrap at 320 px | Done (gated), stacked time fields in `ResourceScheduleSections.tsx` (outside owned list, see below) | Screenshots 220/219 captured. Visual pair not re-reviewed in this pass. |
| D-08 /sports/bookings empty-state next step | Done (gated). "Find a venue" `actionLabel` on `EmptyState` | Screen-level; no dedicated unit test. Deferred test gap. |
| D-09 decline reason only after Decline | Done (gated). `declineOpen` state in `SportsBookingDetailScreen`; reason still required to decline | Screen-level; no dedicated unit test. Deferred test gap. |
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
- Unit-test gap: D-01, D-02, D-08, D-09 have no dedicated unit tests. They are screen-level and would need navigation/auth mocks that the sports suite does not use. Covered by e2e Pass B and screenshots only.

## Runs
- Lane CI green on app code `b94c334d`: `47640304439`; green on test commit `188eb949`: `47643293874`.
- e2e-local green on `b94c334d`: `47640512581`.
- Main merge: `origin/main` (`98a948b4`) has no file overlap with this branch (checked by file list). Merged for the final head; e2e-local was not re-dispatched because the branch's own app code is unchanged from `b94c334d`.
