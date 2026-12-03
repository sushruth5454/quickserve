import { createClient } from "npm:@supabase/supabase-js@2";
import {
  cancelRetiredLinks,
  json,
  razorpay,
  razorpayRequest,
  requireEnv,
  timingSafeEqual,
} from "../_shared/razorpay.ts";
import { processRefundWorkerCycle, type RazorpayRefund } from "./logic.ts";

interface RazorpayRefundList {
  items?: RazorpayRefund[];
}

// Cron entry point: see README "Scheduled jobs".
Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
  const secret = req.headers.get("x-cron-secret") ?? "";
  if (!timingSafeEqual(secret, requireEnv("CRON_SECRET"))) return json({ error: "unauthorized" }, 401);

  const admin = createClient(requireEnv("SUPABASE_URL"), requireEnv("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false },
  });

  const linksCancelled = await cancelRetiredLinks(admin);

  const cycle = await processRefundWorkerCycle({
    claimStaleRefunds: async () =>
      await admin.rpc("claim_stale_processing_refunds", { p_older_than: "30 minutes" }),
    loadSubmissionState: async (refundId) =>
      await admin.from("refunds")
        .select("razorpay_refund_id, gateway_retry_key")
        .eq("id", refundId)
        .maybeSingle(),
    getRefunds: async (paymentId) => {
      const page = await razorpayRequest<RazorpayRefundList>(
        "GET",
        `/payments/${paymentId}/refunds`,
      );
      return page.items ?? [];
    },
    recordGatewayStatus: async (refundId, gatewayRefundId, status) =>
      await admin.rpc("record_refund_status", {
        p_razorpay_refund_id: gatewayRefundId,
        p_status: status,
        p_refund_id: refundId,
      }),
    requeueStaleRefund: async (refundId) =>
      await admin.rpc("requeue_stale_processing_refund", { p_refund_id: refundId }),
    claimDueRefunds: async () =>
      await admin.rpc("claim_due_refunds", { p_limit: 50 }),
    submitRefund: async (request) =>
      await razorpay<{ id: string; status?: string }>(
        request.path,
        request.body,
        request.headers,
      ),
    recordSubmission: async (refundId, gatewayRefundId, status) =>
      await admin.rpc("record_refund_submission", {
        p_refund_id: refundId,
        p_razorpay_refund_id: gatewayRefundId,
        p_status: status,
      }),
    failRefund: async (refundId, message) =>
      await admin.rpc("fail_refund", { p_refund_id: refundId, p_error: message }),
  });
  if (cycle.error) return json({ error: cycle.error }, 500);
  for (const result of cycle.stale_results) {
    if (!result.ok) {
      console.error(
        "stale refund reconciliation deferred",
        result.refund_id,
        result.gateway_status ?? result.error ?? "gateway status is not terminal",
      );
    }
  }
  for (const result of cycle.results) {
    if (!result.ok) {
      console.error(
        "refund submission deferred",
        result.refund_id,
        result.gateway_status ?? result.error ?? "gateway status is not terminal",
      );
    }
  }

  return json({
    links_cancelled: linksCancelled,
    stale_checked: cycle.stale_results.length,
    stale_results: cycle.stale_results,
    processed: cycle.results.length,
    results: cycle.results,
  });
});
