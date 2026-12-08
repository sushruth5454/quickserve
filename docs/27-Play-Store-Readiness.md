# 27 — Google Play Store Readiness (Oorva)

Status: **DRAFT for owner review.** Nothing here is submitted or published. Every Play Console answer below is a proposal to be re-checked in Play Console by the owner. Items marked **UNVERIFIED** were not confirmed against a live source in this work.

## 0. Scope and identity

| Item | Value | Source |
|---|---|---|
| Brand | Oorva (final brand) | owner decision |
| Android application id | `com.oorva.app` (permanent) | owner decision; `app/native-release.json` `playProduction` |
| Expo slug | `quickserve` (EAS project slug, unchanged) | `app/app.json` |
| Custom scheme | `oorva` first, `quickserve` kept for old links | `app/native-release.json` |
| Version | `1.0.0`; `versionCode` by EAS `autoIncrement` | `app/app.json`, `app/eas.json` production profile |
| Platforms | Android only (Play). iOS **NOT VERIFIED**; no Apple account | owner decision |
| Tagline | "Your world, closer." (approved) | owner decision |
| Support email | placeholder: `<support@oorva.example>` (see §7). Current code uses `support@quickserve.app` (`app/src/lib/config.ts:34`) | code |

## 1. Store listing (draft)

| Field | Draft |
|---|---|
| App name (≤30 chars) | `Oorva` |
| Short description (≤80 chars) | `Book local service providers and manage your bookings in one app.` |
| Full description (≤4000 chars) | See §1.1 |
| Category | House & Home (preferred) or Lifestyle. Source: `docs/05-Store-Deployment-Costs-Feasibility.md:45-60` |
| Tags | Home services, Bookings (owner picks from the Play list) |
| Contact email | `<support@oorva.example>` placeholder; owner must set a real monitored address |
| Website | Placeholder until the owner sets a domain |
| Privacy policy URL | `https://sushruth5454.github.io/quickserve/privacy/` (page owned by lane `lane/oorva-website`; owner must publish the final policy text). Source for the URL requirement: `docs/05-Store-Deployment-Costs-Feasibility.md:45-60` |
| Account deletion URL | `https://sushruth5454.github.io/quickserve/account-deletion/` (page owned by lane `lane/oorva-website`; move to a custom domain later) |

### 1.1 Full description (draft, approved copy only)

> Oorva brings local service providers to your phone. Describe what you need, compare nearby providers, book a visit, pay securely through Razorpay Checkout, and follow your booking from start to finish in one place.
>
> Key features
> - Find service providers near your location (location is used only while you use the app, to show nearby providers and fill your service address).
> - Book a visit and track its status.
> - Chat with your provider about a booking.
> - Attach photos of the problem or of a parts bill to a booking.
> - Describe a problem by voice or text to the AI assistant for help choosing a service.
> - Pay with Razorpay Checkout. Oorva does not store your card details.
> - Leave reviews for providers.
>
> Oorva is for adults aged 18 and over.
>
> Privacy and account deletion are in the app under Account → Privacy & data. You can also request deletion at the account deletion page linked from the Play listing.

Check before submit: the feature list must match what is shipped in the production binary. Remove any feature not enabled for production (for example, the AI assistant if its flag is off). **UNVERIFIED:** the list above is drafted from the code paths in §3, not from a production build.

### 1.2 Screenshot and graphics plan

| Asset | Size | Source |
|---|---|---|
| App icon | 512 × 512 PNG | O33 brand assets (`app/assets/brand/`) |
| Feature graphic | 1024 × 500 | Owner to create. Use the Oorva tagline and the launch geometry from `app/assets/brand/launch-geometry.json` |
| Phone screenshots (min 2, max 8) | 1080 × 1920 portrait | Capture from `e2e-local` (`.github/workflows/e2e-local.yml:380-384`, artifact `e2e-local-screenshots`) and `e2e-web` (`e2e-web.yml:316-320`) |

Suggested screenshot order (each must show final Oorva branding, not QuickServe): home / discover, provider profile, booking summary, booking status, chat, AI assistant (only if enabled in production), payment handoff (Razorpay, no real card data), review. Capture from the production-variant build, and redact any real phone or address.

## 2. Target API level

