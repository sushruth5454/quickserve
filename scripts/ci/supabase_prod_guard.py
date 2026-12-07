#!/usr/bin/env python3
"""Fail-closed guards and the production migration applier for the Oorva Supabase backend.

Stdlib only. Never prints tokens, keys, row data or Postgres error bodies (the repository is public,
so every log line is world-readable). Commands read configuration from environment variables:
TARGET, PROJECT_REF, PRODUCTION_PROJECT_REF, EXPECTED_PROJECT_REF, SUPABASE_ACCESS_TOKEN.
"""
import json
import os
import re
import sys
import urllib.error
import urllib.request
from pathlib import Path

DEMO_PROJECT_REF = "nipzptvvtfkusjxigsey"
MANAGEMENT_API = "https://api.supabase.com/v1/projects"
MIGRATIONS_DIR = Path("supabase/migrations")
MIGRATION_FILE = re.compile(r"^(\d{4}[a-z]?)_[A-Za-z0-9_]+\.sql$")
SELF_TRANSACTING = re.compile(r"^\s*begin\s*;", re.IGNORECASE | re.MULTILINE)

BOOTSTRAP_SQL = """
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (
  version text primary key,
  applied_at timestamptz not null default now()
);
"""

PRODUCTION_APP_CONFIG_SQL = """
insert into public.app_config (key, value)
values ('deployment', '{"is_demo_project": false}'::jsonb)
on conflict (key) do update set value = public.app_config.value || '{"is_demo_project": false}'::jsonb;

insert into public.app_config (key, value)
values ('demo_payments', '{"enabled": false, "provider_ids": []}'::jsonb)
on conflict (key) do update set value = public.app_config.value || '{"enabled": false}'::jsonb;
"""

APP_CONFIG_VERIFY_SQL = """
select
  (select value->>'is_demo_project' from public.app_config where key = 'deployment') = 'false' as demo_flag_off,
  (select value->>'enabled' from public.app_config where key = 'demo_payments') = 'false' as demo_payments_off
"""


class GuardError(Exception):
    pass


def check_target(target, project_ref, production_ref, expected_ref):
    if target not in ("demo", "production"):
        raise GuardError(f"unknown deploy target {target!r}")
    if not project_ref:
        raise GuardError("project ref is empty")
    if target == "demo":
        if production_ref and project_ref == production_ref:
            raise GuardError("refusing DEMO deploy: target ref equals PRODUCTION_PROJECT_REF")
        return
    if project_ref == DEMO_PROJECT_REF:
        raise GuardError("refusing production deploy: target ref is the DEMO project")
    if not production_ref:
        raise GuardError("refusing production deploy: PRODUCTION_PROJECT_REF is not set")
    if project_ref != production_ref:
        raise GuardError("refusing production deploy: target ref does not match PRODUCTION_PROJECT_REF")
    if expected_ref != project_ref:
        raise GuardError("refusing production deploy: confirm input does not equal the target ref")


def refuse_if_production(project_ref, production_ref, context):
    """Used by hosted E2E scripts: they may only touch the DEMO project, never production."""
    if production_ref and project_ref == production_ref:
        raise GuardError(f"{context} refuses to run against the production project")


def migration_chain(filenames):
    """Return (version, filename) pairs in apply order, rejecting seeds, unknown names and duplicates."""
    chain = []
    seen = set()
    for name in filenames:
        if not name.endswith(".sql"):
            continue
        if "seed" in name.lower():
            raise GuardError("seed file found in the migration chain")
        match = MIGRATION_FILE.match(name)
        if not match:
            raise GuardError("unrecognised migration file name")
        version = match.group(1)
        if version in seen:
            raise GuardError(f"duplicate migration version {version}")
        seen.add(version)
        chain.append((version, name))
    return sorted(chain, key=lambda item: item[1])


def pending_migrations(chain, applied_versions):
    applied = set(applied_versions)
    return [(version, name) for version, name in chain if version not in applied]


