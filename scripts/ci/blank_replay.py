#!/usr/bin/env python3
"""Blank-database replay: the production applier and read-only checks against an EMPTY local Postgres.

Runs the same code path production uses (supabase_prod_guard.apply_migrations and reset_app_config) through
PsqlExecutor instead of the Management API. The database must hold no seeds: blank-replay.sh starts the
local stack with no migrations and no seed files. Usage: BLANK_DB_URL=<local postgres url> python3 blank_replay.py
"""
import os
import sys

import prod_bootstrap_check as check
import supabase_prod_guard as guard

# A hosted production project gets pg_cron and pg_net from the dashboard before the first deploy
# (docs/26 runbook). The blank replay performs the same step so the post-deploy extension check is meaningful.
EXTENSIONS_PREREQUISITE_SQL = "create extension if not exists pg_cron;\ncreate extension if not exists pg_net;"


def main():
    db_url = os.environ.get("BLANK_DB_URL", "").strip()
    if not db_url:
        raise guard.GuardError("BLANK_DB_URL is not set; blank-replay.sh must start the local stack first")
    executor = guard.PsqlExecutor(db_url)
    executor.execute(EXTENSIONS_PREREQUISITE_SQL)
    guard.apply_migrations(executor)
    guard.reset_app_config(executor)
    rows = check.run_db_checks(executor, "post") + check.run_replay_checks(executor)
    table, exit_code = check.summarise(rows)
    print(table)
    return exit_code


if __name__ == "__main__":
    try:
        sys.exit(main())
    except guard.GuardError as error:
        print(f"::error::{error}")
        sys.exit(1)
