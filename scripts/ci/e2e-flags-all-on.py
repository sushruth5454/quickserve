#!/usr/bin/env python3
"""Pass-C feature switches: turns EVERY Oorva switch ON (all feature_flags keys with the oorva_ prefix,
plus category_images and review_replies), then restores the exact previous values.

Usage: python3 scripts/ci/e2e-flags-all-on.py snapshot|all-on|restore|verify
Env:   SUPABASE_ACCESS_TOKEN, PROJECT_REF=local, SUPABASE_MGMT_URL=http://127.0.0.1:54399 (local only),
       E2E_FLAGS_ALL_ON_STATE (snapshot file, default e2e-flags-all-on-snapshot.json).
"""
import json
import os
import sys
import urllib.request

BASE = os.environ.get("SUPABASE_MGMT_URL", "")
STATE = os.environ.get("E2E_FLAGS_ALL_ON_STATE", "e2e-flags-all-on-snapshot.json")
EXTRA_FLAGS = ("category_images", "review_replies")
MATCH_SQL = "(key like 'oorva\\_%' or key in ('category_images', 'review_replies'))"


def guard():
    if os.environ.get("PROJECT_REF") != "local" or BASE != "http://127.0.0.1:54399":
        sys.exit("e2e-flags-all-on: refuses to run outside the local Management API stand-in")


def query(sql):
    req = urllib.request.Request(
        f"{BASE}/v1/projects/{os.environ['PROJECT_REF']}/database/query",
        data=json.dumps({"query": sql}).encode(),
        headers={
            "Authorization": f"Bearer {os.environ['SUPABASE_ACCESS_TOKEN']}",
            "Content-Type": "application/json",
            "User-Agent": "quickserve-e2e-flags-all-on",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=60) as resp:
        body = resp.read().decode()
    return json.loads(body) if body.strip() else []


def read_matching():
    rows = query(
        "select coalesce(json_object_agg(key, enabled), '{}'::json) as flags "
        f"from public.feature_flags where {MATCH_SQL}"
    )
    flags = rows[0]["flags"] if rows else {}
    if not isinstance(flags, dict):
        sys.exit("e2e-flags-all-on: feature flag query returned an unexpected shape")
    return flags


def apply(values):
    payload = json.dumps(values)
    assert "$flags$" not in payload
    query(
        "update public.feature_flags f set enabled = v.value::boolean, updated_at = now() "
        f"from json_each_text($flags${payload}$flags$::json) v "
        "where f.key = v.key and f.enabled is distinct from v.value::boolean"
    )


def main(mode):
    guard()
    if mode == "snapshot":
        before = read_matching()
        missing = sorted(set(EXTRA_FLAGS) - set(before))
        if missing:
            sys.exit(f"e2e-flags-all-on: required switches missing from this database: {', '.join(missing)}")
        with open(STATE, "w") as f:
            json.dump(before, f, sort_keys=True)
        print(f"e2e-flags-all-on: snapshotted {len(before)} switches: {', '.join(sorted(before))}")
    elif mode == "all-on":
        before = read_matching()
        expected = {key: True for key in before}
        apply(expected)
        actual = read_matching()
        off = sorted(k for k, v in actual.items() if v is not True)
        if off:
            sys.exit(f"e2e-flags-all-on: switches not ON after update: {', '.join(off)}")
        print(f"e2e-flags-all-on: set {len(expected)} switches ON: {', '.join(sorted(expected))}")
    elif mode == "restore":
        with open(STATE) as f:
            before = json.load(f)
        apply(before)
        print(f"e2e-flags-all-on: restore requested for {len(before)} switches")
    elif mode == "verify":
        with open(STATE) as f:
            before = json.load(f)
        actual = read_matching()
        diff = {k: {"expected": v, "actual": actual.get(k)} for k, v in before.items() if actual.get(k) != v}
        if diff:
            sys.exit(f"e2e-flags-all-on: restore mismatch: {json.dumps(diff, sort_keys=True)}")
        print(f"e2e-flags-all-on: verified {len(before)} switches restored")
    else:
        sys.exit("usage: e2e-flags-all-on.py snapshot|all-on|restore|verify")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "")
