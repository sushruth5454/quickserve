import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

// Keys seeded by migration 0184_integration_switches.sql. Changing a key here requires a matching row in feature_flags.
export const INTEGRATION_SWITCHES = {
  smsProviderHook: "sms_provider_hook",
  pushDelivery: "push_delivery",
  payoutsAutomatic: "payouts_automatic",
} as const;

// Fail-safe: a missing row or a read error counts as OFF, so the integration is skipped and retried on the next run.
export async function integrationSwitchOn(admin: SupabaseClient, key: string): Promise<boolean> {
  const { data, error } = await admin.from("feature_flags").select("enabled").eq("key", key).maybeSingle();
  if (error) {
    console.error("integration switch read failed", key, error.message);
    return false;
  }
  return data?.enabled === true;
}
