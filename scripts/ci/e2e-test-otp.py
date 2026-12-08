#!/usr/bin/env python3
"""Ensure the dedicated E2E customer's test OTP is in the DEMO project's sms_test_otp list.

Merges one synthetic E2E phone into the existing mapping without removing or rewriting other
entries, and PATCHes only sms_test_otp when the mapping changes. DEMO-only and fail-closed.
Never prints phone numbers, OTP codes, or Auth config values.
"""
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request

API_BASE = os.environ.get("SUPABASE_MGMT_URL", "https://api.supabase.com")
DEMO_PROJECT_REF = "nipzptvvtfkusjxigsey"
OWNER_PHONE = "919999999999"
# Reserved synthetic range used by repo test fixtures (91900000xxxx); real people never use it.
SYNTHETIC_PHONE = re.compile(r"91900000\d{4}")
TEST_OTP = "123456"
READBACK_ATTEMPTS = int(os.environ.get("E2E_TEST_OTP_READBACK_ATTEMPTS", "12"))
READBACK_DELAY_SECONDS = float(os.environ.get("E2E_TEST_OTP_READBACK_DELAY_SECONDS", "5"))


def fail(message):
    sys.exit(f"e2e-test-otp: {message}")


def normalize_phone(raw):
    digits = re.sub(r"[\s()+-]", "", raw or "")
    if len(digits) == 10:
        digits = "91" + digits
    if not re.fullmatch(r"91[6-9]\d{9}", digits):
        raise ValueError("phone must be a 10-digit Indian mobile or 91-prefixed number")
    return digits


def guard_target(demo_flag, project_ref, production_ref):
    """Allow changes only on the DEMO project; refuse production or any unknown ref."""
    if demo_flag != "1":
        raise ValueError("refusing to change Auth settings unless DEMO_PROJECT=1")
    if not project_ref:
        raise ValueError("PROJECT_REF is required")
    if production_ref and project_ref == production_ref:
        raise ValueError("refusing to change the production Auth project")
    if project_ref != DEMO_PROJECT_REF:
        raise ValueError("refusing to change an Auth project that is not the DEMO project")


def guard_e2e_phone(phone):
    if phone == OWNER_PHONE:
        raise ValueError("the owner's demo account must never be used for automation")
    if not SYNTHETIC_PHONE.fullmatch(phone):
        raise ValueError("E2E test phone must be in the reserved synthetic range")


def parse_entries(value):
    """Split sms_test_otp into (phone_digits, code, original_entry); reject malformed entries."""
    parsed = []
    for raw_entry in (value or "").split(","):
        entry = raw_entry.strip()
        if not entry:
            continue
        entry_phone, separator, code = entry.partition("=")
        digits = re.sub(r"\D", "", entry_phone)
        if not separator or not digits or not code.strip():
            raise ValueError("Auth sms_test_otp contains a malformed entry")
        parsed.append((digits, code.strip(), entry))
    return parsed


def merge_test_otp(current_value, phone, code=TEST_OTP):
    """Return (new_value, changed). Other entries are kept verbatim and in order."""
    entries = parse_entries(current_value)
    merged = []
    found = False
    changed = False
    for digits, existing_code, original in entries:
        if digits == phone:
            found = True
            if existing_code == code:
                merged.append(original)
            else:
                merged.append(f"{phone}={code}")
                changed = True
        else:
            merged.append(original)
    if not found:
        merged.append(f"{phone}={code}")
        changed = True
    return ",".join(merged), changed


def mapping_contains(value, phone, code=TEST_OTP):
    return any(digits == phone and existing == code for digits, existing, _ in parse_entries(value))


class ManagementClient:
    def __init__(self, token, project_ref):
        self.token = token
        self.project_ref = project_ref

    def get_auth_config(self):
        return self._request("GET", "config/auth")

    def patch_sms_test_otp(self, value):
        return self._request("PATCH", "config/auth", {"sms_test_otp": value})

    def _request(self, method, path, body=None):
        payload = None if body is None else json.dumps(body).encode()
        request = urllib.request.Request(
            f"{API_BASE}/v1/projects/{self.project_ref}/{path}",
            data=payload,
            headers={
                "Authorization": f"Bearer {self.token}",
                "Content-Type": "application/json",
                "User-Agent": "quickserve-e2e-test-otp",
            },
            method=method,
        )
        try:
            with urllib.request.urlopen(request, timeout=60) as response:
                result = response.read().decode()
        except urllib.error.HTTPError as error:
            fail(f"{method} {path} failed (HTTP {error.code})")
        config = json.loads(result) if result.strip() else {}
        if method == "GET" and (not isinstance(config, dict) or not isinstance(config.get("sms_test_otp"), str)):
            fail("Auth config does not contain a string sms_test_otp setting")
        return config


def ensure(client, phone, sleep=time.sleep, attempts=READBACK_ATTEMPTS, delay=READBACK_DELAY_SECONDS):
    """Merge the E2E mapping if missing and read it back. Returns (changed, read_backs)."""
    config = client.get_auth_config()
    new_value, changed = merge_test_otp(config["sms_test_otp"], phone)
    if not changed:
        return False, 0
    client.patch_sms_test_otp(new_value)
    for read in range(1, attempts + 1):
        if mapping_contains(client.get_auth_config()["sms_test_otp"], phone):
            return True, read
        if read < attempts:
            sleep(delay)
    fail("E2E test OTP mapping was not persisted after read-back")


def main():
    try:
        guard_target(
            os.environ.get("DEMO_PROJECT", ""),
            os.environ.get("PROJECT_REF", ""),
            os.environ.get("PRODUCTION_PROJECT_REF", ""),
        )
        phone = normalize_phone(os.environ.get("E2E_TEST_OTP_PHONE", ""))
        guard_e2e_phone(phone)
    except ValueError as error:
        fail(str(error))
    token = os.environ.get("SUPABASE_ACCESS_TOKEN")
    if not token:
        fail("SUPABASE_ACCESS_TOKEN is required")
    changed, reads = ensure(ManagementClient(token, os.environ["PROJECT_REF"]), phone)
    if changed:
        print(f"e2e-test-otp: E2E customer test OTP added to DEMO sms_test_otp (read-back {reads})")
    else:
        print("e2e-test-otp: E2E customer test OTP already present in DEMO sms_test_otp; no change")


if __name__ == "__main__":
    if len(sys.argv) != 2 or sys.argv[1] != "ensure":
        sys.exit("usage: e2e-test-otp.py ensure")
    main()
