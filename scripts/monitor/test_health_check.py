import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import health_check as hc  # noqa: E402

CFG_LATENCY = {"p95_ms_max": 1500, "http_5xx_or_timeout_max": 0}
CFG_EDGE = {"http_5xx_or_timeout_max": 0}
CFG_DB = {
    "connections_pct_max": 80,
    "long_query_seconds": 60,
    "long_queries_max": 0,
    "deadlock_increase_max": 5,
}
CFG_LOGS = {"edge_5xx_max": 10}


class PercentileAndDeadlockTests(unittest.TestCase):
    def test_percentile_uses_nearest_rank(self):
        values = list(range(100, 1100, 100))
        self.assertEqual(hc.percentile(values, 50), 500)
        self.assertEqual(hc.percentile(values, 95), 1000)
        self.assertEqual(hc.percentile([42], 95), 42)

    def test_deadlock_delta_is_zero_on_first_run_and_after_counter_reset(self):
        self.assertEqual(hc.deadlock_delta(None, 50), 0)
        self.assertEqual(hc.deadlock_delta(100, 3), 0)
        self.assertEqual(hc.deadlock_delta(10, 17), 7)


class LatencyAndEdgeTests(unittest.TestCase):
    def test_latency_breaches_on_slow_p95(self):
        result = hc.latency_check([200] * 9 + [2000], 0, CFG_LATENCY)
        self.assertTrue(result["breached"])

    def test_latency_breaches_on_any_5xx_or_timeout(self):
        result = hc.latency_check([200] * 10, 1, CFG_LATENCY)
        self.assertTrue(result["breached"])

    def test_latency_ok_when_fast_and_no_failures(self):
        self.assertFalse(hc.latency_check([200] * 10, 0, CFG_LATENCY)["breached"])

    def test_edge_counts_timeouts_and_5xx_as_failing(self):
        result = hc.edge_check({"ai-assistant": 200, "places": 503, "create-payment": None}, CFG_EDGE)
        self.assertTrue(result["breached"])
        self.assertIn("places=503", result["detail"])
        self.assertIn("create-payment=timeout", result["detail"])

    def test_edge_ok_for_4xx_responses(self):
        self.assertFalse(hc.edge_check({"ai-assistant": 401, "places": 204}, CFG_EDGE)["breached"])


class DatabaseAndLogsTests(unittest.TestCase):
    def test_db_connections_breach_at_threshold(self):
        metrics = {"connections": 48, "max_connections": 60, "deadlocks": 0, "long_queries": 0}
        checks, _ = hc.db_checks(metrics, CFG_DB, previous_deadlocks=0)
        by_name = {c["name"]: c for c in checks}
        self.assertTrue(by_name["db_connections"]["breached"])
        self.assertFalse(by_name["db_long_queries"]["breached"])

    def test_db_deadlock_increase_is_measured_against_previous_run(self):
        metrics = {"connections": 1, "max_connections": 60, "deadlocks": 20, "long_queries": 0}
        checks, deadlocks = hc.db_checks(metrics, CFG_DB, previous_deadlocks=10)
        by_name = {c["name"]: c for c in checks}
        self.assertEqual(deadlocks, 20)
        self.assertTrue(by_name["db_deadlocks"]["breached"])

    def test_logs_unavailable_is_not_a_breach(self):
        result = hc.logs_check("logs_edge", "Edge 5xx", None, 15, CFG_LOGS, "HTTP 400")
        self.assertTrue(result["unavailable"])
        self.assertFalse(result["breached"])
        self.assertEqual(hc.breaches([result]), [])

    def test_logs_breach_above_threshold(self):
        self.assertTrue(hc.logs_check("logs_edge", "Edge 5xx", 11, 15, CFG_LOGS)["breached"])
        self.assertFalse(hc.logs_check("logs_edge", "Edge 5xx", 10, 15, CFG_LOGS)["breached"])


class ClientErrorsTests(unittest.TestCase):
    CFG_CLIENT = {"window_minutes": 15, "events_max": 100, "new_fingerprints_max": 5}

    def test_client_errors_ok_within_thresholds(self):
        result = hc.client_errors_check({"events": 100, "new_fingerprints": 5}, self.CFG_CLIENT)
        self.assertFalse(result["breached"])

    def test_client_errors_breach_on_event_count(self):
        result = hc.client_errors_check({"events": 101, "new_fingerprints": 0}, self.CFG_CLIENT)
        self.assertTrue(result["breached"])

    def test_client_errors_breach_on_new_fingerprint_spike(self):
        result = hc.client_errors_check({"events": 3, "new_fingerprints": 6}, self.CFG_CLIENT)
        self.assertTrue(result["breached"])
        self.assertIn("6 new fingerprints", result["value"])

    def test_client_errors_sql_is_bounded_to_window(self):
        sql = hc.db_client_errors_sql(self.CFG_CLIENT)
        self.assertIn("interval '15 minutes'", sql)
        self.assertIn("public.client_error_events", sql)


class IssueDecisionTests(unittest.TestCase):
    def test_issue_action_matrix(self):
        self.assertEqual(hc.issue_action(False, True), "open")
        self.assertEqual(hc.issue_action(True, True), "update")
        self.assertEqual(hc.issue_action(True, False), "recover")
        self.assertEqual(hc.issue_action(False, False), "none")

    def test_issue_body_lists_only_breached_checks_and_marks_unavailable(self):
        breached = hc.check("db_connections", "DB connections", "50/60 (83%)", "alert at >= 80%", True)
        ok = hc.check("api_latency", "API latency", "p95 100 ms", "p95 <= 1500 ms", False)
        unavailable = hc.unavailable_check("logs_edge", "Edge 5xx", "logs unavailable (HTTP 400)")
        body = hc.render_issue_body([breached, ok, unavailable], "2026-01-01 00:00 UTC", "")
        self.assertIn("| DB connections | 50/60 (83%) | alert at >= 80% |", body)
        self.assertNotIn("| API latency |", body)
        self.assertIn("Checks unavailable this run (not counted as breaches)", body)


if __name__ == "__main__":
    unittest.main()
