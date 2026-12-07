# Oorva — Category and Service Display Format

| Field | Value |
|---|---|
| Scope | Every place a category, sub-category, service or sports activity is listed for customers: home pillars, family drilldowns (Home services, Creators & events), category search results, the Creators screen, Sports & venues, shop/product category filters, and the admin category editor |
| Baseline | `main` `41683ebf`, 5 Dec 2026 |
| Parent | [Doc 20](../../../20-Oorva-UX-Audit-and-Redesign-Blueprint.md) §4.4 (image strategy) and §4.5 (shared components) |
| Switches | Layout: `oorva_brand` + the area's `oorva_*_ux` switch. Photos: `category_images`. With either OFF the current UI is unchanged |

## Summary

**Four display formats cover the whole app.** A screen picks one by role, never by area. The same photo file is used everywhere a category appears.

| Format | Use for | Component |
|---|---|---|
| **Hero tile** | The 4 home pillars only (top-level choice) | `CategoryTile` `variant="overlay"`, `TileGrid` 2 columns |
| **Image tile** | A short set (≤ 8) of peers the user scans visually: sports activities | `CategoryTile` `variant="stacked"`, `TileGrid` 2 columns |
| **Grid tile** | Browsing a family drilldown with many services: Home services, Creators & events (preview of 6 plus "See all N") | `CategoryGrid` / `CategoryGridTile`, 3 columns (2 below 360 px or font scale ≥ 1.3), behind `oorva_catalogue_grid_ux` |
| **Service row** | Any list of services or categories that can be long or have long names: search results, Creators screen, shop categories, and every list with `oorva_catalogue_grid_ux` OFF | `CategoryRow`, one column, grouped in one card per section |

Shop/product category **filters** stay as chips (horizontal scroll), with no photo, because they filter a list rather than navigate.

## 1. Image format (one standard for every asset)

| Property | Rule |
|---|---|
| Source | One owner-approved AI-generated set in a single style ([licence register](../assets/LICENSES.md)) |
| Style | Bright natural daylight, Indian setting, warm neutrals, one deep-teal `#006D77` accent, shallow depth of field, no text, logos, brand names or recognisable faces |
| Subject | Fully inside the central 70 % of the frame, so square, 4:3 and circular crops all keep it |
| Master file | Square WebP: 512×512 for categories, sports and products; 640×640 for pillars; ≤ 60 KB target, 200 KB bucket limit |
| Storage | Bucket `category-images`: `categories/<slug>.webp`, `sports/<slug>.webp`, `products/<slug>.webp`. Pillars ship in the bundle: `app/assets/pillars/<pillar>.webp` |
| Database | `categories.image_path`, `sports_activities.image_path`, `product_categories.image_path` (same check constraint shape as migration 0155) |
| URL | One helper, `categoryImageUrl(path)`, builds the public URL. No screen builds URLs itself |
| Rendering | `expo-image`, `contentFit="cover"`, `cachePolicy="memory-disk"`, `transition={120}`, light `primarySoft` background while loading |
| Fallback | Null path, switch OFF or load error → the existing category icon (`CategoryIcon` / Ionicons) centred on `primarySoft`, in the same box size. Layout never shifts between photo and icon |
| Crop per format | Hero tile 4:3 · Image tile 4:3 · Service row 1:1 thumbnail |

## 2. Format specs

All sizes use doc 20 §4.1 tokens. Measurements are for 393 px wide; rules hold at 320 px and at 200 % text.

### 2.1 Hero tile (home pillars)

| Element | Rule |
|---|---|
| Grid | `TileGrid` 2 columns, gap `spacing.md`; 1 column below 360 px or font scale ≥ 1.3 |
| Media | 4:3 photo, radius `radii.lg` |
| Title | Overlay: bottom scrim `primary` at 80 %, `subheadStrong`, white, max 2 lines with a reserved 2-line height (`categoryTileTitleHeight`) |
| Subtitle | None on the tile (moves into the accessibility label) |
| Touch | Whole tile, haptic select |

### 2.2 Image tile (sports activities)

| Element | Rule |
|---|---|
| Grid | Same as 2.1 |
| Media | 4:3 photo |
| Title | Below the media, `subheadStrong`, max 2 lines in a reserved 2-line block, breaks only at spaces |
| Subtitle | Optional, `footnote` muted, 1 line, ellipsis |
| Card | `surface`, 1 px `border`, radius `radii.lg`, padding `spacing.md` under the media |

### 2.3 Service row (all service and category lists)

