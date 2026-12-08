#!/usr/bin/env python3
"""Unit tests for scripts/ci/e2e-test-otp.py (no network)."""
import importlib.util
from pathlib import Path

SPEC = importlib.util.spec_from_file_location(
    "e2e_test_otp", Path(__file__).with_name("e2e-test-otp.py")
)
helper = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(helper)

E2E = "919000001001"
DEMO = "nipzptvvtfkusjxigsey"
PROD = "wmeqpfcaeamweizhkkxq"
EXISTING = "919999999999=123456,919000000101=123456,919000000301=123456"


def expect_failure(callable_, *args):
    try:
        callable_(*args)
    except ValueError:
        return
    raise AssertionError(f"{callable_.__name__} accepted unsafe input")


def test_merge_preserves_existing_entries_and_appends_e2e():
    merged, changed = helper.merge_test_otp(EXISTING, E2E)
    assert changed is True
    assert merged == EXISTING + f",{E2E}=123456", merged


def test_merge_is_idempotent_when_mapping_already_present():
    once, _ = helper.merge_test_otp(EXISTING, E2E)
    twice, changed = helper.merge_test_otp(once, E2E)
    assert changed is False
    assert twice == once


def test_merge_keeps_owner_and_other_entries_verbatim_when_fixing_e2e_code():
    current = f"{E2E}=000000,{EXISTING}"
    merged, changed = helper.merge_test_otp(current, E2E)
    assert changed is True
    assert merged == f"{E2E}=123456,{EXISTING}", merged


def test_merge_rejects_malformed_existing_entries():
    expect_failure(helper.merge_test_otp, "919000000101123456", E2E)
    expect_failure(helper.merge_test_otp, "919000000101=", E2E)


def test_guard_refuses_production_unknown_and_disabled_targets():
    helper.guard_target("1", DEMO, PROD)
    expect_failure(helper.guard_target, "1", PROD, PROD)
    expect_failure(helper.guard_target, "1", "abcdefghijklmnopqrst", PROD)
    expect_failure(helper.guard_target, "", DEMO, PROD)
    expect_failure(helper.guard_target, "1", "", PROD)


def test_guard_refuses_owner_and_non_synthetic_phones():
    helper.guard_e2e_phone(E2E)
    expect_failure(helper.guard_e2e_phone, "919999999999")
    expect_failure(helper.guard_e2e_phone, "919876543210")


def test_normalize_phone_accepts_ten_digit_and_prefixed_forms():
    assert helper.normalize_phone("+91 90000 01001") == E2E
    assert helper.normalize_phone("9000001001") == E2E
    expect_failure(helper.normalize_phone, "12345")


class FakeClient:
    """Simulates Auth config; returns stale config for the first `lag` reads after a PATCH."""

    def __init__(self, value, lag=0):
        self.value = value
        self.lag = lag
        self.patches = []
        self.pending = None
        self.reads = 0

    def get_auth_config(self):
        self.reads += 1
        if self.pending is not None:
            if self.lag > 0:
                self.lag -= 1
            else:
                self.value, self.pending = self.pending, None
        return {"sms_test_otp": self.value}

    def patch_sms_test_otp(self, value):
        self.patches.append(value)
        self.pending = value


def test_ensure_patches_once_and_waits_for_delayed_read_back():
    client = FakeClient(EXISTING, lag=2)
    changed, reads = helper.ensure(client, E2E, sleep=lambda _: None, attempts=5, delay=0)
    assert changed is True and reads == 3, (changed, reads)
    assert len(client.patches) == 1
    assert helper.mapping_contains(client.value, E2E)
    assert client.value.startswith(EXISTING)


def test_ensure_is_a_no_op_when_already_configured():
    client = FakeClient(f"{EXISTING},{E2E}=123456")
    assert helper.ensure(client, E2E, sleep=lambda _: None, attempts=1, delay=0) == (False, 0)
    assert client.patches == []


def test_ensure_fails_when_mapping_never_persists():
    client = FakeClient(EXISTING, lag=99)
    try:
        helper.ensure(client, E2E, sleep=lambda _: None, attempts=3, delay=0)
    except SystemExit as error:
        assert "not persisted" in str(error)
        return
    raise AssertionError("ensure accepted a mapping that never persisted")


if __name__ == "__main__":
    test_merge_preserves_existing_entries_and_appends_e2e()
    test_merge_is_idempotent_when_mapping_already_present()
    test_merge_keeps_owner_and_other_entries_verbatim_when_fixing_e2e_code()
    test_merge_rejects_malformed_existing_entries()
    test_guard_refuses_production_unknown_and_disabled_targets()
    test_guard_refuses_owner_and_non_synthetic_phones()
    test_normalize_phone_accepts_ten_digit_and_prefixed_forms()
    test_ensure_patches_once_and_waits_for_delayed_read_back()
    test_ensure_is_a_no_op_when_already_configured()
    test_ensure_fails_when_mapping_never_persists()
    print("e2e-test-otp: merge, guard, and read-back tests passed")
