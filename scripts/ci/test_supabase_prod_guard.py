import subprocess
import tempfile
import unittest
from pathlib import Path

import supabase_prod_guard as guard

PROD = "wmeqpfcaeamweizhkkxq"
DEMO = guard.DEMO_PROJECT_REF
FAKE_DEMO_VALUE = "demo-value-for-tests-only-0123456789"
FAKE_PROD_VALUE = "prod-value-for-tests-only-0123456789ab"


class CheckTargetTests(unittest.TestCase):
    def test_demo_deploy_passes_without_production_ref(self):
        guard.check_target("demo", DEMO, "", "")

    def test_demo_deploy_refused_when_it_targets_production(self):
        with self.assertRaises(guard.GuardError):
            guard.check_target("demo", PROD, PROD, "")

    def test_production_requires_production_ref_variable(self):
        with self.assertRaises(guard.GuardError):
            guard.check_target("production", PROD, "", PROD)

    def test_production_refuses_demo_ref_even_if_variable_points_at_it(self):
        with self.assertRaises(guard.GuardError):
            guard.check_target("production", DEMO, DEMO, DEMO)

    def test_production_requires_ref_match_and_confirm(self):
        with self.assertRaises(guard.GuardError):
            guard.check_target("production", "otherref", PROD, "otherref")
        with self.assertRaises(guard.GuardError):
            guard.check_target("production", PROD, PROD, "")
        guard.check_target("production", PROD, PROD, PROD)

    def test_unknown_target_fails_closed(self):
        with self.assertRaises(guard.GuardError):
            guard.check_target("staging", PROD, PROD, PROD)


class RefuseIfProductionTests(unittest.TestCase):
    def test_hosted_e2e_refuses_production_ref(self):
        with self.assertRaises(guard.GuardError):
            guard.refuse_if_production(PROD, PROD, "e2e")

    def test_hosted_e2e_allows_demo_and_unset_variable(self):
        guard.refuse_if_production(DEMO, PROD, "e2e")
        guard.refuse_if_production(DEMO, "", "e2e")


class MigrationChainTests(unittest.TestCase):
    def test_orders_suffixed_versions_by_filename(self):
        names = ["0060b_demo_payout_isolation.sql", "0060_x.sql", "0060a_y.sql", "0059_z.sql"]
        self.assertEqual(
            [name for _, name in guard.migration_chain(names)],
            ["0059_z.sql", "0060_x.sql", "0060a_y.sql", "0060b_demo_payout_isolation.sql"],
        )

    def test_rejects_seed_files(self):
        with self.assertRaises(guard.GuardError):
            guard.migration_chain(["0001_init.sql", "seed-all-services.sql"])

    def test_rejects_duplicate_versions(self):
        with self.assertRaises(guard.GuardError):
            guard.migration_chain(["0018_a.sql", "0018_b.sql"])

    def test_rejects_unrecognised_names(self):
        with self.assertRaises(guard.GuardError):
            guard.migration_chain(["backfill.sql"])

    def test_ignores_non_sql_files(self):
        self.assertEqual(guard.migration_chain(["README.md"]), [])

    def test_pending_skips_recorded_versions(self):
        chain = guard.migration_chain(["0001_a.sql", "0002_b.sql", "0003_c.sql"])
        self.assertEqual(guard.pending_migrations(chain, ["0001", "0003"]), [("0002", "0002_b.sql")])


class MigrationStatementTests(unittest.TestCase):
    def test_plain_migration_is_wrapped_and_recorded_in_one_transaction(self):
        (statement,) = guard.migration_statements("0002", "create table t(id int);")
        self.assertTrue(statement.startswith("begin;"))
        self.assertTrue(statement.endswith("commit;"))
        self.assertIn("values ('0002')", statement)

    def test_self_transacting_migration_is_not_double_wrapped(self):
        (statement,) = guard.migration_statements("0092", "begin;\ncreate table t(id int);\ncommit;\n")
        self.assertEqual(statement.lower().count("begin;"), 1)
        self.assertIn("values ('0092')", statement)


class AuthConfigTests(unittest.TestCase):
    def test_flags_configured_test_otp(self):
        self.assertTrue(guard.auth_config_violations({"sms_test_otp": "+10000000000:123456"}))

    def test_clean_auth_config_passes(self):
        self.assertEqual(guard.auth_config_violations({"sms_test_otp": ""}), [])
        self.assertEqual(guard.auth_config_violations({}), [])


