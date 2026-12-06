"""Hosted DEMO checks for the performance audit. Runs only inside the temporary perf workflow.

Subcommands:
  live-cities   Compare list_live_cities() before/after migration 0176 and time both.
                The migration runs inside a DO block that always raises, so every change is rolled back.
  booking-race  Concurrent book_sports_slot calls on QA-marked demo bookings, then deletes them.

Secrets come from env vars and are never printed.
"""

import json
import os
import sys
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from run_probe import _http, _mgmt_headers, _redact, _run_sql  # noqa: E402

IST = timezone(timedelta(hours=5, minutes=30))
MIGRATION = Path(__file__).resolve().parents[2] / "supabase" / "migrations" / "0176_perf_list_live_cities.sql"
QA_NOTE = "QA-PERF-CONC"
RACE_PARALLEL = 20
IDEMPOTENCY_PARALLEL = 10


def _ref():
    return os.environ["SUPABASE_PROJECT_REF"]


def cmd_live_cities():
    migration = MIGRATION.read_text(encoding="utf-8")
    assert "$mig$" not in migration
    timed = "execute 'explain (analyze, format json) select * from public.list_live_cities()' into v_plan;"
    block = f"""
do $do$
declare
  v_old jsonb; v_new jsonb; v_plan json; v_acl_old text; v_acl_new text;
  v_old_ms numeric := 1e9; v_new_ms numeric := 1e9;
begin
  select proacl::text into v_acl_old from pg_proc where oid = 'public.list_live_cities()'::regprocedure;
  select jsonb_agg(to_jsonb(x)) into v_old from (select * from public.list_live_cities()) x;
  for i in 1..3 loop
    {timed}
    v_old_ms := least(v_old_ms, (v_plan->0->>'Execution Time')::numeric);
  end loop;
  execute $mig${migration}$mig$;
  select proacl::text into v_acl_new from pg_proc where oid = 'public.list_live_cities()'::regprocedure;
  select jsonb_agg(to_jsonb(x)) into v_new from (select * from public.list_live_cities()) x;
  for i in 1..3 loop
    {timed}
    v_new_ms := least(v_new_ms, (v_plan->0->>'Execution Time')::numeric);
  end loop;
  raise exception 'LIVE_CITIES_CHECK equal=% acl_same=% rows=% old_ms=% new_ms=% old_acl=% new_acl=% old=% new=%',
    (v_old is not distinct from v_new), (v_acl_old is not distinct from v_acl_new),
    jsonb_array_length(coalesce(v_old, '[]'::jsonb)), v_old_ms, v_new_ms, v_acl_old, v_acl_new, v_old, v_new;
end
$do$;
"""
    status, ms, body = _run_sql(_ref(), block)
    text = json.dumps(_redact(body), default=str)
    print(f"live-cities -> HTTP {status} in {ms} ms")
    print(text[:4000])


def _sql_rows(sql):
    status, _, body = _run_sql(_ref(), sql)
    if status != 200 or not isinstance(body, list):
        raise SystemExit(f"SQL failed: HTTP {status} {json.dumps(_redact(body), default=str)[:400]}")
    return body


def _login_env():
    url = os.environ["EXPO_PUBLIC_SUPABASE_URL"].rstrip("/")
    anon = os.environ["EXPO_PUBLIC_SUPABASE_ANON_KEY"]
    jwt = os.environ.get("PERF_CUSTOMER_JWT", "")
    if not jwt:
        raise SystemExit("booking-race needs PERF_CUSTOMER_JWT from the login step")
    return url, anon, jwt


def _book(url, anon, jwt, resource_id, starts_at, key):
    body = {
        "p_resource_id": resource_id,
        "p_starts_at": starts_at,
        "p_slots": 1,
        "p_participants": 1,
        "p_payment_mode": "pay_at_venue",
        "p_note": f"{QA_NOTE} run",
        "p_idempotency_key": key,
    }
    headers = {"apikey": anon, "Authorization": f"Bearer {jwt}"}
    status, ms, payload = _http("POST", f"{url}/rest/v1/rpc/book_sports_slot", headers, body, timeout=60)
    return {"status": status, "ms": ms, "payload": payload}


def _slot_rows(resource_id, starts_at):
    rows = _sql_rows(
        "select count(*)::int as n from public.sports_bookings "
        f"where resource_id = '{resource_id}' and starts_at = '{starts_at}' "
        "and status in ('requested','accepted')"
    )
    return rows[0]["n"]


