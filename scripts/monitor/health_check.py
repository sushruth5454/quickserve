#!/usr/bin/env python3
"""Production health monitor for Oorva (stdlib only).

Runs a handful of read-only checks against the hosted Supabase project and keeps ONE open GitHub
issue labelled `alert` in sync with the result: open on breach, update while breached, comment and
close when all checks pass again. Aggregate numbers only; no secrets or personal data are written.

Usage:
  python3 scripts/monitor/health_check.py                 check, print report, sync the GitHub issue
  python3 scripts/monitor/health_check.py --report-only   check and print report, no GitHub writes

Env:
  SUPABASE_URL, SUPABASE_ANON_KEY              project API URL and anon key (read-only RPC and OPTIONS probes)
  SUPABASE_ACCESS_TOKEN, SUPABASE_PROJECT_REF  Management API (SQL metrics and log counts)
  GITHUB_TOKEN, GITHUB_REPOSITORY              issues: write (not needed with --report-only)
  GITHUB_RUN_URL                               optional link included in the issue
  HEALTH_STATE_FILE                            deadlock baseline between runs (default .health-monitor-state.json)
  THRESHOLDS_FILE                              default scripts/monitor/thresholds.json
"""
import argparse
import json
import math
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

ISSUE_TITLE = "Production health alert"
ISSUE_LABEL = "alert"
MGMT_BASE = "https://api.supabase.com"
GITHUB_API = "https://api.github.com"
USER_AGENT = "oorva-health-monitor"
HERE = os.path.dirname(os.path.abspath(__file__))


def percentile(values, pct):
    ordered = sorted(values)
    rank = max(1, math.ceil(pct / 100 * len(ordered)))
    return ordered[rank - 1]


def deadlock_delta(previous, current):
    if previous is None or current < previous:
        return 0
    return current - previous


def check(name, label, value, limit, breached, detail="", unavailable=False):
    return {
        "name": name,
        "label": label,
        "value": value,
        "limit": limit,
        "breached": bool(breached) and not unavailable,
        "unavailable": unavailable,
        "detail": detail,
    }


def unavailable_check(name, label, reason):
    return check(name, label, "unavailable", "", False, reason, unavailable=True)


def breaches(checks):
    return [c for c in checks if c["breached"]]


def latency_check(durations, failures, cfg):
    p50 = percentile(durations, 50)
    p95 = percentile(durations, 95)
    breached = p95 > cfg["p95_ms_max"] or failures > cfg["http_5xx_or_timeout_max"]
    return check(
        "api_latency",
        "API latency (get_catalog RPC)",
        f"p50 {p50:.0f} ms, p95 {p95:.0f} ms, 5xx/timeouts {failures}/{len(durations)}",
        f"p95 <= {cfg['p95_ms_max']} ms, 5xx/timeouts <= {cfg['http_5xx_or_timeout_max']}",
        breached,
    )


def edge_check(statuses, cfg):
    failing = {fn: s for fn, s in statuses.items() if s is None or s >= 500}
    detail = ", ".join(f"{fn}={'timeout' if s is None else s}" for fn, s in failing.items())
    return check(
        "edge_health",
        "Edge function reachability (OPTIONS)",
        f"{len(failing)} failing of {len(statuses)}",
        f"5xx/timeouts <= {cfg['http_5xx_or_timeout_max']}",
        len(failing) > cfg["http_5xx_or_timeout_max"],
        detail or "all functions reachable",
    )


def db_checks(metrics, cfg, previous_deadlocks):
    connections = int(metrics["connections"])
    max_connections = int(metrics["max_connections"])
    pct = connections * 100 / max_connections
    deadlocks = int(metrics["deadlocks"])
    delta = deadlock_delta(previous_deadlocks, deadlocks)
    long_queries = int(metrics["long_queries"])
    checks = [
        check(
            "db_connections",
            "DB connections vs max_connections",
            f"{connections}/{max_connections} ({pct:.0f}%)",
            f"alert at >= {cfg['connections_pct_max']}%",
            pct >= cfg["connections_pct_max"],
        ),
        check(
            "db_long_queries",
            f"DB active queries over {cfg['long_query_seconds']} s",
            str(long_queries),
            f"<= {cfg['long_queries_max']}",
            long_queries > cfg["long_queries_max"],
        ),
        check(
            "db_deadlocks",
            "DB deadlocks since previous run",
            f"+{delta}",
            f"<= {cfg['deadlock_increase_max']}",
            delta > cfg["deadlock_increase_max"],
        ),
    ]
    return checks, deadlocks


