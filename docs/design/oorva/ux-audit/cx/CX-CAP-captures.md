# CX-CAP capture verification record

Source: e2e-local run 47620235090 (head 156e279e, lane/ux-cx-cap), artifact `e2e-local-screenshots`, folder `pass-c/` (manifest `pass-c/manifest.json`). Run result: success. 34 PNG files written. Earlier run 47617869181 is superseded.

Numbering: file numbers are assigned by the spec order in run 47620235090. Use the file name, not the number, to match a manifest row. Example: the search states named "07" and "08" in the request are files 04 (no-results) and 05 (initial-suggestions) here.

Status legend: **PNG VERIFIED** = PNG opened and content checked in this follow-up. **CAPTURED (manifest only)** = the manifest reports a capture but the PNG was not opened in this follow-up, so the content is unverified.
Pass-c runs with every `oorva_%` switch plus `category_images` and `review_replies` ON. Pass-a and pass-b were not changed.

## Captured files (pass-c)

| File | Screen | State | Status | Checked content |
|---|---|---|---|---|
| 01-notifications-guest-signed-out.png | Notifications | guest / signed out | CAPTURED (manifest only) | not opened |
| 02-support-guest-signed-out.png | Support | guest / signed out | CAPTURED (manifest only) | not opened |
| 03-search-results-guest.png | Search | guest, "plumber" typed, results | PNG VERIFIED: real results | "Services" group with "Plumber" result |
| 04-search-no-results.png | Search | guest, "zzqxnothingmatches" typed | PNG VERIFIED: real no-results | `No results for "zzqxnothingmatches"` |
| 05-search-initial-suggestions.png | Search | guest, no query typed | PNG VERIFIED: real initial state | input placeholder "What are you looking for?", hint "Type at least 2 letters" |
| 06-search-error.png | Search | guest, "plumber" typed, `/rest/v1/rpc/*` aborted | PNG VERIFIED: real error state | Services, Shops, Sports, Creators each show "Something went wrong. Please try again." |
| 07-notifications-populated.png | Notifications | customer, populated | CAPTURED (manifest only) | not opened |
| 08-notifications-empty.png | Notifications | customer, list stubbed to [] | CAPTURED (manifest only) | not opened |
| 09-notifications-loading-never-settles.png | Notifications | customer, request hangs | CAPTURED (manifest only) | not opened (earlier run: skeleton loader) |
| 10-support-index.png | Support | customer list | CAPTURED (manifest only) | not opened |
| 11-support-new.png | Support new thread | form | CAPTURED (manifest only) | not opened |
| 12-chat-thread.png | Chat | booking thread | CAPTURED (manifest only) | not opened; may be empty if the booking has no messages |
| 13-receipt-paid.png | Receipt | payment status=paid | CAPTURED (manifest only) | not opened |
| 14-sports-bookings-list.png | Sports bookings | customer list | CAPTURED (manifest only) | not opened |
| 15-shop-index.png | Shop | index | CAPTURED (manifest only) | not opened |
| 16-shop-product-search.png | Shop | query "a" | CAPTURED (manifest only) | not opened |
| 17-provider-dashboard.png | Provider dashboard | with data | CAPTURED (manifest only) | not opened (earlier run: priority requests) |
| 18-provider-jobs.png | Provider jobs | | CAPTURED (manifest only) | not opened |
| 19-provider-earnings.png | Provider earnings | | CAPTURED (manifest only) | not opened |
| 20-provider-reviews.png | Provider reviews | | CAPTURED (manifest only) | not opened |
| 21-merchant-workspace-shop.png | Merchant workspace | shop | CAPTURED (manifest only) | not opened |
| 22-merchant-rfqs.png | Merchant RFQs | | CAPTURED (manifest only) | not opened |
| 23-sports-owner-list.png | Sports owner venues | | CAPTURED (manifest only) | not opened |
| 24-admin-index.png | Admin index | `/admin` | CAPTURED (manifest only) | not opened |
| 25-admin-payouts.png | Admin payouts | `/admin/payouts` | CAPTURED (manifest only) | not opened |
| 26-admin-refunds.png | Admin refunds | `/admin/refunds` | CAPTURED (manifest only) | not opened |
| 27-admin-fees.png | Admin fees | `/admin/fees` | CAPTURED (manifest only) | not opened |
| 28-admin-commission.png | Admin commission | `/index` URL in manifest | CAPTURED = app crash screen | PNG VERIFIED: "Something went wrong on this screen", `TypeError: Cannot read properties of null (reading 'replace')` in commission-*.js. Not a healthy state. App code not changed here; routed to CX10a. |
| 29-admin-coins.png | Admin coins | `/admin/coins` | CAPTURED (manifest only) | not opened |
| 30-admin-features.png | Admin features | `/admin/features` | CAPTURED (manifest only) | not opened |
| 31-admin-shops.png | Admin shops | `/admin/shops` | CAPTURED (manifest only) | not opened |
| 32-admin-rfqs.png | Admin RFQs | `/admin/rfqs` | CAPTURED (manifest only) | not opened |
| 33-admin-bookings.png | Admin bookings | `/admin/bookings` | CAPTURED (manifest only) | not opened |
| 34-admin-sports.png | Admin sports | `/admin/sports` | CAPTURED (manifest only) | not opened |

## UNCAPTURED states (pass-c manifest)

| State | Reason |
|---|---|
| support-thread | No support_threads row visible to the customer with existing fixtures. |
| receipt-failed | No payments row with status=failed visible to the customer. Receipt access is off in this flag set. |
| receipt-created | No payments row with status=created visible to the customer. Receipt access is off in this flag set. |
| sports-booking-detail | No sports_bookings row visible to the customer. |
| sports-owner-booking-detail | No sports_bookings row visible to the owner. |
| create-venue-form | "Create a venue" click timed out (8 s) on /sports/manage. Not fixed in this WP. |
| admin-booking-detail | No bookings row visible to admin; the sports review queue was empty for the chosen status. |

## Known gaps not yet fixed

- Earlier run 47614963104 had wrong search states: `/search?q=` is ignored by SearchScreen, so the query must be typed. The follow-up spec types the query and waits for the outcome text before capture. Each status above must match the PNG.
- The request called the admin commission capture "27". In run 47620235090 it is file 28-admin-commission.png. Its status is CAPTURED = app crash screen (TypeError reading 'replace'). It is not a healthy state. App code was not changed; the admin fix is routed to CX10a.
- Legacy hygiene names (07, 97, 125, 224, 256, 271) were not re-verified in this WP beyond the pass-c checks above.
