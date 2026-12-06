# Oorva — Interaction Consistency Plan

| Field | Value |
|---|---|
| Scope | Repeated interactions across all roles: date and time selection, slot picking, schedule summaries, price summaries and pay footers, destructive confirmations, photo/attachment picking, rating display |
| Baseline | `main` `41683ebf` (5 Dec 2026) |
| Evidence | Read of every scheduling screen listed in §1 and the shared library `app/src/components/ui/*` at the baseline |
| Parent | [Doc 20](20-Oorva-UX-Audit-and-Redesign-Blueprint.md) (one design system); [category display format](design/oorva/ux-audit/category-display-format.md) |
| Switches | New layouts render only with `oorva_brand` **and** the area switch (`oorva_booking_ux`, `oorva_recurring_ux`, `oorva_sports_ux`, `oorva_venue_ops_ux`, `oorva_rfq_ux`, `oorva_creators_ux`). Switches OFF ⇒ current UI unchanged (Pass A identical) |

## Summary

Every scheduling flow builds its own picker. Seven screens show seven different ways to choose a date:
- day chips in rows of 7 or 14;
- chips with `\n` labels;
- "Choose dates" chips;
- `YYYY-MM-DD` text inputs;
- 3-day / 14-day presets;
- 24-hour text inputs;
- a calendar that exists only for the merchant view.

No date-picker component or library exists, and `PriceBreakdown` is exported but used by **no** screen.

**The standard:** one calendar sheet for every date, one slot picker for every time choice, one schedule summary line, one price breakdown and one pay footer. Five work packages implement it in parallel, each behind the existing switches.

## 1. Findings

| # | Screen / role | File | Today | Problem |
|---|---|---|---|---|
| F1 | Book a home service (customer) | `features/booking/book/BookScheduleSection.tsx:30-112` | ASAP card + 7 day chips + 2-hour window chips | Its own chip strip; summary "arrives … between …" |
| F2 | Package / session booking (customer) | `features/booking/packages/PackageBookingScreen.tsx:453-544` | ASAP chip + day chips with `\n` labels + window chips | Different chip shape and ASAP copy from F1 ("within ~1 hour" vs "Pros accept in ~15 min"); summary "Selected: …" |
| F3 | New recurring plan (customer) | `features/serviceScreens/RecurringNewDetailScreen.tsx:271-290,648-795` | Weekday buttons, date chips, custom "Choose dates" chips, end-date paging by month | Third date pattern; multi-date picking by chips |
| F4 | Recurring reschedule (provider) | `features/serviceScreens/RecurringProviderDetailScreen.tsx:224-237,306-360` | 14 date chips + time choices + reason | Fourth pattern |
| F5 | Sports venue booking (customer) | `features/sports/SportsVenueBookingScreen.tsx:178-184,274-349` | 14-day date strip + slot grid + duration chips | Fifth pattern; slot cell styling differs from F1/F2 windows |
| F6 | Venue hours, prices, blocked times (owner) | `features/sports/manage/ResourceScheduleSections.tsx:28-139` | Typed `HH:MM` 24-hour inputs, typed `YYYY-MM-DD` date | Error-prone text entry; 24-hour format used nowhere else |
| F7 | New request (customer) | `features/serviceScreens/RequestNewScreen.tsx:299-313` | Segmented "Pick a date" vs urgent options | Date entry differs from booking |
| F8 | New RFQ (customer) | `features/marketplaceScreens/RfqNewScreen.tsx:219-225` | 3-day / 14-day preset chips only | Cannot pick an exact needed-by date |
| F9 | Price summaries | `features/booking/book/BookAddressPriceSections.tsx:70-83`, `PackageBookingScreen.tsx:367-369,448-451,575-578`, `features/serviceScreens/QuoteDetailScreen.tsx:631-642` | Hand-assembled `PriceRow` lists | Shared `PriceBreakdown` (`components/ui/PriceRow.tsx:54-64`) unused; total and fee rows differ per screen |
| F10 | Destructive confirmations | `features/sportsScreens/SportsBookingDetailScreen.tsx:123-128` (`window.confirm` + `Alert.alert`), `features/marketplaceScreens/RfqDetailScreen.tsx:268` (`Alert.alert`) | Native alerts | Shared `useConfirm` sheet (`components/ui/Confirm.tsx`) used elsewhere |
| F11 | Photo picking | `useBookScreenController.ts:159`, `QuoteDetailScreen.tsx:328` (quality 0.6), `AssistantScreen.tsx:492`, `providerOnboarding/media.ts:40-50`, `adminBranding/useBrandingController.ts:299` | Five call sites, different options | One helper exists for onboarding only (`media.ts`) |
| F12 | Rating display | `components/ProviderMeSections.tsx:232,243`, `providerProfile/ProviderReviewsSection.tsx:54,124`, `providerReviews/ProviderReviewsScreen.tsx:23,123` | Star sizes 13, 14, 16 | No size rule |

