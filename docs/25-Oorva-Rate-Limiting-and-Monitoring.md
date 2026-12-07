# 25 · Oorva Rate Limiting and Monitoring

**Status:** Implemented on `lane/ratelimit-monitoring`. Not merged to `main`.
**Scope:** Hosted demo project `nipzptvvtfkusjxigsey` (ap-northeast-1, `max_connections = 60`).
**Constraint:** Uses only Supabase, Postgres and GitHub Actions. No new third-party accounts.

---

## 1. Summary

| Area | What was added | Where |
|---|---|---|
| Edge rate limiting | Postgres fixed-window limiter, `consume_rate_limit` RPC, shared Deno helper | `0179_rate_limiting.sql`, `_shared/rate-limit.ts` |
| Limited functions | `ai-assistant`, `create-payment`, `verify-payment`, `places` | `supabase/functions/*/index.ts` |
| Runtime switch | `feature_flags.edge_rate_limits` (default ON) | `0179` |
| Config | `app_config.rate_limits` (JSON per function) | `0179` |
| Monitoring | 15-minute health check: latency, edge, DB, logs, payments | `.github/workflows/health-monitor.yml`, `scripts/monitor/` |
| Alerting | One GitHub issue labelled `alert`, updated while failing, commented and closed on recovery | `health_check.py` |
| Tests | Deno (helper), private Postgres (atomicity and grants), stdlib `unittest` (monitor logic) | see §6 |

---

## 2. Rate limiting

### 2.1 Mechanism

- Table `public.rate_limit_buckets(key, window_start, count, PK(key, window_start))`. RLS is on, and all grants to `public`, `anon` and `authenticated` are revoked.
- `public.consume_rate_limit(p_key, p_limit, p_window_seconds) returns boolean` is:
  - a single `INSERT ... ON CONFLICT DO UPDATE` per call. The row lock on `(key, window_start)` serialises parallel callers, so at most `p_limit` calls per key and window return `true`.
  - `security definer` with `search_path = pg_catalog, public`.
  - executable by `service_role` only.
  - validating its inputs (`22023` on bad key, limit or window).
- Windows are fixed and epoch-aligned. For example, a 60 s window starts at each whole minute. Rejected calls still increment the counter.
- Cleanup is opportunistic. When a call opens a new bucket, it deletes buckets older than 1 day. pg_cron is not used.

### 2.2 What is limited

| Function | Key | Default limit | Window | Notes |
|---|---|---|---|---|
| `ai-assistant` | authenticated user id, else client IP | 20 | 60 s | Protects AI cost |
| `create-payment` | authenticated user id, else client IP | 10 | 60 s | Payment creation |
| `verify-payment` | **client IP** | 30 | 60 s | Public endpoint, so keyed by IP (see §2.5) |
| `places` | authenticated user id, else client IP | 60 | 60 s | Maps and geocoding cost |

**Not limited:** `razorpay-webhook`. Gateway retries must not be throttled. It relies on signature verification.

**Not limited (decision pending):** branding assets. Leaning no. Owner to confirm.

### 2.3 Keying and response

- Client IP is the first hop of `x-forwarded-for`, then `x-real-ip`, then the literal `unknown`. Requests with no IP share the `unknown` bucket.
- Denied requests return HTTP `429`, with `Retry-After` in seconds and body `{"error":"rate_limited","retry_after":N}`.
- **Fail open.** If the RPC or config read errors, the helper logs and allows the request. A limiter outage must not block payments.

### 2.4 Changing limits (no redeploy)

The helper reads `app_config` at request time. To change a limit:

```sql
update public.app_config
set value = jsonb_set(value, '{ai_assistant,limit}', '40'::jsonb)
where key = 'rate_limits';
```

Each entry is `{"limit": <int 1..100000>, "window_seconds": <int 1..86400>}`. An invalid entry falls back to the built-in default for that function.

### 2.5 Kill switch

```sql
-- Turn limiting OFF (all four functions allow every request)
update public.feature_flags set enabled = false where key = 'edge_rate_limits';
-- Turn it back ON
update public.feature_flags set enabled = true where key = 'edge_rate_limits';
```

A missing row is treated as ON. The helper reads the switch directly, not through `_oorva_feature_enabled`.

**Deviation from spec:** `verify-payment` is keyed by IP, not by user. The endpoint is reached by the payment callback path without a user session, so a user id is not reliably available. This is the intended design. It means users behind one NAT share a bucket.

### 2.6 Auth (OTP, SMS, email) limits: current vs recommended

