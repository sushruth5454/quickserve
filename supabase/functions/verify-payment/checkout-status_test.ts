import { assertEquals } from "jsr:@std/assert@1";
import { paymentStatus } from "../../../web/checkout/payment-status.js";

const pending = {
  outcome: "confirmation_pending",
  tone: "pending",
  message: "Confirmation pending; return to your booking to check status.",
};

Deno.test("MN-CHECKOUT-UNVERIFIED never turns HTTP or transport failures into success", () => {
  for (const httpStatus of [401, 409, 500]) {
    assertEquals(
      paymentStatus({
        httpStatus,
        body: { ok: true, outcome: "captured_applied" },
        brandEnabled: true,
        externalBrandEnabled: true,
      }),
      pending,
    );
  }

  assertEquals(paymentStatus({ transportError: true, brandEnabled: true, externalBrandEnabled: true }), pending);
  assertEquals(paymentStatus({ httpStatus: 200, body: null, brandEnabled: true, externalBrandEnabled: true }), pending);
  assertEquals(
    paymentStatus({
      httpStatus: 200,
      body: { ok: true, outcome: "unknown" },
      brandEnabled: true,
      externalBrandEnabled: true,
    }),
    pending,
  );
});

Deno.test("checkout copy distinguishes applied, queued refund, and persisted exception outcomes", () => {
  const branded = { brandEnabled: true, externalBrandEnabled: true };
  assertEquals(
    paymentStatus({
      httpStatus: 200,
      body: { ok: true, outcome: "captured_applied" },
    }),
    {
      outcome: "captured_applied",
      tone: "success",
      message: "Payment confirmed. You can close this page and return to QuickServe.",
    },
  );
  assertEquals(
    paymentStatus({
      httpStatus: 200,
      body: { ok: true, outcome: "captured_refund_queued" },
      ...branded,
    }),
    {
      outcome: "captured_refund_queued",
      tone: "warning",
      message: "Payment was captured; a refund is queued. Return to your booking to check status.",
    },
  );
  assertEquals(
    paymentStatus({
      httpStatus: 200,
      body: { ok: true, outcome: "review_required" },
      ...branded,
    }),
    {
      outcome: "review_required",
      tone: "warning",
      message: "Payment was captured, but needs review. Return to your booking to check status.",
    },
  );
});

Deno.test("confirmed checkout uses Oorva copy only when both brand flags are strictly true", () => {
  const confirmed = {
    httpStatus: 200,
    body: { ok: true, outcome: "captured_applied" },
  };
  const legacy = {
    outcome: "captured_applied",
    tone: "success",
    message: "Payment confirmed. You can close this page and return to QuickServe.",
  };
  const branded = {
    outcome: "captured_applied",
    tone: "success",
    message: "Payment confirmed. You can close this page and return to Oorva. Your world, closer.",
  };
  const cases: {
    name: string;
    flags: Record<string, unknown>;
    expected: typeof legacy;
  }[] = [
    { name: "both flags enabled", flags: { brandEnabled: true, externalBrandEnabled: true }, expected: branded },
    { name: "child flag disabled", flags: { brandEnabled: true, externalBrandEnabled: false }, expected: legacy },
    { name: "parent flag disabled", flags: { brandEnabled: false, externalBrandEnabled: true }, expected: legacy },
    { name: "flags unknown", flags: {}, expected: legacy },
    { name: "brand flag is not boolean", flags: { brandEnabled: "true", externalBrandEnabled: true }, expected: legacy },
    { name: "external flag is not boolean", flags: { brandEnabled: true, externalBrandEnabled: 1 }, expected: legacy },
  ];

  for (const testCase of cases) {
    const actual = paymentStatus({
      ...confirmed,
      ...testCase.flags,
    } as Parameters<typeof paymentStatus>[0]);
    assertEquals(
      actual,
      testCase.expected,
      `${testCase.name}: actual=${JSON.stringify(actual)}`,
    );
  }
});

Deno.test("combined refund and review outcome displays both facts without success styling", () => {
  const body = { ok: true, outcome: "captured_refund_queued_review_required" };
  const actual = paymentStatus({
    httpStatus: 200,
    body,
    brandEnabled: true,
    externalBrandEnabled: true,
  });
  assertEquals(
    actual,
    {
      outcome: "captured_refund_queued_review_required",
      tone: "warning",
      message: "Payment was captured; a refund is queued and this payment needs review. Return to your booking to check status.",
    },
    `body=${JSON.stringify(body)} display=${JSON.stringify(actual)}`,
  );
});
