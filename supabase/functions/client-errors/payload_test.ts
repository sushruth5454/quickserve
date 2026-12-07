import { assertEquals } from "jsr:@std/assert@1";
import { parseClientErrorPayload, redact } from "./payload.ts";

const event = {
  fingerprint: "a1b2c3d4e5f60718",
  error_name: "TypeError",
  message: "Cannot read property 'x' of undefined",
  stack: "TypeError at Booking (app/booking.tsx:10)",
  route: "/booking/123?phone=9876543210#step",
  source: "global",
  app_version: "1.4.2",
  build: "142",
  runtime_version: "1.4.0",
  platform: "android",
  os_version: "14",
  channel: "production",
  install_id: "install-abcdef12",
  user_id: "7d3b1f2a-9c4e-4b8a-8f1d-2e6a5c9b0d11",
  flags: ["client_error_reporting", "Bad Flag!"],
  occurrences: 3,
};

Deno.test("redact removes personal identifiers but keeps Razorpay ids", () => {
  assertEquals(redact("mail asha.k@example.com"), "mail [email]");
  assertEquals(redact("upi asha@okicici"), "upi [upi]");
  assertEquals(redact("card 4111111111111111"), "card [number]");
  assertEquals(redact("card 4111 1111 1111 1111"), "card [number]");
  assertEquals(redact("card 4111-1111-1111-1111"), "card [number]");
  assertEquals(redact("call +91 98765 43210"), "call [phone]");
  assertEquals(redact("phone 9876543210 ok"), "phone [phone] ok");
  assertEquals(redact("bearer abc.def"), "Bearer [token]");
  assertEquals(redact("order_Nabc123XYZ pay_Qwe987"), "order_Nabc123XYZ pay_Qwe987");
});

Deno.test("ignores any user_id sent in the body", () => {
  const result = parseClientErrorPayload({
    events: [event, { ...event, user_id: "not-a-uuid" }, { ...event, user_id: "7d3b1f2a-9c4e-4b8a-8f1d-2e6a5c9b0d11" }],
  });
  assertEquals(result.ok, true);
  if (!result.ok) return;
  assertEquals(result.rows[0].route, "/booking/123");
  assertEquals(result.rows[0].flags, ["client_error_reporting"]);
  assertEquals(result.rows[0].occurrences, 3);
  for (const row of result.rows) assertEquals("user_id" in row, false);
});

Deno.test("scrubs phone numbers from message and stack before storage", () => {
  const result = parseClientErrorPayload({
    events: [{ ...event, message: "Failed for 9876543210", stack: "email a@b.co" }],
  });
  assertEquals(result.ok && result.rows[0].message, "Failed for [phone]");
  assertEquals(result.ok && result.rows[0].stack, "email [email]");
});

Deno.test("rejects empty, oversized and malformed batches", () => {
  assertEquals(parseClientErrorPayload({ events: [] }).ok, false);
  assertEquals(parseClientErrorPayload({ events: Array(21).fill(event) }).ok, false);
  assertEquals(parseClientErrorPayload({ events: [{ ...event, fingerprint: "bad fp!" }] }).ok, false);
  assertEquals(parseClientErrorPayload({ events: [{ ...event, platform: "tv" }] }).ok, false);
  assertEquals(parseClientErrorPayload({ events: [{ ...event, occurrences: 5000 }] }).ok, false);
  assertEquals(parseClientErrorPayload(null).ok, false);
});