def payments_check(stuck, cfg):
    return check(
        "stuck_payments",
        f"Payments pending over {cfg['stuck_minutes']} min with a Razorpay link",
        str(stuck),
        "informational (not alerted)",
        False,
    )


def client_errors_check(metrics, cfg):
    window = cfg["window_minutes"]
    events = int(metrics["events"])
    new_fingerprints = int(metrics["new_fingerprints"])
    return check(
        "client_errors",
        f"App client errors in last {window} min (events / new fingerprints)",
        f"{events} events, {new_fingerprints} new fingerprints",
        f"<= {cfg['events_max']} events and <= {cfg['new_fingerprints_max']} new fingerprints",
        events > cfg["events_max"] or new_fingerprints > cfg["new_fingerprints_max"],
    )


def db_client_errors_sql(cfg):
    window = int(cfg["window_minutes"])
    return f"""select json_build_object(
  'events', (select count(*) from public.client_error_events where created_at > now() - interval '{window} minutes'),
  'new_fingerprints', (select count(*) from (select fingerprint from public.client_error_events group by fingerprint having min(created_at) > now() - interval '{window} minutes') f)
) as m"""


def run_client_errors(env, cfg):
    rows = http_json(
        "POST",
        f"{MGMT_BASE}/v1/projects/{env['ref']}/database/query",
        mgmt_headers(env["mgmt_token"]),
        json.dumps({"query": db_client_errors_sql(cfg)}).encode(),
    )
    row = rows[0] if isinstance(rows, list) and rows else None
    metrics = row.get("m") if isinstance(row, dict) else None
    if isinstance(metrics, str):
        metrics = json.loads(metrics)
    if not isinstance(metrics, dict):
        raise ValueError("unexpected client errors query shape")
    return client_errors_check(metrics, cfg)


def logs_check(name, label, count, window_minutes, cfg, reason=""):
    if count is None:
        return unavailable_check(name, label, f"logs unavailable ({reason})")
    return check(
        name,
        label,
        f"{count} in last {window_minutes} min",
        f"<= {cfg['edge_5xx_max']}",
        count > cfg["edge_5xx_max"],
    )


def issue_action(has_open_issue, breached):
    if breached:
        return "update" if has_open_issue else "open"
    return "recover" if has_open_issue else "none"


def render_issue_body(checks, checked_at, run_url):
    failing = breaches(checks)
    lines = [
        "The scheduled production health check found threshold breaches.",
        "",
        f"- Last checked: {checked_at}",
    ]
    if run_url:
        lines.append(f"- Run: {run_url}")
    lines += ["", "| Check | Value | Limit |", "|---|---|---|"]
    lines += [f"| {c['label']} | {c['value']} | {c['limit']} |" for c in failing]
    details = [f"- {c['label']}: {c['detail']}" for c in failing if c["detail"]]
    if details:
        lines += ["", "Details:"] + details
    unavailable = [c for c in checks if c["unavailable"]]
    if unavailable:
        lines += ["", "Checks unavailable this run (not counted as breaches):"]
        lines += [f"- {c['label']}: {c['detail']}" for c in unavailable]
    lines += ["", "Thresholds: scripts/monitor/thresholds.json. Runbook: docs/25-Oorva-Rate-Limiting-and-Monitoring.md."]
    return "\n".join(lines)


def render_recovery_comment(checked_at):
    return f"Recovered: all health checks are within thresholds as of {checked_at}. Closing this issue."


def describe_error(err):
    if isinstance(err, urllib.error.HTTPError):
        return f"HTTP {err.code}"
    return type(err).__name__


