import { assertEquals } from "jsr:@std/assert@1";
import { checkoutBrandDisplay } from "../../../web/checkout/brand-display.js";
import { paymentStatus } from "../../../web/checkout/payment-status.js";

const on = { oorva_brand: true, oorva_external_brand: true };

Deno.test("unbound checkout projection keeps gateway bytes and arbitrary incoming descriptions", () => {
  const desc = "Nearo · QS-FC000006 · Visit fee";
  for (const flags of [null, { oorva_brand: true, oorva_external_brand: false }, { oorva_brand: false, oorva_external_brand: true }]) {
    const display = checkoutBrandDisplay(desc, flags);
    assertEquals(display.gatewayDescription, desc);
    assertEquals(display.displayDescription, desc);
    assertEquals(display.heading, "QuickServe");
  }
  const display = checkoutBrandDisplay(desc, on, true);
  assertEquals(display.gatewayDescription, desc);
  assertEquals(display.displayDescription, "Oorva · QS-FC000006 · Visit fee — Your world, closer. · test mode");
  assertEquals(display.heading, "Oorva — Your world, closer.");
  assertEquals(display.title, "Oorva · Secure payment · Your world, closer.");
  assertEquals(display.badge, "Payments are processed by Razorpay. Oorva never sees your card or UPI PIN. Your world, closer.");
  assertEquals(display.invalid, "This payment link is invalid. Go back to Oorva and tap Pay again. Your world, closer.");
  assertEquals(checkoutBrandDisplay("Nearo · QS-12345678 · Approved add-on", on).displayDescription, "Oorva · QS-12345678 · Approved add-on — Your world, closer.");
  assertEquals(checkoutBrandDisplay("Nearo · QS-12345678 · Job payment", on).displayDescription, "Oorva · QS-12345678 · Job payment — Your world, closer.");
  assertEquals(checkoutBrandDisplay("", on).gatewayDescription, "QuickServe payment");
  assertEquals(checkoutBrandDisplay("", on).displayDescription, "Oorva payment — Your world, closer.");
  const arbitrary = "Customer QuickServe Nearo " + "x".repeat(100);
  assertEquals(checkoutBrandDisplay(arbitrary, on).displayDescription, arbitrary.slice(0, 80));
  assertEquals(checkoutBrandDisplay(arbitrary, on).gatewayDescription, arbitrary.slice(0, 80));
});

Deno.test("branding projection has no effect on payment outcome resolution", () => {
  const pending = paymentStatus({ httpStatus: 500, body: { ok: true, outcome: "captured_applied" } });
  checkoutBrandDisplay("Nearo · QS-FC000006 · Job payment", on);
  assertEquals(paymentStatus({ httpStatus: 500, body: { ok: true, outcome: "captured_applied" } }), pending);
  assertEquals(pending.outcome, "confirmation_pending");
  assertEquals(paymentStatus({ httpStatus: 200, body: { ok: true, outcome: "captured_refund_queued" } }).tone, "warning");
});
