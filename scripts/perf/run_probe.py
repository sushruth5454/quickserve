"""Read-only probe of the hosted Supabase DEMO project for the performance audit.

Subcommands:
  meta   Project region, plan and compute size (Management API).
  db     Read-only SQL: settings, connections, table/index usage, pg_stat_statements, EXPLAIN ANALYZE.
  login  Obtain a demo customer JWT via the E2E test OTP (degrades to anon-only on failure).

Runs only inside the perf workflow on GitHub runners. Secrets come from env vars and are never printed.
"""

import json
import os
import re
import sys
import time
import urllib.error
import urllib.request

MGMT = "https://api.supabase.com/v1/projects/{ref}"
SECRET_KEY_RE = re.compile(r"(key|secret|token|password|jwt|dsn|credential)", re.I)
SECRET_VALUE_RE = re.compile(r"(eyJ[A-Za-z0-9_-]{10,}|sbp_[A-Za-z0-9]+)")


def _redact(obj):
    if isinstance(obj, dict):
        return {k: ("<redacted>" if SECRET_KEY_RE.search(k) else _redact(v)) for k, v in obj.items()}
    if isinstance(obj, list):
        return [_redact(v) for v in obj]
    if isinstance(obj, str):
        return SECRET_VALUE_RE.sub("<redacted>", obj)
    return obj


def _http(method, url, headers=None, body=None, timeout=60):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method)
    req.add_header("Content-Type", "application/json")
    req.add_header("User-Agent", "quickserve-perf-probe/1.0")
    for k, v in (headers or {}).items():
        req.add_header(k, v)
    started = time.time()
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode()
            status = resp.status
    except urllib.error.HTTPError as e:
        raw = e.read().decode(errors="replace")
        status = e.code
    elapsed_ms = round((time.time() - started) * 1000)
    try:
        payload = json.loads(raw) if raw else None
    except json.JSONDecodeError:
        payload = raw[:500]
    return status, elapsed_ms, payload


def _mgmt_headers():
    token = os.environ["SUPABASE_ACCESS_TOKEN"]
    return {"Authorization": f"Bearer {token}"}


def cmd_meta(ref):
    status, ms, body = _http("GET", MGMT.format(ref=ref), _mgmt_headers())
    print(f"GET project -> {status} in {ms} ms")
    print(json.dumps(_redact(body), indent=2)[:4000])
    status, ms, body = _http("GET", MGMT.format(ref=ref) + "/billing/addons", _mgmt_headers())
    print(f"GET billing/addons -> {status} in {ms} ms")
    print(json.dumps(_redact(body), indent=2)[:3000])


SQL_CHECKS = [
    ("server_settings",
     "select name, setting from pg_settings where name in ('max_connections','shared_buffers','work_mem','statement_timeout','idle_in_transaction_session_timeout','max_parallel_workers_per_gather') order by name"),
    ("connections_by_state",
     "select coalesce(state,'null') as state, count(*) from pg_stat_activity where datname = current_database() group by 1 order by 2 desc"),
    ("extensions",
     "select extname, extversion from pg_extension order by 1"),
    ("table_sizes",
     "select relname, pg_size_pretty(pg_total_relation_size(relid)) as total, n_live_tup from pg_stat_user_tables where schemaname='public' order by pg_total_relation_size(relid) desc limit 15"),
    ("seq_vs_idx_scans",
     "select relname, seq_scan, idx_scan, n_live_tup from pg_stat_user_tables where schemaname='public' and n_live_tup > 100 order by seq_scan desc limit 15"),
    ("top_by_total_time",
     "select left(regexp_replace(query, '\\s+', ' ', 'g'), 160) as q, calls, round(total_exec_time::numeric,1) as total_ms, round(mean_exec_time::numeric,2) as mean_ms, round(max_exec_time::numeric,1) as max_ms, rows from pg_stat_statements order by total_exec_time desc limit 20"),
    ("top_by_mean_time",
     "select left(regexp_replace(query, '\\s+', ' ', 'g'), 160) as q, calls, round(mean_exec_time::numeric,2) as mean_ms, round(max_exec_time::numeric,1) as max_ms from pg_stat_statements where calls >= 5 order by mean_exec_time desc limit 20"),
]

EXPLAIN_CHECKS = [
    ("explain_get_catalog",
     "explain (analyze, buffers, format text) select * from public.get_catalog(null)"),
    ("explain_list_top_rated",
     "explain (analyze, buffers, format text) select * from public.list_top_rated_public(null, 10)"),
    ("explain_list_live_cities",
     "explain (analyze, buffers, format text) select * from public.list_live_cities()"),
]


def _run_sql(ref, sql):
    url = MGMT.format(ref=ref) + "/database/query"
    status, ms, body = _http("POST", url, _mgmt_headers(), {"query": sql}, timeout=120)
    return status, ms, body


def cmd_db(ref):
    for name, sql in SQL_CHECKS:
        status, ms, body = _run_sql(ref, sql)
        print(f"== {name} -> {status} in {ms} ms")
        print(json.dumps(_redact(body), default=str)[:3500])
    for name, sql in EXPLAIN_CHECKS:
        status, ms, body = _run_sql(ref, sql)
        print(f"== {name} -> {status} in {ms} ms")
        print(json.dumps(_redact(body), default=str)[:2500])


def cmd_login():
    url = os.environ.get("EXPO_PUBLIC_SUPABASE_URL", "").rstrip("/")
    anon = os.environ.get("EXPO_PUBLIC_SUPABASE_ANON_KEY", "")
    phone = os.environ.get("PERF_CUSTOMER_PHONE", "+919999999999")
    otp = os.environ.get("PERF_TEST_OTP", "123456")
    if not url or not anon:
        print("login: missing EXPO_PUBLIC_SUPABASE_URL / ANON_KEY; anon-only mode")
        return
    print(f"::add-mask::{otp}")
    status, ms, body = _http(
        "POST",
        f"{url}/auth/v1/verify",
        {"apikey": anon},
        {"type": "sms", "phone": phone, "token": otp},
    )
    print(f"login verify -> {status} in {ms} ms")
    if status == 200 and isinstance(body, dict) and body.get("access_token"):
        jwt = body["access_token"]
        uid = (body.get("user") or {}).get("id", "")
        print(f"::add-mask::{jwt}")
        env_path = os.environ.get("GITHUB_ENV")
        if env_path:
            with open(env_path, "a", encoding="utf-8") as f:
                f.write(f"PERF_CUSTOMER_JWT={jwt}\n")
                f.write(f"PERF_CUSTOMER_UID={uid}\n")
        print("login: authenticated session created (token not printed)")
    else:
        print("login: failed, anon-only mode:", json.dumps(_redact(body))[:300])


def main():
    if len(sys.argv) < 2 or sys.argv[1] not in ("meta", "db", "login"):
        print(__doc__)
        return 2
    cmd = sys.argv[1]
    if cmd == "login":
        cmd_login()
        return 0
    ref = os.environ["SUPABASE_PROJECT_REF"]
    if cmd == "meta":
        cmd_meta(ref)
    else:
        cmd_db(ref)
    return 0


if __name__ == "__main__":
    sys.exit(main())