- Google Play rule (from the brief, **UNVERIFIED** against the Play policy page in this work): new apps must target API 36 from 2026-08-31.
- Expo SDK ~57 default, research result:
  - `react-native@0.86.3` Android template sets `targetSdkVersion` and `compileSdkVersion` to 36 (RN template `android/build.gradle`).
  - Expo's `apps/expo-go` catalog sets 36.
  - Expo's `ExpoRootProjectPlugin.kt` falls back to **35** when the catalog lacks the key. The SDK 57 changelog does not mention targetSdk.
  - Conclusion: the CNG prebuild default for a production AAB is **unproven**. The CI gate in `build-production-aab.yml` runs `expo prebuild --no-install` and fails unless the generated gradle reports targetSdk and compileSdk 36.
- If the gate fails: set `targetSdkVersion` and `compileSdkVersion` 36 through `expo-build-properties`, but **only if it is already a dependency**. No new npm dependency was added.
- **Pre-existing SDK mismatch (flag, not changed):** `app/package.json` pins `expo ~57.0.28`, while `build-apk`, `build-oorva-candidate`, `publish-app` and both e2e workflows install `expo@~58` via `TARGET_SDK '58'`. The production workflow follows the candidate workflow (`expo@~58`). The owner must decide the SDK line.

## 3. Data safety form (derived from code)

Each row cites where the data is collected. "Shared" means sent to a third party. Owner must confirm retention answers that code cannot prove.

| Data type (Play category) | Collected | Shared with | Purpose | Required / optional | Source |
|---|---|---|---|---|---|
| Name, email, profile | Yes | No third party (first-party Supabase) | Account, profile | Required for account | `supabase/migrations/0001_init.sql:33-57` |
| Phone number | Yes | Supabase (first-party). **For marketplace bookings, the phone is prefilled into Razorpay Checkout** (`web/checkout/index.html:44,125`, fed by `create-payment/index.ts:117-150` via checkout URL param `c`). **Not** sent on the BYO invite path (`create-payment/index.ts:117-118`) | Account and booking contact; payment prefill | Required for account | `0001_init.sql:42-48`; `create-payment/index.ts:117-150` |
| Approximate and precise location | Yes, **foreground only**, while the app is in use | Supabase (first-party) for provider search. No background location | Find nearby providers, set service address | Optional (user can deny) | `app/src/lib/locationContext.tsx:41-91` (verified 55, 64, 102). Permissions `app/app.json:29-30` |
| Saved addresses | Yes | Supabase | Booking location | Optional | `0001_init.sql:63-77` |
| Photos and files | Yes, when user attaches them | Supabase Storage. AI photos go to bucket `ai-photos` (`supabase/functions/ai-assistant/index.ts:74`) and to Gemini (`ai-assistant/index.ts:17`, `supabase/functions/ai-assistant/gemini.ts`) | Booking attachments; AI assistant | Optional | `app/src/lib/media.ts:57`; `ai-assistant/index.ts:17,74` |
| Voice recordings | Yes, up to 60 s, when user uses voice | AI pipeline (Gemini) | Voice input to AI assistant | Optional | `app/src/lib/assistant/client.ts:34-43,70-85`; mic permission in `app/app.json` (expo-audio) |
| Payment info | Razorpay hosted Checkout. The app does not store card data | Razorpay (payment processor) | Pay for services | Required to pay | `supabase/functions/verify-payment/index.ts:17-64`; order in `create-payment/index.ts:127-152`. Declare as "Payment info" shared with Razorpay, and state that card data is not stored by the app |
| Messages (chat) | Yes | Supabase (first-party) | Booking chat | Optional | `0001_init.sql:266-300`; later migrations 0004, 0006 |
| Reviews and ratings | Yes | Supabase (first-party) | Provider reviews | Optional | `0001_init.sql:266-300`; migrations 0004, 0006 |
| Device or push token | Yes, when notifications are allowed | Expo push service | Booking notifications | Optional | `app/src/lib/push.ts:77-84` (`getExpoPushTokenAsync`); `push_devices` table in migration 0007 (lines 136-180) |
| Crash logs and diagnostics | Yes, when the app hits an error and the `client_error_reporting` switch is on. Personal data is scrubbed on the device and again on the server | No third party (first-party Supabase only) | App diagnostics | Required while the switch is on | `docs/28-Oorva-Client-Error-Reporting.md` (Play Data safety section): linked to the signed-in user (verified) or an anonymous install id, not shared, deleted after 30 days. No third-party crash SDK (Sentry, Crashlytics, Bugsnag, Firebase) in `app/package.json`. Native crashes and ANRs: Play Console Android vitals |
| App activity / analytics | Yes, first-party events | First-party only | Product analytics | Owner to confirm opt-out | `app/src/lib/analytics.ts:1-27` |
| GSTIN and payout (providers) | Yes, providers only | Supabase; payouts via existing payout flow | Provider payouts | Required for providers | `PayoutSection.tsx`; migration 0009 |

