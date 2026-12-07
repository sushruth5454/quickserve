# 30 - Oorva website and policies

The public Oorva website lives in `web/` and is published by `.github/workflows/pages.yml` to GitHub Pages. It serves two purposes: Razorpay business activation and the Google Play listing (privacy policy URL and account deletion page).

## Pages

| Path | Purpose | Razorpay | Google Play |
|---|---|---|---|
| `/` (`index.html`) | What Oorva is, categories, how it works, "coming soon on Google Play" | | |
| `about/` | Who operates Oorva and the launch area | | |
| `contact/` | Support, grievance officer, timelines | Contact us | |
| `pricing/` | Provider-set prices, visit fees, quotes, platform fee | Pricing details | |
| `terms/` | Terms and conditions | Terms and conditions | |
| `privacy/` | Privacy policy | Privacy policy | Privacy policy URL |
| `refunds/` | Cancellation and refunds | Cancellation and Refunds policy | |
| `service-delivery/` | Service delivery (shipping) policy | Shipping policy | |
| `account-deletion/` | How to request deletion, what is deleted or retained, timelines | | Account deletion page |
| `404.html`, `robots.txt`, `sitemap.xml` | Standard site files | | |
| `checkout/` | Razorpay hosted Checkout used by `create-payment`. **Do not move.** | | |

Razorpay and Play check the listed pages on the live URL. Business details on the site must match the owner's KYC.

## Owner inputs (repo variables)

Set these under **Settings > Secrets and variables > Actions > Variables** in `sushruth5454/quickserve`.

| Variable | Required | Use |
|---|---|---|
| `SITE_LEGAL_NAME` | yes | Legal entity name in the footer and policies |
| `SITE_SUPPORT_EMAIL` | yes | Support contact |
| `SITE_SUPPORT_PHONE` | yes | Support phone |
| `SITE_ADDRESS` | yes | Registered address |
| `SITE_GRIEVANCE_OFFICER` | yes | Grievance officer name and email (Indian IT and e-commerce rules) |
| `SITE_GSTIN` | no | GSTIN. Shown in the footer only when set |
| `SITE_CUSTOM_DOMAIN` | no | Custom domain such as `oorva.in`. Writes `web/CNAME` at publish |

## Publish guard (fail-closed)

`scripts/ci/build-website.py` renders `web/` into `_site/` before upload. It has two modes, chosen by whether every required variable (`SITE_LEGAL_NAME`, `SITE_SUPPORT_EMAIL`, `SITE_SUPPORT_PHONE`, `SITE_ADDRESS`, `SITE_GRIEVANCE_OFFICER`) is set.

| Mode | When | Published |
|---|---|---|
| **full** | All required variables set | Full site, policy pages, `sitemap.xml`, `robots.txt`, `404.html`, and `CNAME` when `SITE_CUSTOM_DOMAIN` is set |
| **checkout-only** | Any required variable unset | `checkout/**` byte for byte (including the `public-config.json` that `pages.yml` writes first), plus a neutral root `index.html` ("Oorva - coming soon", `noindex`, no business details). No policy pages, sitemap, or `CNAME`. |

- In checkout-only mode the script prints `::warning::website policy pages not published: missing <names>` and exits 0. Checkout keeps deploying before the business details exist.
- Exit 1 (`::error::`, nothing written) for: an invalid `SITE_CUSTOM_DOMAIN`, a leftover `{{...}}` placeholder in full mode, or an unknown partial.
- A policy page is never published with missing details or placeholders.
- `<!-- LEGAL REVIEW: ... -->` comments are stripped from published output. They stay in the source.
- `checkout/` is copied byte for byte in both modes.

**Custom domain caveat (unverified):** checkout-only mode writes no `CNAME`. I have not verified whether GitHub Pages keeps an existing custom-domain setting when a deploy artifact has no `CNAME`. Before the owner sets `SITE_CUSTOM_DOMAIN`, confirm the domain persists after a checkout-only deploy. The `CNAME` is written only in full mode.

## Custom domain steps

