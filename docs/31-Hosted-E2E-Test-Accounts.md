# 31 · Hosted and local E2E test accounts

Automated E2E (`e2e-web.yml` on hosted DEMO, `e2e-local.yml` on a local Supabase) must never log in as a real
person. The owner's demo account (`9999999999`, shown in the app as +91 99999 99999) is a manual test account on
DEMO. **Current state:** automation never uses it. Hosted and local E2E log in as the synthetic E2E owner
`919000001001`, whose bookings, requests, and proposals are seeded by `seed-all-services.sql` from the same
owner-parameterized definitions as the founder's.

## 1. Accounts automation uses

| Workflow variable | Role | Value in repo | E2E-only? |
|---|---|---|---|
| `E2E_CUSTOMER_PHONE` | Customer | `919000001001` (`e2e-web.yml`, `e2e-local.yml`) | Yes (synthetic, reserved for E2E) |
| `E2E_TEST_OTP_PHONE` | Dedicated E2E customer | `919000001001` (synthetic, reserved for E2E) | Yes. Its test OTP is registered on DEMO by the guarded step in §2 |
| `RAVI_E2E_PHONE` | Provider persona | `+919000000101` (hard-coded in `e2e/web-smoke.mjs`) | Yes (synthetic, `90000000xx` range) |
| `NEW_PRO_PHONE` | Fresh provider signup | `9000000301` (env). Its auth user is deleted before each hosted run | Yes (synthetic) |
| `ADMIN_E2E_PHONE` | Admin | Repo secret (local: `9000000901`) | Unverified. Confirm it is not a person's number |
| `GUEST_E2E_PHONE` | Guest OTP flow | Repo secret (local: `9000000999`) | Unverified. Confirm it is not a person's number |
| `O27_*`, `O28_*` phones | Local-only owner/customer personas | `90000007xx`, `90000008xx` (`e2e-local.yml`) | Yes (synthetic, local only) |

Rule: any new E2E account must use a synthetic number that no person holds. Use the `91900000xxxx` range or the
`90000000xx`/`9000000xxx` range, and never reuse a number that appears in a seed for a real user.

## 2. Test-OTP mapping on DEMO (guarded, merge-only)

`scripts/ci/e2e-test-otp.py ensure` runs in `e2e-web.yml` before the guest-OTP prepare step.

- **Guards:** requires `DEMO_PROJECT=1`, the target ref must equal `nipzptvvtfkusjxigsey`, and it refuses the
  production ref (`PRODUCTION_PROJECT_REF`). It also refuses the owner's number and any number outside the
  synthetic E2E range.
- **Merge:** reads `sms_test_otp` through `GET /v1/projects/{ref}/config/auth`. It keeps every existing entry
  verbatim, adds or fixes only the E2E entry, and PATCHes only when something changed. The PATCH body contains only
  `{"sms_test_otp": "<phone>=<code>,..."}`. The format is `phone=code` pairs, comma-separated, and the PATCH is
  asynchronous, so the step reads back to confirm.
- **Output:** counts and status only. Phone numbers and OTPs are never printed (public repo).
- **Test-OTP validity:** `e2e-guest-otp.py` snapshots `sms_test_otp` and `sms_test_otp_valid_until`, sets a
  short validity window, and restores the snapshot afterwards.

Source for the field format: Supabase Management API, `PATCH /v1/projects/{ref}/config/auth` (auth config
`sms_test_otp`, `sms_test_otp_valid_until`).

## 3. Owner account protection

- Automation never logs in as `9999999999`. The seed never resets founder rows (`919999999999`): every booking
  where the founder is customer or provider is frozen (`pg_temp.demo_frozen`). A booking is also frozen by a real
  (non-`pay_demo_*`/`plink_demo_*`) payment, an `earn:` coin-ledger credit, or a status moved past its seeded
  status. Frozen rows are only inserted when missing, never updated or deleted. E2E-owned bookings are never frozen.
- E2E-owned rows live under the owner's `e2e:` key prefix. Every seed run resets them, including the E2E quote
  persona and inspect-quote twin (`customer:e2e-quote-persona`, `booking:inspect-quote-e2e`).
- The seed runs owner loops over `pg_temp.demo_owner` (founder prefix `''`, E2E prefix `'e2e:'`), so both logins get
  the same proposal, review, inspect-quote, fixed-package, milestone, pack, and time-session fixtures. The overlap
  guard `bookings_z_reserve_service_window` is disabled right after the owner list is built, before the first
  owner-scoped insert, and re-enabled before verification. The reset clears demo proposals of removed providers
  first, because `proposals.provider_id` has no cascade.
- `e2e/all-services.mjs` and `e2e/web-smoke.mjs` resolve owner-scoped ids with the `e2e:` prefix. Catalog ids
  (providers, services, packages) are shared.

## 4. Status

- Done: `E2E_CUSTOMER_PHONE` switched to `919000001001` in `e2e-web.yml` and `e2e-local.yml`. The default in
  `e2e/web-smoke.mjs`, `e2e/cx-capture.mjs`, and `scripts/ci/e2e-guest-otp.py` switched to match. The local Supabase
  `[auth.sms.test_otp]` and the mock management API include `919000001001=123456`.
- Done: guarded DEMO-only `sms_test_otp` merge with unit tests (`scripts/ci/test-e2e-test-otp.py`, run by
  `e2e-local.yml`). `OWNER_PHONE` in `e2e-test-otp.py` stays the founder number as a refusal guard.
- Unverified: `ADMIN_E2E_PHONE` and `GUEST_E2E_PHONE` (hosted repo secrets). Their values are not readable in
  automation, so confirm each is a synthetic number that no person holds.
- Local E2E keeps synthetic guest (`9000000999`), admin (`9000000901`), and O27 (`90000007xx`) personas.
