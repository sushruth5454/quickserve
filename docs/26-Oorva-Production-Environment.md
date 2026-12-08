# 26 · Oorva Production Environment (Supabase, Mumbai)

Status: lane `lane/prod-environment`. The production project exists (owner-created). **No production deploy has been run.**
Owner: Oorva backend. Related: [25 · Rate limiting and monitoring](25-Oorva-Rate-Limiting-and-Monitoring.md).

## 1. Architecture: DEMO vs PRODUCTION

| | DEMO (hosted, existing) | PRODUCTION (new) |
|---|---|---|
| Supabase project | Existing hosted project (ref in repo secret `SUPABASE_PROJECT_REF`) | Mumbai `ap-south-1`, ref in repo variable `PRODUCTION_PROJECT_REF` and environment secret `SUPABASE_PROJECT_REF` |
| Deploy trigger | Push to `main` (`deploy-backend.yml`), plus manual dispatch | Manual only (`deploy-production.yml`), input `confirm` must equal the prod ref, GitHub Environment `production` with required reviewer |
| Migrations | Explicit per-version list (0020–0187) in the reusable workflow, `db push` for 0001–0019 path, `schema_migrations` checks | Full on-disk chain by filename, skipping versions already in `supabase_migrations.schema_migrations` |
| Seeds | `seed-all-services.sql`, `seed-sangareddy.sql` (re-applied by E2E) | **Never.** The guard rejects any seed file in the chain |
| Demo flags | `deployment.is_demo_project=true`, `demo_payments.enabled=true` | Set to `false` by `reset-app-config` after migrations (idempotent) |
| E2E | Hosted E2E runs here and resets state | E2E refuses to run when the target equals `PRODUCTION_PROJECT_REF` |
| Oorva switches | Default ON (migration `0173_oorva_defaults_on.sql`) | Same |

Shared workflow: `.github/workflows/supabase-backend-deploy.yml` (`workflow_call`). Callers:
- `deploy-backend.yml`: `target: demo`, `github_environment: ''`. Same triggers as before, plus its own file in `paths`.
- `deploy-production.yml`: `target: production`, `github_environment: production`.

The job binds the environment with `environment: ${{ inputs.github_environment }}`. Callers cannot set it, so only literal values are passed. An empty string means no environment, which keeps DEMO unchanged.

**Adding a migration (future lanes):** DEMO applies migrations from the explicit version list inside `supabase-backend-deploy.yml`. Register every new migration there, in the DEMO step block, or DEMO will not run it. Production applies the on-disk chain by filename, so it picks new files up with no list edit. Do not add seed-named files.

## 2. DEMO is unchanged (evidence)

`git diff -M` of the rename shows 92% similarity. Changes:
- Trigger moved into the thin caller. Same `push` branches and `paths` (plus the reusable file), `concurrency: deploy-backend`, `workflow_dispatch`.
- New env vars: `TARGET`, `EXPECTED_PROJECT_REF`, `PRODUCTION_PROJECT_REF`. Only the guards read them.
- New production-only steps (`if: inputs.target == 'production'`): target guard, preflight, apply-migrations, reset-app-config.
- Existing DEMO steps (0018, `db push`, 0019, 0020–0087 block) gained `inputs.target != 'production' &&` in their `if:`. For `target: demo` that is `true`, so the condition is unchanged.
- Explicit tuple list (0020–0179, 129 entries) is untouched. `test_deploy_workflows.py` proves it equals the on-disk migrations 0020+.

Tests: `scripts/ci/test_deploy_workflows.py` asserts the DEMO step order, that the DEMO-only steps are gated, and that the production chain has no seed files and unique versions.

## 3. Guards (fail closed)

`scripts/ci/supabase_prod_guard.py`:

| Guard | Behaviour |
|---|---|
| `check-target` | Production refuses if the ref is the DEMO ref, `PRODUCTION_PROJECT_REF` is unset, the ref differs from it, or `confirm` differs from the ref. DEMO refuses if it equals `PRODUCTION_PROJECT_REF`. Unknown targets fail. |
| `preflight` | Reads Auth config (`GET /v1/projects/{ref}/config/auth`). Fails if `sms_test_otp` has any mapping. |
| `apply-migrations` | Applies the chain in filename order. Rejects seed files and duplicate versions. Each migration runs in one transaction unless it has its own `begin;`. Records each version in `supabase_migrations.schema_migrations`. |
| `reset-app-config` | Sets `app_config.deployment` to `{"is_demo_project": false}` and `demo_payments` to `{"enabled": false}`, then verifies both. Does not touch seed data. |
| `refuse-production` | Used by `e2e-flags.py`, `e2e-demo-state.py`, `e2e-guest-otp.py` and the `e2e-web.yml` step. Refuses when `PRODUCTION_PROJECT_REF` is set and equals the target ref. |
| `secrets-preflight` | Production only, runs before secrets and functions. Checks payments mode, `CRON_SECRET` length, required secrets non-empty and DEMO digest collisions (§6). Prints only secret names. |