def http_status(method, url, headers, body=None, timeout=15):
    req = urllib.request.Request(url, data=body, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.status
    except urllib.error.HTTPError as err:
        return err.code
    except OSError:
        return None


def http_json(method, url, headers, body=None, timeout=60):
    req = urllib.request.Request(url, data=body, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        raw = resp.read().decode()
    return json.loads(raw) if raw.strip() else None


def mgmt_headers(token):
    return {
        "Authorization": f"Bearer {token}",
        "Content-Type": "application/json",
        "User-Agent": USER_AGENT,
    }


def run_latency(env, cfg):
    headers = {
        "apikey": env["anon"],
        "Authorization": f"Bearer {env['anon']}",
        "Content-Type": "application/json",
    }
    url = f"{env['url']}/rest/v1/rpc/get_catalog"
    durations, failures = [], 0
    for _ in range(cfg["samples"]):
        start = time.monotonic()
        status = http_status("POST", url, headers, b"{}", timeout=15)
        durations.append((time.monotonic() - start) * 1000)
        if status is None or status >= 500:
            failures += 1
    return latency_check(durations, failures, cfg)


def run_edge(env, cfg):
    statuses = {}
    for fn in cfg["functions"]:
        statuses[fn] = http_status(
            "OPTIONS",
            f"{env['url']}/functions/v1/{fn}",
            {"apikey": env["anon"], "Access-Control-Request-Method": "POST"},
            timeout=cfg["timeout_seconds"],
        )
    return edge_check(statuses, cfg)


def db_sql(cfg):
    db = cfg["database"]
    payments = cfg["payments"]
    return f"""select json_build_object(
  'connections', (select count(*) from pg_stat_activity),
  'max_connections', (select setting::int from pg_settings where name = 'max_connections'),
  'long_queries', (select count(*) from pg_stat_activity where backend_type = 'client backend' and state = 'active' and pid <> pg_backend_pid() and now() - query_start > interval '{int(db["long_query_seconds"])} seconds'),
  'deadlocks', (select deadlocks from pg_stat_database where datname = current_database()),
  'stuck_payments', (select count(*) from public.payments where status = 'created' and razorpay_link_id is not null and created_at < now() - interval '{int(payments["stuck_minutes"])} minutes')
) as m"""


def run_db(env, cfg, previous_deadlocks):
    rows = http_json(
        "POST",
        f"{MGMT_BASE}/v1/projects/{env['ref']}/database/query",
        mgmt_headers(env["mgmt_token"]),
        json.dumps({"query": db_sql(cfg)}).encode(),
    )
    row = rows[0] if isinstance(rows, list) and rows else None
    metrics = row.get("m") if isinstance(row, dict) else None
    if isinstance(metrics, str):
        metrics = json.loads(metrics)
    if not isinstance(metrics, dict):
        raise ValueError("unexpected database query shape")
    checks, deadlocks = db_checks(metrics, cfg["database"], previous_deadlocks)
    checks.append(payments_check(int(metrics["stuck_payments"]), cfg["payments"]))
    return checks, deadlocks


def run_logs_count(env, source, window_minutes):
    sql = (
        "select count() as n from logs "
        f"where source = '{source}' "
        "and toInt32OrZero(log_attributes['response.status_code']) between 500 and 599"
    )
    now = datetime.now(timezone.utc)
    start = now - timedelta(minutes=window_minutes)
    query = urllib.parse.urlencode({
        "sql": sql,
        "iso_timestamp_start": start.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "iso_timestamp_end": now.strftime("%Y-%m-%dT%H:%M:%SZ"),
    })
    data = http_json(
        "GET",
        f"{MGMT_BASE}/v1/projects/{env['ref']}/analytics/endpoints/logs?{query}",
        mgmt_headers(env["mgmt_token"]),
    )
    rows = data.get("result") if isinstance(data, dict) else data
    if not isinstance(rows, list) or not rows or not isinstance(rows[0], dict) or "n" not in rows[0]:
        raise ValueError("unexpected logs response shape")
    return int(rows[0]["n"])


def run_logs(env, cfg):
    window = cfg["window_minutes"]
    specs = (
        ("logs_function_5xx", "Edge function 5xx (function_edge_logs)", "function_edge_logs"),
        ("logs_gateway_5xx", "Gateway 5xx (edge_logs)", "edge_logs"),
    )
    checks = []
    for name, label, source in specs:
        try:
            count = run_logs_count(env, source, window)
            checks.append(logs_check(name, label, count, window, cfg))
        except Exception as err:
            checks.append(logs_check(name, label, None, window, cfg, describe_error(err)))
    return checks


def collect_checks(env, cfg, state):
    checks = [run_latency(env, cfg["api_latency"]), run_edge(env, cfg["edge_health"])]
    new_state = dict(state)
    try:
        db, deadlocks = run_db(env, cfg, state.get("deadlocks"))
        checks += db
        new_state["deadlocks"] = deadlocks
    except Exception as err:
        checks.append(unavailable_check("database", "Database metrics (Management API)", describe_error(err)))
    checks += run_logs(env, cfg["logs"])
    try:
        checks.append(run_client_errors(env, cfg["client_errors"]))
    except Exception as err:
        checks.append(unavailable_check("client_errors", "App client errors (client_error_events)", describe_error(err)))
    return checks, new_state


def gh_request(method, path, env, body=None):
    headers = {
        "Authorization": f"Bearer {env['github_token']}",
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": USER_AGENT,
    }
    data = json.dumps(body).encode() if body is not None else None
    return http_json(method, f"{GITHUB_API}/repos/{env['repo']}{path}", headers, data, timeout=30)


def find_open_issue(env):
    issues = gh_request("GET", f"/issues?state=open&labels={ISSUE_LABEL}&per_page=20", env)
    for issue in issues or []:
        if "pull_request" not in issue and issue.get("title") == ISSUE_TITLE:
            return issue
    return None


def sync_issue(action, existing, checks, checked_at, env):
    run_url = env.get("run_url", "")
    if action == "open":
        gh_request("POST", "/issues", env, {
            "title": ISSUE_TITLE,
            "body": render_issue_body(checks, checked_at, run_url),
            "labels": [ISSUE_LABEL],
        })
    elif action == "update":
        gh_request("PATCH", f"/issues/{existing['number']}", env, {
            "body": render_issue_body(checks, checked_at, run_url),
        })
    elif action == "recover":
        gh_request("POST", f"/issues/{existing['number']}/comments", env, {
            "body": render_recovery_comment(checked_at),
        })
        gh_request("PATCH", f"/issues/{existing['number']}", env, {"state": "closed"})


def print_report(checks):
    for c in checks:
        if c["unavailable"]:
            status = "UNAVAILABLE"
        elif c["breached"]:
            status = "BREACH"
        else:
            status = "OK"
        limit = f" (limit: {c['limit']})" if c["limit"] else ""
        print(f"[{status}] {c['label']}: {c['value']}{limit}" + (f" - {c['detail']}" if c["detail"] else ""))


def read_env(report_only):
    required = ["SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_ACCESS_TOKEN", "SUPABASE_PROJECT_REF"]
    if not report_only:
        required += ["GITHUB_TOKEN", "GITHUB_REPOSITORY"]
    missing = [name for name in required if not os.environ.get(name)]
    if missing:
        sys.exit(f"health-monitor: missing environment variables: {', '.join(missing)}")
    return {
        "url": os.environ["SUPABASE_URL"].rstrip("/"),
        "anon": os.environ["SUPABASE_ANON_KEY"],
        "mgmt_token": os.environ["SUPABASE_ACCESS_TOKEN"],
        "ref": os.environ["SUPABASE_PROJECT_REF"],
        "github_token": os.environ.get("GITHUB_TOKEN", ""),
        "repo": os.environ.get("GITHUB_REPOSITORY", ""),
        "run_url": os.environ.get("GITHUB_RUN_URL", ""),
    }


def load_state(path):
    if not os.path.exists(path):
        return {}
    with open(path, encoding="utf-8") as f:
        state = json.load(f)
    return state if isinstance(state, dict) else {}


def load_thresholds():
    path = os.environ.get("THRESHOLDS_FILE", os.path.join(HERE, "thresholds.json"))
    with open(path, encoding="utf-8") as f:
        cfg = json.load(f)
    return {k: v for k, v in cfg.items() if not k.startswith("_")}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--report-only", action="store_true", help="check and print; do not write to GitHub")
    args = parser.parse_args(argv)

    cfg = load_thresholds()
    env = read_env(args.report_only)
    state_path = os.environ.get("HEALTH_STATE_FILE", ".health-monitor-state.json")
    state = load_state(state_path)

    checks, new_state = collect_checks(env, cfg, state)
    with open(state_path, "w", encoding="utf-8") as f:
        json.dump(new_state, f)
    print_report(checks)

    if args.report_only:
        return 0

    checked_at = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    existing = find_open_issue(env)
    action = issue_action(existing is not None, breaches(checks))
    sync_issue(action, existing, checks, checked_at, env)
    print(f"health-monitor: issue action = {action}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
