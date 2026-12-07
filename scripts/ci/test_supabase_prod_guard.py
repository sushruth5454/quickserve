import unittest

import supabase_prod_guard as guard

PROD = "wmeqpfcaeamweizhkkxq"
DEMO = guard.DEMO_PROJECT_REF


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


class ProductionSqlTests(unittest.TestCase):
    def test_app_config_reset_turns_demo_flags_off_and_does_not_touch_seed_data(self):
        self.assertIn("'{\"is_demo_project\": false}'", guard.PRODUCTION_APP_CONFIG_SQL)
        self.assertIn("'{\"enabled\": false, \"provider_ids\": []}'", guard.PRODUCTION_APP_CONFIG_SQL)
        self.assertNotIn("seed", guard.PRODUCTION_APP_CONFIG_SQL.lower())


if __name__ == "__main__":
    unittest.main()
