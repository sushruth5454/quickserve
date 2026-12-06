# Oorva — Screen-by-Screen Customer-Experience Review

| Field | Value |
|---|---|
| Scope | Every screen, every role: customer, home-service provider, merchant, venue owner, creator, admin. The review itself changed no application code; the work packages it proposed are tracked in [section 5](#5-implementation-status). |
| Code baseline | `main` `ab99d4d3`. The screenshots come from the green run on `99d3905a` (`integrate/cx-batch-4`); the one later commit changes a test and an evidence file only |
| Rendered evidence | 284 `pass-b` screenshots from the green E2E web (local Supabase) run [47589955432](https://github.com/sushruth5454/quickserve/actions/runs/47589955432), artifact `e2e-local-screenshots`. Expo **web** build at an iPhone-size viewport (393 px logical width, DPR 3), plus 320 px, 200 % text and dark-mode variants. Screenshot numbers below are the file-name prefixes in that artifact |
| Switch state in `pass-b` | Historical (before the Oorva-default migration 0173). At the time: **ON:** `oorva_brand`, `oorva_home_ux`, `oorva_auth_ux`, `oorva_admin_money_ux`, `oorva_booking_ux`, `oorva_recurring_ux`, `oorva_sports_ux`, `oorva_venue_ops_ux`, `oorva_rfq_ux`, `oorva_creators_ux`, `category_images`. **OFF:** `oorva_account_ux`, `oorva_catalogue_ux`, `oorva_comms_ux`, `oorva_onboarding_ux`, `oorva_provider_ux`, `oorva_shops_ux`, `oorva_merchant_shop_ux`, `oorva_business_staff_ux`, `oorva_admin_ops_ux`, `oorva_admin_config_ux`, `oorva_ai_ux`, `oorva_external_brand`, `review_replies`. Since 0173 every Oorva switch is ON by default and the E2E pass runs with all of them ON. Every finding below that depends on one of the OFF switches was checked against the code that switch enables; the row says so where the legacy capture and the Oorva layout differ |
| Not rendered | Native iOS/Android. Every native-only behaviour is **UNVERIFIED-NATIVE** and is not claimed |
| Already covered | [Doc 20](20-Oorva-UX-Audit-and-Redesign-Blueprint.md) and its [verification](design/oorva/ux-audit/verification.md), [doc 21](21-Oorva-Interaction-Consistency-Plan.md), [category display format](design/oorva/ux-audit/category-display-format.md). Items still open from those are marked **REMAINING** with their original ID; nothing already fixed is re-reported |
| Palette and tokens | Fixed by [doc 19](19-Oorva-Colour-Exploration-and-Design-Tokens.md). No colour change is proposed anywhere in this review |
| Companion | [Screen inventory](design/oorva/ux-audit/screen-inventory.md) (89 routes) |

## Summary

64 findings across eight areas: **2 P0, 20 P1, 37 P2, 5 P3**. 51 are new; 13 are items from doc 20 that are still open.

| Area | P0 | P1 | P2 | P3 | Total |
|---|---|---|---|---|---|
| A. Auth, home, location | 1 | 4 | 1 | 1 | 7 |
| B. Category, provider, booking, checkout | 0 | 3 | 5 | 1 | 9 |
| C. Activity, booking detail, notifications | 1 | 0 | 5 | 0 | 6 |
| D. Sports and venue owner | 0 | 2 | 8 | 0 | 10 |
| E. Shops, products, merchant | 0 | 4 | 4 | 0 | 8 |
| F. Creators, proposals, recurring | 0 | 0 | 5 | 2 | 7 |
| G. Provider | 0 | 4 | 1 | 0 | 5 |
| H. Admin | 0 | 3 | 8 | 1 | 12 |
| **Total** | **2** | **20** | **37** | **5** | **64** |

**Severity:** P0 = blocks a task, shows a blank or broken screen, risks money or data, or is a severe brand/layout fault on first use. P1 = clear hierarchy, layout or state defect on a primary flow. P2 = inconsistency or extra effort. P3 = polish.

**Evidence tags:** a row marked *(code)* was read from source and has no screenshot; every other row cites at least one screenshot.

### Issues reported by the owner

| Reported | Finding | What was found |
|---|---|---|
| Login: brand name sits in the middle, out of layout | **A-01** (P0), A-02 | On `/login` the Oorva logo is rendered about 30 px to the right of the title and tagline edge (screenshot 06: logo glyph starts at x≈54 px, "Log in or sign up" at x≈24 px). The logo is drawn in a fixed 180×50 image box with `contentFit="contain"` (`BrandLogo.tsx`), so the artwork is not left-aligned with the text column. `/role` repeats the brand three times (A-02) |
| Notifications screen is blank | **C-01** (P0) | The screen has two states that look blank: a signed-out or no-user session returns an empty list straight to the "No notifications yet" empty state with no action, and a request that never settles keeps four skeletons forever with no timeout. No screenshot of either state exists, so the exact trigger is **UNVERIFIED** until captured (see WP-CX-CAP) |
| Provider profile is clunky and in the wrong order | **G-01, G-02** (P1), G-03 | The hub shows the go-live card, then a "Profile strength" card with three truncated tips, and only then the sections, which show a bare "To do". Required items show an "!" icon and recommended items a lightbulb, with no text label. A proposed order is in [Provider profile hub — proposed order](#provider-profile-hub--proposed-order) |

## 1. Findings by area

Fixes use existing components and tokens (`Card`, `ListItem`, `Chip`, `Badge`, `EmptyState`, `ErrorState`, `InlineAlert`, `PriceFooter`, `ProgressBar`). Patterns follow current iOS and Material conventions (confirm consequential actions, empty states carry a next step, queue-first lists, summary beside the primary action).

### A. Auth, home, location

| ID | Screen (route) | Issue | Sev | Evidence | Recommended fix | Status |
|---|---|---|---|---|---|---|
| A-01 | `/login` | Logo artwork is inset about 30 px from the left edge shared by the title, tagline and form. The lockup looks detached and off-grid on the first screen every new user sees | P0 | Screenshot 06; `BrandLogo.tsx` fixed 180×50 box, `contentFit="contain"`; `AuthLoginScreen.tsx:77-82,110-121`. Whether the offset is transparent padding in the bundled artwork or centring inside the box is **UNVERIFIED** | Left-align the image inside its box (`contentPosition` left) and trim any transparent padding so the glyph sits on the 24 px gutter. Same lockup on `/role` and `/verify` | NEW |
| A-02 | `/role` | Brand appears three times: logo, "OORVA" text, tagline | P1 | `AuthRoleScreen.tsx:136-153`; screenshot 04 | Show the logo once with the tagline under it; drop the duplicate wordmark text | NEW |
| A-03 | `/verify` | A detached back strip sits above a 120 px teal band with a small "OORVA" label; back is a bare `router.back()` | P1 | `AuthVerifyScreen.tsx:150-175,189`; screenshot 07 (`07-login`, the code-entry step) | One header: back control inside the band, with a deterministic fallback when there is no history | REMAINING UX-AUTH-002 |
| A-04 | Home (`/`) | The active-booking card sits above the location prompt, search and assistant, pushing discovery down whenever a booking exists | P1 | `HomeV2.tsx:155-171`; screenshot 30 (`30-home`) | Location → search → assistant → active booking → categories; a compact one-line booking strip instead of a full card | REMAINING UX-CUST-002 |
| A-05 | Home at 320 px / 200 % | Location name and search prompt end in an ellipsis, hiding the two most-used controls | P1 | Screenshot 278 (`ux-320-home`): location wraps and the search prompt is cut ("Search services, shops, venu…"); 283 (`ux-200-text-home`): location cut ("Vijayawad…"). Doc 20 verification lists this as a known gap | Allow two lines for the location name; shorten the search prompt at narrow widths | REMAINING (verification.md) |
| A-06 | `/top-rated` | The header subtitle is cut with an ellipsis, so the sort explanation is unreadable | P3 | Screenshot 57 (`57-top-rated-see-all`): subtitle cut at "…then revi…"; `Header` clamps the subtitle to one line (`ui/Screen.tsx:247-249`), see theme T2. The cut names and categories in the same capture come from the legacy card (`oorva_catalogue_ux` OFF); the Oorva `TopRatedCard` does not clamp them | Allow two lines for the subtitle on this screen or shorten the copy; confirm the card in an all-switches-ON capture | NEW |
| A-07 | `/location` | A redundant OORVA mark and tagline block sits above the search field | P2 | `LocationScreen.tsx:77-83`; screenshot 58 (`58-location-picker`) | Remove the brand block; start with the search field and "Use current location" | NEW |

### B. Category, provider, booking, checkout

| ID | Screen (route) | Issue | Sev | Evidence | Recommended fix | Status |
|---|---|---|---|---|---|---|
| B-01 | `/book/[providerServiceId]` and `/book-fixed/…` | "4 of 4 checkout sections ready" is shown while the issue description is empty and Pay is disabled. The count covers type, time, address and price only; the description is not a counted step | P1 | `BookScreenContent.tsx:111-114,163-182`; `BookFixedDetailScreen.tsx:70,89`; screenshot 110 (`110-book-screen`): "4 of 4 checkout sections ready" with an empty issue field and "Pay ₹199 & book" disabled | Count every required input, or relabel the bar to what it measures; never show "ready" while a blocker is active | NEW |
| B-02 | Booking footers | The disabled footer names one blocker at a time and does not take the customer to it (issue, then time, then address) | P1 | `useBookScreenController.ts:202-226`, `BookScreenContent.tsx:132-156`; screenshot 110 (footer text "Describe the issue to continue") | Show a checklist of all open requirements; tapping an item scrolls to and focuses its field | NEW |
| B-03 | Booking: issue section | The issue field is not marked required, the helper says "Pick what applies or write it in your words" but no suggestions render (empty list), and the photo tile is not labelled optional | P1 | `BookIssueSection.tsx:9-19`; screenshot 110 (no "Required" marker, no "Optional" on the photo tile, helper line with no suggestions) | Mark "Required"; label photos "Optional"; remove the helper line or supply the suggestions | NEW |
| B-04 | Booking | Price, the key decision, comes last after issue, time and address; the form takes two to three screens of scroll | P2 | `BookScreenContent.tsx:245-247`; screenshots 110, 111, 112 (order: issue, when, address, then price) | Add a compact "Pay now / total" summary near the provider card; keep the full breakdown below | NEW |
| B-05 | Booking: price card | "Minimum total ₹228" and "To pay now ₹199" are close in size and easy to confuse | P2 | `BookAddressPriceSections.tsx:70-102`; screenshot 112 (`Minimum total including platform fee ₹228` directly above `To pay now ₹199`) | Make "Pay now" the emphasised line; present the minimum total as an estimate with its reason | NEW |
| B-06 | Package cards | Package cards render a "0 revisions" chip, and "0 day delivery" when turnaround is 0, on home-service packages that have no deliverable. On the provider profile, inclusions and exclusions are run-on comma lists. The chips are in both the legacy card and the `oorva_catalogue_ux` card | P2 | `PackageCard.tsx:73-74`, `ArchetypeCategory.tsx:319-321` (`CataloguePackageCard`), `ProviderServicePackages.tsx:63-70` (comma lists); screenshot 65 (`65-category-house-cleaning`, chips; legacy card, captured with `oorva_catalogue_ux` OFF) | Show revisions and turnaround only for deliverable-based archetypes; render inclusions and exclusions as short lists | NEW |
| B-07 | Creator category | "Get proposals from several pros" and "Creator packages" compete as two primary paths on one screen | P2 | `CategoryDetailScreen.tsx:278-284`, `ArchetypeCategory.tsx:206-208`; screenshot 87 (`87-category-bridal-makeup`) | Name the two paths ("Compare proposals" / "Choose a package") and make one the default | NEW |
| B-08 | Category list, filtered | One result leaves most of the screen empty with no inline "Clear filters" | P3 | `CategoryDetailScreen.tsx:177-183,270-309`; screenshot 106 | Show an active-filter summary with a clear action above the list | NEW |
| B-09 | Payment page (`web/checkout`) | The tagline "Your world, closer." is appended to the heading, the description ("Visit fee — Your world, closer."), the confirmation message, the badge and the error message, so it appears four times on the confirmed page. The page is also sparse: amount and reference only, no service or provider name | P2 | `web/checkout/brand-display.js:93-105`, `payment-status.js:39`; `checkout-brand-on` (separate capture set, not part of `pass-b`) | Show the tagline once, in the heading; keep the other strings factual; add service and provider lines and a return action. The current strings are approved copy in `docs/design/oorva/d05-outbound-copy.md`, so the copy change needs owner sign-off | NEW |

### C. Activity, booking detail, chat, notifications, support

| ID | Screen (route) | Issue | Sev | Evidence | Recommended fix | Status |
|---|---|---|---|---|---|---|
| C-01 | `/notifications` | Looks blank in two cases: no user → empty list → "No notifications yet" with no action; list request never settles → skeletons forever with no timeout, no error | P0 | `NotificationsScreen.tsx:117-121,323-331`; `NotificationCard.tsx`; no screenshot of either state *(code)* | Time out the skeleton into `ErrorState` with retry; add an `EmptyState` action ("Browse services" or "Sign in" for guests); capture all four states | NEW |
| C-02 | `/bookings` Shop segment | Enquiry and RFQ titles are cut to one line with an ellipsis | P2 | Screenshot 120; `activity/segments/ShopSegment.tsx:71,98` (`numberOfLines={1}`, no switch dependence) | Allow two lines for the title; move secondary data below | NEW |
| C-03 | Activity segments | Status uses a different treatment per segment: a teal badge on services ("Confirmed", "Requested"), plain lowercase text on a shop enquiry ("· open"), and a green badge on a shop RFQ ("Open") | P2 | Screenshots 117 (`117-bookings-active`), 119 (`119-my-activity-requests-segment`: raw lowercase "booked", "open") and 120 (`120-my-activity-shop-segment`) | One status-to-badge mapping shared by all segments | REMAINING UX-SYS-006 |
| C-04 | `/booking/[id]` | A full-width card holding only "Last updated 6 Dec 2026, 6:39 am" sits above the status and next-action card, pushing the primary content down | P2 | `BookingDetailScreen.tsx:1178-1182`; screenshot 129 (`129-booking-fc1-pending-payment`) | Put status and next action first; fold "Last updated" into one caption line below the header | NEW |
| C-05 | Tab roots: Me and My activity | The two customer tab roots use different title treatments: "Me" is a large title at the 16 px gutter (146), while "My activity" is a compact title that starts about 4 px from the screen edge, 12 px left of the cards below it (117). A non-large `Header` pads its row by `spacing.xs` and, with no back button, nothing restores the 16 px gutter | P2 | `ui/Screen.tsx:236`; `AccountScreen.tsx:514`; `UnifiedActivityScreen.tsx:165` (large only when `oorva_booking_ux` is off); screenshots 146 (`146-me-customer`, captured with `oorva_account_ux` OFF; the title treatment does not depend on that switch), 117 (`117-bookings-active`), 119 | One tab-root title style on the 16 px gutter; compact title preferred | REMAINING UX-SYS-004 |
| C-06 | `/bookings` segments | The selected top-level segment ("Services", "Shop") is white on the near-white page, so it reads as plain bold text, while the unselected segments are filled grey pills. The selected state looks less like a control than the unselected ones | P2 | Screenshots 117, 119, 120 (`120-my-activity-shop-segment`); `activity/ActivitySegmentControl.tsx:46-56` (`segmentThumb` `#FFFFFF` for selected, `surfaceAlt` for unselected) | Selected segment gets a filled primary-tint pill or an underline indicator; unselected segments stay unfilled | NEW |

### D. Sports and venue owner

| ID | Screen (route) | Issue | Sev | Evidence | Recommended fix | Status |
|---|---|---|---|---|---|---|
| D-01 | Guest sports → login | The login boundary shows home-service benefit copy | P2 | `i18n/en.ts:72-74` | Sports-specific boundary copy | NEW |
| D-02 | `/sports` at 320 px | Sports tiles are full-width, about 280 px tall each, with a name-only caption area, so one screen shows a single sport | P2 | Screenshots 53 (`53-img-sports-grid-320`), 281 (`281-ux-320-sports`) | Two columns with a minimum tile width, or a compact row at 320 px | NEW |
| D-03 | Sports, recurring and resource footers at 320 px | The footer button label wraps: "Send request" breaks onto two lines with its icon stacked above the text (180); the recurring "Send request to <provider>" CTA wraps and the footer shows a "Price" label with no value (175); "Save resource" wraps on the owner screen (220) | P2 | Screenshots 180 (`180-cx6-sports-slots-320`), 175 (`175-cx6-recurring-visit-time-320`), 220 (`220-cx6-venue-owner-hours-320`) | Shorter label at narrow width, a button that fits its label, and hide the price label when there is no value; see theme T2 | NEW |
| D-04 | Venue-owner booking request | The status label reads "Waiting for venue" to the owner, who is the venue; the page elsewhere says "1 request needs a response" | P1 | `sports/model.ts:188-192` (one label map for all viewers), used by `SportsBookingCard.tsx:75`, `SportsBookingDetailScreen.tsx:186`; screenshot 217 (`217-cx6-venue-owner-manage-393`: "Waiting for venue" badge on the owner's own request card) | Actor-specific labels: customer "Waiting for venue", owner "Needs your response" | NEW |
| D-05 | Owner request card | No inline Accept or Decline; the owner must open the detail first | P2 | `BookingSections.tsx:62-71`; actions at `SportsBookingDetailScreen.tsx:223-238` *(code)* | Inline Accept and Decline on pending cards, with the existing confirmation | NEW |
| D-06 | `/sports/manage` | Requests and venue/staff cards come before today's bookings and availability | P1 | `SportsVenueManagementScreen.tsx:65-76`, `BookingSections.tsx:52-73`; screenshot 217 (order: venues, Create another venue, Manage business staff, Booking requests, Current bookings) | Today and requests first; venue, staff and availability below | MERGED (WP-CX7 and its order fix, `34497518`). With `oorva_cx_sports` ON the venue chips stay first as context, then Booking requests and Current bookings, then Create another venue and Manage business staff, then the editors. Verified by screenshot `pass-c/57-sports-owner-list-393` and `managementState.test.ts`. REMAINING UX-VEN-001 is closed |
| D-07 | Owner screen at 320 px | Opens/Closes values ("6:00 AM", "10:00 PM") wrap onto two lines; at 393 px they fit on one line | P2 | Screenshot 220 (`220-cx6-venue-owner-hours-320`); 219 (`219-cx6-venue-owner-hours-393`) for comparison | Use a compact time field at narrow widths | NEW |
| D-08 | `/sports/bookings` empty | Empty state has no next step | P2 | `SportsBookingsScreen.tsx:73-75` *(code)* | Add "Find a venue" | NEW |
| D-09 | Owner booking detail | "Decline reason (required to decline)" is shown beside Accept at all times | P2 | `SportsBookingDetailScreen.tsx:223-238` *(code)* | Reveal the reason field only after "Decline" is chosen | NEW |
| D-10 | `/sports/bookings` | One flat list; actionable bookings are not grouped first | P2 | `SportsBookingsScreen.tsx:76-88` *(code)* | Group: needs action, upcoming, past | NEW |

### E. Shops, products, merchant

| ID | Screen (route) | Issue | Sev | Evidence | Recommended fix | Status |
|---|---|---|---|---|---|---|
| E-01 | `/product/[id]` | The only customer action, enquiring, is a secondary outline "Ask shop" button inside the scroll. Opening it expands the composer inline, which pushes the product images and specifications down, and the action is not available once the customer scrolls to the specifications | P2 | `ProductDetailScreen.tsx:105-160` (button at 114-119, inline composer at 120-126) *(code)* | Sticky primary "Ask shop" footer that opens the composer in a sheet | NEW |
| E-02 | `/shop` | "Your product enquiries" sits between the categories and nearby shops | P2 | `ShopIndexScreen.tsx:75-135` *(code)* | Browse first; enquiries as a compact link row | NEW |
| E-03 | Merchant enquiries | Enquiries render in API order with no unread-first queue, and the subtitle prints the raw status value ("… · open · …") | P1 | `MerchantEnquiriesScreen.tsx:29,68-80` (`enquiry.status` printed verbatim at line 73) *(code)* | Group: needs reply, waiting, closed; show a human status label | REMAINING UX-MER-001 |
| E-04 | Merchant RFQs | Rendered in API order; no needs-action grouping | P1 | `MerchantRfqsScreen.tsx:134-160` *(code)* | Group by "Quote needed", "Quoted", "Closed" | NEW |
| E-05 | `/merchant-shop` | Order is readiness, catalogue, details; enquiries and RFQs, the daily work, are not first | P1 | `MerchantShopScreen.tsx:75-87,545-593` | Work queues first; catalogue and details below | REMAINING UX-MER-001 |
| E-06 | `/merchant-work` | No-access state has no next step | P2 | `MerchantWorkScreen.tsx:163-164` *(code)* | Explain who can grant access and add a back or request action | NEW |
| E-07 | `/merchant-staff` | Adding staff requires typing an existing user's UUID | P1 | `MerchantStaffScreen.tsx:210-224` (`placeholder="User UUID"`) *(code)* | Add by phone number or invite link; requires a lookup/invite RPC, see WP-CX8 | NEW |
| E-08 | Merchant calendar | No "Today" anchor | P2 | `MerchantCalendarScreen.tsx:45-46,269-313` *(code)* | Open on today with a Today control | NEW |

### F. Creators, proposals, recurring

| ID | Screen (route) | Issue | Sev | Evidence | Recommended fix | Status |
|---|---|---|---|---|---|---|
| F-01 | Provider recurring plan detail | Raw enum text "Status: … · Provider decision: …" and no plan-level respond action or link on this screen; Accept or Decline lives in another screen | P2 | `RecurringProviderDetailScreen.tsx:436-440`, response in `features/recurring/ProviderRecurringOverview.tsx:124` | Human labels and a "Respond to plan" action that opens the existing flow | NEW |
| F-02 | Proposal delivery | The booking-context fetch fails silently and the screen shows "unavailable" with no retry | P2 | `ProposalDeliveryDetailScreen.tsx:12-23,56` | Show `InlineAlert` with retry; keep Send disabled until context loads | NEW |
| F-03 | Creator drilldown at 320 px | The active-booking card, search and AI banner come before "Choose a service" | P2 | Screenshot 51 (`51-img-creators-events-drilldown-320`) | Choices first | REMAINING UX-CUST-002 |
| F-04 | Proposal comparison | Terms need a tap to view | P2 | `RequestDetailScreen.tsx:260-319` | Show price, delivery and key terms on the comparison card | REMAINING UX-CRE-001 |
| F-05 | Proposal acceptance | CTA shows the total while the breakdown sits elsewhere | P2 | `ProposalDetailScreen.tsx` | Breakdown above the CTA | REMAINING UX-CRE-001 |
| F-06 | Creator category packages | The Oorva package card builds its price as the display price plus "per <unit>", so a quote-priced package reads "Price on request per session". The legacy card (screenshot 87) instead puts "Price on request" beside a two-line title | P3 | `ArchetypeCategory.tsx:339-348` (`cataloguePackagePriceLabel`), `booking/packages/packageModel.ts:47-50`; screenshot 87 (`87-category-bridal-makeup`, legacy card). The Oorva card is *(code)* | Append "per <unit>" only for priced packages; show quote packages as "Price on request" on their own line | NEW |
| F-07 | Proposal compose | The Terms field is blank and not labelled optional | P3 | `ProposalComposeDetailScreen.tsx:351-399` | Label "Optional" | NEW |

### G. Provider

| ID | Screen (route) | Issue | Sev | Evidence | Recommended fix | Status |
|---|---|---|---|---|---|---|
| G-01 | `/provider-profile` | Checklist tips are cut ("Add a clear photo of your face. Customers see it …"). Required items show an "!" icon and recommended items a lightbulb, with no text label, so the distinction relies on an icon alone | P1 | Screenshot 234 (`234-provider-profile-hub`, captured with `oorva_onboarding_ux` OFF; that switch only moves credential repairs first, the strength card, tips and sections are the same either way); `ProviderProfileIndexScreen.tsx:172-174`; `ListItem.tsx:48-53` clamps title and subtitle to two lines | Short action title plus one supporting line; "Required" or "Recommended" chip | NEW |
| G-02 | `/provider-profile` | Order is status, strength, tips, then sections; sections show only "To do", so the screen does not say what to do next | P1 | `ProviderProfileIndexScreen.tsx:128-135,164-189`; screenshot 234 (same capture note as G-01) | Setup-to-go-live group, then grow group, then manage group (see proposed order below) | NEW |
| G-03 | Onboarding review | "You are live" sits beside "Profile 45 % complete · 2 required left" | P1 | `ReviewSection.tsx:86-105` | Single state: "Live — 2 recommended steps left" or "Not live — 2 required" | NEW |
| G-04 | Me tab | The Reviews row is not wired to `/provider-reviews`; the "Reviews received" group renders inline | P1 | `components/ProviderMeSections.tsx:207-262`; verification.md:26 | Route the row to Reviews | REMAINING UX-PRO-007 |
| G-05 | Onboarding services step | Two-column service cards break "Electrician" across lines ("Electricia/n") at 393 px | P2 | Screenshot 255 (`255-new-pro-basics`, the Services step); `providerOnboarding/services/EditorPanel.tsx` (category picker, no switch dependence) | Single-column service cards or a smaller title at narrow widths | NEW |

#### Provider profile hub — proposed order

| Group | Rows (each with a one-line state and a Required / Recommended chip) | Source of truth |
|---|---|---|
| Header | Avatar, name, area, one live/not-live line with the count of remaining required steps | `GoLiveStatusCard`, `completeness()` in `lib/onboarding/completeness.ts:47-62` |
| 1. Set up to go live | Only open required items from `state.checks`: Services & skills, Service area, Working hours, About essentials, Payouts & verification. Completed items collapse into one "N done" row | `providerOnboarding/sections.ts:12-19` |
| 2. Grow your profile | Photo and About improvements, specialisations and rate card, links and portfolio, Preview as customers see it, Reviews | existing sections |
| 3. Manage | Share, holiday mode, deactivate (last, destructive) | existing sections |

### H. Admin

| ID | Screen (route) | Issue | Sev | Evidence | Recommended fix | Status |
|---|---|---|---|---|---|---|
| H-01 | `/admin/payouts`, `/admin/refunds` | "Retry payout" and "Retry refund" move money on one tap. Payout retry requires a note but has no confirmation naming provider, amount and consequence | P1 | `AdminPayoutsScreen.tsx:78-85,211-222`; `AdminRefundsScreen.tsx:160-167,324-332` *(code)* | Confirmation with target, amount and consequence before the call; keep the note and the pending lock | NEW |
| H-02 | `/admin/fees`, `/admin/commission`, `/admin/coins` | Economic config saves apply on one tap. A draft comparison is visible but there is no confirm step stating the effect ("new bookings only", scope, rate) | P2 | `AdminFeesScreen.tsx:78-105`; `AdminCommissionScreen.tsx:135-159,176-197`; `AdminCoinsScreen.tsx:215-265` *(code)* | Confirm current → draft and the effect before saving | NEW |
| H-03 | `/admin/features`, `/admin/shops`, `/admin/sports` | Feature switches, product-category visibility and sports-activity switches apply immediately with no confirmation or undo | P1 | `AdminFeaturesScreen.tsx:60,90,174`; `AdminShopsScreen.tsx:87-93`; `AdminSportsScreen.tsx:135-143` *(code)* | Confirm high-impact switches and show an undo toast for the rest | NEW |
| H-04 | `/admin` | Captured with `oorva_admin_ops_ux` OFF: the first screen is seven KPI tiles and a Bookings trend chart, and the People, Bookings and Support actions sit at the end of the grid (264). With the switch ON the code puts a queue block first, but it covers only People, Bookings and Support; Documents, Shop approvals and RFQs have no pending count and the rest is a flat grid | P1 | `AdminIndexScreen.tsx:23,58-67,89-109`; screenshot 264 (`264-admin-brand-header`, switch OFF; the ON path is *(code)*) | Queue cards with pending counts for documents and shops; group the grid (queues, marketplace, configuration, reporting). Counts need dashboard data (see WP-CX10b) | NEW |
| H-05 | `/admin` | Each action card prints its icon name as caption text ("people", "calendar") | P2 | `AdminIndexScreen.tsx:150-154` (`icon.replace('-outline','')`) | Render the icon, remove the caption | NEW |
| H-06 | `/admin` | Back uses `dismissToOr` | P2 | `AdminIndexScreen.tsx:24`; verification.md:10 | Deterministic back with fallback | REMAINING UX-ADM-001 |
| H-07 | `/admin/rfqs` | Shows "Raw status" beside a derived label; it is a recent-list dashboard with no filter or row action | P2 | `AdminRfqsScreen.tsx:60-75` *(code)* | One human status; attention-first list; row opens the request | NEW |
| H-08 | Admin lists | Refunds, payouts, people, documents and RFQs render every returned row with no bound; the audit log is capped at 100 with no way to page | P2 | `AdminRefundsScreen.tsx:278-398`; `AdminPayoutsScreen.tsx:130-235`; `AdminPeopleScreen.tsx:56-64`; `AdminDocumentsScreen.tsx:54-62`; `AdminAuditScreen.tsx:30-36,81-82` *(code)* | Server-side limit and "Load more"; failed and stale items first; show the audit cap | NEW |
| H-09 | `/admin/booking/[id]` | Payments, refunds, payouts and timeline render every row; long money history buries the dispute controls on a phone | P2 | `AdminBookingDetailScreen.tsx:185-190,312-365` *(code)* | Unresolved and failed first; collapse history with "Show all" | NEW |
| H-10 | `/admin/bookings` | Each card stacks several money totals as caption lines | P2 | `AdminBookingsScreen.tsx:73-103` *(code)* | Status, parties and one total; breakdown in detail | NEW |
| H-11 | `/admin/shops` | Status filter chips wrap into three rows and use lowercase raw status text | P3 | Screenshot 265 (`265-mk-read-admin-shop-error`; the failure banner in that capture is an injected fixture); `AdminShopsScreen.tsx:118-119` (wrapping row, `status.replaceAll('_', ' ')`; no switch dependence) | One scrolling chip row with human status labels | NEW |
| H-12 | `/admin` | The Creators tile shows the creator total (23) with the note "73 online now", which is the providers-online count, so one tile carries two different measures | P2 | `AdminIndexScreen.tsx:74` (`data.totals.creators` with `providers_online` note); screenshot 264 | Use a creator-specific online count or drop the note | NEW |

## 2. Cross-cutting themes

| # | Theme | Root cause (verified) | Findings |
|---|---|---|---|
| T1 | Brand lockup is off-grid and repeated | Fixed 180×50 image box with `contentFit="contain"` (`BrandLogo.tsx`); auth screens add their own wordmark and tagline | A-01, A-02, A-03, A-07 |
| T2 | Narrow-width and large-text truncation | `Header` clamps the subtitle to one line (`components/ui/Screen.tsx:247-249`); `ListItem` clamps to two lines (`ListItem.tsx:48-53`); footer buttons do not fit long labels | A-05, A-06, C-02, D-03, D-07, G-01, plus the truncated header titles and subtitles on the sports venue screen at 320 px (180) and the venue-owner screen (220), and on the category, merchant-work and recurring screens |
| T3 | No queue-first hierarchy | Screens list by data model, not by what needs action | A-04, D-06, D-10, E-03, E-04, E-05, H-04 |
| T4 | Status copy is not written for the viewer | One label map serves customer and owner | D-04, C-03 |
| T5 | Empty and failure states stop at a message | Empty states without an action; requests that fail or hang without retry | C-01, D-08, E-06, F-02 |
| T6 | Progress contradicts blockers | Readiness counts omit required inputs; footers name one blocker | B-01, B-02, G-03 |
| T7 | Implementation text reaches users | Raw enums, icon names, UUID entry | F-01, H-05, H-07, E-07 |
| T8 | Consequential admin actions are inconsistent | Some flows confirm with a reason; money retries, economic saves and switches do not | H-01, H-02, H-03 |
| T9 | Price figures are not always clear | Totals, pay-now amounts and per-unit wording are built per screen | B-05, F-05, F-06 |

## 3. Prioritised fix plan

Every work package ships behind a **new switch** that also requires `oorva_brand`, registered in `feature_flags` (migration 0157) and enforced server-side wherever the change touches an RPC. **Owner decision: Oorva is final, so every `oorva_cx_*` switch is registered ON by default and the E2E passes test the Oorva experience.** With a switch turned OFF the screen still matches the legacy rendering. Migrations take the next free number at launch, are forward-only with a rollback note, and are added to the explicit list in `.github/workflows/deploy-backend.yml`. Only WP-CX0 edits `app/src/components/ui/*`. One writer per file; the open-branch check below is repeated at launch.

| Switch (default ON) | Used by |
|---|---|
| `oorva_cx_foundations` | WP-CX0 |
| `oorva_cx_auth` | WP-CX1 |
| `oorva_cx_activity` | WP-CX2 |
| `oorva_cx_provider` | WP-CX3, WP-CX4 |
| `oorva_cx_booking` | WP-CX5 |
| `oorva_cx_discovery` | WP-CX6 |
| `oorva_cx_sports` | WP-CX7 |
| `oorva_cx_merchant` | WP-CX8 |
| `oorva_cx_creator` | WP-CX9 |
| `oorva_cx_admin` | WP-CX10a, WP-CX10b |

| WP | Wave | Findings | Primary files (single writer) | Risk | Suggested agent |
|---|---|---|---|---|---|
| **WP-CX0** Foundations and switch registry | 1 | T2 base for A-05, A-06, C-02, D-03, D-07, G-01 | `components/ui/Screen.tsx` (Header subtitle up to two lines when on), `ui/ListItem.tsx` (opt-in line limits), `ui/Button.tsx` (label fits narrow width); one migration registering the ten switches; `e2e/e2e-flags.json`; `deploy-backend.yml`. Publishes the prop contract in its PR before Wave 2 | Medium: shared components; every change opt-in so OFF is identical | sonnet-5.5, high |
| **WP-CX-CAP** Capture the missing states | 1 | C-01 reproduction, capture gaps below, all-switches-ON capture pass | `e2e/` specs, `scripts/ci/e2e-flags.py` and screenshot lists only (no app code). Adds a third capture pass with every `oorva_*` switch ON, plus the states listed under "Capture gaps" | Low | haiku-5.5, medium |
| **WP-CX1** Auth and brand lockup (P0) | 1 | A-01, A-02, A-03, A-07 | `branding/BrandLogo.tsx`, `platformScreens/AuthLoginScreen.tsx`, `AuthRoleScreen.tsx`, `AuthVerifyScreen.tsx`, `LocationScreen.tsx`; artwork trim only if the padding is in the asset | Low | sonnet-5.5, medium |
| **WP-CX2** Notifications and activity (P0) | 1 | C-01 to C-06 | `communicationScreens/NotificationsScreen.tsx`, `components/NotificationCard.tsx`, `UnifiedActivityScreen.tsx`, `activity/ActivitySegmentControl.tsx`, `activity/segments/ShopSegment.tsx`, `activity/segments/RequestsSegment.tsx`, `bookingDetail/BookingDetailScreen.tsx`, `components/AccountScreen.tsx` | Medium: touches the unread and notification data path | sonnet-5.5, medium |
| **WP-CX3** Provider profile hub (owner-reported) | 2 | G-01, G-02, G-03 | `identityScreens/ProviderProfileIndexScreen.tsx`, `providerOnboarding/ReviewSection.tsx` | Low | sonnet-5.5, high |
| **WP-CX4** Provider Me tab and services step | 2 | G-04, G-05 | `components/ProviderMeSections.tsx`, `providerOnboarding/services/EditorPanel.tsx` | Low | haiku-5.5, medium |
| **WP-CX5** Booking and checkout | 2 | B-01 to B-05, B-09 | `booking/book/BookScreenContent.tsx`, `BookIssueSection.tsx`, `BookAddressPriceSections.tsx`, `useBookScreenController.ts`, `serviceScreens/BookFixedDetailScreen.tsx`, `booking/packages/PackageBookingScreen.tsx`, `web/checkout/brand-display.js`, `web/checkout/payment-status.js` | Medium: money flow; no pricing logic changes | sonnet-5.5, medium |
| **WP-CX6** Discovery and home | 2 | A-04, A-05, A-06, B-06 to B-08, F-06 | `home/HomeV2.tsx`, `marketplaceScreens/TopRatedScreen.tsx`, `CategoryDetailScreen.tsx`, `catalogue/ArchetypeCategory.tsx`, `components/PackageCard.tsx`, `components/ProviderServicePackages.tsx` | Low | haiku-5.5, medium |
| **WP-CX7** Sports and venue owner | 3 | D-01 to D-10 | `sports/model.ts`, `sportsScreens/SportsBookingDetailScreen.tsx`, `SportsBookingsScreen.tsx`, `SportsIndexScreen.tsx`, `sports/manage/SportsVenueManagementScreen.tsx`, `BookingSections.tsx`, `sports/SportsBookingCard.tsx`, sports strings in `i18n/en.ts` | Low | haiku-5.5, medium |
| **WP-CX8** Shops and merchant | 3 | E-01 to E-08 | `marketplaceScreens/ProductDetailScreen.tsx`, `ShopIndexScreen.tsx`, `MerchantEnquiriesScreen.tsx`, `MerchantRfqsScreen.tsx`, `MerchantShopScreen.tsx`, `MerchantWorkScreen.tsx`, `identityScreens/MerchantStaffScreen.tsx`, `serviceScreens/MerchantCalendarScreen.tsx`; E-07 adds a lookup or invite RPC and migration, gated by `oorva_cx_merchant` server-side | Medium for E-07 (new RPC); Low otherwise | sonnet-5.5, high |
| **WP-CX9** Creators, proposals, recurring | 3 | F-01 to F-05, F-07 | `serviceScreens/RecurringProviderDetailScreen.tsx`, `ProposalDeliveryDetailScreen.tsx`, `ProposalComposeDetailScreen.tsx`, `RequestDetailScreen.tsx`, `ProposalDetailScreen.tsx` | Low | haiku-5.5, medium |
| **WP-CX10a** Admin safety and clarity (UI) | 3 | H-01, H-02, H-03, H-05, H-06, H-07, H-09, H-10, H-11, H-12 | `moneyScreens/AdminPayoutsScreen.tsx`, `AdminRefundsScreen.tsx`, `AdminFeesScreen.tsx`, `AdminCommissionScreen.tsx`, `AdminCoinsScreen.tsx`, `AdminBookingDetailScreen.tsx`, `AdminBookingsScreen.tsx`; `communicationScreens/AdminIndexScreen.tsx`, `AdminFeaturesScreen.tsx`; `marketplaceScreens/AdminShopsScreen.tsx`, `AdminRfqsScreen.tsx`; `sportsScreens/AdminSportsScreen.tsx`. Confirmations reuse the existing confirm dialog | Medium: admin money actions; no server behaviour changes | sonnet-5.5, medium |
| **WP-CX10b** Admin data (counts, paging) | 3, after CX10a | H-04 counts, H-08 | Dashboard RPC fields for pending documents and shop approvals; `limit`/`offset` parameters on the list RPCs; one migration. Screens that consume them stay with WP-CX10a files, applied in a follow-up commit | Medium: RPC changes, forward-only | sonnet-5.5, high |
| **WP-CX11** Full verification | 4 | All | Pass A identical and Pass B before/after for every touched screen at 393, 320, 200 % text and dark; capture gaps closed; native items stay UNVERIFIED-NATIVE | — | sonnet-5.5, medium |

**Order:** Wave 1 = WP-CX0, WP-CX-CAP, WP-CX1, WP-CX2 (the two P0 fixes and the shared base). Wave 2 starts after WP-CX0 merges. Wave 3 follows. Wave 4 closes.

**Open-branch check (repeat at launch).** These unmerged branches, dated 21 Nov to 4 Dec and 400 to 1,000 commits behind `main`, change files that WPs above own. A WP waits for or rebases onto a branch that is still live and ignores one that has been superseded:

| Branch | Files in common with this plan |
|---|---|
| `integrate/db-batch-109` | `AccountScreen`, `NotificationCard`, `NotificationsScreen`, `ProviderMeSections`, `ProviderProfileIndexScreen`, `CategoryDetailScreen`, `TopRatedScreen`, `ReviewSection`, `ArchetypeCategory`, `AdminIndexScreen`, `ProposalComposeDetailScreen`, `RequestDetailScreen` |
| `integrate/db-batch-113` | `ProposalComposeDetailScreen` |
| `integrate/db-batch-114` | `BookingDetailScreen`, `ProposalDeliveryDetailScreen` |
| `integrate/ui-batch-116` | `BookScreenContent`, `BookAddressPriceSections`, `BookFixedDetailScreen`, `PackageBookingScreen`, `PackageCard`, `BookingDetailScreen`, `HomeV2` |
| `integrate/ui-batch-117` to `119` | `BookingDetailScreen`, `HomeV2` |
| `integrate/ui-batch-127` to `133` | `AdminCoinsScreen`, `AdminCommissionScreen`, `AdminFeesScreen` |
| Older doc-18 branches (`integrate/oorva-ui-batch-4`, `integrate/ui-batch-44` to `101`, `lane/oorva-o12-*` to `lane/oorva-o38-*`) | `RequestsSegment`, `AdminShopsScreen`, `ProviderMeSections`, `ArchetypeCategory` |

Doc 18 and its ledger are not edited by any WP in this plan.

## 4. Open items and UNVERIFIED

| Item | Status |
|---|---|
| Exact cause of the blank notifications screen (C-01) | Two code paths identified; neither captured. WP-CX-CAP adds guest, empty, populated and never-settling states |
| Footer overlap in screenshots 108, 162, 168, 180, 184, 282, 284 | `Screen` renders the footer as a flex sibling below the `ScrollView` (`Screen.tsx:133-162`) with `xxl` end padding, so scrollable content cannot sit under it; these captures were taken mid-scroll. Re-capture at end of scroll, and check only screens that pass `scroll={false}` |
| Whether the 30 px logo offset (A-01) is padding in the artwork or box centring | UNVERIFIED; WP-CX1 inspects the asset first |
| Weekday chips on the venue-owner hours screen | 219 (393 px) shows Sun to Thu plus a partly visible chip; 220 (320 px) shows Sun to Wed with no partial chip. Whether the row scrolls is UNVERIFIED |
| 320 px home "Set your location" banner | 278 and 283 show it; 30 (393 px) does not. The cause is unknown and no finding is raised |
| City and Area side by side in the create-venue form | `sports/manage/VenueEditorSections.tsx:81-84`. No capture of this form exists, so clipping at 320 px is UNVERIFIED |
| Screens captured with their Oorva layout switch OFF | The all-switches-ON capture pass (WP-CX-CAP) must confirm: the provider dashboard (193, `oorva_provider_ux`: availability and go-live card, payout badge, staff and Reviews tools), the category and top-rated cards (57, 62, 65, 106, `oorva_catalogue_ux`), the provider profile and package cards (`oorva_catalogue_ux`), Me (146, `oorva_account_ux`), notifications and support (`oorva_comms_ux`) and the admin screens (264, `oorva_admin_ops_ux`). Doc 20 items UX-PRO-003, 004, 008 and 009 (`oorva_provider_ux`), UX-PRO-005 (`oorva_onboarding_ux`) and the price-basis wording on provider cards (`oorva_catalogue_ux`) are fixed in code behind those switches and are not raised as findings |
| Whether `ProposalComposeDetailScreen` and `ProposalDeliveryDetailScreen` batches (db-batch-113/114) are still live | Check at WP-CX9 launch |
| Native behaviour: iOS `oneTimeCode`, Android SMS retrieval, sports flicker, native text scaling, safe-area, keyboard overlap | UNVERIFIED-NATIVE; needs device captures |

**Capture gaps.** No screenshot exists for: notifications (all states) and support; chat empty state; search results, no-results and error; receipt and payment pending or failed; sports bookings list and owner detail; shop index, product search and merchant workspace with data; provider dashboard, jobs and earnings loading, empty and error states; reviews with data; booking address editing and issue typing; most admin screens. `app/app/provider-reviews.tsx` is the only route missing from the screen inventory.

**Capture hygiene.** Several file names do not match their content: 07 (`07-login`) shows the OTP step; 97 shows Home; 125 shows My activity → Requests (same as 119); 224 shows an electrician job detail; 256 shows the Area step of onboarding (the Services step is 255); 271 (named venue-manage) shows an electrician booking detail. Seeded names ("QuickServe" as the assistant greeting name, "QA-E2E" accounts, injected "MK-READ" failure text) are fixtures and are excluded from the findings above.

## 5. Implementation status

Every work package is merged on `main` (`34497518`, then docs only). The 64 findings were re-checked against the merged code in [CX11-verification.md](design/oorva/ux-audit/cx/CX11-verification.md): 43 VERIFIED-SCREENSHOT, 17 VERIFIED-TEST, 2 DEFERRED, 1 UNCAPTURED, 0 FAIL, 1 UNVERIFIED-NATIVE. Per-WP evidence is under `docs/design/oorva/ux-audit/cx/`. Every `oorva_cx_*` switch is ON by default (migration 0157, carried by 0171 and 0173).

| WP | Merged in `main` | PR |
|---|---|---|
| WP-CX0, WP-CX1, WP-CX2 | `1232fe43` | #17 (CX0) |
| WP-CX3, WP-CX4, WP-CX5, WP-CX6, WP-CX-CAP | `fed857e5` | #21, #20, #19, #18 |
| WP-CX5b, WP-CX8, WP-CX10a | `98a948b4` | #24, #25, #23 |
| WP-CX9, WP-CX10b, WP-CX7 | `d505656d`; migration 0159 re-issued as `c4300083` | #22, #26, #27 |
| WP-CX11 and the D-06 order fix | `34497518` | #28 |

**Migrations:** 0157 (switch registry), 0158 (CX8 staff-by-phone lookup), 0159 (CX10b admin counts and paging). All are applied on the hosted project.

**Deferred or open**

| Item | Status |
|---|---|
| B-09 service and provider lines and the return action on the payment page | DEFERRED. Needs an Edge Function change, which is money-adjacent. The tagline fix is merged |
| F-04 per-proposal delivery terms in the comparison | DEFERRED. Needs an API change |
| D-03 sticky footer at 320 px | UNCAPTURED. A unit test covers it; no valid screenshot exists |
| H-06 back behaviour | UNVERIFIED-NATIVE |
| Merchant screens, most admin money and booking screens, the open "Ask shop" sheet, and the CX10b "Load more" and cap notice | No screenshot. Merchant and admin screens are checked by unit tests only; the CX10b paging has a Jest and a Postgres test |
| Staff by phone (0158) | Product decision: an owner learns whether a phone number has an account (`no_account` or `added`) and adds staff with no consent step. It is limited to 20 lookups per actor per hour. A pending-acceptance step would need a product decision |
| RFQ "Load more" | Rank paging can shift between pages while new quotes arrive |
| `ProposalDeliveryDetailScreen.submit()` | No re-entry guard beyond the `disabled` prop |

**Delivery rules learned**

- The deploy runner applies each migration twice: a dry run (`begin; <sql>; rollback;`) and then the real apply (`begin; <sql>; commit;`). A migration must not contain its own `begin;` or `commit;`, because an inner `commit;` makes the dry run apply for real. It must also be re-runnable: `drop function if exists <signature>` before each `create function`. Migration 0159 was re-issued for this reason.
- `e2e/web-smoke.mjs` is owned by the Oorva default-on work. Two fixes are recommended there (details in CX11-verification.md): the proposal flow picks a random delivery day (`proposalDay`, about line 1659) and two chip clicks use a lowercase `'all'` label (about lines 5030 and 5053).
- The hosted E2E smoke on `main` has failed since `f3ffb491`, before the CX batches 4 to 6. The hosted flag pin turned `oorva_booking_ux` and `oorva_brand` ON, but `BOOKING_SCHEDULE_UX` in `e2e/web-smoke.mjs` is true only on a local stack, so the hosted run asserts the legacy schedule UI against the Oorva one. Commit `8e5fa57c` on `integrate/oorva-names-perf-e2efix` fixes it and is not merged yet.
- The older doc-18 branches in the open-branch check still change files that merged WPs now own. Rebase them before any further merge.