Out of scope here: `ProposalComposeDetailScreen.tsx` (deliver-by date) is still being changed on unmerged doc-18 branches (`lane/oorva-o22-delivery-b109-v2`, `integrate/db-batch-113`). Apply the date standard to it after those merge.

## 2. Standards

### 2.1 Date — `DateField` + `CalendarSheet`

```
 ┌──────────────────────────────────────────────┐
 │ 📅  Date                                      │
 │     Wed, 10 Dec                       Change ›│   ← DateField (row, 56 high)
 └──────────────────────────────────────────────┘
          tap ▼
 ┌──────────── CalendarSheet (BottomSheet) ─────┐
 │  [Today] [Tomorrow] [This weekend]            │   ← quick chips (only enabled days)
 │  ‹   December 2026   ›                        │
 │  M  T  W  T  F  S  S                          │
 │  1  2  3  4  5  6  7                          │
 │  8  9 (10) 11 12 13 14   ← selected = primary │
 │  ·  ·  ·  disabled = muted, strike-free       │
 │            [ Done ]                           │
 └───────────────────────────────────────────────┘
```

| Rule | Value |
|---|---|
| Entry | Every single-date choice is a `DateField` that opens `CalendarSheet`. No day-chip strips, no typed dates |
| Modes | `single` (default), `multiple` (recurring custom dates, max N), `range` (blocked times) |
| Limits | `minDate`, `maxDate`, and `isDateEnabled(dateKey)` for availability. Disabled days are muted and not tappable, with an accessibility label "…, unavailable" |
| Timezone | All keys are IST date keys from `lib/schedule.ts` (`istDateKey`, `SERVICE_TIMEZONE`). No device-local dates |
| Format | Field: `Wed, 10 Dec` (`dayLabel`). Header: `December 2026`. Week starts Monday |
| Quick chips | Today, Tomorrow, This weekend (first enabled Sat/Sun). A chip is shown only when its day is enabled |
| Default | Booking flows pre-select the first enabled day, so the field is never empty |
| Sheet | Existing `components/ui/BottomSheet` with a `Done` footer; the grid cell is ≥ 44×44 |

### 2.2 Time — `SlotPicker`

| Rule | Value |
|---|---|
| Layout | Groups **Morning** (< 12:00), **Afternoon** (12:00–16:59), **Evening** (≥ 17:00), each a 3-column grid of equal chips; 2 columns below 360 px or at font scale ≥ 1.3 | Pass: priced sports chips show the start time only (price on line 2), so no chip label wraps at 393 or 320 px; half-width TimeField rows use compact so values are not clipped |
| Label | 12-hour: `10 AM – 12 PM` for windows; `6:00 PM` + optional price line `₹600` for sports slots |
| States | available · selected (primary fill) · unavailable (muted, not tappable) · full (muted + "Full") |
| Selection | `single` or `contiguous` (sports multi-slot, max from `getAvailableSportsDurations`) |
| Empty day | Inline "No times left on Wed, 10 Dec" + "Next available: Thu, 11 Dec" button |
| ASAP | `AsapOption` card above the date field, one component everywhere: title "As soon as possible", subtitle from the archetype (`~15 min to accept` for inspect/quote, `within ~1 hour` for fixed). Disabled with the reason when unavailable |

### 2.3 Time of day (owner settings) — `TimeField`

Venue hours, price-rule ranges and block times use a `TimeField` that opens a sheet listing times in 30-minute steps in 12-hour format. This replaces the typed `HH:MM` inputs. Values are still stored as `HH:MM` 24-hour strings, so there's no data change.

### 2.4 Schedule summary — `ScheduleSummary`

The same line is used under every picker and on review steps, booking detail, recurring detail and assistant draft cards:
- `Wed, 10 Dec · 10 AM – 12 PM`
- `As soon as possible`
- `Every Mon & Thu · from 15 Dec`

One formatter, `formatSchedule()`, goes in `lib/schedule.ts`.

### 2.5 Price summary and pay footer

- Every price summary uses `PriceBreakdown` (lines + total), not hand-assembled rows.
- Fee and discount rows use `hint` for explanations. The total row is labelled exactly "To pay now", or "Total" when nothing is paid now.
- The pay or confirm CTA goes in `Screen` `footer` using `FooterActions`, with one primary action per screen.

### 2.6 Confirmations, photos, ratings

