import { assert, assertEquals } from "jsr:@std/assert@1";
import { checkoutBrandDisplay, resolveCheckoutBrand, startCheckoutBrand } from "../../../web/checkout/brand-display.js";
import { paymentStatus } from "../../../web/checkout/payment-status.js";
import checkoutHtml from "../../../web/checkout/index.html" with { type: "text" };
import pagesWorkflow from "../../../.github/workflows/pages.yml" with { type: "text" };

const on = { oorva_brand: true, oorva_external_brand: true };
const legacy = { oorva_brand: false, oorva_external_brand: false };
const pageUrl = "https://checkout.example/checkout/index.html?o=order_1";
const project = "https://project123.supabase.co";
const verifyUrl = `${project}/functions/v1/verify-payment`;

function runPagesConfigGenerator(publicProjectUrl: string | undefined) {
  const snippets = [...pagesWorkflow.matchAll(/^[ \t]+node - <<'NODE'[ \t]*\r?\n([\s\S]*?)^[ \t]+NODE[ \t]*$/gm)];
  assertEquals(snippets.length, 1, "expected exactly one Pages config generator");
  const writes: { path: string; content: string }[] = [];
  const warnings: string[] = [];
  const mockRequire = (name: string) => {
    assertEquals(name, "node:fs");
    return { writeFileSync: (path: string, content: string) => writes.push({ path, content }) };
  };
  const mockProcess = {
    env: {
      PUBLIC_PROJECT_URL: publicProjectUrl,
      SUPABASE_SERVICE_ROLE_KEY: "synthetic_service_role_key",
      RAZORPAY_KEY_SECRET: "synthetic_gateway_secret",
    },
  };
  new Function("require", "process", "console", "URL", snippets[0][1])(
    mockRequire, mockProcess, { warn: (...values: unknown[]) => warnings.push(values.join(" ")) }, URL,
  );
  assertEquals(writes.length, 1);
  assertEquals(writes[0].path, "web/checkout/public-config.json");
  for (const secret of ["synthetic_service_role_key", "synthetic_gateway_secret", "sb_secret_synthetic", "synthetic_password"]) {
    assert(!writes[0].content.includes(secret));
    assert(warnings.every((warning) => !warning.includes(secret)));
  }
  return { content: writes[0].content, warnings };
}

Deno.test("actual Pages generator emits only the valid canonical project origin", () => {
  assertEquals(runPagesConfigGenerator("https://project123.supabase.co/"), {
    content: '{"supabaseOrigin":"https://project123.supabase.co"}\n',
    warnings: [],
  });
});

for (const [label, value] of [
  ["missing", undefined],
  ["malformed", "not a URL"],
  ["credentials", "https://user:synthetic_password@project123.supabase.co"],
  ["service-key-like", "sb_secret_synthetic"],
  ["key in query", "https://project123.supabase.co/?apikey=sb_secret_synthetic"],
  ["non-default port", "https://project123.supabase.co:8443"],
  ["explicit default port", "https://project123.supabase.co:443"],
  ["normalized path", "https://project123.supabase.co/private/.."],
  ["trailing newline", "https://project123.supabase.co\n"],
  ["leading whitespace", " https://project123.supabase.co"],
  ["trailing whitespace", "https://project123.supabase.co "],
] as const) {
  Deno.test(`actual Pages generator fails closed for ${label}`, () => {
    assertEquals(runPagesConfigGenerator(value), {
      content: "{}\n",
      warnings: ["Checkout branding disabled: public project origin is unavailable."],
    });
  });
}

function mockFetch(config: unknown, flags: unknown, calls: string[]) {
  return (url: string, init: RequestInit) => {
    calls.push(`${init.method ?? "GET"} ${url}`);
    assertEquals(init.credentials, "omit");
    assertEquals(init.cache, "no-store");
    assertEquals(init.redirect, "error");
    assertEquals(init.headers, undefined);
    assertEquals(init.body, undefined);
    if (url === "https://checkout.example/checkout/public-config.json") {
      return Promise.resolve(new Response(JSON.stringify(config), { status: 200 }));
    }
    return Promise.resolve(new Response(JSON.stringify(flags), {
      status: 200, headers: { "Cache-Control": "no-store, private, max-age=0" },
    }));
  };
}

