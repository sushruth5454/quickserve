# 28 - Oorva Client Error Reporting

Production crash and error reporting for the Expo / React Native app. It uses no third-party SDK and no new npm packages. Errors are stored in Supabase and shown to admins. A health check alerts on spikes.

## Components

| Layer | Piece | Location |
|---|---|---|
| App capture | Global JS handler (`ErrorUtils.setGlobalHandler` on native; `window` `error` and `unhandledrejection` on web) | `app/src/lib/clientErrors/reporter.ts` |
| App capture | Route error boundary hook | `app/src/components/RouteErrorBoundary.tsx` |
| App capture | Explicit `reportError(error, { source })` in critical catches (payment confirm, OTP verify) | `app/src/lib/payments.tsx`, `app/src/features/platformScreens/AuthVerifyScreen.tsx` |
| Scrubber | Client-side redaction (same pattern order as the server) | `app/src/lib/clientErrors/scrub.ts` |
| Offline buffer and dedupe | AsyncStorage queue, fingerprint throttle | `buffer.ts`, `fingerprint.ts` |
| Ingest | Edge function `client-errors` (validation, rate limit, redaction) | `supabase/functions/client-errors/` |
| Storage | Table `client_error_events` plus RPC `admin_client_error_summary` | `supabase/migrations/0183_client_error_reporting.sql` |
| Admin view | Top errors by fingerprint, 24 h or 7 d, platform and version breakdown | `app/src/features/adminErrors/AdminClientErrorsScreen.tsx`, route `app/app/admin/client-errors.tsx` |
| Alerting | Monitor check `client_errors` | `scripts/monitor/health_check.py`, `scripts/monitor/thresholds.json` |
| Kill switch | Feature flag `client_error_reporting` | `app/src/lib/featureFlagModel.ts`, `e2e/e2e-flags.json` |

## What is captured

Per event:
- Error name and message, truncated (name 100 chars, message 500 chars).
- Stack, truncated to 2000 chars. No local variables.
- Route, with query string and hash removed (max 200 chars).
- Source: `global`, `boundary`, or `manual`.
- App version, build, runtime version, platform, OS version, and release channel.
- Names of feature flags that are ON (names only, max 50, must match `^[a-z0-9_]{1,64}$`).
- A random per-install id (16 random bytes, hex), stored in AsyncStorage.
- The signed-in user's UUID, only when the server verifies the user's access token (see "User linkage"). Otherwise null.
- Fingerprint and occurrence count.

## User linkage

- The app sends the signed-in session's access token as `Authorization: Bearer <token>` with each flush. It sends no user id in the body, and the body's user id is ignored.
- The edge function resolves the user with `admin.auth.getUser(token)`. A missing token, the anon key, or an invalid or expired token gives `user_id = null`. An invalid token is not an error.
- So a stored `user_id` is always a verified signed-in user. Anonymous or forged reports cannot be attributed to a user.
- The token is held in memory only. It is never written to the queue or to storage.
- Reports are linked to a verified user and to an install id. They are not shared with third parties.

## Play Data safety

For the Play Data safety form, the owner can declare:
- **Crash logs / Diagnostics:** collected.
- **Linked to user:** yes, when signed in (verified user id). Otherwise an anonymous install id.
- **Shared:** no. Data is stored only in the project's Supabase database for admins.
- **Retention:** 30 days (see Retention).

`docs/27` §3 (Play lane) currently lists crash logs as UNVERIFIED. That entry is to be reconciled when this lane merges. This doc is the source for the answer.

## What is never captured

- Phone numbers, names, email addresses, and addresses. Email, UPI, and phone patterns are redacted from messages and stacks.
- Payment data, card-like numbers, and UPI IDs.
- Request bodies, response bodies, and auth or bearer tokens. JWTs and bearer strings are redacted.
- Local variables, screen contents, and any text typed by the user.
- Razorpay order, payment, and signature IDs are not redacted and are not a privacy concern.

