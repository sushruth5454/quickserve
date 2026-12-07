import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders, json, requireEnv } from "../_shared/razorpay.ts";
import { checkRateLimit, supabaseRateLimitDeps } from "../_shared/rate-limit.ts";
import { MAX_BODY_BYTES, parseClientErrorPayload } from "./payload.ts";
import { resolveVerifiedUserId } from "./user.ts";

const SWITCH = "client_error_reporting";
const PRUNE_SAMPLE_RATE = 0.01;

/**
 * Anonymous ingest for app crash/error reports. Stores into client_error_events (service role only).
 * The user is attributed only from a verified Authorization bearer token; body user ids are ignored.
 * POST { events: [...] } -> 202 { accepted }. 400 invalid, 413 too large, 429 rate limited.
 * When the client_error_reporting switch is OFF the events are dropped with 202 { accepted: 0 }.
 */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);

  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > MAX_BODY_BYTES) return json({ error: "payload_too_large" }, 413);
  const raw = await req.text();
  if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) return json({ error: "payload_too_large" }, 413);

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return json({ error: "invalid_json" }, 400);
  }
  const parsed = parseClientErrorPayload(body);
  if (!parsed.ok) return json({ error: "invalid_payload", detail: parsed.error }, 400);

  const admin = createClient(requireEnv("SUPABASE_URL"), requireEnv("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false },
  });
  const deps = supabaseRateLimitDeps(admin);
  const limited = await checkRateLimit(deps, "client-errors", null, req);
  if (limited) return limited;

  // The reporting user comes only from a verified access token, never from the body.
  const userId = await resolveVerifiedUserId(
    req.headers.get("authorization"),
    Deno.env.get("SUPABASE_ANON_KEY") ?? null,
    async (accessToken) => {
      const { data, error } = await admin.auth.getUser(accessToken);
      return error || !data?.user ? null : data.user.id;
    },
  );

  const { data: flag, error: flagError } = await admin
    .from("feature_flags")
    .select("enabled")
    .eq("key", SWITCH)
    .maybeSingle();
  if (!flagError && flag && flag.enabled !== true) return json({ accepted: 0 }, 202);

  const createdAt = new Date().toISOString();
  const rows = parsed.rows.map((row) => ({ ...row, user_id: userId, created_at: createdAt }));
  const { error } = await admin.from("client_error_events").insert(rows);
  if (error) {
    console.error("client_error_events insert failed", error.message);
    return json({ error: "storage_failed" }, 500);
  }

  if (Math.random() < PRUNE_SAMPLE_RATE) {
    try {
      await admin.rpc("prune_client_error_events");
    } catch (pruneError) {
      console.warn("client error prune skipped", String(pruneError));
    }
  }
  return json({ accepted: rows.length }, 202);
});
