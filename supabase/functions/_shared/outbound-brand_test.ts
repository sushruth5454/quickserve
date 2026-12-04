import { assertEquals } from "jsr:@std/assert@1";
import { outboundBrandEnabled, readOutboundBrand } from "./outbound-brand.ts";

Deno.test("outbound identity requires both effective boolean flags", () => {
  for (const [flags, expected] of [
    [{ oorva_brand: true, oorva_external_brand: true }, true],
    [{ oorva_brand: true, oorva_external_brand: false }, false],
    [{ oorva_brand: false, oorva_external_brand: true }, false],
    [{ oorva_brand: true }, false],
    [{ oorva_brand: "true", oorva_external_brand: true }, false],
    [null, false],
  ] as const) assertEquals(outboundBrandEnabled(flags), expected);
});

Deno.test("failed, missing, and timed out flag reads fail closed and report", async () => {
  let errors = 0;
  const report = () => { errors++; };
  assertEquals(await readOutboundBrand(() => Promise.resolve({ data: { oorva_brand: true, oorva_external_brand: true }, error: null }), report), true);
  assertEquals(await readOutboundBrand(() => Promise.resolve({ data: { oorva_brand: false, oorva_external_brand: true }, error: null }), report), false);
  assertEquals(await readOutboundBrand(() => Promise.resolve({ data: { oorva_brand: true }, error: null }), report), false);
  assertEquals(await readOutboundBrand(() => Promise.resolve({ data: null, error: "failed" }), report), false);
  assertEquals(await readOutboundBrand(() => Promise.reject(new Error("network")), report), false);
  assertEquals(await readOutboundBrand(() => new Promise(() => {}), report, 1), false);
  assertEquals(errors, 4);
});