def _find_slot(url, anon, jwt, resource_id, run, exclude, label):
    """Sequentially try IST hourly candidates until one books; the success is a real QA booking."""
    today = datetime.now(IST).date()
    attempts = 0
    for day in range(2, 10):
        for hour in range(9, 21):
            starts = datetime(today.year, today.month, today.day, hour, tzinfo=IST) + timedelta(days=day)
            iso = starts.isoformat()
            if iso in exclude:
                continue
            attempts += 1
            result = _book(url, anon, jwt, resource_id, iso, f"{QA_NOTE}-{run}-{label}-probe-{attempts}")
            payload = result["payload"] if isinstance(result["payload"], dict) else {}
            if result["status"] == 200 and payload.get("booking_id"):
                return iso, payload["booking_id"], attempts
            if "unavailable" in str(payload.get("message", "")):
                raise SystemExit(f"resource unavailable: {payload.get('message')}")
            if attempts >= 60:
                raise SystemExit("no bookable slot found in 60 probes")
    raise SystemExit("no bookable slot found")


def _summarise(results):
    ok = [r for r in results if r["status"] == 200 and isinstance(r["payload"], dict) and r["payload"].get("booking_id")]
    errors = Counter()
    for r in results:
        if r not in ok:
            msg = r["payload"].get("message") if isinstance(r["payload"], dict) else str(r["payload"])[:120]
            errors[f"HTTP {r['status']}: {str(msg)[:120]}"] += 1
    return ok, errors


def cmd_booking_race():
    url, anon, jwt = _login_env()
    res = _sql_rows(
        "select r.id::text as id, r.capacity from public.sports_resources r "
        "join public.sports_venues v on v.id = r.venue_id "
        "where r.active and v.status = 'verified' order by r.capacity, r.id limit 1"
    )
    if not res:
        raise SystemExit("no active resource at a verified venue in DEMO; race not run")
    rid, capacity = res[0]["id"], int(res[0]["capacity"])
    run = datetime.now(timezone.utc).strftime("%H%M%S")
    summary = {"resource_capacity": capacity}

    slot_a, _, probes_a = _find_slot(url, anon, jwt, rid, run, set(), "a")
    rows_before = _slot_rows(rid, slot_a)
    with ThreadPoolExecutor(max_workers=RACE_PARALLEL) as pool:
        race = list(pool.map(lambda i: _book(url, anon, jwt, rid, slot_a, f"{QA_NOTE}-{run}-race-{i}"),
                             range(RACE_PARALLEL)))
    ok, errors = _summarise(race)
    rows_after = _slot_rows(rid, slot_a)
    summary["capacity_race"] = {
        "parallel": RACE_PARALLEL,
        "rows_before": rows_before,
        "successes": len(ok),
        "expected_successes_max": max(0, capacity - rows_before),
        "rows_after": rows_after,
        "oversold": rows_after > capacity,
        "errors": dict(errors),
        "latency_ms_max": max(r["ms"] for r in race),
        "latency_ms_p50": sorted(r["ms"] for r in race)[len(race) // 2],
        "probes": probes_a,
    }

    slot_b, _, _ = _find_slot(url, anon, jwt, rid, run, {slot_a}, "b")
    key = f"{QA_NOTE}-{run}-idem"
    with ThreadPoolExecutor(max_workers=IDEMPOTENCY_PARALLEL) as pool:
        idem = list(pool.map(lambda _: _book(url, anon, jwt, rid, slot_b, key), range(IDEMPOTENCY_PARALLEL)))
    ok_b, errors_b = _summarise(idem)
    booking_ids = {r["payload"]["booking_id"] for r in ok_b}
    stored = _sql_rows(
        "select count(*)::int as n from public.sports_bookings "
        f"where customer_id = '{os.environ.get('PERF_CUSTOMER_UID', '')}'::uuid and idempotency_key = '{key}'"
    )[0]["n"]
    summary["idempotency"] = {
        "parallel": IDEMPOTENCY_PARALLEL,
        "successes": len(ok_b),
        "distinct_booking_ids": len(booking_ids),
        "stored_rows_for_key": stored,
        "errors": dict(errors_b),
        "latency_ms_p50": sorted(r["ms"] for r in idem)[len(idem) // 2],
    }

    deleted = _sql_rows(
        f"with d as (delete from public.sports_bookings where note like '{QA_NOTE}%' returning 1) "
        "select count(*)::int as n from d"
    )[0]["n"]
    summary["cleanup_deleted_rows"] = deleted
    print("CONCURRENCY_RESULT " + json.dumps(_redact(summary), default=str))


def main():
    if len(sys.argv) < 2 or sys.argv[1] not in ("live-cities", "booking-race"):
        print(__doc__)
        return 2
    if sys.argv[1] == "live-cities":
        cmd_live_cities()
    else:
        cmd_booking_race()
    return 0


if __name__ == "__main__":
    sys.exit(main())
