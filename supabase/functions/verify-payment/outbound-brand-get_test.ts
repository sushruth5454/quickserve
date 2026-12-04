import { assertEquals } from "jsr:@std/assert@1";
import { handleOutboundBrandGet } from "./outbound-brand-get.ts";

Deno.test("public brand GET returns only two flags and does no other work", async () => {
  for (const flags of [
    { oorva_brand: true, oorva_external_brand: true },
    { oorva_brand: true, oorva_external_brand: false },
    { oorva_brand: false, oorva_external_brand: true },
  ]) {
    let reads = 0;
    const response = await handleOutboundBrandGet(() => {
      reads++;
      return Promise.resolve({ data: { ...flags, other: "not public", key: "not public" }, error: null });
    }, () => { throw new Error("unexpected warning"); });
    assertEquals(response.status, 200);
    assertEquals(await response.json(), flags);
    assertEquals(response.headers.get("cache-control"), "no-store, private, max-age=0");
    assertEquals(response.headers.get("access-control-allow-origin"), "*");
    assertEquals(reads, 1);
  }
});

Deno.test("brand GET fails closed on malformed state, read failures and timeout", async () => {
  let warnings = 0;
  const warning = () => { warnings++; };
  const readers = [
    () => Promise.resolve({ data: { oorva_brand: true }, error: null }),
    () => Promise.resolve({ data: { oorva_brand: true, oorva_external_brand: "true" }, error: null }),
    () => Promise.resolve({ data: null, error: "unavailable" }),
    () => Promise.reject(new Error("not for output")),
    () => new Promise<never>(() => {}),
  ];
  for (const read of readers) {
    const response = await handleOutboundBrandGet(read, warning, 1);
    assertEquals(response.status, 503);
    assertEquals(await response.json(), { oorva_brand: false, oorva_external_brand: false });
  }
  assertEquals(warnings, readers.length);
});