Deno.test("checkout resolves only pinned, keyless, same-origin configuration and no-store public flags", async () => {
  for (const flags of [on, { oorva_brand: true, oorva_external_brand: false }, { oorva_brand: false, oorva_external_brand: true }]) {
    const calls: string[] = [];
    const result = await resolveCheckoutBrand({ fetch: mockFetch({ supabaseOrigin: project }, flags, calls), pageUrl, verifyUrl });
    assertEquals(result, { flags, warning: false });
    assertEquals(calls, [
      "GET https://checkout.example/checkout/public-config.json",
      `GET ${verifyUrl}`,
    ]);
  }
});

Deno.test("checkout rejects invalid config, spoofed origins, malformed or stale flags", async () => {
  for (const config of [
    null, {}, { supabaseOrigin: "http://project123.supabase.co" },
    { supabaseOrigin: "https://project123.supabase.co/path" },
    { supabaseOrigin: "https://project123.supabase.co?x=1" },
    { supabaseOrigin: "https://user@project123.supabase.co" },
    { supabaseOrigin: project, key: "must-not-be-published" },
    { supabaseOrigin: "https://project123.supabase.co.attacker.invalid" },
  ]) {
    const calls: string[] = [];
    const result = await resolveCheckoutBrand({ fetch: mockFetch(config, on, calls), pageUrl, verifyUrl });
    assertEquals(result, { flags: legacy, warning: true });
    assertEquals(calls.length, 1);
  }
  const calls: string[] = [];
  assertEquals(
    await resolveCheckoutBrand({ fetch: mockFetch({ supabaseOrigin: project }, on, calls), pageUrl, verifyUrl: "https://evil.supabase.co/functions/v1/verify-payment" }),
    { flags: legacy, warning: true },
  );
  assertEquals(calls.length, 1);
  for (const bad of [null, {}, { ...on, oorva_external_brand: "true" }, { ...on, extra: true }]) {
    assertEquals(
      await resolveCheckoutBrand({ fetch: mockFetch({ supabaseOrigin: project }, bad, []), pageUrl, verifyUrl }),
      { flags: legacy, warning: true },
    );
  }
  const noStoreMissing = (url: string) => Promise.resolve(url.includes("public-config.json")
    ? new Response(JSON.stringify({ supabaseOrigin: project }))
    : new Response(JSON.stringify(on)));
  assertEquals(await resolveCheckoutBrand({ fetch: noStoreMissing, pageUrl, verifyUrl }), { flags: legacy, warning: true });
  const missingConfig = () => Promise.resolve(new Response("", { status: 404 }));
  assertEquals(await resolveCheckoutBrand({ fetch: missingConfig, pageUrl, verifyUrl }), { flags: legacy, warning: true });
  const brokenJson = () => Promise.resolve(new Response("{"));
  assertEquals(await resolveCheckoutBrand({ fetch: brokenJson, pageUrl, verifyUrl }), { flags: legacy, warning: true });
  const failedFlags = (url: string) => Promise.resolve(url.includes("public-config.json")
    ? new Response(JSON.stringify({ supabaseOrigin: project }))
    : new Response("{}", { status: 503, headers: { "Cache-Control": "no-store" } }));
  assertEquals(await resolveCheckoutBrand({ fetch: failedFlags, pageUrl, verifyUrl }), { flags: legacy, warning: true });
});

Deno.test("pending, failed or missing brand reads never delay the payment path", async () => {
  const hanging = () => new Promise<Response>(() => {});
  const result = resolveCheckoutBrand({ fetch: hanging, pageUrl, verifyUrl, timeoutMs: 1 });
  let opens = 0;
  const gateway = { name: "QuickServe", description: "Nearo · QS-FC000006 · Visit fee", amount: 12345 };
  const openPayment = () => { opens++; return gateway; };
  assertEquals(openPayment(), gateway);
  assertEquals(opens, 1);
  assertEquals(await result, { flags: legacy, warning: true });
  const failing = () => Promise.reject(new Error("unavailable"));
  assertEquals(await resolveCheckoutBrand({ fetch: failing, pageUrl, verifyUrl }), { flags: legacy, warning: true });

  const updates: unknown[] = [];
  const stop = startCheckoutBrand({
    fetch: failing, pageUrl, verifyUrl,
    onChange: (flags: unknown) => updates.push(flags),
    onWarning: () => {},
  });
  await new Promise((resolve) => setTimeout(resolve, 5));
  stop();
  assertEquals(updates, [legacy]);
});