Answers to set in Play Console:
- **Data encrypted in transit:** Yes (HTTPS to Supabase, Razorpay and Gemini). **UNVERIFIED** beyond HTTPS use in code.
- **Users can request deletion:** Yes. See §6. Deletion is a **request** that an admin processes. `supabase/migrations/0067_u3_account_deletion.sql:31-47` inserts a `pending` row in `account_deletion_requests`. Do **not** state that data is erased automatically. Owner must confirm the processing SLA ("within 30 days", from approved copy on the account-deletion page owned by `lane/oorva-website`).
- **No data sold. No ads.** Source: `docs/05-Store-Deployment-Costs-Feasibility.md:45-60`.

Owner-only answers (cannot be proven from code): Gemini data retention and training opt-out, Razorpay retention, whether device IDs or search history are collected, and retention of payment records. **UNVERIFIED.**

## 4. Content rating questionnaire (draft answers)

| Question area | Draft answer | Reason |
|---|---|---|
| Violence, sexual content, profanity | None | Service marketplace. Reviewer to confirm user-generated text is moderated per existing policy |
| User-generated content | Yes (chat, reviews, booking photos) | Users can post reviews, chat and attach photos |
| Users interact or can communicate | Yes (booking chat between customer and provider) | `0001_init.sql:266-300` |
| Shares location | Yes (foreground, optional) | §3 |
| Purchases / in-app purchases | Yes, for real-world services. Not digital goods | §5 |
| Controlled substances, gambling | None | — |

Owner must complete the IARC questionnaire in Play Console. The answers above are drafts.

## 5. Payments and Google Play Billing policy

- Oorva sells **real-world services** (home and personal services delivered in person), paid through Razorpay Checkout (`docs/24-Razorpay-Orders-Checkout.md`). Play Billing is not required for real-world goods and services. **UNVERIFIED:** confirm against the current Play payments policy before submit. The policy page was not fetched in this work because the fetch timed out.
- Do not use Play Billing for any digital good in this app. The AI assistant must not sell digital credits without a Play Billing review.
- Razorpay card data never reaches the app. Source: `verify-payment/index.ts:17-64`.

## 6. Account deletion

- **In-app path:** Account → Privacy & data → Request account deletion. Source: `app/src/screens/InfoDetailScreen.tsx:14,80` (subject line), and the RPC `request_account_deletion` (`0067_u3_account_deletion.sql:31-47`). If the external flag is off, the fallback is an email whose subject is `Delete my QuickServe account` (`supabaseApi.ts:96-107`). **Known gap:** the Oorva subject is gated by the external flag, so the fallback subject can still say QuickServe. Track as a follow-up.
- **Public web URL (required by Play for apps that create accounts):** `https://sushruth5454.github.io/quickserve/account-deletion/`. This page is owned by lane `lane/oorva-website`, which owns all public `web/` pages. This lane does not create it and does not edit `pages.yml`. Its approved copy should match the in-app copy: "Deletion request recorded; processing is pending. We'll confirm within 30 days."
- Play Console "Delete account" form: paste the public URL. State that some data may be kept for legal and payment-record reasons. Owner must confirm that retention list.

## 7. Reviewer access (app access instructions)

Reviewers need a working login. Options:

| Option | Description | Risk | Status |
|---|---|---|---|
| **A (recommended)** | A synthetic **reviewer** account on the production Auth project, with a fixed phone number and a fixed OTP. It is enabled only during the review window and disabled after approval. It has no payout capability and no real provider data | Test OTP on the real production Auth. Needs explicit owner approval and an enable/disable runbook | **Owner approval required** |
| B | A separate review backend (its own Supabase project with seed data and test OTP) | Extra project and cost. Build and deploy effort | Alternative if A is refused |

