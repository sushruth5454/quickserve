import { createClient } from "npm:@supabase/supabase-js@2";
import { readOutboundBrandFlags } from "../_shared/outbound-brand.ts";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Cache-Control": "no-store, private, max-age=0",
  "Content-Type": "application/json",
  "X-Content-Type-Options": "nosniff",
};

export function createPublicBrandReader(projectUrl: string, anonKey: string, fetcher?: typeof fetch) {
  const client = createClient(projectUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    ...(fetcher ? { global: { fetch: fetcher } } : {}),
  });
  return () => client.rpc("get_app_features");
}

export async function handleOutboundBrandGet(
  read: () => PromiseLike<{ data: unknown; error: unknown }>,
  report: () => void,
  timeoutMs = 300,
): Promise<Response> {
  const flags = await readOutboundBrandFlags(read, report, timeoutMs);
  return new Response(JSON.stringify(flags ?? { oorva_brand: false, oorva_external_brand: false }), {
    status: flags ? 200 : 503,
    headers,
  });
}
