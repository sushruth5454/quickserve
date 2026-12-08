#!/usr/bin/env python3
"""Read-only bootstrap checklist for a Supabase project (production by default).

Only GET requests and SELECT queries are issued. Output is a pass/fail table of ids, counts and
booleans; no names, values or tokens are printed, because the repository is public.
Usage: prod_bootstrap_check.py --phase pre|post   (pre = before the first deploy, post = after it)
"""
import argparse
import os
import sys

import supabase_prod_guard as guard

PASS, WARN, FAIL, INFO = "PASS", "WARN", "FAIL", "INFO"
REQUIRED_REGION = "ap-south-1"
EXPECTED_RATE_LIMIT = 30
REQUIRED_ROLES = ("anon", "authenticated", "service_role")

DEFAULT_ACL_SQL = """
select r.rolname as grantee
from pg_default_acl d
join pg_namespace n on n.oid = d.defaclnamespace
cross join lateral aclexplode(d.defaclacl) a
join pg_roles r on r.oid = a.grantee
where n.nspname = 'public' and d.defaclobjtype = 'r'
  and r.rolname in ('anon', 'authenticated', 'service_role')
group by 1
"""

EXTENSIONS_SQL = "select extname from pg_extension where extname in ('pg_cron', 'pg_net')"

RLS_SQL = """
select count(*) filter (where not c.relrowsecurity) as without_rls,
       count(*) as total
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind in ('r', 'p')
"""

# Every oorva_* switch registered by 0097, 0157 and 0171; 0173 turns them all ON.
REQUIRED_OORVA_FLAGS = (
    "oorva_brand", "oorva_launch_animation", "oorva_external_brand", "oorva_home_ux", "oorva_auth_ux",
    "oorva_catalogue_ux", "oorva_booking_ux", "oorva_recurring_ux", "oorva_shops_ux", "oorva_rfq_ux",
    "oorva_sports_ux", "oorva_creators_ux", "oorva_account_ux", "oorva_comms_ux", "oorva_provider_ux",
    "oorva_onboarding_ux", "oorva_merchant_shop_ux", "oorva_business_staff_ux", "oorva_venue_ops_ux",
    "oorva_admin_ops_ux", "oorva_admin_config_ux", "oorva_admin_money_ux", "oorva_ai_ux",
    "oorva_cx_foundations", "oorva_cx_auth", "oorva_cx_activity", "oorva_cx_provider", "oorva_cx_booking",
    "oorva_cx_discovery", "oorva_cx_sports", "oorva_cx_merchant", "oorva_cx_creator", "oorva_cx_admin",
    "oorva_catalogue_grid_ux",
)

EMPTY_DATA_SQL = """
select (select count(*) from auth.users) as users,
       (select count(*) from public.providers) as providers,
       (select count(*) from public.bookings) as bookings
"""


def check_region(project):
    region = project.get("region")
    if region == REQUIRED_REGION:
        return PASS, f"region {REQUIRED_REGION}"
    return FAIL, f"region is {region or 'missing'}, required {REQUIRED_REGION}"


def check_postgres_version(project):
    version = (project.get("database") or {}).get("version")
    if version:
        return INFO, f"Postgres version {version}"
    return WARN, "Postgres version not reported by the Management API"


def check_extensions(installed, phase):
    missing = sorted({"pg_cron", "pg_net"} - set(installed))
    if not missing:
        return PASS, "pg_cron and pg_net installed"
    if phase == "pre":
        return WARN, f"{len(missing)} extension(s) not installed yet; enable them in the dashboard before the first deploy"
    return FAIL, f"{len(missing)} required extension(s) missing after deploy"


def check_pooler(pooler):
    if pooler:
        return PASS, "Supavisor pooler configuration available"
    return FAIL, "pooler connection configuration is empty"


def check_backups(backups):
    if not isinstance(backups, dict):
        return WARN, "backup status not reported (report only; check PITR in dashboard)"
    pitr = backups.get("pitr_enabled")
    if pitr is None:
        return INFO, "backup status reported; PITR flag not in response (report only)"
    return INFO, f"PITR enabled: {bool(pitr)} (report only)"