Current values were read on 2026-12 with the Management API `GET /v1/projects/{ref}/config/auth`. The defaults come from the Supabase Auth rate-limit docs (https://supabase.com/docs/guides/auth/rate-limits).

| Auth setting | Endpoints | Current | Supabase default | Recommendation |
|---|---|---|---|---|
| `rate_limit_otp` | sign-up and sign-in (`/signup`, `/otp`, `/recover`, `/resend`, `/magiclink`, `/user`) per IP | 30 / 5 min | 30 / 5 min | Keep. Mobile carriers share NAT IPs, so do not lower it. |
| `rate_limit_verify` | `/verify` per IP | 30 / 5 min | 30 / 5 min | Keep |
| `rate_limit_token_refresh` | `/token` per IP | 150 / 5 min | 150 / 5 min | Keep |
| `rate_limit_sms_sent` | all SMS sends (project-wide) | 30 / hour | 30 / hour | Keep for demo. This is a project-wide cap, not per-user protection. Before launch, size it to expected sign-ups per hour with headroom. |
| `rate_limit_email_sent` | all email sends (project-wide) | 2 / hour | 2 / hour (built-in SMTP) | Production needs custom SMTP (a provider account, so an owner decision). Then raise this value. |
| `rate_limit_anonymous_users` | anonymous sign-in per IP | 30 / hour | 30 / hour | Keep, or set to 0 if anonymous sign-in is unused |
| `rate_limit_web3` | Web3 sign-in per IP | 30 / 5 min | 30 / 5 min | Keep, or leave as is if unused |
| `security_captcha_enabled` | captcha on auth | **false** | false | Recommend enabling. It needs a third-party captcha account (for example Turnstile), which is excluded by the no-new-accounts constraint. Owner decision. |

**Mapping note:** `rate_limit_otp` is mapped to the sign-up/sign-in row by name and by its default of 30. The mapping is inferred. Confirm it in the dashboard before changing anything.

**No change was made.** Auth config is an owner decision and was not changed automatically.

---

## 3. Monitoring

### 3.1 Workflow

- File: `.github/workflows/health-monitor.yml`
- Triggers: `schedule` every 15 minutes (`*/15 * * * *`) and `workflow_dispatch`.
- **A scheduled workflow only runs from the default branch.** It takes effect after promotion to `main`. Before that, validate by `workflow_dispatch` on a branch that has the same workflow.
- Concurrency group `health-monitor`, no cancel. Permissions: `contents: read`, `issues: write`.
- Secrets: `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_ACCESS_TOKEN`, `SUPABASE_PROJECT_REF`. `GITHUB_TOKEN` is used for issues. Secrets are never printed or put in issue text.
- The deadlock baseline is persisted in `actions/cache` (fresh runner each time).

### 3.2 Checks and thresholds

Thresholds live in `scripts/monitor/thresholds.json`. A check breaches when its value is above its max.

| Check | Measurement | Threshold | Alerts? |
|---|---|---|---|
| API latency | 10 anonymous calls to `get_catalog` RPC; p95 (nearest-rank) | p95 > **1500 ms** | Yes |
| API failures | 5xx or timeout count in the same 10 calls | > **0** | Yes |
| Edge health | One safe request per function (`ai-assistant`, `places`, `create-payment`), 10 s timeout | 5xx or timeout count > **0** | Yes |
| DB connections | used / `max_connections` | ≥ **80%** (breach when > 80) | Yes |
| DB long queries | queries running > **60 s** | > **0** | Yes |
| DB deadlocks | increase in `pg_stat_database.deadlocks` since last run | > **5** | Yes |
| Edge 5xx (logs) | 5xx count in `function_edge_logs` and `edge_logs`, last 15 min | > **10** | Yes |
| Stuck payments | `payments.status = 'created'` with a Razorpay link, older than **30 min** | count | **No, informational only** |

Behaviour rules:

- If the logs endpoint or schema fails, the check reports **"logs unavailable"**. This is not a breach and not a crash. The same applies to the DB check if the query endpoint fails.
- The monitor makes a handful of Management API and REST calls per run. It respects the shared GitHub and Supabase budget.
- **Unverified at the time of writing:** the `function_edge_logs` status key (`log_attributes['response.status_code']`) is assumed. `edge_logs` is verified. A wrong key gives 0 silently. Check the first real run output and correct the key if needed.

### 3.3 Alert flow

1. Any breach: find the open issue labelled `alert` with title **"Production health alert"**.
   - None open: create it, with a table of breached checks and values.
   - Open: update the body with the current table.
2. Every check passes again: comment **"recovered"** and close the issue.
3. Nothing breached and no open issue: no action.
4. GitHub notifies the owner through standard issue notifications and email.

The issue body includes only aggregate numbers and check names. It contains no secrets, emails, user ids or order ids.

### 3.4 Silencing

Silencing is an operator action and must be time-limited and recorded. Do not use it to hide recurring noise. Fix the cause (see the organisation's no-monitor-silencing rule).

- Pause the monitor: `gh workflow disable health-monitor.yml` (re-enable with `gh workflow enable`).
- Disable limiting only: the kill switch in §2.5.
- Changing a threshold: edit `thresholds.json` through a reviewed PR. Do not raise thresholds to clear an alert.

---

## 4. Migration and deployment

- Migration `0179_rate_limiting.sql` is the only migration. It is registered in:
  - `.github/workflows/deploy-backend.yml` (explicit list, numeric order);
  - `supabase/tests/package.json` `pretest` parse chain. The `test` script is not changed. It does not include the newer migrations either (for example 0175), and `pretest` runs first.
- `public._oorva_feature_enabled` is not redefined.
- Edge function changes are deployed by the existing `deploy-backend` workflow.

---

## 5. Go-live notes

1. Merge to `main` after both CI lanes are green on the same SHA.
2. Confirm the first `health-monitor` run on `main`, and that the logs check is not "unavailable".
3. Review the auth recommendations in §2.6 with the owner.
4. Optional later: move to a paid uptime or APM service. Not required for this scope.
5. Keep limits under review. A 429 spike in `ai-assistant` or `create-payment` may mean limits are too low, or a real abuse pattern.

---

## 6. Tests

| Test | Runner | Covers |
|---|---|---|
| `supabase/functions/_shared/rate-limit_test.ts` | Deno (deno job) | Allowed, 429 with `Retry-After`, IP vs user keying, switch OFF, config fallback |
| `supabase/tests-postgres/rate_limit.pg.test.mjs` | private Postgres job | Grants, input validation, 25 parallel calls with limit 10 (exactly 10 allowed), key independence |
| `scripts/monitor/test_health_check.py` | `python3 -m unittest` (tooling job) | Percentile, latency, edge, deadlock delta, DB threshold, logs unavailable, issue open/update/close matrix, issue body |
