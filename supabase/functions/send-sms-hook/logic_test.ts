import { assert, assertEquals } from "jsr:@std/assert@1";
import { maskMobile, msg91ConfigFromEnv, parseHookPayload, sendMsg91Otp, verifyStandardWebhook } from "./logic.ts";

const KEY_BYTES = new Uint8Array(32).map((_, i) => i + 1);
const KEY_B64 = btoa(String.fromCharCode(...KEY_BYTES));
const SECRET = `v1,whsec_${KEY_B64}`;
const NOW = 1_800_000_000;
const BODY = JSON.stringify({ user: { phone: "+919876543210" }, sms: { otp: "123456" } });

async function signedHeaders(body: string, id = "msg_1", ts = NOW, keyB64 = KEY_B64): Promise<Headers> {
  const keyBytes = Uint8Array.from(atob(keyB64), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes.buffer as ArrayBuffer,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${id}.${ts}.${body}`));
  const sig = btoa(String.fromCharCode(...new Uint8Array(mac)));
  return new Headers({ "webhook-id": id, "webhook-timestamp": String(ts), "webhook-signature": `v1,${sig}` });
}

Deno.test("standard webhook signature accepts a valid request and rejects tamper, stale and wrong-key requests", async () => {
  const headers = await signedHeaders(BODY);
  assert(await verifyStandardWebhook(headers, BODY, SECRET, NOW));
  assertEquals(await verifyStandardWebhook(headers, BODY.replace("123456", "654321"), SECRET, NOW), false);
  assertEquals(await verifyStandardWebhook(headers, BODY, SECRET, NOW + 301), false);
  const wrongKey = btoa(String.fromCharCode(...new Uint8Array(32).fill(9)));
  assertEquals(await verifyStandardWebhook(await signedHeaders(BODY, "msg_2", NOW, wrongKey), BODY, SECRET, NOW), false);
  assertEquals(await verifyStandardWebhook(new Headers(), BODY, SECRET, NOW), false);
});

Deno.test("hook payload is normalised to digits and rejects malformed phone or otp", () => {
  assertEquals(parseHookPayload(BODY), { mobile: "919876543210", otp: "123456" });
  assertEquals(parseHookPayload(JSON.stringify({ user: { phone: "12" }, sms: { otp: "123456" } })), null);
  assertEquals(parseHookPayload(JSON.stringify({ user: { phone: "+919876543210" }, sms: { otp: "abc" } })), null);
  assertEquals(parseHookPayload("not json"), null);
  assertEquals(maskMobile("919876543210"), "***3210");
});

Deno.test("MSG91 stays inert unless the provider is msg91 and both secrets exist", () => {
  const env = (vars: Record<string, string>) => ({ get: (k: string) => vars[k] });
  assertEquals(msg91ConfigFromEnv(env({ SMS_PROVIDER: "twilio", MSG91_AUTH_KEY: "k", MSG91_TEMPLATE_ID: "t" })), null);
  assertEquals(msg91ConfigFromEnv(env({ SMS_PROVIDER: "msg91", MSG91_AUTH_KEY: "k" })), null);
  assertEquals(
    msg91ConfigFromEnv(env({ SMS_PROVIDER: "msg91", MSG91_AUTH_KEY: "k", MSG91_TEMPLATE_ID: "t" })),
    { authKey: "k", templateId: "t", senderId: undefined },
  );
});

Deno.test("MSG91 send retries a 5xx once, then succeeds with the auth key header and no OTP in the error path", async () => {
  const calls: { url: string; authkey: string | null }[] = [];
  let attempt = 0;
  const fetchImpl = (async (url: URL | string, init?: RequestInit) => {
    calls.push({ url: String(url), authkey: new Headers(init?.headers).get("authkey") });
    attempt++;
    return attempt === 1
      ? new Response("down", { status: 503 })
      : new Response(JSON.stringify({ type: "success" }), { status: 200 });
  }) as typeof fetch;

  const result = await sendMsg91Otp(
    { authKey: "auth-x", templateId: "tpl-1", senderId: "OORVAA" },
    { mobile: "919876543210", otp: "123456" },
    { fetchImpl, timeoutMs: 500 },
  );
  assertEquals(result, { ok: true, status: 200, reason: "sent" });
  assertEquals(calls.length, 2);
  assertEquals(calls[1].authkey, "auth-x");
  const sent = new URL(calls[1].url);
  assertEquals(sent.searchParams.get("template_id"), "tpl-1");
  assertEquals(sent.searchParams.get("mobile"), "919876543210");
  assertEquals(sent.searchParams.get("sender"), "OORVAA");
});

Deno.test("MSG91 send does not retry a 4xx and reports a network failure without echoing the OTP", async () => {
  let calls = 0;
  const reject = (async () => {
    calls++;
    return new Response(JSON.stringify({ type: "error", message: "bad key" }), { status: 401 });
  }) as typeof fetch;
  const rejected = await sendMsg91Otp(
    { authKey: "bad", templateId: "t" },
    { mobile: "919876543210", otp: "123456" },
    { fetchImpl: reject },
  );
  assertEquals(rejected.ok, false);
  assertEquals(calls, 1);

  const offline = (async () => {
    throw new TypeError("error sending request for url (https://x?otp=123456)");
  }) as typeof fetch;
  const failed = await sendMsg91Otp(
    { authKey: "k", templateId: "t" },
    { mobile: "919876543210", otp: "123456" },
    { fetchImpl: offline, attempts: 2 },
  );
  assertEquals(failed, { ok: false, status: 503, reason: "network" });
});
