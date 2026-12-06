#!/usr/bin/env python3
"""Verify guest OTP preparation accepts equivalent Auth expiry timestamp formats."""
import importlib.util
import json
import os
import tempfile
from pathlib import Path


HELPER = Path(__file__).with_name("e2e-guest-otp.py")
ORIGINAL_CONFIG = {
    "sms_test_otp": "919999999999=123456",
    "sms_test_otp_valid_until": "2099-12-31T23:59:59Z",
}


def load_helper(state_path):
    os.environ.update({
        "DEMO_PROJECT": "1",
        "SUPABASE_ACCESS_TOKEN": "local",
        "PROJECT_REF": "local",
        "GUEST_E2E_PHONE": "9000000999",
        "GUEST_OTP_STATE": str(state_path),
        "GUEST_OTP_READBACK_ATTEMPTS": "3",
        "GUEST_OTP_READBACK_DELAY_SECONDS": "0",
    })
    spec = importlib.util.spec_from_file_location("guest_otp_helper", HELPER)
    if spec is None or spec.loader is None:
        raise AssertionError("Could not load guest OTP helper")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_expiry_parser_normalizes_equivalent_timestamps():
    with tempfile.TemporaryDirectory() as temp_dir:
        helper = load_helper(Path(temp_dir) / "snapshot.json")
        utc_z = helper.parse_auth_expiry("2030-01-02T03:04:05Z")
        utc_offset = helper.parse_auth_expiry("2030-01-02T03:04:05.000+00:00")
        other_offset = helper.parse_auth_expiry("2030-01-02T05:04:05+02:00")
        assert utc_z is not None
        assert utc_z == utc_offset == other_offset
        assert helper.parse_auth_expiry("2030-01-02T03:04:05") is None
        assert helper.parse_auth_expiry("not-a-timestamp") is None


def test_prepare_accepts_normalized_expiry_readback():
    with tempfile.TemporaryDirectory() as temp_dir:
        helper = load_helper(Path(temp_dir) / "snapshot.json")
        current_config = ORIGINAL_CONFIG.copy()

        def request_json(method, path, body=None):
            if method == "GET":
                return current_config.copy()
            current_config.update(body)
            expiry = current_config["sms_test_otp_valid_until"]
            current_config["sms_test_otp_valid_until"] = expiry.replace("Z", "+00:00")
            return {}

        helper.request_json = request_json
        helper.reset_test_user = lambda: None
        helper.prepare()
        entries = [entry.strip() for entry in current_config["sms_test_otp"].split(",") if entry.strip()]
        guest_mapping_configured = any(
            helper.normalized_role_phone(entry.partition("=")[0]) == "919000000999"
            and entry.partition("=")[2].strip() == helper.TEST_OTP
            for entry in entries
        )
        assert guest_mapping_configured, json.dumps({
            "guest_mapping_configured": guest_mapping_configured,
            "entry_count": len(entries),
        }, sort_keys=True)


def guest_mapping_in(helper, config):
    return any(
        helper.normalized_role_phone(entry.partition("=")[0]) == "919000000999"
        and entry.partition("=")[2].strip() == helper.TEST_OTP
        for entry in config["sms_test_otp"].split(",") if entry.strip()
    )


def test_prepare_waits_for_delayed_auth_readback():
    """Auth applies PATCHes asynchronously: the first GETs may still return the old settings."""
    with tempfile.TemporaryDirectory() as temp_dir:
        helper = load_helper(Path(temp_dir) / "snapshot.json")
        applied = ORIGINAL_CONFIG.copy()
        stale_reads = {"left": 0}
        calls = []

        def request_json(method, path, body=None):
            calls.append(method)
            if method == "GET":
                if stale_reads["left"] > 0:
                    stale_reads["left"] -= 1
                    return ORIGINAL_CONFIG.copy()
                return applied.copy()
            applied.update(body)
            stale_reads["left"] = 2
            return {}

        helper.request_json = request_json
        helper.reset_test_user = lambda: None
        helper.prepare()
        assert guest_mapping_in(helper, applied)
        assert calls.count("PATCH") == 1, calls


def test_prepare_fails_and_restores_when_auth_never_applies():
    with tempfile.TemporaryDirectory() as temp_dir:
        helper = load_helper(Path(temp_dir) / "snapshot.json")
        patches = []

        def request_json(method, path, body=None):
            if method == "GET":
                return ORIGINAL_CONFIG.copy()
            patches.append(dict(body))
            return {}

        helper.request_json = request_json
        helper.reset_test_user = lambda: None
        try:
            helper.prepare()
        except SystemExit as error:
            assert "was not persisted" in str(error), error
        else:
            raise AssertionError("prepare must fail when the temporary OTP never appears")
        # Two sends of the temporary mapping, then the original settings are put back.
        assert len(patches) == 3, patches
        assert patches[-1] == ORIGINAL_CONFIG, patches[-1]


def test_verify_waits_for_delayed_restore_readback():
    with tempfile.TemporaryDirectory() as temp_dir:
        state_path = Path(temp_dir) / "snapshot.json"
        helper = load_helper(state_path)
        state_path.write_text(json.dumps(ORIGINAL_CONFIG), encoding="utf-8")
        temporary = {
            "sms_test_otp": "919999999999=123456,919000000999=123456",
            "sms_test_otp_valid_until": "2030-01-01T00:00:00Z",
        }
        reads = {"count": 0}

        def request_json(method, path, body=None):
            assert method == "GET"
            reads["count"] += 1
            return temporary.copy() if reads["count"] < 3 else ORIGINAL_CONFIG.copy()

        helper.request_json = request_json
        helper.verify()
        assert reads["count"] == 3, reads


if __name__ == "__main__":
    test_expiry_parser_normalizes_equivalent_timestamps()
    test_prepare_accepts_normalized_expiry_readback()
    test_prepare_waits_for_delayed_auth_readback()
    test_prepare_fails_and_restores_when_auth_never_applies()
    test_verify_waits_for_delayed_restore_readback()
    print("guest-otp: expiry normalization and read-back tests passed")
