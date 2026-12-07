import { assertEquals, assertStrictEquals } from "jsr:@std/assert@1";
import {
  checkRateLimit,
  rateLimitKey,
  resolveRateLimitConfig,
  retryAfterSeconds,
  type RateLimitDeps,
} from "./rate-limit.ts";

function request(headers: Record<string, string> = {}): Request {
  return new Request("https://example.test/fn", { method: "POST", headers });
}

function fakeDeps(overrides: Partial<RateLimitDeps> & { calls?: unknown[][] } = {}): RateLimitDeps {
  const calls = overrides.calls ?? [];
  return {
    isEnabled: overrides.isEnabled ?? (async () => true),
    loadOverrides: overrides.loadOverrides ?? (async () => null),
    consume: overrides.consume ?? (async (...args) => {
      calls.push(args);
      return true;
    }),
  };
}

Deno.test("allowed requests return null and consume the configured limit", async () => {
  const calls: unknown[][] = [];
  const result = await checkRateLimit(fakeDeps({ calls }), "create_payment", "u1", request(), 0);
  assertStrictEquals(result, null);
  assertEquals(calls, [["create_payment:user:u1", 10, 60]]);
});

Deno.test("over-limit requests return 429 with Retry-After until the window resets", async () => {
  const deps = fakeDeps({ consume: async () => false });
  // 1_000_000_000 s is 1_000_000_000 % 60 = 40, so 20 s remain in the window.
  const response = await checkRateLimit(deps, "ai_assistant", "u1", request(), 1_000_000_000_000);
  assertEquals(response?.status, 429);
  assertEquals(response?.headers.get("Retry-After"), "20");
  assertEquals(await response?.json(), { error: "rate_limited", retry_after: 20 });
});

Deno.test("unauthenticated callers are keyed by first forwarded IP hop", () => {
  const key = rateLimitKey("verify_payment", null, request({ "x-forwarded-for": "203.0.113.7, 10.0.0.1" }));
  assertEquals(key, "verify_payment:ip:203.0.113.7");
  assertEquals(
    rateLimitKey("verify_payment", "u9", request({ "x-forwarded-for": "203.0.113.7" })),
    "verify_payment:user:u9",
  );
});

Deno.test("kill switch OFF skips the limiter entirely", async () => {
  const calls: unknown[][] = [];
  const result = await checkRateLimit(
    fakeDeps({ calls, isEnabled: async () => false }),
    "places",
    "u1",
    request(),
    0,
  );
  assertStrictEquals(result, null);
  assertEquals(calls.length, 0);
});

Deno.test("RPC errors fail open and invalid overrides fall back to defaults", async () => {
  const failing = await checkRateLimit(
    fakeDeps({ consume: async () => {
      throw new Error("db down");
    } }),
    "places",
    "u1",
    request(),
    0,
  );
  assertStrictEquals(failing, null);

  assertEquals(resolveRateLimitConfig("places", { places: { limit: 0, window_seconds: 60 } }), {
    limit: 60,
    window_seconds: 60,
  });
  assertEquals(resolveRateLimitConfig("places", { places: { limit: 5, window_seconds: 30 } }), {
    limit: 5,
    window_seconds: 30,
  });
});

Deno.test("retry-after is always between 1 and the window length", () => {
  assertEquals(retryAfterSeconds(60, 0), 60);
  assertEquals(retryAfterSeconds(60, 59_000), 1);
  assertEquals(retryAfterSeconds(60, 60_000), 60);
});
