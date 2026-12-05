# Oorva category imagery: licence register

Scope: photos for `categories.image_path` (bucket `category-images`, switch `category_images`, default OFF).

Rules (doc 20, section 4.4):
- Licensed stock first. Use only free-for-commercial-use sources (CC0 or equivalent). No paid assets or paid services.
- Ratio: category tile 4:3, 800x600 WebP or JPEG, 200 KB maximum per file (the bucket limit is 200 KB).
- Style: natural light, Indian context, no visible faces where avoidable.
- Every file gets one row below before it is committed or uploaded. A file without a complete row must not ship.

## Register

| File | Subject | Source URL | Author | Licence | Date verified | Bytes | Dimensions |
|---|---|---|---|---|---|---|---|
| _none yet_ | | | | | | | |

## Status

No photographs are committed in this change. The migration adds the column, bucket and default-OFF switch only. Sourcing the photos (and recording each licence here) is a follow-up. Until then, `categories.image_path` stays null and tiles show the icon.

## Upload checklist (per file)

1. Confirm the source page states the licence (CC0, Unsplash/Pexels licence, or CC BY with attribution) and record the URL and licence text.
2. Resize to 800x600 (4:3), export as WebP or JPEG, and check the size is 200 KB or less.
3. Name the file `<category-slug>.webp` (lowercase, hyphens only), which matches the `image_path` constraint in migration 0154.
4. Add a row to the register above.
