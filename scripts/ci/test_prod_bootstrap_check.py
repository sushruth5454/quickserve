import os
import unittest
from unittest import mock

import prod_bootstrap_check as check
import supabase_prod_guard as guard

ALL_ROLES = ["anon", "authenticated", "service_role"]


class DefaultAclAndRlsTests(unittest.TestCase):
    def test_missing_service_role_default_privilege_fails(self):
        status, _ = check.check_default_acl(["anon", "authenticated"])
        self.assertEqual(status, check.FAIL)

    def test_all_default_privileges_pass(self):
        status, _ = check.check_default_acl(ALL_ROLES)
        self.assertEqual(status, check.PASS)

    def test_table_without_rls_is_warning_before_deploy_and_failure_after(self):
        self.assertEqual(check.check_rls(2, 112, "pre")[0], check.WARN)
        self.assertEqual(check.check_rls(2, 112, "post")[0], check.FAIL)

    def test_no_public_tables_after_deploy_fails(self):
        self.assertEqual(check.check_rls(0, 0, "post")[0], check.FAIL)
        self.assertEqual(check.check_rls(0, 0, "pre")[0], check.PASS)

    def test_all_tables_with_rls_pass(self):
        self.assertEqual(check.check_rls(0, 112, "post")[0], check.PASS)


class ProjectSettingTests(unittest.TestCase):
    def test_region_must_be_mumbai(self):
        self.assertEqual(check.check_region({"region": "ap-northeast-1"})[0], check.FAIL)
        self.assertEqual(check.check_region({"region": "ap-south-1"})[0], check.PASS)

    def test_data_api_must_expose_public(self):
        self.assertEqual(check.check_postgrest({"db_schema": "graphql_public"})[0], check.FAIL)
        self.assertEqual(check.check_postgrest({"db_schema": "public, graphql_public"})[0], check.PASS)

    def test_extensions_warn_before_deploy_and_fail_after(self):
        self.assertEqual(check.check_extensions(["pg_net"], "pre")[0], check.WARN)
        self.assertEqual(check.check_extensions(["pg_net"], "post")[0], check.FAIL)
        self.assertEqual(check.check_extensions(["pg_cron", "pg_net"], "post")[0], check.PASS)


class AuthTests(unittest.TestCase):
    def test_test_otp_mapping_fails(self):
        status, _ = check.check_auth({"sms_test_otp": "+10000000000:123456"}, "post")
        self.assertEqual(status, check.FAIL)

    def test_rate_limit_mismatch_warns(self):
        config = {"rate_limit_otp": 30, "rate_limit_sms_sent": 5}
        self.assertEqual(check.check_auth(config, "post")[0], check.WARN)

    def test_clean_auth_passes(self):
        config = {"rate_limit_otp": 30, "rate_limit_sms_sent": 30, "sms_test_otp": ""}
        self.assertEqual(check.check_auth(config, "post")[0], check.PASS)


class SummaryAndEntryTests(unittest.TestCase):
    def test_any_failure_sets_exit_code(self):
        _, code = check.summarise([("a", check.PASS, ""), ("b", check.FAIL, "")])
        self.assertEqual(code, 1)

    def test_warnings_do_not_fail(self):
        _, code = check.summarise([("a", check.PASS, ""), ("b", check.WARN, "")])
        self.assertEqual(code, 0)

    def test_main_refuses_when_production_ref_is_unset(self):
        env = {"SUPABASE_ACCESS_TOKEN": "t", "PROJECT_REF": "wmeqpfcaeamweizhkkxq"}
        with mock.patch.dict(os.environ, env, clear=True):
            with self.assertRaises(guard.GuardError):
                check.main(["prod_bootstrap_check.py", "--phase", "pre"])


class ReplayFakeExecutor:
    """Answers each query by a fragment of its SQL; unmatched queries return no rows."""

    def __init__(self, answers):
        self.answers = answers

    def execute(self, sql):
        raise AssertionError("bootstrap checks must be read-only")

    def query(self, sql):
        for fragment, value in self.answers.items():
            if fragment in sql:
                if isinstance(value, Exception):
                    raise value
                return value
        return []


GOOD_REPLAY = {
    "from public.categories": [{"n": 12}],
    "from public.feature_flags": [{"key": key} for key in check.REQUIRED_OORVA_FLAGS],
    "demo_flag_off": [{"demo_flag_off": True, "demo_payments_off": True}],
    "auth.users": [{"users": 0, "providers": 0, "bookings": 0}],
    "as installed": [{"installed": True}],
    "cron.job": [{"n": 3}],
}


def _replay_rows(answers):
    return {name: (status, detail) for name, status, detail in check.run_replay_checks(ReplayFakeExecutor(answers))}


class ReplayChecksTests(unittest.TestCase):
    def test_clean_blank_replay_passes_every_check(self):
        statuses = {status for status, _ in _replay_rows(GOOD_REPLAY).values()}
        self.assertEqual(statuses, {check.PASS})

    def test_missing_oorva_switch_fails_and_names_only_the_key(self):
        answers = dict(GOOD_REPLAY, **{"from public.feature_flags": [{"key": "oorva_brand"}]})
        status, detail = _replay_rows(answers)["Oorva switches default ON"]
        self.assertEqual(status, check.FAIL)
        self.assertIn("oorva_catalogue_grid_ux", detail)

    def test_demo_rows_fail_the_empty_data_check(self):
        answers = dict(GOOD_REPLAY, **{"auth.users": [{"users": 1, "providers": 0, "bookings": 0}]})
        status, _ = _replay_rows(answers)["No demo data (auth.users, providers, bookings)"]
        self.assertEqual(status, check.FAIL)

    def test_query_error_becomes_a_failed_row_not_a_crash(self):
        answers = dict(GOOD_REPLAY, **{"from public.categories": guard.GuardError("statement failed (SQLSTATE 42P01)")})
        status, _ = _replay_rows(answers)["Categories seeded by migrations"]
        self.assertEqual(status, check.FAIL)

    def test_cron_check_is_informational_when_pg_cron_absent(self):
        answers = dict(GOOD_REPLAY, **{"as installed": [{"installed": False}]})
        status, _ = _replay_rows(answers)["Cron jobs registered"]
        self.assertEqual(status, check.INFO)


class DbChecksTests(unittest.TestCase):
    def _answers(self, without_rls):
        return {
            "extname in": [{"extname": "pg_cron"}, {"extname": "pg_net"}],
            "pg_default_acl": [{"grantee": role} for role in ALL_ROLES],
            "pg_class": [{"without_rls": without_rls, "total": 40}],
        }

    def test_clean_database_passes_extensions_acl_and_rls(self):
        rows = check.run_db_checks(ReplayFakeExecutor(self._answers(0)), "post")
        self.assertEqual({status for _, status, _ in rows}, {check.PASS})

    def test_public_table_without_rls_fails_after_deploy(self):
        rows = check.run_db_checks(ReplayFakeExecutor(self._answers(1)), "post")
        statuses = {name: status for name, status, _ in rows}
        self.assertEqual(statuses["Auto-RLS (every public table)"], check.FAIL)


if __name__ == "__main__":
    unittest.main()