class FakeExecutor:
    """Records statements and answers queries from a canned map (keyed by a fragment of the SQL)."""

    def __init__(self, answers=None):
        self.statements = []
        self.answers = answers or {}

    def execute(self, sql):
        self.statements.append(sql)

    def query(self, sql):
        for fragment, rows in self.answers.items():
            if fragment in sql:
                return rows
        return []


class CompletedRun:
    def __init__(self, returncode=0, stdout="", stderr=""):
        self.returncode = returncode
        self.stdout = stdout
        self.stderr = stderr


class PsqlExecutorTests(unittest.TestCase):
    def test_failure_reports_only_the_sqlstate_not_stderr_or_url(self):
        def runner(command, **kwargs):
            return CompletedRun(3, "", "psql: postgres://user:secret@host\nERROR:  23505: duplicate key secret row\n")

        executor = guard.PsqlExecutor("postgres://user:secret@host/db", runner=runner)
        with self.assertRaises(guard.GuardError) as raised:
            executor.execute("insert into t values (1);")
        message = str(raised.exception)
        self.assertIn("SQLSTATE 23505", message)
        self.assertNotIn("secret", message)
        self.assertNotIn("postgres://", message)

    def test_query_parses_json_rows_from_psql_output(self):
        def runner(command, **kwargs):
            self.assertIn("ON_ERROR_STOP=1", command)
            return CompletedRun(0, '[{"version":"0001"}]\n')

        rows = guard.PsqlExecutor("postgres://x", runner=runner).query("select version from t;")
        self.assertEqual(rows, [{"version": "0001"}])

    def test_unrunnable_psql_is_a_guard_error(self):
        def runner(command, **kwargs):
            raise OSError("psql missing")

        with self.assertRaises(guard.GuardError):
            guard.PsqlExecutor("postgres://x", runner=runner).execute("select 1;")

    def test_timeout_is_a_guard_error(self):
        def runner(command, **kwargs):
            raise subprocess.TimeoutExpired(command, 1)

        with self.assertRaises(guard.GuardError):
            guard.PsqlExecutor("postgres://x", runner=runner).execute("select 1;")


class ApplyMigrationsTests(unittest.TestCase):
    def _write(self, directory, files):
        for name, sql in files.items():
            (Path(directory) / name).write_text(sql, encoding="utf-8")

    def test_applies_only_pending_files_in_order_and_records_each(self):
        with tempfile.TemporaryDirectory() as directory:
            self._write(directory, {"0001_a.sql": "create table a(id int);", "0002_b.sql": "create table b(id int);"})
            executor = FakeExecutor({"schema_migrations": [{"version": "0001"}]})
            guard.apply_migrations(executor, directory=directory)
        applied = [s for s in executor.statements if "create table b" in s]
        self.assertEqual(len(applied), 1)
        self.assertFalse(any("create table a" in s for s in executor.statements))
        self.assertIn("values ('0002')", applied[0])

    def test_stops_on_first_failure_without_leaking_database_text(self):
        with tempfile.TemporaryDirectory() as directory:
            self._write(directory, {"0001_a.sql": "create table a(id int);", "0002_b.sql": "bad sql;"})

            class FailingExecutor(FakeExecutor):
                def execute(self, sql):
                    super().execute(sql)
                    if "bad sql" in sql:
                        raise guard.GuardError("database statement failed (SQLSTATE 42601)")

            executor = FailingExecutor()
            with self.assertRaises(guard.GuardError) as raised:
                guard.apply_migrations(executor, directory=directory)
        self.assertIn("migration 0002 failed", str(raised.exception))
        self.assertIn("SQLSTATE 42601", str(raised.exception))

    def test_seed_file_in_directory_aborts_before_any_statement(self):
        with tempfile.TemporaryDirectory() as directory:
            self._write(directory, {"0001_a.sql": "select 1;", "seed.sql": "insert into x values (1);"})
            executor = FakeExecutor()
            with self.assertRaises(guard.GuardError):
                guard.apply_migrations(executor, directory=directory)
        self.assertEqual(executor.statements, [])