def check_auth(config, phase):
    results = []
    if str(config.get("sms_test_otp") or "").strip():
        results.append((FAIL, "test OTP mapping (sms_test_otp) is configured on Auth"))
    if (config.get("sms_provider") or "") == "test":
        results.append((FAIL, "SMS provider is set to the test provider"))
    for key in ("rate_limit_otp", "rate_limit_sms_sent"):
        value = config.get(key)
        if value is None:
            results.append((WARN, f"{key} not reported"))
        elif value != EXPECTED_RATE_LIMIT:
            results.append((WARN, f"{key} is {value}, docs/25 expects {EXPECTED_RATE_LIMIT}"))
    if not results:
        return PASS, "Auth has no test OTP, no test provider, rate limits match docs/25"
    worst = FAIL if any(status == FAIL for status, _ in results) else WARN
    return worst, "; ".join(message for _, message in results)


def check_storage(buckets, phase):
    names = {bucket.get("id") or bucket.get("name") for bucket in buckets}
    if "category-images" in names:
        return PASS, "category-images bucket present"
    if phase == "pre":
        return WARN, "category-images bucket absent; created by the deploy workflow upload step"
    return FAIL, "category-images bucket missing after deploy"


def check_postgrest(config):
    schemas = config.get("db_schema") or ""
    if "public" in [s.strip() for s in schemas.split(",")]:
        return PASS, "Data API exposes schema public"
    return FAIL, "Data API does not expose schema public"


def check_default_acl(grantees):
    missing = [role for role in REQUIRED_ROLES if role not in set(grantees)]
    if not missing:
        return PASS, "default privileges for anon, authenticated and service_role on public"
    return FAIL, f"default table privileges missing for {len(missing)} role(s); enable Grant API access to new tables"


def check_rls(without_rls, total, phase):
    if total == 0:
        if phase == "pre":
            return PASS, "no public tables yet (RLS verified after the first deploy)"
        return FAIL, "no public tables after deploy; migrations did not apply"
    if without_rls == 0:
        return PASS, f"all {total} public tables have RLS enabled"
    if phase == "pre":
        return WARN, f"{without_rls} of {total} public tables lack RLS"
    return FAIL, f"{without_rls} of {total} public tables lack RLS"


def check_categories(count):
    if int(count) > 0:
        return PASS, f"{count} categories seeded"
    return FAIL, "no categories after the migration chain (0001, 0017 and 0056 seed them)"


def check_oorva_flags(enabled_keys, required=REQUIRED_OORVA_FLAGS):
    missing = sorted(set(required) - set(enabled_keys))
    if not missing:
        return PASS, f"all {len(required)} Oorva switches are ON"
    return FAIL, f"{len(missing)} Oorva switch(es) not ON: {', '.join(missing)}"


def check_app_config(row):
    if row.get("demo_flag_off") is True and row.get("demo_payments_off") is True:
        return PASS, "is_demo_project=false and demo_payments.enabled=false"
    return FAIL, "app_config demo flags are not off"


def check_empty_data(counts):
    total = sum(int(counts[name]) for name in ("users", "providers", "bookings"))
    if total == 0:
        return PASS, "no auth users, providers or bookings"
    return FAIL, f"demo data present: auth.users={counts['users']}, providers={counts['providers']}, bookings={counts['bookings']}"


def check_cron_jobs(installed, jobs):
    if not installed:
        return INFO, "pg_cron not installed; cron job check skipped"
    if int(jobs) > 0:
        return PASS, f"{jobs} cron job(s) registered"
    return FAIL, "pg_cron installed but no cron jobs registered by the migrations"


def summarise(rows):
    """rows: list of (name, status, detail). Returns (table_text, exit_code)."""
    lines = ["| Check | Result | Detail |", "| --- | --- | --- |"]
    for name, status, detail in rows:
        lines.append(f"| {name} | {status} | {detail} |")
    exit_code = 1 if any(status == FAIL for _, status, _ in rows) else 0
    return "\n".join(lines), exit_code


def run_row(rows, name, thunk):
    """Runs one check; a query or guard failure becomes a FAIL row so the remaining checks still report."""
    try:
        status, detail = thunk()
    except guard.GuardError as error:
        status, detail = FAIL, str(error)
    rows.append((name, status, detail))