```
┌──────────────────────────────────────────────┐
│ Section title (title3)                       │
│ ┌──────────────────────────────────────────┐ │
│ │ [56×56]  Service name (bodyStrong, ≤2 ln) ›│ │
│ │  photo   Request a quote (footnote)      │ │
│ │ ─────────────── divider (inset 88) ──────│ │
│ │ [56×56]  Next service …                 ›│ │
│ └──────────────────────────────────────────┘ │
└──────────────────────────────────────────────┘
```

| Element | Rule |
|---|---|
| Layout | One column. Rows inside **one** `Card` per section; hairline `Divider` inset to the text start (16 + 56 + 16 = 88) |
| Row | Min height 72; padding `spacing.md` vertical, `spacing.lg` horizontal; whole row pressable; pressed state `surfaceAlt` |
| Thumbnail | 56×56, radius `radii.md`, 1:1 photo or icon fallback (icon 28 on `primarySoft`) |
| Name | `bodyStrong`, max 2 lines; wraps only at spaces; never mid-word, never cut off. Most names fit on one line at 393 px. Below 360 px the row uses the compact geometry (48 thumbnail, 8 gap, 12 padding; divider inset 68). Row min height 72 and grows for 2-line names; thumbnail and chevron stay vertically centred |
| Caption | `footnote` muted, 1 line: the booking action derived from the archetype — inspect/quote → "Request a quote", fixed → "View packages", time-based → "Book a session", proposal → "Compare quotes". For shop categories: "<n> products" when known, else "Browse products" |
| Trailing | `chevron-forward`, `iconSize.md`, `muted` |
| Accessibility | Label "<name>, <caption>", role button |
| Animation | Existing `FadeInDown`, delay capped at 10 rows |

### 2.4 Grid tile (family drilldowns: Home services, Creators & events)

Gated by `oorva_brand` AND `oorva_catalogue_grid_ux` (default ON; OFF restores the Service row). Applies only to families in `CATALOGUE_GRID_FAMILIES` (`home`, `creative-events`) and only when the search field is empty. Search results stay Service rows.

| Element | Rule |
|---|---|
| Grid | 3 equal columns, 16 px between columns (`spacing.lg`) and 24 px between rows (`spacing.xxl`). 2 columns when the window is < 360 px or font scale ≥ 1.3. An incomplete last row keeps its tiles left-aligned at column width (no stretching) |
| Preview | A section shows its first 6 categories (existing sort order). With > 6 items, a right-aligned "See all N" link (N = total) opens the section screen, which lists all items in the same grid. With ≤ 6 items there is no link |
| Media | 72 × 72 px square photo (`CATEGORY_GRID_IMAGE_SIZE`), centred in its column so each tile keeps white space around it; radius `radii.lg`; via `categoryImageUrl`; subject inside the central 70 % |
| Fallback | Null path, switch OFF or load error → the category icon (32 px) centred on `primarySoft` in the same 72 px box. No layout shift |
| Label | Centred below the media. `category.short_name` when present (trimmed; empty → `name`), else `name`. 8 px below the image (`spacing.sm`). `footnoteStrong` (13/18), max 2 lines, wraps only at spaces. A 2-line label height (36 px at font scale 1) is reserved so rows align. Shrink-to-fit down to 85 % is allowed; the text is never cut off by design, but the 2-line cap is enforced by `numberOfLines` |
| Touch | Whole tile, role button, pressed state, haptic select, same navigation as Service row (`/category/[slug]`) |
| Accessibility | Label "<name>, <caption>" using the full `name` and the same caption rule as the Service row |

## 3. Where each format applies

| Screen | File | Today | Target format |
|---|---|---|---|
| Home pillars | `app/src/features/home/HomeV2.tsx` (`home-pillar-grid`) | `CategoryTile` stacked, icon only | Hero tile + pillar photo |
| Home services drilldown | `app/src/features/catalogue/CatalogueSections.tsx` | Two-column 47 % cards, names split over 2 lines | Grid tile behind `oorva_catalogue_grid_ux` (OFF → Service row); "See all N" for > 6 items |
| Creators & events drilldown | same `CatalogueSections` (`creative-events` family) | same | Grid tile behind `oorva_catalogue_grid_ux` (OFF → Service row); "See all N" for > 6 items |
| Home search results (matching services) | same `CatalogueSections` | same | Service row (search filter non-empty) |
| Creators screen category list | `app/src/features/creators/CreatorsScreen.tsx` (~line 71) | Full-width card, icon + 2-line name | Service row (not edited in this lane; the grid applies only where `CatalogueSections` renders) |
| Sports activity grid | `app/src/features/sportsScreens/SportsIndexScreen.tsx` (~line 191) | `CategoryTile` stacked, generic icon | Image tile + sports photo |
| Shop / product category filters | `app/src/features/marketplaceScreens/ProductsScreen.tsx` (~line 349) | Chips | Chips (unchanged); photo shown only in the shop category browse list if one is added later |
| Admin category editor | `app/src/features/communicationScreens/AdminCategoryDetailScreen.tsx` | No image | Preview (1:1 and 4:3 crops side by side) + upload |
| Legacy screens (`LegacyHome.tsx`) | — | — | Unchanged; legacy only shows with the Oorva switches off |

