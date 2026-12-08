#!/usr/bin/env python3
"""Fail-closed guards and the production migration applier for the Oorva Supabase backend.

Stdlib only. Never prints tokens, keys, row data or Postgres error bodies (the repository is public,
so every log line is world-readable). Commands read configuration from environment variables:
TARGET, PROJECT_REF, PRODUCTION_PROJECT_REF, EXPECTED_PROJECT_REF, SUPABASE_ACCESS_TOKEN.
"""
import hashlib
import json
import os
import re
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path

DEMO_PROJECT_REF = "nipzptvvtfkusjxigsey"
MANAGEMENT_API = "https://api.supabase.com/v1/projects"
MIGRATIONS_DIR = Path("supabase/migrations")
MIGRATION_FILE = re.compile(r"^(\d{4}[a-z]?)_[A-Za-z0-9_]+\.sql$")
SELF_TRANSACTING = re.compile(r"^\s*begin\s*;", re.IGNORECASE | re.MULTILINE)
PSQL_SQLSTATE = re.compile(r"ERROR:\s+([0-9A-Z]{5})\b")

# Production secrets are read from the `production` environment. With `secrets: inherit`, a name that is
# missing there silently falls back to the repository-level DEMO value, so each one is compared to DEMO.
REQUIRED_PRODUCTION_SECRETS = ("CRON_SECRET", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET")
OPTIONAL_PRODUCTION_SECRETS = ("RAZORPAYX_WEBHOOK_SECRET", "MSG91_AUTH_KEY", "SEND_SMS_HOOK_SECRET")
MIN_CRON_SECRET_LENGTH = 32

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
    except (urllib.error.URLError, OSError, ValueError):
        raise GuardError("Management API query failed without an HTTP response") from None


class ManagementExecutor:
    """Runs SQL against a hosted project through the Management API (production)."""

    def __init__(self, token, project_ref):
        self._token = token
        self._project_ref = project_ref

    def execute(self, sql):
        run_query(self._token, self._project_ref, sql)

    def query(self, sql):
        return run_query(self._token, self._project_ref, sql)


class PsqlExecutor:
    """Runs SQL against any Postgres URL with psql (blank-database replay in CI).

    Errors expose only the SQLSTATE; stderr and the URL are never echoed because logs are public.
    """

    def __init__(self, db_url, runner=subprocess.run):
        self._db_url = db_url
        self._runner = runner

    def execute(self, sql):
        self._run(sql)

    def query(self, sql):
        wrapped = f"select coalesce(json_agg(row_to_json(q)), '[]'::json) from ({sql.strip().rstrip(';')}) q;"
        output = self._run(wrapped)
        return json.loads(output.strip() or "[]")

    def _run(self, sql):
        script = "\\set VERBOSITY sqlstate\n" + sql + "\n"
        command = ["psql", self._db_url, "-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1", "-f", "-"]
        try:
            result = self._runner(command, input=script, capture_output=True, text=True, timeout=900)
        except (OSError, subprocess.TimeoutExpired):
            raise GuardError("psql could not run the statement") from None
        if result.returncode != 0:
            match = PSQL_SQLSTATE.search(result.stderr or "")
            raise GuardError(f"database statement failed (SQLSTATE {match.group(1) if match else 'unknown'})")
        return result.stdout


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
    except (urllib.error.URLError, OSError, ValueError):
        raise GuardError(f"Management API GET {path.split('/')[-1]} failed without an HTTP response") from None


def preflight(token, project_ref):
    violations = auth_config_violations(get_json(token, f"{project_ref}/config/auth"))
    if violations:
        raise GuardError("production preflight failed: " + "; ".join(violations) + " (remove it in Auth settings)")
    print("preflight ok: no test OTP mapping configured on Auth")


def apply_migrations(executor, directory=MIGRATIONS_DIR):
    directory = Path(directory)
    chain = migration_chain([path.name for path in directory.glob("*.sql")])
    executor.execute(BOOTSTRAP_SQL)
    applied = [row["version"] for row in executor.query("select version from supabase_migrations.schema_migrations")]
    pending = pending_migrations(chain, applied)
    print(f"chain length {len(chain)}; already applied {len(applied)}; pending {len(pending)}")
    for version, name in pending:
        sql = (directory / name).read_text(encoding="utf-8")
        for statement in migration_statements(version, sql):
            try:
                executor.execute(statement)
            except GuardError as error:
                raise GuardError(f"migration {version} failed: {error}; fix it before retrying") from None
        print(f"{version} applied")


def reset_app_config(executor):
    executor.execute(PRODUCTION_APP_CONFIG_SQL)
    row = executor.query(APP_CONFIG_VERIFY_SQL)[0]
    if not (row.get("demo_flag_off") is True and row.get("demo_payments_off") is True):
        raise GuardError("production app_config verification failed")
    print("app_config: is_demo_project=false, demo_payments.enabled=false (verified)")


def payments_mode_violations(mode, key_id):
    if mode not in ("test", "live"):
        return ["PRODUCTION_PAYMENTS_MODE must be test or live"]
    prefix = "rzp_test_" if mode == "test" else "rzp_live_"
    if not key_id.startswith(prefix):
        return [f"RAZORPAY_KEY_ID does not start with {prefix} for PRODUCTION_PAYMENTS_MODE={mode}"]
    return []


def cron_secret_violations(value):
    if len(value) < MIN_CRON_SECRET_LENGTH:
        return [f"CRON_SECRET must be at least {MIN_CRON_SECRET_LENGTH} characters"]
    return []


def secret_digest(value):
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def secret_digest_collisions(values, demo_digests):
    """Names whose production value hashes to the DEMO digest of the same name. Returns names only."""
    collisions = []
    for name, value in values.items():
        demo = str(demo_digests.get(name) or "").lower()
        if value and demo and secret_digest(value) == demo:
            collisions.append(name)
    return sorted(collisions)


def fetch_demo_secret_digests(token):
    """DEMO function secrets as {name: value}. Management API `value` is the SHA-256 hex of the plaintext."""
    rows = get_json(token, f"{DEMO_PROJECT_REF}/secrets")
    if not isinstance(rows, list):
        raise GuardError("DEMO secret digests are unavailable")
    return {row["name"]: row["value"] for row in rows if isinstance(row, dict) and row.get("name") and row.get("value")}


def secrets_preflight(env, token, fetch=fetch_demo_secret_digests):
    if env.get("TARGET") != "production":
        raise GuardError("secrets preflight runs for the production target only")
    violations = payments_mode_violations(env.get("PRODUCTION_PAYMENTS_MODE", ""), env.get("RAZORPAY_KEY_ID", ""))
    violations += cron_secret_violations(env.get("CRON_SECRET", ""))
    missing = [name for name in REQUIRED_PRODUCTION_SECRETS if not env.get(name)]
    if missing:
        violations.append("required production secrets are empty: " + ", ".join(missing))
    values = {name: env.get(name, "") for name in REQUIRED_PRODUCTION_SECRETS}
    values.update({name: env[name] for name in OPTIONAL_PRODUCTION_SECRETS if env.get(name)})
    try:
        demo_digests = fetch(token)
    except GuardError:
        if env.get("PRODUCTION_SECRETS_CONFIRMED", "").lower() != "true":
            violations.append(
                "DEMO secret digests unavailable; set PRODUCTION_SECRETS_CONFIRMED=true only after confirming "
                "the production secrets differ from DEMO"
            )
    else:
        collisions = secret_digest_collisions(values, demo_digests)
        if collisions:
            violations.append("production secret equals the DEMO value for: " + ", ".join(collisions))
    if violations:
        raise GuardError("production secrets preflight failed: " + "; ".join(violations))
    print("secrets preflight ok: payments mode, CRON_SECRET and DEMO digest checks passed")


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
    elif command == "secrets-preflight":
        secrets_preflight(dict(os.environ), token)
    elif command == "apply-migrations":
        apply_migrations(ManagementExecutor(token, project_ref))
    elif command == "reset-app-config":
        reset_app_config(ManagementExecutor(token, project_ref))
    elif command == "refuse-production":
        refuse_if_production(project_ref, _env("PRODUCTION_PROJECT_REF"), _env("GUARD_CONTEXT") or "hosted E2E")
        print("production ref guard ok")
    else:
        raise GuardError(
            "usage: supabase_prod_guard.py check-target|preflight|secrets-preflight|apply-migrations|"
            "reset-app-config|refuse-production"
        )


if __name__ == "__main__":
    try:
        main(sys.argv)
    except GuardError as error:
        print(f"::error::{error}")
        sys.exit(1)