- Every destructive action uses `useConfirm` with `destructive: true`. Title: "<Verb> <object>?" Confirm label: the verb ("Cancel booking", "Remove"). No `Alert.alert` or `window.confirm`.
- Photos: one `pickImages({ max, source })` helper in `lib/media.ts`, reusing `providerOnboarding/media.ts` logic: quality 0.7, long edge ≤ 1600 px, permission-denied and cancel handling. The onboarding helper re-exports it.
- Ratings: `RatingStars` size 14 in lists and rows, 16 in summaries and headers. Nothing else.

## 3. Work packages

All new UI is behind the switches in the header. Every WP: own worktree `Q:\repos\quickserve-cx-<wp>` from current `origin/main`, branch `lane/cx-<wp>`, Lane CI + e2e-local green, unit tests for new logic. No edits to `e2e/web-smoke.mjs` or `e2e/e2e-flags.json` (CX6 adds screenshots after the image-wiring lane `lane/ux-wp8-images` merges).

| WP | Scope | Files (single writer) | Depends on | Model / effort |
|---|---|---|---|---|
| **CX1** Schedule foundation | `CalendarSheet`, `DateField`, `SlotPicker`, `AsapOption`, `TimeField`, `ScheduleSummary` + `formatSchedule`, calendar month model, tests | new `app/src/components/schedule/*` (own `index.ts`), `app/src/lib/schedule.ts` | — | Sonnet 5.5, high |
| **CX2** Service booking | F1, F2 + F9 for these screens | `features/booking/book/BookScheduleSection.tsx`, `BookAddressPriceSections.tsx`, `BookScreenContent.tsx`, `useBookScreenController.ts`, `features/booking/packages/PackageBookingScreen.tsx`, `packageModel.ts` | CX1 | Sonnet 5.5, medium |
| **CX3** Recurring | F3, F4; schedule summary on recurring detail | `features/serviceScreens/RecurringNewDetailScreen.tsx`, `RecurringProviderDetailScreen.tsx`, `RecurringDetailScreen.tsx`, `features/recurring/*` | CX1 | Sonnet 5.5, medium |
| **CX4** Sports | F5, F6; sports cancel confirmation (F10) | `features/sports/SportsVenueBookingScreen.tsx`, `features/sports/manage/ResourceScheduleSections.tsx`, `features/sportsScreens/SportsBookingDetailScreen.tsx`, `features/sportsScreens/SportsCheckoutDetailScreen.tsx` | CX1 | Haiku 5.5, medium |
| **CX5** Requests, RFQ, quotes | F7, F8; RFQ cancel confirmation (F10); quote price summary (F9) | `features/serviceScreens/RequestNewScreen.tsx`, `features/marketplaceScreens/RfqNewScreen.tsx`, `features/marketplaceScreens/RfqDetailScreen.tsx`, `features/serviceScreens/QuoteDetailScreen.tsx` | CX1 | Haiku 5.5, medium |
| **CX6** Photos, ratings, summary sweep, E2E | F11, F12; `ScheduleSummary` in booking detail and assistant cards; E2E screenshots for all CX screens at 393 and 320 px | new `app/src/lib/media.ts`, `providerOnboarding/media.ts`, `platformScreens/AssistantScreen.tsx`, `adminBranding/useBrandingController.ts`, `components/assistant/AssistantCards.tsx`, `bookingDetail/BookingDetailScreen.tsx`, `components/ProviderMeSections.tsx`, `providerProfile/ProviderReviewsSection.tsx`, `providerReviews/ProviderReviewsScreen.tsx`, `e2e/*` | CX2–CX5 merged, `lane/ux-wp8-images` merged | Haiku 5.5, medium |

**Order:** CX1 → (CX2, CX3, CX4, CX5 in parallel) → CX6. Batches of up to 4 lanes are merged into `integrate/cx-batch-N` on current `origin/main`, then go through e2e-local and a fast-forward to `main`.

## 4. Acceptance

| Check | Pass condition | Status (CX6c) |
|---|---|---|
| One date pattern | No day-chip strip, `\n` chip label or typed date remains in the screens in §1 when the switches are on; every date opens `CalendarSheet` | Pass: Book, package, recurring, sports, RFQ, request-new, provider reschedule, proposal deliver-by, venue-owner block date (verification.md) |
| Availability | Disabled calendar days and slots match today's availability functions (`windowAvailable`/`windowFits`, `getSportsSlots`/`slotCellState`, recurring capabilities); unit tests compare old and new enabled sets for the same inputs | Unit tests |
| One slot pattern | Booking, package and sports slots render through `SlotPicker` with identical chip sizes and states | Pass |
| Summary | Every screen shows `formatSchedule()` output; no "arrives … between …" / "Selected: …" variants | Pass |
| Prices | `PriceBreakdown` used in booking, package, quote and sports checkout; total label rule holds | Pass: 'To pay now'/'Total' row on book, package and sports checkout; quote shows the breakdown lines and the 'Send quote · ₹N' footer (the workflow-layout quote editor has no Total row) |
| Owner inputs | Venue hours, price rules and blocks are set without typing; stored values unchanged | Pass: no typed hours/date inputs on the venue-owner screen with the switches ON; Opens/Closes/From/Until open the time list, block date opens CalendarSheet |
| Confirmations | No `Alert.alert` / `window.confirm` in `app/src` (excluding tests) | Pass (grep clean) |
| Legacy | Switches OFF ⇒ Pass A screenshots unchanged | Pass (Pass A) |
| Layout | No clipped or wrapped labels at 320 px and 200 % text in the calendar, slots and summary | Pass: priced sports chips show the start time only (price on line 2), so no chip label wraps at 393 or 320 px; half-width TimeField rows use compact so values are not clipped |