## 4. Acceptance

| Check | Pass condition |
|---|---|
| Consistency | Home services, Creators & events, search results and the Creators screen render identical rows (same height, thumbnail, type, caption rule) |
| Names | No name is cut off or split mid-word at 393 px or 320 px; names use at most 2 lines at spaces, and most fit on one line at 393 px; longest seeded names checked: "Fridge & washing machine repair", "Maternity & Newborn Photography" |
| Grid columns | With `oorva_catalogue_grid_ux` ON: Home services and Creators & events show 3 equal columns at 393 px and 2 at 320 px (E2E `IMG-category-display-format`, `CATG` checks) |
| Grid preview | ≤ 6 items: no "See all" link. > 6 items: "See all N" shows the count N and the section screen lists all N items in the grid |
| Grid switch | `oorva_catalogue_grid_ux` OFF renders today's Service rows (kill switch); search results are Service rows with the switch ON |
| Images | Every seeded category, sports activity, product category and pillar shows its photo with `category_images` ON |
| Fallback | Switch OFF or a missing file shows the icon in the same box; no layout shift |
| Legacy | With `oorva_brand` OFF, Pass A screenshots unchanged |
| Admin | Upload rejects files > 200 KB or not WebP/JPEG; saved image appears in the app after refresh |

## Catalogue merges and short names

Migration `0170_catalogue_cleanup.sql` adds two columns to `public.categories`:

| Column | Meaning |
|---|---|
| `short_name` | Label shown on photo tiles. Trimmed, 1 to 22 characters, or null (the tile shows `name`). |
| `merged_into_id` | Canonical category this one was merged into. Not self; no chains (a target must not itself be merged, and a merged category cannot have merged children). The archetype may differ: `full-house-cleaning` (time-based) merges into `house-cleaning` (fixed) because the owner approved it. The admin picker limits candidates to the same vertical (family). |

The trigger `_categories_merge_guard` enforces these rules in both directions.

### Feature flag

`catalogue_merge_duplicates` (group `Oorva experience`, sort_order 236) is ON by default. OFF is the kill switch: every merged category is shown and nothing resolves to a canonical category.

When ON:

- Merged categories are hidden from every customer catalogue, listing and search.
- Searching a merged name or old slug returns the canonical category. Deep links by merged slug or id resolve to the canonical category (`resolve_catalogue_category`).
- Provider discovery, matching and booking validation for a canonical category include providers whose services sit in categories merged into it. This is read-time only: no provider, price, package, booking, quote or request row is rewritten.
- The provider "add service" picker hides merged categories (SQL side).
- Catalogue RPCs return `short_name`.

### Admin

`AdminCategoryCatalogueCard` (in `AdminCategoryDetailScreen`) edits `short_name` and `merged_into_id` through `admin_set_category_catalogue_fields`. That RPC is admin-only and writes `admin_audit_log`. The merge picker lists only unmerged categories of the same vertical (family). It is disabled when the category already has merged children. Each merge needs an explicit confirmation. The main category save does not send these fields, and `admin_upsert_category` does not write them.

### Data clean-up

Applied only to rows that still equal their seeded values, so admin edits are never overwritten. The migration is idempotent.

| Change | Result |
|---|---|
| `full-house-cleaning` merged into `house-cleaning` | Hidden; resolves to `house-cleaning` |
| `part-time-cook`, `full-time-cook`, `cooking-meal-prep` merged into `daily-cook` | Hidden; `daily-cook` renamed "Cook" |
| `ac-repair` renamed "AC repair" | Not merged (different archetype from `ac-servicing`) |
| Creator and event names in sentence case, keeping acronyms and proper nouns | e.g. "Wedding photographer", "Reel maker / editor", "YouTube creator", "UGC creator", "DJ" |
| `short_name` set where null for seeded names over 20 characters | e.g. "Fridge & washer repair", "Water purifier (RO)", "Maternity & newborn", "Maid & helper" |
| Naming rule: category names use sentence case (only the first word capitalised), keeping acronyms and proper nouns (AC, RO, UGC, DJ, YouTube, Instagram); migration 0174 applies it to the seeded Title Case names, only where the value is unchanged | e.g. "AC repair", "Home cleaning", "Car mechanic", "Water tank cleaning" |