Redaction order (client `scrub.ts` and server `payload.ts`): JWT, bearer, email, UPI, `+91` phone, other `+` phone, then card-like digit runs (`[number]`). Phone runs before card so that `+91 98765 43210` becomes `[phone]`.

## Client behaviour

- **Buffer:** AsyncStorage key `oorva.clientErrors.queue.v1`, capped at 50 events. The oldest is dropped first.
- **Dedupe:** one send per fingerprint per 5 minutes per install. Repeats are counted into `occurrences`.
- **Flush:** debounced 5 s. Batches are at most 20 events and 12,000 chars. Each request has a 10 s timeout, up to 5 rounds per flush.
- **Failures:** 400 and 413 drop the batch. 429, 5xx, and network errors are retried later.
- **Skipped:** the dev channel is never captured. Flush is skipped if the Supabase URL or anon key is unset.
- **Kill switch:** `client_error_reporting` defaults to ON when the key is absent. An explicit OFF stops capture and clears the queue.

## Server behaviour

- Endpoint: `POST /functions/v1/client-errors`, no JWT verification in the gateway. The function verifies the optional bearer token itself (see "User linkage"). Body max 16 KB, max 20 events per request. Rate limit 30 requests per 60 s, from the `client-errors` default in `app_config.rate_limits` (via `_shared/rate-limit.ts`).
- Validation enforces the field limits above. Invalid payloads return 400. Oversized payloads return 413.
- Table `client_error_events`:
  - Fingerprint, first and last seen, count, sample stack, app version, platform, route, created_at.
  - RLS: insert only through the function or service role. Read by admins only, via `_is_admin()`.
- Admin RPC: `admin_client_error_summary(p_window_hours int default 24)`, admin only.

## Retention

- Rows older than 30 days are deleted by `prune_client_error_events()`.
- When pg_cron is available, migration 0183 schedules it daily at 03:17 UTC (job `client-error-events-prune`).
- The edge function also calls the prune after a random sample of accepted requests (`PRUNE_SAMPLE_RATE`, about 1%). This covers projects without pg_cron.

## Admin view

Admin area, route `/admin/client-errors`. It shows:
- Top errors by fingerprint for the last 24 h or 7 d.
- Breakdown by platform and by app version.
- Name, message, route, first and last seen, and event and install counts.

Access follows the existing admin layout, which redirects non-admins.

## Alerts

`scripts/monitor/health_check.py` runs the `client_errors` check each cycle. It uses `thresholds.json`:

| Key | Value | Meaning |
|---|---|---|
| `window_minutes` | 15 | Look-back window |
| `events_max` | 100 | Alert if events in the window exceed this |
| `new_fingerprints_max` | 5 | Alert if new fingerprints in the window exceed this |

Failing checks feed the existing `alert` GitHub issue. If the query is unavailable, the check reports unavailable rather than healthy.

These are new coverage checks. They do not relax any existing monitor.

## Native crashes and ANRs

Android vitals in Google Play Console captures native crashes and ANRs automatically once the app is on Play. No SDK is needed. iOS crashes come from App Store Connect crash reports.

## Owner decisions

- **Sentry:** optional later. It would add a third-party account and an SDK, so it is not included here.
- **Missing kill-switch key:** defaults to ON, per the spec.
- **Release channel:** the app reads `EXPO_PUBLIC_RELEASE_CHANNEL`. If unset, it uses `unset` in production and skips `dev` builds. Confirm the EAS profiles set this variable.

## Verification

- Jest: scrubber, fingerprint and throttle, buffer cap, reporter (captured fields, flag filter, default ON, OFF clears queue, dev skip).
- Deno: payload validation, redaction, and rate limit.
- Private Postgres: RLS (anon and authenticated cannot read; admin can), upsert and count by fingerprint.
- Python: `scripts/monitor` unittest for the `client_errors` check.
