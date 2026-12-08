import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "./razorpay.ts";

export type RateLimitConfig = { limit: number; window_seconds: number };

export const RATE_LIMIT_DEFAULTS: Record<string, RateLimitConfig> = {
  ai_assistant: { limit: 20, window_seconds: 60 },
  create_payment: { limit: 10, window_seconds: 60 },
  verify_payment: { limit: 30, window_seconds: 60 },
  places: { limit: 60, window_seconds: 60 },
  "client-errors": { limit: 30, window_seconds: 60 },
};

export const RATE_LIMIT_SWITCH = "edge_rate_limits";

export function isValidRateLimitConfig(value: unknown): value is RateLimitConfig {
  if (!value || typeof value !== "object") return false;
  const { limit, window_seconds: windowSeconds } = value as Record<string, unknown>;
  return (
    Number.isInteger(limit) && (limit as number) >= 1 && (limit as number) <= 100000 &&
    Number.isInteger(windowSeconds) && (windowSeconds as number) >= 1 && (windowSeconds as number) <= 86400
  );
}

// Overrides come from app_config.rate_limits; invalid or missing entries fall back to the default.
export function resolveRateLimitConfig(fn: string, overrides: unknown): RateLimitConfig | null {
  const fallback = RATE_LIMIT_DEFAULTS[fn];
  if (!fallback) return null;
  const override = overrides && typeof overrides === "object"
    ? (overrides as Record<string, unknown>)[fn]
    : undefined;
  return isValidRateLimitConfig(override) ? { ...override } : { ...fallback };
}

export function clientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwarded) return forwarded;
  return req.headers.get("x-real-ip")?.trim() || "unknown";
}

export function rateLimitKey(fn: string, uid: string | null, req: Request): string {
  return uid ? `${fn}:user:${uid}` : `${fn}:ip:${clientIp(req)}`;
}

// Seconds until the current fixed window (aligned to the epoch) resets; always between 1 and windowSeconds.
export function retryAfterSeconds(windowSeconds: number, nowMs: number): number {
  const elapsed = Math.floor(nowMs / 1000) % windowSeconds;
  return windowSeconds - elapsed;
}

export type RateLimitDeps = {
  isEnabled: () => Promise<boolean>;
  loadOverrides: () => Promise<unknown>;
  consume: (key: string, limit: number, windowSeconds: number) => Promise<boolean>;
  log?: (message: string, detail?: unknown) => void;
};

export function rateLimitedResponse(retryAfter: number): Response {
  return new Response(JSON.stringify({ error: "rate_limited", retry_after: retryAfter }), {
    status: 429,
    headers: { ...corsHeaders, "Content-Type": "application/json", "Retry-After": String(retryAfter) },
  });
}

// Returns a 429 Response when the caller is over its limit, or null to continue.
// Fails open: a switch, config or RPC error is logged and the request is allowed.
export async function checkRateLimit(
  deps: RateLimitDeps,
  fn: string,
  uid: string | null,
  req: Request,
  nowMs: number = Date.now(),
): Promise<Response | null> {
  if (!RATE_LIMIT_DEFAULTS[fn]) return null;
  try {
    if (!(await deps.isEnabled())) return null;
    const config = resolveRateLimitConfig(fn, await deps.loadOverrides());
    if (!config) return null;
    const key = rateLimitKey(fn, uid, req);
    const allowed = await deps.consume(key, config.limit, config.window_seconds);
    if (allowed) return null;
    return rateLimitedResponse(retryAfterSeconds(config.window_seconds, nowMs));
  } catch (error) {
    deps.log?.(`rate limit check failed for ${fn}; allowing request`, String(error));
    return null;
  }
}

export function supabaseRateLimitDeps(
  admin: SupabaseClient,
  log: (message: string, detail?: unknown) => void = (message, detail) => console.warn(message, detail),
): RateLimitDeps {
  return {
    log,
    isEnabled: async () => {
      const { data, error } = await admin
        .from("feature_flags")
        .select("enabled")
        .eq("key", RATE_LIMIT_SWITCH)
        .maybeSingle();
      if (error) throw error;
      return data ? data.enabled === true : true;
    },
    loadOverrides: async () => {
      const { data, error } = await admin
        .from("app_config")
        .select("value")
        .eq("key", "rate_limits")
        .maybeSingle();
      if (error) throw error;
      return data?.value ?? null;
    },
    consume: async (key, limit, windowSeconds) => {
      const { data, error } = await admin.rpc("consume_rate_limit", {
        p_key: key,
        p_limit: limit,
        p_window_seconds: windowSeconds,
      });
      if (error) throw error;
      return data === true;
    },
  };
}