def migration_statements(version, sql):
    """Statements for one migration. Files that open their own transaction are sent as-is."""
    record = f"insert into supabase_migrations.schema_migrations(version) values ('{version}') on conflict (version) do nothing;"
    if SELF_TRANSACTING.search(sql):
        return [sql + "\n" + record]
    return ["begin;\n" + sql + "\n" + record + "\ncommit;"]


def auth_config_violations(config):
    violations = []
    if str(config.get("sms_test_otp") or "").strip():
        violations.append("sms_test_otp is set on Auth")
    return violations


def run_query(token, project_ref, sql, timeout=300):
    request = urllib.request.Request(
        f"{MANAGEMENT_API}/{project_ref}/database/query",
        data=json.dumps({"query": sql}).encode(),
        headers={
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
            "User-Agent": "quickserve-prod-guard",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return json.loads(response.read().decode() or "[]")
    except urllib.error.HTTPError as error:
        raise GuardError(f"Management API query failed with HTTP {error.code}") from None


def get_json(token, path):
    request = urllib.request.Request(
        f"{MANAGEMENT_API}/{path}",
        headers={"Authorization": f"Bearer {token}", "User-Agent": "quickserve-prod-guard"},
    )
    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            return json.loads(response.read().decode() or "{}")
    except urllib.error.HTTPError as error:
        raise GuardError(f"Management API GET {path.split('/')[-1]} failed with HTTP {error.code}") from None


def preflight(token, project_ref):
    violations = auth_config_violations(get_json(token, f"{project_ref}/config/auth"))
    if violations:
        raise GuardError("production preflight failed: " + "; ".join(violations) + " (remove it in Auth settings)")
    print("preflight ok: no test OTP mapping configured on Auth")


def apply_migrations(token, project_ref, directory=MIGRATIONS_DIR):
    directory = Path(directory)
    chain = migration_chain([path.name for path in directory.glob("*.sql")])
    run_query(token, project_ref, BOOTSTRAP_SQL)
    applied = [row["version"] for row in run_query(token, project_ref, "select version from supabase_migrations.schema_migrations")]
    pending = pending_migrations(chain, applied)
    print(f"chain length {len(chain)}; already applied {len(applied)}; pending {len(pending)}")
    for version, name in pending:
        sql = (directory / name).read_text(encoding="utf-8")
        for statement in migration_statements(version, sql):
            try:
                run_query(token, project_ref, statement)
            except GuardError:
                raise GuardError(f"migration {version} failed; fix it before retrying (error body suppressed)") from None
        print(f"{version} applied")


def reset_app_config(token, project_ref):
    run_query(token, project_ref, PRODUCTION_APP_CONFIG_SQL)
    row = run_query(token, project_ref, APP_CONFIG_VERIFY_SQL)[0]
    if not (row.get("demo_flag_off") is True and row.get("demo_payments_off") is True):
        raise GuardError("production app_config verification failed")
    print("app_config: is_demo_project=false, demo_payments.enabled=false (verified)")


def _env(name):
    return os.environ.get(name, "").strip()


def main(argv):
    command = argv[1] if len(argv) > 1 else ""
    token = _env("SUPABASE_ACCESS_TOKEN")
    project_ref = _env("PROJECT_REF")
    if command == "check-target":
        check_target(_env("TARGET"), project_ref, _env("PRODUCTION_PROJECT_REF"), _env("EXPECTED_PROJECT_REF"))
        print(f"target guard ok: {_env('TARGET')}")
    elif command == "preflight":
        preflight(token, project_ref)
    elif command == "apply-migrations":
        apply_migrations(token, project_ref)
    elif command == "reset-app-config":
        reset_app_config(token, project_ref)
    elif command == "refuse-production":
        refuse_if_production(project_ref, _env("PRODUCTION_PROJECT_REF"), _env("GUARD_CONTEXT") or "hosted E2E")
        print("production ref guard ok")
    else:
        raise GuardError(
            "usage: supabase_prod_guard.py check-target|preflight|apply-migrations|reset-app-config|refuse-production"
        )


if __name__ == "__main__":
    try:
        main(sys.argv)
    except GuardError as error:
        print(f"::error::{error}")
        sys.exit(1)
