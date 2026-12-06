# 23 - Oorva Performance and Load Test Report

| Item | Value |
|---|---|
| Scope | Client app (Expo/React Native, web build) and Supabase backend, hosted DEMO project `nipzptvvtfkusjxigsey` |
| Baseline SHA | `fed857e5` (origin/main) |
| Fix lane | `lane/perf-hardening` (not merged to main) |
| Date | 2026-12-06 |
| Evidence | Read load: run `47638947825` (`tmp/perf-load`). Concurrency: run `47643262560` (`tmp/perf-checks`, artifact `booking-race.txt`). Raw files in `perf-results/` (not committed) |
| Status | Final for measured items. Items not verified are listed in Section 7 |

## 1. Summary

- **Verdict: not production-ready yet.**
  - Reads: 50 VUs, 6,486 requests, 0 failed. p95 about 650 ms from a US runner to a Tokyo project.
  - Writes: a real double-booking race was **not** found (capacity held). A **duplicate-booking race on idempotency keys** was found. Fixed in migration 0176 on the lane; CI verification pending.
  - Gaps are mainly plan, region, pooling and rate limits (Section 5). Owner decisions.
- **Lag is real.** Median client latency is about 250 ms. DB-side time for the measured reads is 2 to 35 ms, so the gap is mostly network and round-trips. About 150 to 200 ms is not explained by measured data (Section 2, F4).
- **Concurrency:** the read path held 50 VUs without errors. The capacity race held. Idempotency did not until the fix.

## 2. Findings (measured)

| # | Finding | Evidence | Impact |
|---|---|---|---|
| F1 | `list_live_cities()` looked slow in one EXPLAIN ANALYZE (239 ms, 3 rows, 2,769 buffers) | `probe-db.txt` line 20 | **Not reproduced.** A/B on DEMO (rolled back): DB time 35.2 ms old vs 34.1 ms rewritten, same rows and grants. Rewrite discarded; no proven gain |
| F2 | `get_catalog` is cheap | `Execution Time 9.4 ms`, 34 rows | Not a bottleneck |
| F3 | `list_top_rated_public` is cheap | `Execution Time 1.7 ms` | Not a bottleneck |
| F4 | Client latency is well above DB-side time | k6 from a US runner to `ap-northeast-1`: p50 250 ms, p95 651 ms. A trivial authenticated REST call median 44 ms (range 35-70 ms, `perf-results\checks2`) | Network floor is about 44 ms. The rest (about 150-200 ms per request) is not explained by the measured data (PostgREST, auth, round-trips). **Unexplained, not proven to be network** |
| F5 | DB settings: `max_connections = 60`, `statement_timeout = 120 s`, `max_parallel_workers_per_gather = 1` | `probe-db.txt` line 2 | Connection ceiling is low for concurrent clients. Pooling (Supavisor) is required at scale |
| F6 | Probe-time connections: 21 idle, 2 active, 1 null | `probe-db.txt` line 4 | Single sample; no saturation seen |
| F7 | `category_cities` seq scans: 412k over 193 rows | `pg_stat` observation from the probe | Small table, low impact |
| F8 | `listMyBookings` (app) fetches all of the user's bookings, then Home picks one active row on the client | `app/src/lib/supabaseApi.ts` 516-521; `app/src/features/home/HomeV2.tsx` 78-125 | Grows with booking history. Not measured as significant (bookings p95 662 ms, similar to others). Open |
| F9 | Home already runs its three calls in parallel (`Promise.all`) | `HomeV2.tsx` ~101-125 | No sequential waterfall on Home |
| F10 | `getCatalogueCategory*` refetches the full catalogue per category | `app/src/features/catalogue/api.ts` 76-92 | Extra payload per category screen. Not measured. Open |
| F11 | **Duplicate booking under concurrent identical idempotency keys.** 10 parallel calls with the same key: 9 succeeded (1 distinct `booking_id`), 1 failed with `slot is no longer available` | Run `47643262560`, `booking-race.txt` | Client retries after a timeout can see a false failure, and the same key can race. Root cause: the early replay lookup in `book_sports_slot` runs before the advisory locks, so a waiting call misses the winner's committed row and then fails the capacity check. **Fixed in 0176 (Section 4)** |
| F12 | **Capacity race holds.** 20 parallel bookings for one capacity-1 slot: 1 success, 19 `slot is no longer available`, 1 row after, no oversell | Run `47643262560` | No fix needed |

## 3. Load test (read mix)

Source: `scripts/perf/load-test.js` (k6). Stages: 1 to 25 to 50 VUs over about 5.5 minutes, `sleep(1)` between iterations. Endpoints: catalogue, live cities, top-rated, search, bookings (authenticated).

| Metric | Value |
|---|---|
| Total requests | 6,486 |
| Iterations | 1,297 |
| Failed requests (`http_req_failed`) | 0 (0%) |
| Max VUs | 50 |
| Throughput | 19.1 req/s (capped by `sleep(1)`; this is not a capacity figure) |