**Blank-database replay (lane CI, job `prod-blank-replay` in `lane-ci.yml`).** `scripts/ci/blank-replay.sh` starts a throwaway local Supabase stack with no seed files and no demo data. It applies the full chain through the same `apply_migrations` code path that production uses (`PsqlExecutor` instead of the Management API). It then runs `reset-app-config`, and `prod_bootstrap_check.py` runs its read-only checks: RLS on every `public` table, categories, Oorva flags, app_config demo flags off, zero `auth.users`, and cron jobs when pg_cron exists. Any failure fails lane CI.

Unit tests: `test_supabase_prod_guard.py`, `test_prod_bootstrap_check.py`, `test_deploy_workflows.py`. They run in `lane-ci.yml` `tooling`.

## 4. Bootstrap checklist (read-only)

Workflow `prod-bootstrap-check.yml` (manual, input `phase`: `pre` before the first deploy, `post` after it). It runs `scripts/ci/prod_bootstrap_check.py` and prints a pass/fail table to the step summary. It only reads.

| Check | Result on FAIL |
|---|---|
| Region is `ap-south-1` (Mumbai) | FAIL |
| Postgres version reported | WARN |
| Extensions `pg_cron`, `pg_net` present | WARN before deploy, FAIL after |
| Pooler (Supavisor) connection string available | FAIL |
| Backups / PITR status | Report only |
| Data API enabled, `public` in exposed schemas | FAIL |
| Auth: no `sms_test_otp`, OTP rate limit 30 per 5 min (docs/25) | FAIL for test OTP, WARN for rate mismatch (SMS is a demo value to resize before launch) |
| Storage buckets listed | Report |
| Auto-grant default privileges: `pg_default_acl` has `anon`, `authenticated`, `service_role` for `public` | FAIL if missing |
| RLS: every `public` table has `relrowsecurity = true` | WARN before deploy, FAIL after deploy (and FAIL when zero tables after deploy) |

Note: the default-ACL check only looks at rows scoped to `public`. A global default ACL (namespace 0) would not be seen. Confirm against a live project on the first `pre` run.