Do **not** enable test OTP on real production Auth without owner approval. The production project ref `wmeqpfcaeamweizhkkxq` (repo variable `PRODUCTION_PROJECT_REF`, environment `production` with required reviewer) must not be touched by this work.

Draft text for Play Console "App access":
> Login uses a phone number and a one-time code (OTP). Reviewer phone: `<reviewer phone, provided by owner>`. OTP: `<fixed review OTP, provided by owner, rotated after review>`. Provider features require a provider account: `<reviewer provider login>`. No real payment is needed: use the test flow, or review the Razorpay checkout screen without completing payment.

Send reviewer credentials only through Play Console's private App access field. Never place them in the repo or in public Actions logs (the repo is public).

## 8. Permissions audit

| Permission | Used for | Where | Justification |
|---|---|---|---|
| `ACCESS_FINE_LOCATION` | Precise location, foreground only, Balanced accuracy | `app/app.json:29`; `app/src/lib/locationContext.tsx:55,64` | Find providers near the user and set a service address |
| `ACCESS_COARSE_LOCATION` | Approximate location fallback | `app/app.json:30` | Same as above |
| `CAMERA` | Take photos of a problem or parts bill | `app/app.json:31`; `app/src/lib/media.ts:57` | Booking attachments |
| `RECORD_AUDIO` (from expo-audio plugin) | Voice input to AI assistant | `app.json` plugin `expo-audio`; `app/src/components/assistant/Composer.tsx:26` | Voice description of a problem |
| `POST_NOTIFICATIONS`, `RECEIVE_BOOT_COMPLETED` (expo-notifications plugin) | Booking notifications | plugin `expo-notifications` | Notifications |
| `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_MEDIA_PLAYBACK` (expo-audio) | Audio playback | plugin | Audio playback. Owner to confirm required |
| `READ/WRITE_EXTERNAL_STORAGE` (expo-image-picker, capped at maxSdk 32) | Older Android photo picking | plugin | Photo picker on Android ≤ 12. Owner to confirm whether it can be removed |
| LocationTaskService, `foregroundServiceType` location (expo-location plugin) | Declared by plugin | plugin | **Owner to confirm**: must not run in background |

Not present (verified by grep): `ACCESS_BACKGROUND_LOCATION`, `READ_SMS`, `RECEIVE_SMS`, `READ_CONTACTS`, `WRITE_CONTACTS`. Re-verify against the generated `AndroidManifest.xml` in CI (the prebuild gate in `build-production-aab.yml`). Play requires a permissions declaration form for location and photo or video access. Use the justifications above.

## 9. Personal vs organization account

| | Personal account | Organization account |
|---|---|---|
| Closed test before production access | 12 testers opted in for 14 continuous days, for accounts created after 2023-11-13 (**UNVERIFIED**, from memory of Play policy) | Exempt from the 12 × 14 rule |
| Verification | Google identity verification | Organization identity plus **D-U-N-S number** |
| Source for the rule in this repo | `docs/05-Store-Deployment-Costs-Feasibility.md:45-60` | same |

Owner must confirm which account type the Play developer account is. Recommended: create an organization account if a D-U-N-S number is available, to avoid the 12-tester wait.

## 10. Launch timeline (relative, owner to set dates)

1. Owner: create Play developer account (personal or organization) and pay the fee.
2. Owner: merge `build-production-aab.yml` to `main`. It cannot be dispatched from a lane (see §11).
3. Owner: configure the `production` environment with a required reviewer and the secrets in §11.
4. Build the AAB with the workflow. Upload to an **internal testing** track. Upload the Play App Signing key flow (§12).
5. Testers: closed test, 12 testers × 14 days if personal. Skip if organization.
6. Owner: complete Store listing, Data safety, Content rating, App access, Target audience (18+), Ads (none), Account deletion URL, Privacy policy URL.
7. Submit for production review. Monitor pre-launch report.

## 11. Production AAB workflow and owner steps