1. Set `SITE_CUSTOM_DOMAIN` (for example `oorva.in`). The publish writes `CNAME` and uses `https://<domain>/` as the base URL.
2. DNS at the registrar. For an apex domain, add the GitHub Pages A records (`185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`) and the AAAA records (`2606:50c0:8000::153`, `2606:50c0:8001::153`, `2606:50c0:8002::153`, `2606:50c0:8003::153`). For `www`, add a CNAME to `sushruth5454.github.io`.
3. In **Settings > Pages**, confirm the custom domain and wait for the DNS check to pass.
4. Enable **Enforce HTTPS** once the certificate is issued.
5. **Owner step (payments config):** move `CHECKOUT_PAGE_URL` to `https://<domain>/checkout/`. This is owned by the payments config and is not changed by this website.

Links in the site are relative, so the same build works at `/quickserve/` and at a domain root. The 404 page uses the base path from the build.

## Verification

`scripts/ci/test-website.py` runs in the Lane CI `website` job. It checks:

- Both publish modes: checkout-only (warning, exit 0, checkout byte-identical, neutral index, no policy pages or `CNAME`) and full (exit 0, no warning, `CNAME` when the domain is set).
- Exit 1 with no output for an invalid domain, a leftover placeholder in full mode, and missing details at `load_values`.
- Required pages exist, and links resolve at both the path base and a custom-domain root.
- No placeholder or LEGAL REVIEW text is published.
- No external trackers, fonts or CDNs.
- `checkout/` is byte-identical in the output.
- `sitemap.xml` matches the published pages.

## Legal-review list

Every spot is marked in the source with `<!-- LEGAL REVIEW: ... -->`. Current list:

- **Terms** (`terms/`): whole document. Intermediary position, contract structure for shop products, content licence for reviews, photos and portfolios, liability cap, governing law and dispute process.
- **Privacy** (`privacy/`): whole policy, including the DPDP Act 2023 wording, data categories (analytics and error logs), processor list and provider sharing (whether phone numbers are shared), retention periods, security measures, and the under-18 age limit.
- **Refunds** (`refunds/`):
  - Conflict. App copy says "Cancel for free until a pro accepts", but the `standard_visit` rules keep the platform fee on a customer cancellation before the trip. Product and legal must reconcile this before publishing.
  - Refund timing through Razorpay is not stated in code.
  - Flexible, time-based, event and package cancellation rules are not summarised yet.
- **Pricing** (`pricing/`): platform fee amounts (launch defaults in migration `0079`, admin-editable), GST on the platform fee, whether the fee appears as a separate invoice line.
- **Service delivery** (`service-delivery/`): delivery and pickup wording for shops (defaults in migration `0049`: pickup on, delivery off), seller of record for products, and provider timelines.
- **Account deletion** (`account-deletion/`): erasure scope, whether reviews are anonymised, retention categories with legal basis and periods, and the erasure timeline. The app promises confirmation within 30 days. Deletion is manual (migration `0067`).
- **Contact** (`contact/`): grievance acknowledgement (24 hours) and resolution (15 days) timelines. These are from memory and are not verified against a source document.
- **About** (`about/`): launch area and whether to publish the registered address.

Other open items for the owner:

- The app defaults to `support@quickserve.app` (`app/src/lib/config.ts`). The site uses the `SITE_SUPPORT_EMAIL` variable. Decide which address is the support contact.
- Legal entity, registered address, grievance officer and GSTIN.
- The "Last updated" dates on each policy are the authoring date and must be refreshed at publish.

## Sources

- Cancellation rules: `supabase/migrations/0021_*`, `0061_*`
- Platform fee defaults: `supabase/migrations/0079_*`
- Shop pickup and delivery defaults: `supabase/migrations/0049_*`
- Deletion model: `supabase/migrations/0067_*`
- Approved copy: `app/src/features/identityScreens/InfoDetailScreen.tsx`
- Deletion entry point: `app/src/components/AccountScreen.tsx` (Account > Privacy & data > Request account deletion)
- Custom domain DNS values: GitHub Docs, "Managing a custom domain for your GitHub Pages site" (A, AAAA and www CNAME values checked against this page)
