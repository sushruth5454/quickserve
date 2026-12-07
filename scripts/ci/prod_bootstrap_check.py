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
        return WARN, f"{len(missing)} extension(s) not installed yet; migrations create them"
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


def summarise(rows):
    """rows: list of (name, status, detail). Returns (table_text, exit_code)."""
    lines = ["| Check | Result | Detail |", "| --- | --- | --- |"]
    for name, status, detail in rows:
        lines.append(f"| {name} | {status} | {detail} |")
    exit_code = 1 if any(status == FAIL for _, status, _ in rows) else 0
    return "\n".join(lines), exit_code


def run_checks(token, project_ref, phase):
    rows = []

    def add(name, fn, *args):
        try:
            status, detail = fn(*args)
        except guard.GuardError as error:
            status, detail = FAIL, str(error)
        rows.append((name, status, detail))

    project = guard.get_json(token, project_ref)
    add("Region", check_region, project)
    add("Postgres version", check_postgres_version, project)
    add("Pooler (Supavisor)", check_pooler, guard.get_json(token, f"{project_ref}/config/database/pooler"))
    add("Backups (report only)", check_backups, guard.get_json(token, f"{project_ref}/database/backups"))
    auth = guard.get_json(token, f"{project_ref}/config/auth")
    add("Auth (test OTP, provider, rate limits)", check_auth, auth, phase)
    postgrest = guard.get_json(token, f"{project_ref}/postgrest")
    add("Data API exposes public", check_postgrest, postgrest)
    buckets = guard.get_json(token, f"{project_ref}/storage/buckets")
    add("Storage buckets", check_storage, buckets if isinstance(buckets, list) else [], phase)

    extensions = [row["extname"] for row in guard.run_query(token, project_ref, EXTENSIONS_SQL)]
    add("Extensions pg_cron and pg_net", check_extensions, extensions, phase)
    grantees = [row["grantee"] for row in guard.run_query(token, project_ref, DEFAULT_ACL_SQL)]
    add("Auto-grant default privileges", check_default_acl, grantees)
    rls = guard.run_query(token, project_ref, RLS_SQL)[0]
    add("Auto-RLS (every public table)", check_rls, rls["without_rls"], rls["total"], phase)
    return rows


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