class PaymentsModeTests(unittest.TestCase):
    def test_test_mode_requires_test_key_prefix(self):
        self.assertEqual(guard.payments_mode_violations("test", "rzp_test_abc"), [])
        self.assertTrue(guard.payments_mode_violations("test", "rzp_live_abc"))

    def test_live_mode_requires_live_key_prefix(self):
        self.assertEqual(guard.payments_mode_violations("live", "rzp_live_abc"), [])
        self.assertTrue(guard.payments_mode_violations("live", "rzp_test_abc"))

    def test_unset_or_unknown_mode_is_refused(self):
        self.assertTrue(guard.payments_mode_violations("", "rzp_test_abc"))
        self.assertTrue(guard.payments_mode_violations("sandbox", "rzp_test_abc"))


class CronSecretTests(unittest.TestCase):
    def test_short_or_empty_cron_secret_is_refused(self):
        self.assertTrue(guard.cron_secret_violations(""))
        self.assertTrue(guard.cron_secret_violations("x" * 31))
        self.assertEqual(guard.cron_secret_violations("x" * 32), [])


class SecretDigestTests(unittest.TestCase):
    def test_collision_is_reported_by_name_only(self):
        demo_digests = {"CRON_SECRET": guard.secret_digest(FAKE_DEMO_VALUE)}
        values = {"CRON_SECRET": FAKE_DEMO_VALUE, "RAZORPAY_KEY_SECRET": FAKE_PROD_VALUE}
        self.assertEqual(guard.secret_digest_collisions(values, demo_digests), ["CRON_SECRET"])

    def test_distinct_values_and_missing_digests_do_not_collide(self):
        demo_digests = {"CRON_SECRET": guard.secret_digest(FAKE_DEMO_VALUE)}
        self.assertEqual(guard.secret_digest_collisions({"CRON_SECRET": FAKE_PROD_VALUE}, demo_digests), [])
        self.assertEqual(guard.secret_digest_collisions({"MSG91_AUTH_KEY": FAKE_DEMO_VALUE}, demo_digests), [])


def _production_env(**overrides):
    env = {
        "TARGET": "production",
        "PRODUCTION_PAYMENTS_MODE": "test",
        "RAZORPAY_KEY_ID": "rzp_test_abc",
        "CRON_SECRET": "c" * 40,
        "RAZORPAY_KEY_SECRET": FAKE_PROD_VALUE,
        "RAZORPAY_WEBHOOK_SECRET": FAKE_PROD_VALUE + "w",
    }
    env.update(overrides)
    return env


class SecretsPreflightTests(unittest.TestCase):
    def _fetch(self, digests):
        return lambda token: digests

    def test_passes_when_production_values_differ_from_demo(self):
        digests = {"CRON_SECRET": guard.secret_digest(FAKE_DEMO_VALUE)}
        guard.secrets_preflight(_production_env(), "token", fetch=self._fetch(digests))

    def test_refuses_production_value_equal_to_demo(self):
        env = _production_env(CRON_SECRET=FAKE_DEMO_VALUE + "-padded-to-thirty-two-chars")
        digests = {"CRON_SECRET": guard.secret_digest(env["CRON_SECRET"])}
        with self.assertRaises(guard.GuardError) as raised:
            guard.secrets_preflight(env, "token", fetch=self._fetch(digests))
        self.assertIn("CRON_SECRET", str(raised.exception))
        self.assertNotIn(env["CRON_SECRET"], str(raised.exception))

    def test_unavailable_digests_refuse_unless_confirmed(self):
        def unavailable(token):
            raise guard.GuardError("Management API GET secrets failed with HTTP 403")

        with self.assertRaises(guard.GuardError):
            guard.secrets_preflight(_production_env(), "token", fetch=unavailable)
        guard.secrets_preflight(
            _production_env(PRODUCTION_SECRETS_CONFIRMED="true"), "token", fetch=unavailable
        )

    def test_mode_and_cron_secret_are_enforced(self):
        with self.assertRaises(guard.GuardError):
            guard.secrets_preflight(_production_env(PRODUCTION_PAYMENTS_MODE="live"), "token", fetch=self._fetch({}))
        with self.assertRaises(guard.GuardError):
            guard.secrets_preflight(_production_env(CRON_SECRET="short"), "token", fetch=self._fetch({}))

    def test_missing_required_secret_is_refused(self):
        env = _production_env()
        del env["RAZORPAY_WEBHOOK_SECRET"]
        with self.assertRaises(guard.GuardError):
            guard.secrets_preflight(env, "token", fetch=self._fetch({}))

    def test_refuses_when_target_is_not_production(self):
        with self.assertRaises(guard.GuardError):
            guard.secrets_preflight(_production_env(TARGET="demo"), "token", fetch=self._fetch({}))


if __name__ == "__main__":
    unittest.main()
