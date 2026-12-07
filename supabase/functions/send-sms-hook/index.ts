import { createClient } from "npm:@supabase/supabase-js@2";
import { json, requireEnv } from "../_shared/razorpay.ts";
import { INTEGRATION_SWITCHES, integrationSwitchOn } from "../_shared/feature-switch.ts";
import {
  maskMobile,
  msg91ConfigFromEnv,
  parseHookPayload,
  sendMsg91Otp,
  verifyStandardWebhook,
} from "./logic.ts";

// Auth's hook error shape: https://supabase.com/docs/guides/auth/auth-hooks/send-sms-hook
function hookError(status: number, message: string): Response {
  return json({ error: { http_code: status, message } }, status);
}

// Auth calls this without a user JWT, so deploy with --no-verify-jwt; the Standard Webhooks signature is the auth.
// Inert (503) until SMS_PROVIDER=msg91, MSG91 + hook secrets exist and the sms_provider_hook switch is on. A 2xx would
// make Auth report a sent OTP that was never delivered, so every non-delivery path returns an error.
Deno.serve(async (req) => {
  if (req.method !== "POST") return hookError(405, "method not allowed");

  const config = msg91ConfigFromEnv(Deno.env);
  const hookSecret = Deno.env.get("SEND_SMS_HOOK_SECRET")?.trim() ?? "";
  if (!config || !hookSecret) return hookError(503, "sms provider not configured");

  const raw = await req.text();
  const signed = await verifyStandardWebhook(req.headers, raw, hookSecret, Math.floor(Date.now() / 1000));
  if (!signed) return hookError(401, "invalid signature");

  const admin = createClient(requireEnv("SUPABASE_URL"), requireEnv("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false },
  });
  if (!(await integrationSwitchOn(admin, INTEGRATION_SWITCHES.smsProviderHook))) {
    return hookError(503, "sms provider hook disabled");
  }

  const sms = parseHookPayload(raw);
  if (!sms) return hookError(400, "invalid payload");

  const result = await sendMsg91Otp(config, sms);
  console.log("send-sms-hook", result.ok ? "sent" : "failed", result.reason, maskMobile(sms.mobile));
  if (!result.ok) return hookError(503, "sms delivery failed");
  return json({}, 200);
});
