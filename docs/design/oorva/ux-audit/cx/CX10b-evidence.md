# WP-CX10b: admin pending counts and list paging (migration 0159)

Branch `lane/ux-cx10b`, stacked on `lane/ux-cx10a` (PR #23). Gated by `useFeature('oorva_brand') && useFeature('oorva_cx_admin')` (default ON, admin kill switch). OFF sends the legacy request arguments and renders the legacy tree.

## Findings

| ID | Sev | Status | Result |
|----|-----|--------|--------|
| H-04 | P1 | Done | `admin_dashboard` totals gain `documents_pending` and `shop_approvals_pending` (additive keys). `/admin` shows Documents and Shop approvals queue cards with pending count badges (a badge appears when the count is above 0), and groups the remaining grid into queues, marketplace, configuration and reporting. |
| H-08 | P2 | Done | `limit`/`offset` on `admin_list_providers`, `admin_list_document_queue`, `admin_list_stuck_money` (refunds), `admin_list_problem_payouts`, `admin_list_audit` and `admin_rfq_dashboard`. Screens request a bounded page (25, 'Load more', hard cap 400 displayed rows with a visible notice); failed and stale items sort first; the audit log shows 'Showing latest N entries'. |

Deferred: none.

## Migration `supabase/migrations/0159_cx_admin_counts_paging.sql`

- Forward-only; the header has the rollback note (restore the previous definitions from 0064 and the later migrations that last defined each function).
- Each list function: old signature dropped, new function with the same name and trailing `p_limit int default null, p_offset int default null`. NULL limit keeps today's behaviour and order (including each function's existing default cap); a non-NULL limit gives a deterministic order with failed/stale first. The server clamps the limit to 500.
- Authorization guards, `security definer`, fixed `search_path` and grants are unchanged. Read-only: no data writes, no money or booking logic changes.
- Listed in `.github/workflows/deploy-backend.yml`.
- `supabase/tests/o2_admin_status.test.mjs` replays 0064 after all migrations, which re-creates the old 2-argument `admin_list_providers` next to the new one; the test now drops the 4-argument overload after the replay (one line).

## Verification

| Check | Result |
|-------|--------|
| Lane CI on final code commit 9c3cdf31 (run 47639054263) | green: app (typecheck, Jest), deno, sql, private-postgres |
| e2e-local (run 47639662501), applies migration 0159 on local Supabase | green |
| pg test `supabase/tests-postgres/cx_admin_counts_paging.pg.test.mjs` | seeded pending documents and shop approvals counted; NULL limit returns the legacy rows; limit/offset page with a stable order; non-admin rejected |
| Jest | dashboard: cx ON badges and groups, `oorva_cx_admin` OFF and `oorva_brand` OFF render the legacy tree; people, documents, audit, payouts, refunds: bounded request, 'Load more', cap notice, OFF calls without limit/offset |

An earlier Lane CI run (47638322210) failed on the replayed-0064 overload and a missing `release_after` in the pg fixture; both were fixed in 9c3cdf31.

## Screenshots

Before: green batch-2 run 47630413046. After: run 47639662501. Key pair: `pass-c/24-admin-index.png`.

- Before: queues show People (1), Bookings (1) and Support only.
- After: queue cards also include Documents and Shop approvals, with a consistent icon and a count badge when pending is above 0 (the seeded data has none pending), and the stat grid follows.
- The other admin screens (payouts, refunds, rfqs, people, documents, audit) show no visible change in the seeded data at 25 rows or fewer, so Load more and the cap notice are UNCAPTURED and covered by Jest and the pg test.
