# 29 · Oorva Integrations: Go-Live Runbook

Status: lane `lane/integrations-ready`. Code is in place and **inert by default**. Nothing sends a real SMS, push or payout until the owner supplies credentials and flips the switches listed below.

Scope follows doc 17 row X2 and doc 15 decision D5. The Supabase test-only `sms_test_otp` path stays the default. MSG91/DLT, the Expo projectId and FCM remain unset until the owner provides them.

---

## 0. Switches (kill switches, all in `public.feature_flags`)

| Key | Default after 0184 | Controls | OFF behaviour |
|---|---|---|---|
| `sms_provider_hook` | **false** | `send-sms-hook` (MSG91 delivery) | Hook returns 503. Supabase Auth reports the send as failed. It never returns 2xx without delivery. |
| `push_delivery` | true | `send-notifications` round loop | Queued rows stay queued and are not dropped. Receipts still run. |
| `payouts_automatic` | true | `release-payouts` releases | Due rows are held (`pending`, next attempt +15 min). Reversals, reconciliation and resume still run. |

- Read by `supabase/functions/_shared/feature-switch.ts`. **Fail-safe:** a missing row or read error counts as OFF. `push_delivery` and `payouts_automatic` are seeded `true` by migration `0184_integration_switches.sql`, so hosted behaviour is preserved.
- Toggle: `update public.feature_flags set enabled = true where key = 'sms_provider_hook';`
- E2E does **not** pin these three switches. `e2e-web` pins flags on the shared DEMO project for the whole run, so pinning them would pause real push delivery and payout releases for DEMO users. E2E does not depend on them, and `e2e/e2e-flags.json` is not required to list every key (keys it omits keep their current value). Behaviour during E2E therefore equals the pre-lane behaviour.
- The client `DEFAULT_FEATURES` (`app/src/branding/FeatureFlagsProvider.tsx`) is not changed. The client never reads these server switches.

---

## 1. SMS OTP (MSG91 + DLT) via the Supabase Send SMS Hook

**Architecture.** Supabase Auth → Send SMS Hook (`send-sms-hook`, Standard Webhooks signature) → MSG91 OTP API (`POST https://control.msg91.com/api/v5/otp`, `authkey` header, DLT `template_id`, optional `sender`). Retries are limited to 2 attempts, 2 s timeout, and retries only on network errors, timeouts and 5xx. The OTP and mobile number are never logged; the mobile is masked.

**Secrets and vars (names only):**

| Name | Kind | Purpose |
|---|---|---|
| `SMS_PROVIDER` | var | Must be `msg91`. Anything else keeps the hook inert. |
| `MSG91_AUTH_KEY` | secret | MSG91 auth key |
| `MSG91_TEMPLATE_ID` | var | DLT-approved MSG91 template id |
| `MSG91_SENDER_ID` | var | Approved 6-character sender id (optional) |
| `SEND_SMS_HOOK_SECRET` | secret | Hook signing secret (`v1,whsec_…`) from Supabase Auth |

These are wired in `deploy-backend.yml` (job env and secrets loop). `send-sms-hook` deploys with `--no-verify-jwt` because Auth calls it with the hook signature.

**Owner steps:**
1. **DLT**: register an entity (PE) and sender id with your telecom operator's DLT portal. Register the OTP template text **exactly** as MSG91 will send it, including the `{#var#}` placeholder. Any difference is rejected at delivery.
2. **MSG91**: create the account, complete KYC, connect the DLT entity and template, and copy the auth key and template id.
3. Set `SMS_PROVIDER=msg91`, `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID`, `MSG91_SENDER_ID` in the environment and deploy.
4. Enable the hook **in the Supabase project**, not in this repo. Use the Management API `PATCH /v1/projects/{ref}/config/auth` with the Send SMS hook fields (URI `https://<project>.supabase.co/functions/v1/send-sms-hook`, enabled, and the secret `v1,whsec_…`). Confirm the exact field names against the current Management API schema before calling it; they were not verified in this lane. Set `SEND_SMS_HOOK_SECRET` to the same secret value. The secret format and env name match the Supabase Send SMS Hook docs. **Do not change hosted auth config from CI.**
5. Set `sms_provider_hook` = true.

