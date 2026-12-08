# 31 · Hosted and local E2E test accounts

Automated E2E (`e2e-web.yml` on hosted DEMO, `e2e-local.yml` on a local Supabase) must never log in as a real
person. The owner's demo account (`9999999999`, shown in the app as +91 99999 99999) is a manual test account on
DEMO. **Target state:** automation never uses it. **Current state:** `E2E_CUSTOMER_PHONE` still points at it until
the switch in §4 lands.

## 1. Accounts automation uses

| Workflow variable | Role | Value in repo | E2E-only? |
|---|---|---|---|
| `E2E_CUSTOMER_PHONE` | Customer | `9999999999` (owner's demo login, `e2e-web.yml`, `e2e-local.yml`) | **No. Migration to a dedicated login is pending** (see §4) |
| `E2E_TEST_OTP_PHONE` | Dedicated E2E customer (target) | `919000001001` (synthetic, reserved for E2E) | Yes. Its test OTP is registered on DEMO by the guarded step in §2 |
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

- Automation never logs in as `9999999999`. Founder/demo seed rows for the owner stay in place and are protected by
  `pg_temp.demo_frozen` (commit `e60fc7f2`).
- E2E-only seed rows (`customer:e2e-quote-persona`, `booking:inspect-quote-e2e`) are reset on every seed run.

## 4. Status and remaining work

- Done: guarded DEMO-only `sms_test_otp` merge with unit tests (`scripts/ci/test-e2e-test-otp.py`, run by
  `e2e-local.yml`).
- Pending: switching `E2E_CUSTOMER_PHONE` from `9999999999` to `919000001001`. This requires a seeded E2E customer
  that mirrors every "founder" fixture that `e2e/web-smoke.mjs` and `e2e/all-services.mjs` depend on. Until that
  lands, hosted and local E2E still log in as the owner's demo account.