## 5. Open items

- Proposal deliver-by date: apply §2.1 after doc-18 branches merge (see §1).
- Native date-picker parity (iOS/Android haptics, accessibility rotor) is **UNVERIFIED-NATIVE** until device checks.

## 6. Schedule components (CX1, as implemented)

Import from `app/src/components/schedule` (own `index.ts`; not re-exported from `components/ui`). Pure helpers live in `app/src/lib/schedule.ts`. All date keys are IST `YYYY-MM-DD`; `DateInput` = `Date | string` (ISO or date key).

| Component | Props |
|---|---|
| `CalendarSheet` | `visible`, `onClose`, `mode?: 'single'｜'multiple'｜'range'` (default `single`), `value: string[]`, `onChange(string[])`, `minDate?`, `maxDate?`, `isDateEnabled?(dateKey)`, `maxSelections?`, `title?`, `now?` |
| `DateField` | CalendarSheet props minus `visible`/`onClose`, plus `label?` (default "Date"), `placeholder?`, `error?`, `disabled?`, `testID?` |
| `SlotPicker` | `slots: SlotItem[]`, `selection: 'single'｜'contiguous'`, `value: string[]`, `onChange(string[])`, `maxContiguous?`, `emptyText?`, `onNextAvailable?`, `nextAvailableLabel?`, `onReject?('unavailable'｜'gap'｜'max')`, `testID?` |
| `AsapOption` | `selected`, `onPress`, `disabled?`, `disabledReason?`, `subtitle?`, `testID?` (title "As soon as possible") |
| `TimeField` | `value` ('HH:MM' 24 h, shown 12 h), `onChange`, `label?`, `min?`, `max?`, `step?` (default 30), `placeholder?`, `error?`, `disabled?`, `testID?` |
| `TimeListSheet` | `visible`, `onClose`, `value`, `onChange`, `min?`, `max?`, `step?`, `title?` (picking a time closes the sheet) |
| `ScheduleSummary` | `schedule: ScheduleInput`, `variant?: 'callout'｜'footnote'`, `testID?` |

- `value` is always `string[]` of date keys, including in `single` mode. `range` is `[start]` while the end is open and `[start, end]` once picked; Done turns `[start]` into `[start, start]`. `onChange` fires on every tap; Done only closes.
- `SlotItem` = `{ key, start, end?, label?, priceLabel?, state: 'available'｜'unavailable'｜'full' }`. Slots group by IST start hour (Morning < 12, Afternoon < 17, Evening). Contiguous mode: tap beside the run to extend, tap an end to shrink, tap inside to restart, anything else is rejected as `gap` (`max` when `maxContiguous` is reached); `onReject` lets the screen explain.
- `ScheduleInput` kinds: `{kind:'asap'}`, `{kind:'date', date}`, `{kind:'window', date, startHour, endHour}`, `{kind:'slot', start, end?}`, `{kind:'recurring', weekdays (0 = Sunday), from?}`. `formatSchedule()` gives "As soon as possible", "Wed, 10 Dec · 10 AM – 12 PM", "Wed, 10 Dec · 6:00 PM – 8:00 PM", "Every Mon & Thu · from 15 Dec".
- `lib/schedule.ts` additions: `buildMonthGrid`, `dateKeyToDate`, `addMonths`, `formatMonthTitle`, `quickDateChips`, `dayPart`, `formatWindow`, `formatSlotTime`, `formatTimeOfDay`, `parseTimeOfDay`, `formatSchedule`. Weekday names come from the calendar (10 Dec 2026 is a Thursday; the "Wed" above is only an example).
- Documented minima (not theme tokens): calendar cell 44, field row 56, ASAP card 64, today ring 2. Slot chips use `minTouch`.
- Layout: slot chips are 3 columns, 2 below 360 px or at font scale ≥ 1.3. Disabled days and slots are muted and not pressable.