| Endpoint | p50 (ms) | p95 (ms) | max (ms) |
|---|---|---|---|
| All requests | 250 | 651 | 3,447 |
| catalog | 235 | 647 | 1,705 |
| live_cities | 274 | 678 | 1,800 |
| top_rated | 222 | 617 | 1,225 |
| search | 247 | 650 | 3,447 |
| bookings (authenticated) | 265 | 662 | 2,234 |

Stop rule: abort if `http_req_failed` exceeded 5%. It did not trigger. Caveats: the runner is in the US, so every request includes trans-Pacific RTT. The max values are single outliers, likely cold starts or warm-up. The run did not stress the DB; it did not reach a limit.

## 4. Fix shipped on `lane/perf-hardening`

| Change | Files | Proof |
|---|---|---|
| F11: idempotency re-check after the advisory locks in `book_sports_slot` | `supabase/migrations/0176_perf_book_sports_slot_idempotency.sql` (create-or-replace copy of 0080's latest definition, plus the re-check at about L84-96). Diff against 0080 shows this change only | New pg regression test `supabase/tests-postgres/wp_perf_sports_booking_idempotency.pg.test.mjs`: client B blocks on the venue lock, A commits, B must return A's `booking_id` with one row. Not yet run; Lane CI runs it |

Re-measure on DEMO after the fix: **not done** (needs owner approval for another write test on DEMO). The fix is verified by CI only.

Not changed (no proven problem): `list_live_cities` (F1 not reproduced), the client waterfall (Home already parallel), the catalogue and bookings payloads (not measured).

Migration 0176 is the only new migration. It does not touch 0157, 0170, 0171, 0173, 0174 or 0175, and it does not redefine `_oorva_feature_enabled`. The live-cities rewrite was removed (commit `f2cddc14`).

## 5. Production-readiness gaps

| Gap | Evidence | Recommendation | Cost / owner action |
|---|---|---|---|
| Region is Tokyo (`ap-northeast-1`) | Project metadata (`probe-meta.txt`) | Move to an India-adjacent region (e.g. `ap-south-1`) before launch. Measure from India to confirm | Owner decision. Project re-creation or migration, with data-move downtime |
| Current compute tier unknown | `probe-meta.txt` lists available compute options only, not the project's current instance | Confirm the current tier in the dashboard. Size the tier and pooling against measured concurrency before launch | Owner action. Price not verified in this report |
| Connection ceiling 60 | `max_connections = 60` (F5) | Use the transaction pooler (Supavisor) for app traffic. Keep direct connections for migrations | Pooler availability on the current tier not verified |
| No measured rate limiting | Not tested | Add per-IP and per-user rate limits at the edge functions and the auth OTP path | Engineering |
| Monitoring and alerting | Logs were read via the Management API only | Set alerts on p95 latency, error rate and connection saturation | Engineering and owner |
| Cold starts of edge functions | Not measured | Measure from logs in a follow-up | Open |

## 6. Concurrency correctness

Run `47643262560` (`tmp/perf-checks`), DEMO, demo customer account, capacity-1 instant sports resource:

| Test | Expected | Result |
|---|---|---|
| 20 parallel bookings, one slot, capacity 1 | 1 success, no oversell | 1 success, 19 `slot is no longer available`, 1 row after. p50 618 ms, max 655 ms. **Pass** |
| 10 parallel identical idempotency keys | 1 distinct booking, 1 stored row | 9 successes, **1 distinct `booking_id`**, 1 false failure `slot is no longer available`. **Fail (F11).** Stored-row count was redacted in output, so unconfirmed. Fixed by 0176; CI pg test pending |
| Coin redemption overspend | no overspend | **Not tested.** By code reading only: `_apply_quote_coins` (`0153_o35sql_oorva.sql` L29–37, L67–69) locks the booking, the quote and the customer coin account (`_lock_coin_account`) before it reads the balance, so parallel redemptions on one balance serialize. Not verified by a test |

Test data: DEMO accounts only, rows marked `QA-PERF-CONC`. Probe holds were deleted (`_delete_probe`) and slot rows cleaned up (`cleanup_deleted_rows: 1`). This deviates from the `e2e-demo-state.py cleanup-qa` pattern (`QA-E2E ...`). The cleanup matches only the `QA-PERF-CONC` marker.

Read load (Section 3) is the only load test. Write load was limited to the 20 and 10 parallel calls above, which were kept small on purpose.

## 7. Open items and not verified

- Client latency from India: not measured. The runner is in the US.
- The 150-200 ms per-request gap (F4): not explained. Needs a per-layer trace (PostgREST, auth, edge).
- Plan tier and compute size: not verified from the dashboard.
- Image sizes and client caching: not measured.
- Client waterfall timings (Playwright): not run.
- The pg regression test (`wp_perf_sports_booking_idempotency.pg.test.mjs`) and migration 0176: CI-verified only, not run on a local Postgres.
- Re-run of the idempotency race on DEMO after 0176: not done.
- Coin overspend: not tested (code reading only).
- Edge-function cold-start timings: not measured.

