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


if __name__ == "__main__":
    unittest.main()