**Test mode:** keep `SMS_PROVIDER` unset or the hook disabled. Use the Supabase test OTP path (`sms_test_otp`, D5) on test numbers. Do not send real OTPs from CI.

**Unverified (owner must confirm in a MSG91 sandbox before go-live):**
- The exact v5 OTP parameters (`otp`, `template_id`, `mobile`, `sender`) and success response (`type: "success"`). The code follows this shape, but it was checked only against public snippets.
- Whether Auth calls the hook for `sms_test_otp` numbers.

**Failure behaviour:** switch OFF or secrets missing → 503, Auth shows a send failure (no fake success). MSG91 4xx/5xx after retries → 503 with a reason only. Bad signature → 401. Bad payload → 400.

---

## 2. Push notifications (Expo push, FCM v1 on Android)

**Architecture.**
- Client (`app/src/lib/push.ts`): `pushAvailable` excludes web, demo mode and Expo Go on Android. `registerForPush` reads the EAS projectId from `Constants.easConfig.projectId` or `extra.eas.projectId`. If it is missing, registration returns `unavailable` and nothing is stored.
- Storage: `register_push_device` (migration 0007) dedupes on token and keeps 10 tokens per user. Sign-out calls `unregister_push_device` (best effort) and `resetPushRegistration`.
- Sending: `send-notifications` drains the outbox in batches of 100 (`claim_due_notifications`), posts to the Expo push API with `EXPO_ACCESS_TOKEN`, then checks receipts. `DeviceNotRegistered` tickets and receipts delete the token.

**Secrets and vars (names only):** `EXPO_ACCESS_TOKEN` (secret, already set by deploy-backend). EAS projectId goes in the app config (`extra.eas.projectId`), not in a secret.

**Owner steps:**
1. Create or link the EAS project: `eas init`. Put the projectId in the production app config.
2. Create the FCM v1 service account in Firebase, then upload its JSON key with `eas credentials` (Android → FCM V1 service account key). Do not commit the key.
3. Android notification channels are created in code (`app/src/lib/push.ts`): `messages` ("Chat messages") and `bookings` ("Booking updates"), both HIGH importance. Do not rename them without updating the server payloads. iOS is N/A.
4. Build a production variant with `eas build`. Expo Go and demo builds never register.

**Test mode:** use an internal EAS build on a physical Android device. Do not use Expo Go or the hosted demo for push.

**Demo and test devices:** the server does not exclude them. Isolation is the client gate (`pushAvailable`) plus the separate hosted DEMO project, which has its own outbox. Do not point the production project at demo devices.

**Failure behaviour:** `push_delivery` OFF → rows stay queued (no loss). Expo error → retry on the next run. `DeviceNotRegistered` → token deleted. The outbox is at-least-once; a stale `sending` row is reclaimed after 5 min.

---

## 3. RazorpayX provider payouts

**Architecture.** `release-payouts` (cron) claims due `payout_transfers` (`release_after` = 24 h hold). `_shared/payout-rail.ts` runs the RazorpayX flow: contact → fund account (bank or UPI) → validation → payout with `X-Payout-Idempotency`. `razorpay-webhook` verifies signatures and routes `payout.processed`, `payout.reversed`, `payout.failed` to `record_payout_gateway_event`.

**Readiness fixes in this lane:**
- **Unconfigured rail is held, not failed.** Rail rule (`configuredRailNames` in `payout-beneficiary.ts`): no `RAZORPAY_KEY_ID` + `RAZORPAY_KEY_SECRET` → no rail is usable, so every due row is held. Key pair set → `route` releases. Key pair + `RAZORPAYX_ACCOUNT_NUMBER` → `payouts` releases too. Held rows return to `pending` with a 15 min retry. Before this change, `fail_transfer` failed them after about 5 attempts, and a missing key pair would have burned attempts.
- **`payouts_automatic` gate** in `release-payouts`. Reversals, reconciliation and resume keep running when OFF.
- **`release-payouts` tests** cover the plan split (`planDueTransfers`) and the rail list.