Deno.test("an expired authoritative snapshot returns to legacy display", async () => {
  const updates: unknown[] = [];
  const stop = startCheckoutBrand({
    fetch: mockFetch({ supabaseOrigin: project }, on, []), pageUrl, verifyUrl,
    validForMs: 20, refreshMs: 1000,
    onChange: (flags: unknown) => updates.push(flags),
    onWarning: () => {},
  });
  await new Promise((resolve) => setTimeout(resolve, 60));
  stop();
  assertEquals(updates, [on, legacy]);
});

Deno.test("real checkout script opens and resolves failure while branding is pending", async () => {
  const script = checkoutHtml.match(/<script type="module">([\s\S]*?)<\/script>/)?.[1];
  if (!script) throw new Error("checkout module missing");
  const executable = script
    .replace("import { paymentStatus } from './payment-status.js';", "")
    .replace("import('./brand-display.js')", "Promise.resolve(brand)");
  const nodes = Object.fromEntries(["status", "pay", "desc", "amt", "brand-heading", "brand-badge"].map((id) =>
    [id, { textContent: "", className: "", hidden: false, disabled: false, addEventListener: () => {} }]
  ));
  const document = { title: "", getElementById: (id: string) => nodes[id], addEventListener: () => {} };
  let gateway: Record<string, unknown> | undefined;
  let opened = 0;
  let gatewayFailure: ((error: unknown) => void) | undefined;
  class Razorpay {
    constructor(options: Record<string, unknown>) { gateway = options; }
    on(name: string, handler: (error: unknown) => void) { if (name === "payment.failed") gatewayFailure = handler; }
    open() { opened++; }
  }
  const hanging = () => new Promise<Response>(() => {});
  const window = { Razorpay, fetch: hanging, addEventListener: () => {} };
  let brandRead: Promise<unknown> | undefined;
  let changeBrand: ((flags: typeof on, expiresAt: number) => void) | undefined;
  const brand = {
    checkoutBrandDisplay,
    startCheckoutBrand: (options: Record<string, unknown>) => {
      changeBrand = options.onChange as typeof changeBrand;
      brandRead = resolveCheckoutBrand({ ...options, timeoutMs: 1 } as Parameters<typeof resolveCheckoutBrand>[0]);
      return () => {};
    },
  };
  const q = new URLSearchParams({
    o: "order_1", k: "rzp_test_example", a: "12345",
    d: "Nearo · QS-FC000006 · Visit fee", v: verifyUrl,
  });
  const location = { href: `${pageUrl}&${q}`, search: `?${q}` };
  const verifyFetch = () => Promise.resolve(new Response(JSON.stringify({ ok: true, outcome: "captured_applied" }), { status: 500 }));
  new Function("paymentStatus", "document", "window", "location", "fetch", "brand", executable)(
    paymentStatus, document, window, location, verifyFetch, brand,
  );
  assertEquals(opened, 1);
  const actualGateway = (() => gateway)();
  assertEquals(actualGateway?.name, "QuickServe");
  assertEquals(actualGateway?.description, "Nearo · QS-FC000006 · Visit fee");
  assertEquals(actualGateway?.order_id, "order_1");
  assertEquals(actualGateway?.amount, 12345);
  (actualGateway?.handler as (value: unknown) => void)({});
  await new Promise((resolve) => setTimeout(resolve, 5));
  assertEquals(nodes.status.textContent, "Confirmation pending; return to your booking to check status.");
  assertEquals((await brandRead as { warning: boolean }).warning, true);
  (() => gatewayFailure)()?.({ error: { description: "Card declined" } });
  (() => changeBrand)()?.(on, Date.now() + 10000);
  assertEquals(nodes.status.textContent, "Card declined");
  assertEquals(nodes["brand-heading"].textContent, "Oorva — Your world, closer.");
});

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
