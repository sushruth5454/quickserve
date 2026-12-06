# CX-CAP capture verification record

Source: e2e-local run 47614963104 (head 74eabb9d), artifact `e2e-local-screenshots`, folder `pass-c/` (manifest `pass-c/manifest.json`).
Pass-c runs with every `oorva_%` switch plus `category_images` and `review_replies` ON. Pass-a and pass-b were not changed.

## Captured files (pass-c)

| File | Screen | State | Checked content |
|---|---|---|---|
| 01-notifications-guest-signed-out.png | Notifications | guest / signed out | login redirect with returnTo=/notifications |
| 02-support-guest-signed-out.png | Support | guest / signed out | login redirect with returnTo=/support |
| 03-search-results-guest.png | Search | guest, query "plumber" | **MISMATCH**: shows empty search prompt "Type at least 2 letters", no results |
| 04-notifications-populated.png | Notifications | customer, populated | not viewed |
| 05-notifications-empty.png | Notifications | customer, list stubbed to [] | not viewed |
| 06-notifications-loading-never-settles.png | Notifications | customer, request hangs | verified: skeleton loader |
| 07-search-no-results.png | Dashboard (provider) | intended: search no-match | **MISMATCH**: provider dashboard, search state not reached |
| 08-search-error.png | Dashboard (provider) | intended: search RPCs aborted | **MISMATCH**: provider dashboard, search state not reached |
| 09-support-index.png | Support | customer list | not viewed |
| 10-support-new.png | Support new thread | form | not viewed |
| 11-chat-thread.png | Chat | booking thread | not viewed |
| 12-receipt-paid.png | Receipt | payment status=paid | not viewed |
| 13-sports-bookings-list.png | Sports bookings | customer list | not viewed |
| 14-shop-index.png | Shop | index | not viewed |
| 15-shop-product-search.png | Shop | query "a" | not viewed |
| 16-provider-dashboard.png | Provider dashboard | with data | verified: priority requests |
| 17-provider-jobs.png | Provider jobs | | not viewed |
| 18-provider-earnings.png | Provider earnings | | not viewed |
| 19-provider-reviews.png | Provider reviews | | not viewed |
| 20-merchant-workspace-shop.png | Merchant workspace | shop | not viewed |
| 21-merchant-rfqs.png | Merchant RFQs | | not viewed |
| 22-sports-owner-list.png | Sports owner venues | | not viewed |
| 23-admin-index.png | Admin index | | not viewed |
| 24-admin-payouts.png | Admin payouts | | not viewed |
| 25-admin-refunds.png | Admin refunds | | not viewed |
| 26-admin-fees.png | Admin fees | | not viewed |
| 27-admin-commission.png | Admin commission | **APP ERROR SCREEN** | verified: "Something went wrong" with `TypeError: Cannot read properties of null (reading 'replace')` in commission screen. Not a state capture. Product bug to triage. |
| 28-admin-coins.png | Admin coins | | not viewed |
| 29-admin-features.png | Admin features | | not viewed |
| 30-admin-shops.png | Admin shops | | not viewed |
| 31-admin-rfqs.png | Admin RFQs | | not viewed |
| 32-admin-bookings.png | Admin bookings | | not viewed |
| 33-admin-sports.png | Admin sports | | body shows venue review queue (Submitted 0, Verified 1) |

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

- Search states (03, 07, 08) are not captured as intended. The spec reached the search screen (03) but did not enter a query that triggers results, and 07/08 fell back to the provider dashboard. The manifest marks them CAPTURED, which is wrong.
- 27-admin-commission is an app error screen (see above).
- Legacy hygiene names (07, 97, 125, 224, 256, 271) were not re-verified in this WP beyond the pass-c checks above.