**Secrets and vars (names only):**

| Name | Kind | Purpose |
|---|---|---|
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | secret | Basic auth (test keys `rzp_test_…` for test mode) |
| `RAZORPAYX_ACCOUNT_NUMBER` | secret | RazorpayX current account number. Required together with the key pair for the payouts rail. |
| `RAZORPAYX_WEBHOOK_SECRET` | secret | Payout webhook signature (optional; `RAZORPAY_WEBHOOK_SECRET` also accepted) |

**Owner steps:**
1. Open a RazorpayX test account and get the current account number. Set `RAZORPAYX_ACCOUNT_NUMBER`.
2. Create a webhook for the **payouts** events on `https://<project>.supabase.co/functions/v1/razorpay-webhook` with events `payout.processed`, `payout.reversed`, `payout.failed` (and the account-validation events). Set `RAZORPAYX_WEBHOOK_SECRET` to the webhook secret.
3. Run the read-only diagnostic: **Actions → "RazorpayX payouts check" → Run workflow**. It calls only `GET /v1/banking_balances`, prints the key mode, set/unset flags, HTTP status and aggregate match counts, and never moves money. Needs the secrets `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAYX_ACCOUNT_NUMBER`. Workflow permissions are `contents: read`.
4. Onboard each provider's bank or UPI account: `payees`/`payee_id` are created by the rail on the first release. A provider without a linked payout account stays held.
5. Keep `payouts_automatic` ON only after the test-mode checks pass.

**Test mode:** test keys only. RazorpayX test mode uses simulated bank accounts. Verify one payout end to end, then one `payout.reversed` and one `payout.failed` through the webhook. Do not call RazorpayX from CI except the read-only diagnostic.

**Known gap (documented, not changed).** A payout that was `processed` and later receives `payout.reversed` marks its transfer `failed`. The payout row stays `processed`, because `record_payout_gateway_event` (0088b:802) updates the payout only while it is `pending` or `transferred`. Money-policy change, so an owner decision: either keep the payout as `processed` with a reversal flag, or add a `reversed` state.

**Failure behaviour:** rail not configured → held (no failure). Create or validate error → retry with backoff, then `fail_transfer`. Idempotency key prevents double payout on retry. Webhook signature failure → 401, no state change.

---

## 4. Verification in this lane

- Deno tests and type checks: `send-sms-hook/logic_test.ts` (mocked MSG91), `release-payouts/logic_test.ts`, and existing tests. `scripts/ci/deno-checks.sh` finds every `*_test.ts` and type-checks every function `index.ts` automatically. It runs in the "Deno tests and type checks" step of `lane-ci.yml` and `deploy-backend.yml`.
- SQL: migration 0184 is registered in `deploy-backend.yml` (numeric order) and in the `supabase/tests/package.json` pretest chain.
- E2E (`E2E web (local Supabase)`, `e2e-local.yml`) and hosted `e2e-web.yml` do not pin `push_delivery`, `payouts_automatic` or `sms_provider_hook` (see §0).
- No real MSG91, Expo or RazorpayX call happens in CI.

## 5. Owner checklist (summary)

- [ ] DLT entity, sender id and template registered (exact text)
- [ ] MSG91 account with KYC, auth key, template id
- [ ] `SMS_PROVIDER=msg91`, `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID`, `MSG91_SENDER_ID`, `SEND_SMS_HOOK_SECRET`; hook enabled in Auth via Management API
- [ ] `sms_provider_hook` ON after sandbox test
- [ ] EAS projectId in production config; FCM v1 key uploaded to EAS; Android channels set
- [ ] RazorpayX test account; `RAZORPAYX_ACCOUNT_NUMBER`, `RAZORPAYX_WEBHOOK_SECRET`; payout webhook events configured
- [ ] "RazorpayX payouts check" workflow green
- [ ] Provider payout accounts onboarded; one test-mode payout verified
- [ ] Decision on the processed→reversed payout status
