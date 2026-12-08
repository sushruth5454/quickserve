#!/usr/bin/env bash
# Blank-database replay: starts a throwaway local Supabase stack with NO migrations and NO seeds, then applies
# supabase/migrations through the production applier (scripts/ci/blank_replay.py), the same code path the
# empty production project receives. Never points at a hosted project.
# Usage: bash scripts/ci/blank-replay.sh   (CI runners only; RUNNER_TEMP holds the scratch project)
set -euo pipefail
repo_root="$(cd "$(dirname "$0")/../.." && pwd)"
work_dir="${RUNNER_TEMP:?RUNNER_TEMP is required; this replay runs on CI runners only}/blank-replay"

# The CLI applies every file in supabase/migrations on start. A scratch project with an empty migrations
# directory keeps the repository's migrations out of the stack, so the applier is the only thing that runs them.
rm -rf "$work_dir"
mkdir -p "$work_dir/supabase/migrations"
cp "$repo_root/supabase/config.toml" "$work_dir/supabase/config.toml"
# config.toml declares the edge functions, and the CLI reads their entrypoints on start.
cp -R "$repo_root/supabase/functions" "$work_dir/supabase/functions"
printf '\n[db.seed]\nenabled = false\n' >> "$work_dir/supabase/config.toml"

redact_supabase_output() {
  sed -E \
    -e 's/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/[REDACTED-JWT]/g' \
    -e 's/sb_(secret|publishable)_[A-Za-z0-9_-]+/[REDACTED-SUPABASE-KEY]/g' \
    -e '/^[[:space:]]*((anon|service_role|secret|publishable) key|jwt secret):/I s/:.*/: [REDACTED]/' \
    -e 's/((SERVICE_ROLE|SECRET|ANON|PUBLISHABLE)_KEY=)[^[:space:]]+/\1[REDACTED]/Ig'
}

cd "$work_dir"
start_output=''
if start_output="$(supabase start -x studio,imgproxy,logflare,vector 2>&1)"; then
  printf '%s\n' "$start_output" | redact_supabase_output
else
  start_status=$?
  printf '%s\n' "$start_output" | redact_supabase_output >&2
  echo "Failed to start blank local Supabase stack (exit $start_status)" >&2
  exit "$start_status"
fi

eval "$(supabase status -o env)"
if [[ -z "${DB_URL:-}" ]]; then
  echo "::error::Local Supabase status did not provide DB_URL" >&2
  exit 1
fi
printf '::add-mask::%s\n' "$DB_URL"

cd "$repo_root"
BLANK_DB_URL="$DB_URL" python3 scripts/ci/blank_replay.py