Future hardening (optional, not done): the migrations rely on Supabase auto-grant for many tables (54 of 112 have no explicit grant in the files; the owner's figure of 83 was not reproduced). Add explicit grants, then turn auto-grant off.

## 5. Owner steps

1. **Project** (done): ref `wmeqpfcaeamweizhkkxq`, region Mumbai `ap-south-1`, Data API on, "Grant API access to new tables automatically" on, "Enable RLS on new tables automatically" on.
2. **Plan.** Pricing from supabase.com/pricing (checked for this doc):
   - Free: 500 MB, project paused after 1 week of inactivity, max 2 active projects. No daily backups listed. **Not suitable for production.**
   - Pro: from $25/month per org. Includes 8 GB disk per project, $10/month compute credit (one Micro), daily backups kept 7 days. Each extra project from $10/month plus compute.
   - PITR: add-on $100/month per 7 days retention. Price on the pricing page; confirm in the dashboard before buying.
   - Micro compute: 60 direct / 200 pooler connections. This matches DEMO's `max_connections` 60.
3. **Auth settings** (dashboard, Authentication):
   - Remove any test OTP mapping. Confirm the OTP provider is real.
   - Rate limits per docs/25 (OTP 30 per 5 min).
4. **Data API**: Settings → Data API → `public` in exposed schemas.
5. **Repo variable** `PRODUCTION_PROJECT_REF` = prod ref (set).
6. **Environment `production`** (GitHub, Settings → Environments): required reviewer (see §7 for the public-repo fallback).

## 6. GitHub `production` environment: secrets and variables

| Name | Kind | Notes |
|---|---|---|
| `SUPABASE_PROJECT_REF` | secret | `wmeqpfcaeamweizhkkxq` (set by coordinator) |
| `SUPABASE_DB_PASSWORD` | secret | Owner adds. The prod path does not use it, but the job env would fall back to the repo-level DEMO secret if unset |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | secret | **Live** keys, not test |
| `RAZORPAYX_ACCOUNT_NUMBER`, `RAZORPAYX_WEBHOOK_SECRET` | secret | Live |
| `CRON_SECRET`, `GEMINI_API_KEY`, `GOOGLE_MAPS_API_KEY`, `EXPO_PUSH_ACCESS_TOKEN` | secret | Production values |
| `SUPABASE_ACCESS_TOKEN` | secret | Account PAT, reused (repo-level). Can be set per environment |
| `CHECKOUT_PAGE_URL` | variable | Production checkout URL |
| `PRODUCTION_PROJECT_REF` | repo variable | Same ref, used by guards |
| `PRODUCTION_PAYMENTS_MODE` | repo variable | `test` or `live`. Required. `test` needs `RAZORPAY_KEY_ID` starting `rzp_test_`, `live` needs `rzp_live_`. Unset or mismatched fails the preflight |
| `PRODUCTION_SECRETS_CONFIRMED` | repo variable | Optional. `true` lets the preflight continue when DEMO digests cannot be read. Set it only after you confirm the production secrets differ from DEMO. Collisions are never overridden |

**Secret fallback guard.** The job uses `secrets: inherit` and `environment: production`. A secret that is missing from `production` silently falls back to the repo-level DEMO value. Two rules block this:
- **Digest check.** `secrets-preflight` reads DEMO's function secrets with `GET https://api.supabase.com/v1/projects/{DEMO ref}/secrets`. The `value` field is the SHA-256 hex of the plaintext (verified against four DEMO secrets with a probe run that printed only booleans). A production value that hashes to DEMO's digest for the same name is refused. For `CRON_SECRET`, `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET` (required) and `RAZORPAYX_WEBHOOK_SECRET`, `MSG91_AUTH_KEY`, `SEND_SMS_HOOK_SECRET` (optional, checked when set), the output lists only colliding names.
- **Shape checks.** `CRON_SECRET` must be at least 32 characters. The required secrets must be non-empty.

Every secret above must exist on the `production` environment, not only on the repo. Do not rely on the fallback.

Not wired yet: MSG91 and FCM placeholders. The reusable workflow does not read them. Add them when the owner decides.

## 7. Approval gate on a public repo

Repo `sushruth5454/quickserve` is public. Required reviewers on environments depend on the plan. The gate is a fallback if reviewers are unavailable:
- `deploy-production.yml` is `workflow_dispatch` only, with the `confirm` check, so a person must start it.
- Check with `gh api repos/sushruth5454/quickserve` (visibility and plan) and the environment settings. If reviewers are not enforced, the manual dispatch plus the `confirm` guard is the only gate. Record that decision with the owner.

## 8. First deploy procedure

1. Run `prod-bootstrap-check.yml` with `phase=pre`. Fix all FAILs.
2. Set all §6 secrets and variables in `production`. Set repo variable `PRODUCTION_PAYMENTS_MODE` (`test` or `live`) and match the `RAZORPAY_KEY_ID` prefix. Set `PRODUCTION_SECRETS_CONFIRMED` only if the digest check cannot run.
3. Run `deploy-production.yml` with `confirm=wmeqpfcaeamweizhkkxq`. Approve the environment when prompted.
4. The job runs: target guard → preflight → secrets-preflight → apply migrations → reset app config → secrets → functions → summary. The run stops before any migration if secrets-preflight fails.
5. Run `prod-bootstrap-check.yml` with `phase=post`. All checks must pass.
6. Smoke test with a real account only. Never use E2E against prod.

The blank-DB full-chain replay is tested in lane CI (`prod-blank-replay`, §3), so every lane runs it. The first real deploy still needs close watching. Two things CI cannot prove: the Mumbai project's extensions and the owner's real secret values.

## 9. Rollback

- Migrations are forward-only. Do not drop tables to roll back.
- For a bad function deploy: redeploy the previous function version from the last known-good commit using `deploy-production.yml` on that commit (it requires approval).
- For a bad migration: write a forward fix as the next migration (next free version) and deploy it. Do not use 0185 unless it is the next free number.
- For app config: update `app_config` rows directly with a reviewed SQL change. Keep `is_demo_project=false` and `demo_payments.enabled=false`.
- Restore from backups/PITR only with owner approval.

## 10. App side: EAS `production` profile contract (documentation only)

This lane does not edit `app/eas.json` or app config. The owner (or the owning agent) sets these EAS environment variables for the `production` build profile:

| Variable | Value |
|---|---|
| `EXPO_PUBLIC_SUPABASE_URL` | `https://wmeqpfcaeamweizhkkxq.supabase.co` |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY` | Production anon key from the prod project's API settings |

The anon key is public by design. Do not put the `service_role` key in any EAS variable.

## 11. Keeping E2E off production

- `e2e-web.yml` uses repo-level `SUPABASE_PROJECT_REF` (DEMO). It has a step that runs `refuse-production` before tests.
- `e2e-flags.py`, `e2e-demo-state.py` and `e2e-guest-otp.py` call `refuse_if_production` at start.
- The guard is active only while `PRODUCTION_PROJECT_REF` is set. It is set now.
- E2E seeds (`seed-all-services.sql`, `seed-sangareddy.sql`) are excluded from the production chain.

## 12. Open items

| Item | Owner |
|---|---|
| Required reviewer enforcement on the public repo (§7) | Owner |
| Plan choice and PITR decision (§5) | Owner |
| Category image upload runs on production today (inherited step). Confirm | Owner |
| Set repo variable `PRODUCTION_PAYMENTS_MODE` before the first deploy (§6) | Owner |
| Explicit grants for auto-granted tables (§4) | Engineering, later |
| MSG91 / FCM secrets (§6) | Owner |
