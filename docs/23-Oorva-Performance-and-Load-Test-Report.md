# 23 - Oorva Performance and Load Test Report

| Item | Value |
|---|---|
| Scope | Client app (Expo/React Native, web build) and Supabase backend, hosted DEMO project `nipzptvvtfkusjxigsey` |
| Baseline SHA | `fed857e5` (origin/main) |
| Fix lane | `lane/perf-hardening` (not merged to main) |
| Date | 2026-12-06 |
| Evidence | Temporary workflow runs on `tmp/perf-load` (run `47638947825`, artifacts `perf-results/`) and the check run described in Section 6 |
| Status | DRAFT: Section 6 (re-measure and concurrency correctness) pending |

## 1. Summary

- **Verdict: not production-ready yet.** Under the tested load (50 VUs, read mix) the backend returned 0 errors out of 6,486 requests. The server side is mostly fast. Client latency is high relative to server work, and one RPC is expensive.
- **Lag is real, and its main causes are measured.** Median client latency is about 250 ms and p95 about 650 ms from a US runner to a Tokyo-region project. The DB-side times of the other reads are 2 to 9 ms, so most of the gap is network distance (not separately measured). One RPC (`list_live_cities`) spends 239 ms in the database for 3 rows.
- **Concurrency:** read path handled 50 VUs without errors. Write-path correctness tests (Section 6) are pending.
- **Plan and region are the main production gaps,** not code. They are owner decisions (Section 5).

## 2. Findings (measured)

| # | Finding | Evidence | Impact |
|---|---|---|---|
| F1 | `list_live_cities()` calls `_provider_is_live(p.id)` once per provider x service x category row before grouping | EXPLAIN ANALYZE on DEMO: `Execution Time 239.2 ms`, `Buffers: shared hit=2769`, returns 3 rows (`probe-db.txt` line 20) | Slowest read in the catalogue path. Fixed in 0176 (Section 4) |
| F2 | `get_catalog` is cheap | `Execution Time 9.4 ms`, 34 rows, 1,159 buffers | Not a bottleneck |
| F3 | `list_top_rated_public` is cheap | `Execution Time 1.7 ms` | Not a bottleneck |
| F4 | Client latency is well above DB-side time | k6 from a GitHub-hosted US runner to `ap-northeast-1`: median 250 ms, p95 651 ms. DB-side times measured in F2, F3 and F1: 9 ms, 2 ms, 239 ms | Network distance is the likely main cost (not separately measured). Users in India are further from Tokyo still (inference, not measured). See Section 5 |
| F5 | DB settings: `max_connections = 60`, `statement_timeout = 120 s`, `max_parallel_workers_per_gather = 1` | `probe-db.txt` line 2 | Connection ceiling is low for concurrent clients. Pooling (Supavisor) is required at scale |
| F6 | Probe-time connections: 21 idle, 2 active, 1 null | `probe-db.txt` line 4 | Headroom exists at this sample size, but this was a single sample |
| F7 | `category_cities` seq scans: 412k over 193 rows | `pg_stat` observation from the probe | Small table, so low impact. Index would be cheap if it appears in top queries |
| F8 | `listMyBookings` (app) fetches all of the user's bookings, then Home picks one active row on the client | `app/src/lib/supabaseApi.ts` 516-521; `app/src/features/home/HomeV2.tsx` 78-125 | Grows with booking history. Not yet measured as significant: the bookings endpoint p95 is similar to the others (662 ms). Left open |
| F9 | Home already runs its three calls in parallel (`Promise.all`) | `HomeV2.tsx` ~101-125 | No sequential waterfall on Home. Earlier waterfall suspicion rejected |
| F10 | `getCatalogueCategory*` refetches the full catalogue per category | `app/src/features/catalogue/api.ts` 76-92 | Extra payload per category screen. Not measured; open item |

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
| F1: evaluate `_provider_is_live` once per candidate provider (materialized CTE) and keep predicates and grants | `supabase/migrations/0176_perf_list_live_cities.sql` (new) | Source equivalence checked against 0087 (latest definition on main). Re-measure: see Section 6 |

Migration 0176 is the only new migration. It does not touch 0157, 0170, 0171, 0173, 0174 or 0175, and it does not redefine `_oorva_feature_enabled`.

## 5. Production-readiness gaps

| Gap | Evidence | Recommendation | Cost / owner action |
|---|---|---|---|
| Region is Tokyo (`ap-northeast-1`) | Project metadata (`probe-meta.txt`) | Move to an India-adjacent region (e.g. `ap-south-1`) before launch. Measure from India to confirm | Owner decision. Project re-creation or migration, with data-move downtime |
| Current compute tier unknown | `probe-meta.txt` lists available compute options only, not the project's current instance | Confirm the current tier in the dashboard. Size the tier and pooling against measured concurrency before launch | Owner action. Price not verified in this report |
| Connection ceiling 60 | `max_connections = 60` (F5) | Use the transaction pooler (Supavisor) for app traffic. Keep direct connections for migrations | Pooler availability on the current tier not verified |
| No measured rate limiting | Not tested | Add per-IP and per-user rate limits at the edge functions and the auth OTP path | Engineering |
| Monitoring and alerting | Logs were read via the Management API only | Set alerts on p95 latency, error rate and connection saturation | Engineering and owner |
| Cold starts of edge functions | Not measured | Measure from logs in a follow-up | Open |

## 6. Concurrency correctness and re-measure (pending)

| Test | Expected | Result |
|---|---|---|
| `list_live_cities` before/after 0176 on DEMO (rolled back) | same rows and grants; faster | Pending |
| 20 parallel bookings for one sports slot (capacity-bounded) | no oversell | Pending |
| 10 parallel identical idempotency-key bookings | 1 distinct booking, 1 stored row | Pending |
| Coin redemption overspend | no overspend | Not yet assessed |

Test data: DEMO accounts only, rows marked `QA-PERF-CONC`. Cleanup removes that marker only. This is a deliberate deviation from the `e2e-demo-state.py cleanup-qa` pattern (`QA-E2E ...`). Each run cleans up its own rows.

## 7. Open items and not verified

- Client latency from India: not measured. The runner is in the US.
- Plan tier and compute size: not verified from the dashboard.
- Image sizes and client caching: not measured.
- Client waterfall timings (Playwright): not run.
- Coin overspend behaviour: not assessed.
- Edge-function cold-start timings: not measured.