Workflow: `.github/workflows/build-production-aab.yml` (`workflow_dispatch`, main only).
- Refuses to run unless `github.ref` is `refs/heads/main`.
- Refuses if `EXPO_PUBLIC_FORCE_TEST_LOCATION`, `EXPO_PUBLIC_DEMO_CITY` or `EXPO_PUBLIC_DEMO_PAYMENT` is set.
- Job uses `environment: production` (required reviewer).
- Runs the same install as the candidate workflow, then `native-identity.js apply --variant production`, then the API 36 prebuild gate, then `eas build --platform android --profile production --non-interactive`.
- Backend guard (fail closed): after checkout, `node scripts/ci/check-prod-app-backend.mjs` requires `PRODUCTION_PROJECT_REF` (repo variable) to be a valid ref, and requires `EXPO_PUBLIC_SUPABASE_URL` to equal `https://<ref>.supabase.co`. It refuses the DEMO ref `nipzptvvtfkusjxigsey` anywhere. A JWT anon key must have `ref` equal to the production ref and `role` `anon`. A `sb_publishable_` key is accepted but its ref cannot be checked. Any `sb_secret_` key or service_role key fails. The script prints only PASS with the ref id, or a fixed failure reason. It never prints the URL or key. Unit tests: `scripts/ci/check-prod-app-backend.test.mjs` (run by Lane CI `tooling`).
- Writes the EAS build page URL to the job summary. Does **not** submit and does **not** publish an update.

Owner steps (secrets and settings):
- **Production environment secrets** (environment `production`, not repository secrets): `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY`. Take the production values from project `wmeqpfcaeamweizhkkxq` → Settings → API (URL and publishable/anon key). Do not copy the values anywhere else.
- **Repository-level `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` hold DEMO values** (project `nipzptvvtfkusjxigsey`). With `environment: production`, GitHub falls back to repository secrets when the environment lacks a secret, so the guard refuses the DEMO backend. Do not rely on the fallback.
- `EXPO_TOKEN` may stay a repository-level secret.
- Repository variable `PRODUCTION_PROJECT_REF` = `wmeqpfcaeamweizhkkxq` (required by the guard).
- Environment `production`: required reviewer.
- Merge the workflow to `main`, then dispatch from `main`.

## 12. Signing (Play App Signing)

- EAS manages the **upload key** for the production profile. Play App Signing holds the app signing key.
- First upload: Play Console creates the app signing key. Upload the AAB built by EAS. EAS keeps the upload key.
- If the upload key is lost, the reset process is **UNVERIFIED**. Owner must back up the EAS credentials (`eas credentials`).
- **UNVERIFIED:** exact EAS credentials behaviour on first build. Confirm on the first run.

## 13. Known gaps and follow-ups

- OTA on channel `production`: `eas update` exports `app.json`. Without the identity applied, `extra.appVariant` is missing and the launch animation turns off. The workflow is the only supported build path. A manual `eas build --profile production` gives a QuickServe-identity binary (`com.quickserve.app`).
- The Expo scheme array (`["oorva","quickserve"]`): the first entry may be used by `Linking.createURL` (**UNVERIFIED**). Checkout uses HTTPS, so no payment flow depends on the custom scheme (`app/src/lib/providerBusiness.ts:87` and two screens only use `quickserve://` for share text).
- About 41 "QuickServe" strings remain in `app/src`. Track separately.
- Support domain is still `quickserve.app` (`app/src/lib/config.ts:34`).
- The privacy policy page (`https://sushruth5454.github.io/quickserve/privacy/`) is owned by `lane/oorva-website`. The owner  must publish the final policy.
- Expo SDK pin mismatch (§2).
- Expo Go and `publish-app` are unchanged. The default `app/app.json` is byte-identical (sha256 pin in `nativeIdentity.test.ts`).

## 14. Unverified claims (must be re-checked before submit)

1. Play API 36 deadline (2026-08-31) and its exact wording.
2. Personal account 12 testers × 14 days, and the 2023-11-13 cut-off.
3. Play Billing exemption for real-world services.
4. Expo SDK 57 CNG default targetSdk (35 vs 36). Decided by the CI gate.
5. Retention for Gemini, Razorpay, device IDs, search history and payment records.
6. Crash and error logs: first-party reporter only (docs/28). Confirm the switch state in the production build before submitting.
7. Whether the Expo `scheme` array's first entry drives `Linking.createURL`.
8. iOS: not verified, not in scope.