def run_db_checks(executor, phase):
    """Database checks shared by the production Management API path and the blank-database replay."""
    rows = []
    run_row(rows, "Extensions pg_cron and pg_net",
            lambda: check_extensions([row["extname"] for row in executor.query(EXTENSIONS_SQL)], phase))
    run_row(rows, "Auto-grant default privileges",
            lambda: check_default_acl([row["grantee"] for row in executor.query(DEFAULT_ACL_SQL)]))
    run_row(rows, "Auto-RLS (every public table)",
            lambda: check_rls(*_rls_counts(executor), phase))
    return rows


def _rls_counts(executor):
    rls = executor.query(RLS_SQL)[0]
    return rls["without_rls"], rls["total"]


def run_replay_checks(executor):
    """Expected state of a blank database after the full migration chain and reset-app-config."""
    rows = []
    run_row(rows, "Categories seeded by migrations",
            lambda: check_categories(executor.query("select count(*) as n from public.categories")[0]["n"]))
    run_row(rows, "Oorva switches default ON",
            lambda: check_oorva_flags([row["key"] for row in executor.query(
                "select key from public.feature_flags where enabled and key in ("
                + ", ".join(f"'{key}'" for key in REQUIRED_OORVA_FLAGS)
                + ")")]))
    run_row(rows, "app_config demo flags off",
            lambda: check_app_config(executor.query(guard.APP_CONFIG_VERIFY_SQL)[0]))
    run_row(rows, "No demo data (auth.users, providers, bookings)",
            lambda: check_empty_data(executor.query(EMPTY_DATA_SQL)[0]))
    run_row(rows, "Cron jobs registered", lambda: _cron_check(executor))
    return rows


def _cron_check(executor):
    has_cron = executor.query(
        "select count(*) > 0 as installed from pg_extension where extname = 'pg_cron'"
    )[0]["installed"]
    jobs = executor.query("select count(*) as n from cron.job")[0]["n"] if has_cron else 0
    return check_cron_jobs(has_cron, jobs)


def run_checks(token, project_ref, phase):
    rows = []
    project = guard.get_json(token, project_ref)
    run_row(rows, "Region", lambda: check_region(project))
    run_row(rows, "Postgres version", lambda: check_postgres_version(project))
    run_row(rows, "Pooler (Supavisor)",
            lambda: check_pooler(guard.get_json(token, f"{project_ref}/config/database/pooler")))
    run_row(rows, "Backups (report only)",
            lambda: check_backups(guard.get_json(token, f"{project_ref}/database/backups")))
    run_row(rows, "Auth (test OTP, provider, rate limits)",
            lambda: check_auth(guard.get_json(token, f"{project_ref}/config/auth"), phase))
    run_row(rows, "Data API exposes public",
            lambda: check_postgrest(guard.get_json(token, f"{project_ref}/postgrest")))
    run_row(rows, "Storage buckets",
            lambda: check_storage(_list_or_empty(guard.get_json(token, f"{project_ref}/storage/buckets")), phase))
    rows += run_db_checks(guard.ManagementExecutor(token, project_ref), phase)
    return rows


def _list_or_empty(value):
    return value if isinstance(value, list) else []


def main(argv):
    parser = argparse.ArgumentParser()
    parser.add_argument("--phase", choices=("pre", "post"), default="pre")
    args = parser.parse_args(argv[1:])
    token = os.environ.get("SUPABASE_ACCESS_TOKEN", "").strip()
    project_ref = os.environ.get("PROJECT_REF", "").strip()
    if not token or not project_ref:
        raise guard.GuardError("SUPABASE_ACCESS_TOKEN and PROJECT_REF are required")
    production_ref = os.environ.get("PRODUCTION_PROJECT_REF", "").strip()
    if not production_ref:
        raise guard.GuardError("PRODUCTION_PROJECT_REF is not set; refusing to run the bootstrap check")
    if project_ref != production_ref:
        raise guard.GuardError("bootstrap check must target PRODUCTION_PROJECT_REF")
    rows = run_checks(token, project_ref, args.phase)
    table, exit_code = summarise(rows)
    print(table)
    return exit_code


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv))
    except guard.GuardError as error:
        print(f"::error::{error}")
        sys.exit(1)
