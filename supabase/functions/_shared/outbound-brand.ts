export function outboundBrandEnabled(flags: unknown): boolean {
  if (!flags || typeof flags !== "object" || Array.isArray(flags)) return false;
  const values = flags as Record<string, unknown>;
  return values.oorva_brand === true && values.oorva_external_brand === true;
}

export async function readOutboundBrand(
  read: () => PromiseLike<{ data: unknown; error: unknown }>,
  report: () => void,
  timeoutMs = 300,
): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      Promise.resolve().then(read),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("outbound flag read timed out")), timeoutMs);
      }),
    ]);
    if (result.error || !result.data || typeof result.data !== "object" || Array.isArray(result.data) ||
      typeof (result.data as Record<string, unknown>).oorva_brand !== "boolean" ||
      typeof (result.data as Record<string, unknown>).oorva_external_brand !== "boolean") {
      report();
      return false;
    }
    return outboundBrandEnabled(result.data);
  } catch {
    report();
    return false;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
