# Oorva — App-wide UX Audit and Redesign Blueprint

| Field | Value |
|---|---|
| Scope | Whole app, every role: customer, home-service provider, merchant, venue owner, creator, admin. Planning only — no application code changed. |
| Code baseline | `main` `a6763f11` (4 Dec 2026) |
| Brief | Owner brief "Oorva — Complete App-wide UI/UX Audit, Visual Redesign & Implementation Blueprint" (Google Doc `16gfgUWGYR0NayEwjVmzGHEH_32vo4IZRkS1VqVv1a4A`), sections A–J plus app-wide requirements |
| Rendered evidence | 201 Oorva-ON screenshots + 145 legacy screenshots from private E2E run [47355708208](https://github.com/sushruth5454/quickserve/actions/runs/47355708208) (`integrate/db-batch-152` @ `ad1cafa`, artifact `e2e-local-screenshots`). Rendered by the Expo **web** build in Chromium at iPhone 15 emulation (393×659 CSS px, DPR 3 → 1179×1977 PNG) with `oorva_brand` and all `oorva_*_ux` switches ON |
| Not rendered | Native iOS/Android (no simulator/device access on the audit machine; Codespace quota exhausted). Every native-only claim below is marked **UNVERIFIED-NATIVE** |
| Companion files | [Screen inventory](design/oorva/ux-audit/screen-inventory.md) · [Evidence screenshots](design/oorva/ux-audit/screens/) · Approved palette and tokens: [doc 19](19-Oorva-Colour-Exploration-and-Design-Tokens.md) |

## Summary

Most of what was reported comes from **seven root causes**, not from dozens of unrelated screen problems:

| # | Root cause | Reported symptoms it explains | Evidence |
|---|---|---|---|
| RC1 | When the Oorva identity is on, every tab and auth stack also shows a **native header titled "Oorva"** on top of each screen's own title/back control | Wasted space at the top of login, OTP, home, Me, dashboard; two back controls on OTP; "logo and title not balanced" | `app/src/components/tabOptions.tsx:14-30` (`headerShown: visible`); used by `(auth)/_layout.tsx:8-17`, `(customer)/_layout.tsx`, `(provider)/_layout.tsx`, `admin/_layout.tsx:47`; screenshots `06-brand-sign-in`, `07-login`, `29-home`, `173-me-provider` |
| RC2 | The **Connected-O symbol** is rendered at 32×32 px next to the notification bell. At that size it reads as a **loading spinner** | "A loading spinner appears even when nothing is loading" on dashboard and admin | `ProviderDashboardView.tsx:65`, `AdminIndexScreen.tsx:33`; screenshot `146-dashboard-next-job` |
| RC3 | The full logo is placed **between the active-booking card and search** on home | "Logo awkwardly in the middle of the home screen" | `HomeV2.tsx:42`, `LegacyHome.tsx:31`; screenshots `29-home`, `32-mk-pillar-portrait-393` |
| RC4 | Tapping one service on the Me tab opens Services & Skills **directly in single-service edit mode**, which hides every other service | "Manage Skills shows only the top skill; other skills are missing" | `ProviderMeSections.tsx:157-160` pushes `{ section: 'services', edit: s.id }`; `ServicesSection.tsx:70-81` opens the editor from `edit`; `:187` and `:191` render the list only when `!editorOpen` |
| RC5 | Profile sections return with `router.dismissTo('/provider-profile')` even when the user came from the **Me tab**, so Back lands on the profile-setup hub that was never in the history | "Back from Services & Skills goes to an unexpected profile-update form" | `ProviderProfileDetailScreen.tsx:10-19`; entry points `ProviderMeSections.tsx:125,131,159` pass `returnTo: 'hub'` |
| RC6 | Reviews have a `provider_reply` column but **no write path exists** (no RPC, Edge Function or client update) | "No obvious way to reply, edit or manage a response" | `supabase/migrations/0001_init.sql:266-278`; no writer found in `app/src`, `supabase/functions` or `supabase/migrations`; display only in `ProviderReviewsSection.tsx:131-138` |
| RC7 | Category, sports and pillar tiles use **generic icon glyphs in fixed 47–48 % two-column cards** | Repetitive sports icons; awkward wraps; uneven cards | `SportsIndexScreen.tsx:33-35,169-195` (Ionicons by `activity.icon`); `HomeV2.tsx:394`, `LegacyHome.tsx:292,316,512`; screenshot `38-sp-t14-after-selection` |

**Not reproduced in code:** the floating settings button on customer home. No floating or absolutely positioned settings control exists in `HomeV2`/`LegacyHome`. It is most likely Expo Go's own developer-tools button, which production builds do not show (**UNVERIFIED-NATIVE**; confirm with a device screenshot before changing code).

**Issue count:** 46 issues: 6 P0, 17 P1, 17 P2, 6 P3. See the [issue register](#3-issue-register).

## 1. Method

1. Mapped all 89 routes and 5 layouts to their screen components ([inventory](design/oorva/ux-audit/screen-inventory.md)).
2. Reviewed rendered screenshots for the reported screens and the main role journeys (customer, provider, admin).
3. Traced each reported symptom to source and classified every root cause as **CONFIRMED** (proved by code and/or screenshot) or **SUSPECTED** (plausible, needs reproduction).
4. Wrote implementation specifications against the existing components and the approved doc-19 tokens. No new design system is invented.

**Coverage limits:**
- Merchant, venue-owner and creator dashboards are covered by routes and source but only partly by screenshots: the E2E journeys capture the shop workspace, enquiries and proposals, not every owner screen.
- Phase 0 below closes this gap with a dedicated capture pass.

## 2. Findings by reported area

### A. Customer home (`/`, `app/src/features/home/HomeV2.tsx`)

| Observed | Root cause / evidence | Status |
|---|---|---|
| Logo in the middle of the screen | Full `BrandLogo` placed between the active booking and search (`HomeV2.tsx:42`) | CONFIRMED |
| Unclear top section, wasted space | RC1 native "Oorva" header (~56 pt) above the location row, then the logo block (~100 pt) | CONFIRMED (`29-home`) |
| AI entry says "Ask **QuickServe** AI" with Oorva on | Brand leak; 43 non-test source lines in `app/src` still contain "QuickServe" (some are intentional legacy fallbacks) | CONFIRMED (`29-home`) |
| Active booking card too tall | 3 stacked rows + progress bar ≈ 190 pt at 393 px wide | CONFIRMED (`29-home`) |
| Pillar cards cut by the tab bar | Normal scroll clipping, but the first pillar row starts below the fold because of RC1 and RC3 | CONFIRMED |
| Floating settings button | Not in app code; probably Expo Go dev button | UNVERIFIED-NATIVE |
| Spinner without loading | (1) RC2 on provider/admin; (2) `useEntityRefresh` runs on every focus and app resume and drives the pull-to-refresh spinner (`useEntityRefresh.ts:129-147,160-165`) | (1) CONFIRMED, (2) SUSPECTED |

### B. Home-services category screen

| Observed | Root cause / evidence | Status |
|---|---|---|
| Names wrap and split awkwardly, uneven card heights | Fixed `width: '47%'` cards with `numberOfLines={2}` and no minimum height or hyphenation rules (`LegacyHome.tsx:499-530`; `HomeV2.tsx:394`) | CONFIRMED in code; specific wraps UNVERIFIED (no captured screenshot of the long-name state) |
| Descriptions collide with names | Title and description stack without a reserved title block height | SUSPECTED |

### C. Sports and venues (`/sports`, `SportsIndexScreen.tsx`)

| Observed | Root cause / evidence | Status |
|---|---|---|
| Repetitive generic icons | Ionicons from `activity.icon`. Badminton and two other sports show the same `tennisball` glyph (`38-sp-t14-after-selection`) | CONFIRMED |
| "My sports requests" and "List a venue" look incomplete | Both use the same location-pin glyph in a large empty tile | CONFIRMED |
| Flicker when returning from a category | Index refetches on every focus (`SportsIndexScreen.tsx:96`) but keeps `activities` during refresh. Blank-then-reappear is **not proved** by code | SUSPECTED; reproduce on device |

### D. Navigation and transitions

| Observed | Root cause / evidence | Status |
|---|---|---|
| Two back controls | RC1 native header back plus in-screen `Header` back (OTP: `07-login`; sports detail `SportsDetailScreen.tsx:47`) | CONFIRMED |
| Services & Skills Back → unexpected form | RC5 | CONFIRMED |
| History not preserved | Same as RC5. `dismissTo` to a route not in the stack replaces history | CONFIRMED for profile sections; other flows not observed |

### E. Provider dashboard (`/dashboard`, `ProviderDashboardView.tsx`)

| Observed | Root cause / evidence | Status |
|---|---|---|
| Availability shown twice | "You're marked online" card **and** a separate "You are live" card (lines 83-120) | CONFIRMED (`146-dashboard-next-job`) |
| "Manage business staff" disconnected | Full-width outline button between the availability cards (lines 85-88) | CONFIRMED |
| Payout status is loose text | Plain footnote line (lines 103-110) | CONFIRMED |
| New requests start below the fold | Requests render after availability, staff, live and payout blocks (lines 230-249) | CONFIRMED |
| "Oorva" shown twice | RC1 header + `Oorva` eyebrow text above the date | CONFIRMED |
| Spinner next to the bell | RC2 | CONFIRMED |

### F. Provider Services & Skills (`/provider-profile/services`)

| Observed | Root cause / evidence | Status |
|---|---|---|
| Only one service/skill shown | RC4. The full list query is correct: `listMyServices` returns every row (`supabaseApi.ts:768-773`) and the list maps every active row by `id` (`ServicesSection.tsx:191`) | CONFIRMED |
| Remove without confirmation | Rate-card **Remove** and **Delete package** call the API directly with no confirmation (`ServiceCard.tsx`, rate-card row and package block); only *Remove service* confirms (`ServicesSection.tsx` `onRemove`) | CONFIRMED |
| Too much text, weak hierarchy | One `Card` stacks header, fees, expertise warning, rate-card rows with red "Remove", packages, add forms and "Remove service" (`ServiceCard.tsx`) | CONFIRMED (`167-provider-profile-services`) |
| Large fixed Done bar | Shared `SectionFooter` with `size="lg"` primary button (`providerOnboarding/parts.tsx:96-120`) | CONFIRMED |
| Same-category services overwrite | Legacy `upsertService` looks up by provider+category with `.maybeSingle()` (`supabaseApi.ts:775-793`), matching `unique(provider_id, category_id)` (`0001_init.sql:110-122`). This is by design (one service per category), not a bug | CONFIRMED (by design) |

### G. Provider profile and reviews

| Observed | Root cause / evidence | Status |
|---|---|---|
| Reviews crowd the profile | Me tab renders up to 5 reviews inline (`ProviderMeSections.tsx:238`) | CONFIRMED |
| No reply management | RC6: no write path for `provider_reply` | CONFIRMED |

### H/I. Login and OTP

| Observed | Root cause / evidence | Status |
|---|---|---|
| Empty space above content | RC1 header (~96 pt) + gradient hero `minHeight: insets.top + 220` (`AuthLoginScreen.tsx:98-138`) | CONFIRMED (`06-brand-sign-in`) |
| OTP blank top, two backs, big footer | RC1 header + in-screen `Header` back; fixed `footer` CTA (`AuthVerifyScreen.tsx:162-181`); content ends at ~55 % of the height | CONFIRMED (`07-login`) |
| Autofill and paste | `OTPInput.tsx` handles entry; `textContentType="oneTimeCode"` / `autoComplete="sms-otp"` not confirmed | SUSPECTED |

### J. Loading and performance

| Observed | Root cause / evidence | Status |
|---|---|---|
| Persistent spinners | RC2 (visual). The data layer has no global loading flag; `useEntityRefresh` refreshes on focus, resume and timer, and clears in `finally`. A request that never settles keeps the spinner (no timeout) | RC2 CONFIRMED; hung-request path SUSPECTED |
| Unnecessary refetch | Every screen using `useEntityRefresh` refetches on each focus; there is no stale-time cache | CONFIRMED by design; impact unmeasured |

## 3. Issue register

Priority: **P0** = critical functional or navigation defect · **P1** = major usability, data or visual defect · **P2** = consistency · **P3** = polish.
Type: UI · NAV · STATE · DATA · API · PERF.

| ID | P | Type | Screen / role | Issue | Root cause |
|---|---|---|---|---|---|
| UX-NAV-001 | P0 | NAV | All tab and auth screens | Duplicate "Oorva" native header on top of the screen's own header | RC1 |
| UX-NAV-002 | P0 | NAV | Provider profile sections | Back goes to the profile-setup hub instead of where the user came from | RC5 |
| UX-PRO-001 | P0 | STATE | Services & Skills | Opening from a service row shows only that service | RC4 |
| UX-PRO-002 | P0 | DATA | Services & Skills | Rate-card item and package delete without confirmation | `ServiceCard.tsx` |
| UX-NAV-003 | P0 | NAV | OTP, sports detail and other in-screen headers | Two back controls with different behaviour | RC1 |
| UX-PERF-001 | P0 | UI | Dashboard, admin | Logo symbol reads as a loading spinner | RC2 |
| UX-CUST-001 | P1 | UI | Home | Logo between booking and search | RC3 |
| UX-CUST-002 | P1 | UI | Home | Top hierarchy: location, notifications, search, AI and booking order | RC1/RC3 |
| UX-CUST-003 | P1 | UI | Home | Active booking card too tall | `HomeV2` booking block |
| UX-CUST-004 | P1 | UI | Home services | Category name wrapping and uneven cards | RC7 |
| UX-CUST-005 | P1 | UI | Sports | Meaningless repeated sport icons | RC7 |
| UX-CUST-006 | P1 | UI | Sports | "My sports requests"/"List a venue" tiles look unfinished | `SportsIndexScreen.tsx:139-155` |
| UX-CUST-007 | P1 | PERF | Sports | Flicker on return | SUSPECTED focus refetch |
| UX-PRO-003 | P1 | UI | Dashboard | Duplicate availability cards | `ProviderDashboardView.tsx:83-120` |
| UX-PRO-004 | P1 | UI | Dashboard | New requests below the fold; no daily-operations order | lines 230-249 |
| UX-PRO-005 | P1 | UI | Services & Skills | Card hierarchy, actions, footer size | `ServiceCard.tsx`, `parts.tsx:96-120` |
| UX-PRO-006 | P1 | API | Reviews | Reply not implemented end to end | RC6 |
| UX-PRO-007 | P1 | UI | Me / profile | Reviews inline on the profile | `ProviderMeSections.tsx:238` |
| UX-AUTH-001 | P1 | UI | Login | Hero too tall, vertically unbalanced | `AuthLoginScreen.tsx:98-138` |
| UX-AUTH-002 | P1 | UI | OTP | Layout inconsistent with login; huge empty area | `AuthVerifyScreen.tsx:162-181` |
| UX-AUTH-003 | P1 | STATE | OTP | Autofill, paste and Android SMS retrieval not confirmed | `OTPInput.tsx` |
| UX-PERF-002 | P1 | PERF | All `useEntityRefresh` screens | Focus/resume refresh shows the pull spinner; no timeout | `useEntityRefresh.ts` |
| UX-BRAND-001 | P1 | UI | Many | "QuickServe" text with Oorva on (e.g. "Ask QuickServe AI") | Hard-coded copy |
| UX-SYS-001 | P2 | UI | All | Two header systems (native identity header vs `components/Header.tsx`) | RC1 |
| UX-SYS-002 | P2 | UI | All | Card variants overlap (`ui/Card` vs `ProviderCard`, `TopRatedCard`, `PillarCard`) | Component sprawl |
| UX-SYS-003 | P2 | UI | All grids | Fixed % widths instead of a responsive grid primitive | RC7 |
| UX-SYS-004 | P2 | UI | All | Page titles vary (`largeTitle` "Me" vs `title2` intros vs header `title3`) | No title rule |
| UX-SYS-005 | P2 | UI | Footers | Fixed CTA footers differ in height and style | `SectionFooter` vs `Screen footer` |
| UX-SYS-006 | P2 | UI | Badges | Status badge styles differ per feature | Per-feature badges |
| UX-CUST-008 | P2 | UI | Home | Pillar card copy truncated ("quotes from nearby …") | Fixed card size |
| UX-CUST-009 | P2 | UI | Category lists | Creator list uses tall single-row cards with an icon only | `35-home-family-drilldown…` |
| UX-CUST-010 | P1 | UI | Home services family list | Two-column 47% tiles split long service names | `CatalogueSections.tsx` |
| UX-CUST-011 | P1 | UI | Category display across areas | Pillars, family list, search, Creators and sports each use a different category format | `docs/design/oorva/ux-audit/category-display-format.md` |
| UX-PRO-008 | P2 | UI | Dashboard | Payout status as loose text | lines 103-110 |
| UX-PRO-009 | P2 | UI | Dashboard | "Manage business staff" placement | lines 85-88 |
| UX-PRO-010 | P2 | UI | Me | Very large "Me" title under the "Oorva" header | RC1 + `largeTitle` |
| UX-MER-001 | P2 | UI | Merchant shop workspace | Needs the same daily-ops ordering as the provider dashboard | To capture in Phase 0 |
| UX-VEN-001 | P2 | UI | Venue management | Needs slot-first ordering | To capture in Phase 0 |
| UX-CRE-001 | P2 | UI | Creator proposals | Brief → proposal → delivery hierarchy | To capture in Phase 0 |
| UX-ADM-001 | P2 | UI | Admin | Admin header shows the compact symbol (RC2) and a duplicate title | `AdminIndexScreen.tsx:33` |
| UX-ADM-002 | P2 | UI | Admin features | Switch search only appears when `oorva_admin_config_ux` is on | `AdminFeaturesScreen.tsx` |
| UX-IMG-001 | P2 | UI | Categories | No category imagery anywhere | No image assets |
| UX-P3-001 | P3 | UI | All | Tab label baseline clipped at 393 px web | Web only; verify native |
| UX-P3-002 | P3 | UI | Login | Trust rows use mixed icon weights | `AuthLoginScreen` |
| UX-P3-003 | P3 | UI | Dark mode | Dark-mode parity for new components | All new components |
| UX-P3-004 | P3 | UI | Home | Badge "99+" on bell vs "5" (count capping) | Badge component |
| UX-P3-005 | P3 | UI | Empty states | Illustrations missing | `EmptyState` |
| UX-P3-006 | P3 | UI | Motion | Transition timing differs between stacks (slide vs fade) | `_layout.tsx:136-174` |

## 4. Design decisions (Phase 1 output, decided here)

The palette is **already approved** (doc 19, direction D): teal `#006D77`, white surfaces, warm-sand accent `#E8B772`, ink `#18282E`. Do not re-open it.

### 4.1 Layout tokens (extend `app/src/theme/tokens.ts`; keep existing names)

| Token | Value | Rule |
|---|---|---|
| Screen horizontal margin | `spacing.lg` = 16 | Every screen; no screen-specific margins |
| Section gap | `spacing.xxl` = 24 | Between sections |
| Card padding | `spacing.lg` = 16 | All cards |
| Component gap | `spacing.md` = 12 | Inside cards |
| Button height | 48 (lg) / 40 (md) / 32 (sm) | `size="lg"` only for the single primary CTA of a screen |
| Input height | 52 | All inputs |
| Radii | card `lg` 16 · button/input `md` 12 · chip `pill` | No ad-hoc radii |
| Touch target | ≥ 44×44 | All tappables |
| Header | 56 + top inset | One header per screen (see 4.2) |
| Tab bar | existing `tabBarHeight` | Content padding = tab bar + 16 |
| Image ratios | category tile 4:3 · hero 16:9 · avatar 1:1 · venue 3:2 | `contentFit="cover"` |

### 4.2 One header rule (fixes RC1, NAV-001, NAV-003)

- Tab and stack **native headers stay hidden** (`headerShown: false`) in every layout. Delete the `visible` branch in `useNavigationIdentityOptions` (`tabOptions.tsx:14-30`), keeping it behind `oorva_brand` so the change is reversible.
- Each screen renders exactly one `components/Header.tsx` with: a back chevron (stack screens only), a title (`title3`), an optional subtitle and up to two trailing actions.
- **Brand placement:** the full logo appears only on login and role selection. Tab roots (Home, Jobs, Me, Admin) show the screen title, not the logo. The compact symbol is never placed next to the bell (fixes RC2).

### 4.3 Back-navigation contract (fixes RC5)

| From | Back must go to |
|---|---|
| Me tab → Provider profile section | Me tab |
| Profile hub → section | Profile hub |
| Services → Portfolio (`returnTo: 'services'`) | Services |
| Sports → Activity → Venue | Activity → Sports |
| Login → OTP | Login, with the phone number kept |
| Home → Category → Provider | Category → Home |

**Rule:** use `router.back()` when `router.canGoBack()`. Use `router.replace(fallback)` only for deep links with no history. Never `dismissTo` a route that might not be in the stack.

### 4.4 Image strategy (fixes RC7, UX-IMG-001)

| Where | Asset | Spec |
|---|---|---|
| Home pillars (4) | One photo per pillar | 4:3, 800×600 WebP ≤ 60 KB, teal 20 % bottom scrim for text |
| Sports activities | Badminton court, cricket pitch, football turf, swimming pool, tennis court, table-tennis table, plus one per future activity | 4:3, 600×450 WebP ≤ 45 KB |
| Home-service categories | One photo per category (AC repair, electrician, plumber, cleaning, …) | 1:1, 400×400 WebP ≤ 30 KB |
| Creator categories | One per creator vertical | 1:1, as above |
| Utility rows, buttons, list icons | Keep Ionicons | No photos |

- **Source:** licensed stock or commissioned images in one consistent style (natural light, Indian context, no visible faces where avoidable). Log the licence per file in `docs/design/oorva/assets/LICENSES.md`.
- **Storage:** add an `image_path` column to `categories` and `sports_activities` and serve from the existing `branding-assets` style public bucket. Fall back to the current icon when the image is missing or fails to load.
- **Loading:** `expo-image` with `placeholder` blurhash and `cachePolicy="memory-disk"`.

### 4.5 Shared components to create or consolidate

| Component | Path | Replaces |
|---|---|---|
| `ScreenHeader` | extend `app/src/components/Header.tsx` | native identity header + ad-hoc headers |
| `TileGrid` | `app/src/components/ui/TileGrid.tsx` | `width: '47%'` grids (`HomeV2.tsx:394`, `LegacyHome.tsx:292,316,512`, `SportsIndexScreen.tsx:169-195`) |
| `CategoryTile` (image + label, 2-line title block with fixed height) | `app/src/components/market/CategoryTile.tsx` | `PillarCard`, sport tiles, category cards |
| `StatusCard` (availability) | `app/src/features/providerDashboard/AvailabilityCard.tsx` | Two availability cards |
| `ConfirmAction` | reuse the existing `confirm()` used in `ServicesSection` | Unconfirmed deletes |
| `StickyFooter` | `app/src/components/ui/Screen.tsx` `footer` (single style) | `SectionFooter` lg variant |

## 5. Screen redesign specifications

Each spec lists the exact order top to bottom. Tokens are from section 4.

**Home (customer):**
1. Header row: location selector (left, flex) and bell (right, 44×44, badge top-right capped "9+").
2. Search bar.
3. AI entry: a compact single-row card with the sparkle icon, "Ask Oorva AI" and a mic button.
4. Active booking: a compact card of at most 2 lines (service + status chip / next step + chevron), ≤ 96 pt tall.
5. Pillars: a 2×2 `CategoryTile` grid with images.
6. Popular services.
7. Top rated.
- No logo. No native header.

**Home-services category:**
- `TileGrid` with 2 columns at ≥ 360 px and 1 column below 360 px or when font scale ≥ 1.3.
- Title is 2 lines max with a fixed 2-line block height, `hyphenationFrequency="none"`, and no mid-word breaks (break only at spaces).
- The description is in a separate 1-line row under the title.

**Sports:**
- Header: "Sports & venues".
- One row of two compact action chips: "My bookings" (calendar icon) and "List a venue" (business icon).
- Then a 2-column activity `CategoryTile` grid with photos.

**Provider dashboard:**
1. `AvailabilityCard`: status, toggle, radius and live/visible state in one card.
2. New requests (action required).
3. Active and next jobs.
4. Today's schedule.
5. Earnings + payout status chip.
6. Metrics.
7. Proposals/quotes.
8. Recurring.
9. Tools row (Manage staff, Business tools).

**Services & Skills:**
- Opening with `edit=<id>` opens the editor **and** keeps the list (the editor is shown as a bottom sheet over the list, or scrolls to and expands that card).
- Card layout:
  - header: icon, name, skill chip, overflow menu (Edit / Remove service);
  - one fees line;
  - an expertise chip row with the add-expertise inline alert;
  - "Rate card" and "Packages" sections, each with a list and an "Add" text button.
  - Remove/Delete go into each row's overflow menu, with confirmation.
- Footer: `md` button "Done", only in wizard mode. In edit mode there is no sticky footer; the header back saves nothing extra.

**Provider profile vs reviews:**
- The profile keeps identity, verification, completeness, services, portfolio, hours, area and payouts.
- Reviews move to a "Reviews" row (rating, count, "3 need reply") that opens `/provider-reviews`.

**Login:**
- No native header.
- Hero is ≤ 30 % of the height (min 180, max 260): logo plus tagline.
- The form card overlaps the hero by 24.
- The CTA sits under the input, not fixed.
- Trust rows go below the CTA.
- Terms/Privacy links go at the bottom inside the safe area.

**OTP:**
- The same hero as login, collapsed to 120.
- Title "Verify your number", then the phone number with an Edit link.
- Six boxes, each 48×56 with a gap of 8.
- Resend countdown.
- The CTA is inline under the boxes and auto-submits on the 6th digit.
- One back control.

## 6. Functional fixes (exact)

| ID | File(s) | Change | Acceptance |
|---|---|---|---|
| UX-PRO-001 | `ServicesSection.tsx:43,70-81,187,191` | Render `active.map(...)` regardless of `editorOpen`. When `edit` is present, open the editor for that service *in addition to* the list (sheet or inline expansion). Do not hide other services | Provider with 3 services taps service #2 on the Me tab → all 3 visible; editor for #2 open |
| UX-NAV-002 | `ProviderProfileDetailScreen.tsx:10-19` | `done = () => router.canGoBack() ? router.back() : router.replace(returnPath)` | Me → Manage services → Back returns to Me; hub → section → Back returns to hub |
| UX-PRO-002 | `ServiceCard.tsx` rate-card Remove and Delete package | Wrap both in `confirm({ destructive: true })` as `ServicesSection` already does | Cancel keeps the item; Confirm deletes it and reloads |
| UX-NAV-001/003 | `tabOptions.tsx:14-30` | Return `headerShown: false` for all contexts when `oorva_brand` is on; each screen keeps its `Header` | Exactly one header and one back control on every screen; screenshot set in section 8 |
| UX-PERF-001 | `ProviderDashboardView.tsx:65`, `AdminIndexScreen.tsx:33` | Remove the compact `BrandLogo` from the header rows | No ring next to any bell |
| UX-CUST-001 | `HomeV2.tsx:42`, `LegacyHome.tsx:31` | Remove the home `BrandLogo` | No logo on home |
| UX-PRO-006 | New migration + RPC `reply_to_review(p_review_id uuid, p_reply text)` (adds `reviews.provider_reply_at timestamptz`; security definer; caller must own the reviewed provider; 1–1000 chars; sets `provider_reply` and `provider_reply_at`; editable for 7 days) behind a new switch `review_replies` (default OFF) | New `/provider-reviews` screen + reply sheet. Show the reply UI **only** when `review_replies` is on | Reply persists after reload; non-owner gets 403; UI hidden when the switch is off |
| UX-PERF-002 | `app/src/lib/useEntityRefresh.ts` | Split `refreshing` (user pull) from `backgroundLoading` (focus/resume/timer; never drives `RefreshControl`); add a 20 s timeout per load | Focusing a screen never shows the pull spinner; a hung request clears after 20 s with an error notice |
| UX-AUTH-003 | `app/src/components/ui/OTPInput.tsx` | Ensure `textContentType="oneTimeCode"`, `autoComplete="sms-otp"`, paste of 6 digits fills all boxes | Paste "123456" fills the boxes; iOS suggests the code (UNVERIFIED-NATIVE until device test) |
| UX-BRAND-001 | The 43 `app/src` lines containing `QuickServe` (keep intentional legacy fallbacks in `branding/identity.ts`) | Route user-visible copy through `useBrandIdentity(context).displayName` | With `oorva_brand` on, no "QuickServe" text appears in the Pass B screenshots |

**Feature-switch rule:**
- Every visual change in sections 5–6 is gated by the existing switches: `oorva_brand` plus the matching `oorva_*_ux`.
- New capability is gated by a new default-off switch (`review_replies`; `category_images` for imagery).
- With the switches off, the legacy UI stays unchanged.

## 7. Phased plan and agent work packages

| Phase | Work package | Owner (single writer) | Depends on | Files |
|---|---|---|---|---|
| 0 | WP0 capture pass: add E2E screenshots for merchant workspace, venue manage, creator delivery, reviews, OTP paste, sports return, plus 320 px and 200 % text variants | Coordinator (`e2e/web-smoke.mjs`) | — | `e2e/web-smoke.mjs` |
| 0 | WP0b device check: screenshots from Expo Go of home (floating button), sports return flicker | Owner | — | — |
| 1 | WP1 mockups for the 13 screens in the brief, using section 5 specs and doc-19 tokens | Design owner | WP0 | `docs/design/oorva/ux-audit/mockups/` |
| 2 | WP2 foundations: one-header rule, `TileGrid`, `CategoryTile`, footer unification, `useEntityRefresh` split | Design-system owner (only writer of `components/ui/*`, `tabOptions.tsx`, `useEntityRefresh.ts`) | WP1 | as section 4.5 |
| 2 | WP3 P0 functional fixes: UX-PRO-001/002, UX-NAV-002 | Provider workstream | — (can start now) | `ServicesSection.tsx`, `ServiceCard.tsx`, `ProviderProfileDetailScreen.tsx` |
| 3 | WP4 customer: home, categories, sports, brand strings | Customer workstream | WP2 | `features/home/*`, `features/sportsScreens/*`, `components/market/*` |
| 4 | WP5 provider: dashboard order, Services & Skills redesign, reviews screen + RPC | Provider workstream | WP2, WP3 | `features/providerDashboard/*`, `features/providerOnboarding/*`, new `features/providerReviews/*`, new migration |
| 5 | WP6 merchant, venue, creator dashboards using the same patterns | Marketplace workstream | WP2, WP0 | `features/marketplaceScreens/Merchant*`, `features/sports/manage/*`, `features/serviceScreens/Proposal*` |
| 6 | WP7 auth: login, OTP, role | Auth workstream | WP2 | `features/platformScreens/Auth*`, `components/ui/OTPInput.tsx` |
| 6 | WP8 imagery: assets, licences, `image_path` migration, admin upload | Asset owner | WP1 | `supabase/migrations`, `docs/design/oorva/assets/` |
| 7 | WP9 verification: full Pass A/B screenshot diff, 320 px, 200 % text, dark | Coordinator | all | `e2e/*` |

**Rules for implementing agents:**
- Work in a lane per WP and follow the existing lane → batch → e2e-local → E1 flow (rules 11, 12 and 16 in `.github/copilot-instructions.md`).
- Only the WP owner edits the files in its row. Shared components change only in WP2.
- Each WP's PR includes before/after screenshots of every touched screen, from the Pass B artifact.

## 8. Testing and acceptance checklist

| Area | Check | How |
|---|---|---|
| Header | One header and at most one back control per screen | Pass B screenshots of all tab roots and auth |
| Back | Every row in section 4.3 | New E2E steps asserting the URL after Back |
| Services | 3-service provider: all visible from every entry point; deletes confirm | E2E with a seeded multi-service provider |
| Reviews | Reply create/edit persists; non-owner denied; hidden when the switch is off | Private-Postgres test + E2E |
| Loading | No pull spinner on focus; a hung request clears in 20 s | Unit test `useEntityRefresh` + E2E |
| Brand | No "QuickServe" string with `oorva_brand` on | E2E text scan of Pass B |
| Layout | No clipped or overlapping text at 320 px and 200 % font | Existing 320/200 % capture routes |
| Regression | Pass A (switches off) unchanged | Pass A screenshot diff |
| Native | iOS and Android device screenshots for home, login, OTP, dashboard | Owner device check (UNVERIFIED-NATIVE until done) |

## 9. Risks and decisions needed

| Decision | Recommendation | Needed before |
|---|---|---|
| Remove the native identity header everywhere | Yes. In-screen headers already exist on every route | WP2 |
| Logo only on login and role screens | Yes | WP4/WP7 |
| Review replies: 7-day edit window, one reply per review | Yes | WP5 migration |
| Category photography source and budget | Licensed stock first; commission later | WP8 |
| Keep one service per category (`unique(provider_id, category_id)`) | Yes. Add sub-services through rate-card items and packages | WP5 |

## 10. Open items / not verified

- Native iOS/Android rendering: the floating settings button, sports flicker, OTP autofill and safe areas (**UNVERIFIED-NATIVE**).
- Merchant, venue-owner and creator owner screens: source mapped, not fully screenshotted (WP0).
- Hung-request spinner path in `useEntityRefresh`: suspected, not reproduced.
- Visual mockups (brief §11) are a Phase 1 deliverable and not part of this document.

## References

- [Screen inventory](design/oorva/ux-audit/screen-inventory.md)
- [Evidence screenshots](design/oorva/ux-audit/screens/)
- [Doc 18 — Oorva transformation plan](18-Oorva-Transformation-Implementation-Plan.md)
- [Doc 19 — Approved colours and tokens](19-Oorva-Colour-Exploration-and-Design-Tokens.md)
- [E2E run 47355708208](https://github.com/sushruth5454/quickserve/actions/runs/47355708208)
