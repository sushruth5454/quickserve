export interface OutboundBrandFlags {
  oorva_brand: boolean;
  oorva_external_brand: boolean;
}

export function parseOutboundBrandFlags(flags: unknown): OutboundBrandFlags | null {
  if (!flags || typeof flags !== "object" || Array.isArray(flags)) return null;
  const values = flags as Record<string, unknown>;
  if (typeof values.oorva_brand !== "boolean" || typeof values.oorva_external_brand !== "boolean") return null;
  return { oorva_brand: values.oorva_brand, oorva_external_brand: values.oorva_external_brand };
}

export function outboundBrandEnabled(flags: unknown): boolean {
  const parsed = parseOutboundBrandFlags(flags);
  return parsed?.oorva_brand === true && parsed.oorva_external_brand === true;
}

export async function readOutboundBrandFlags(
  read: () => PromiseLike<{ data: unknown; error: unknown }>,
  report: () => void,
  timeoutMs = 300,
): Promise<OutboundBrandFlags | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      Promise.resolve().then(read),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("outbound flag read timed out")), timeoutMs);
      }),
    ]);
    const flags = parseOutboundBrandFlags(result.data);
    if (result.error || flags === null) {
      report();
      return null;
    }
    return flags;
  } catch {
    report();
    return null;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export async function readOutboundBrand(
  read: () => PromiseLike<{ data: unknown; error: unknown }>,
  report: () => void,
  timeoutMs = 300,
): Promise<boolean> {
  return outboundBrandEnabled(await readOutboundBrandFlags(read, report, timeoutMs));
}
