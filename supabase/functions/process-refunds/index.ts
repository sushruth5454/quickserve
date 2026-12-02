import { createClient } from "npm:@supabase/supabase-js@2";
import {
  cancelRetiredLinks,
  json,
  razorpay,
  razorpayRequest,
  requireEnv,
  timingSafeEqual,
} from "../_shared/razorpay.ts";
import {
  isDemoRefund,
  recordRefundSubmission,
  reconcileStaleRefund,
  refundRequest,
  type StaleRefund,
  type RefundResolution,
  type RazorpayRefund,
} from "./logic.ts";

type DueRefund = StaleRefund;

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

  const { data: stale, error: staleError } = await admin.rpc(
    "claim_stale_processing_refunds",
    { p_older_than: "30 minutes" },
  );
  if (staleError) return json({ error: staleError.message }, 500);
  const staleResults: RefundResolution[] = [];
  for (const r of (stale ?? []) as DueRefund[]) {
    const { data: submissionState, error: submissionStateError } = await admin
      .from("refunds")
      .select("razorpay_refund_id, gateway_retry_key")
      .eq("id", r.refund_id)
      .maybeSingle();
    if (submissionStateError || !submissionState) {
      staleResults.push({
        refund_id: r.refund_id,
        ok: false,
        action: "deferred",
        error: submissionStateError?.message ?? "refund submission state unavailable",
      });
      continue;
    }
    const result = await reconcileStaleRefund(
      { ...r, ...submissionState },
      async (paymentId) => {
        const page = await razorpayRequest<RazorpayRefundList>(
          "GET",
          `/payments/${paymentId}/refunds`,
        );
        return page.items ?? [];
      },
      async (refundId, gatewayRefundId, status) =>
        await admin.rpc("record_refund_status", {
          p_razorpay_refund_id: gatewayRefundId,
          p_status: status,
          p_refund_id: refundId,
        }),
      async (refundId) =>
        await admin.rpc("requeue_stale_processing_refund", { p_refund_id: refundId }),
    );
    if (!result.ok) {
      console.error(
        "stale refund reconciliation deferred",
        result.refund_id,
        result.gateway_status ?? result.error ?? "gateway status is not terminal",
      );
    }
    staleResults.push(result);
  }

  const { data: due, error } = await admin.rpc("claim_due_refunds", { p_limit: 50 });
  if (error) return json({ error: error.message }, 500);

  const results: RefundResolution[] = [];
  for (const r of (due ?? []) as DueRefund[]) {
    if (isDemoRefund(r)) {
      // Demo-settled payments (demo_settle_payment) moved no money, so there is nothing to refund at Razorpay.
      const result = await recordRefundSubmission(
        r.refund_id,
        `rfnd_demo_${r.refund_id.slice(0, 20)}`,
        "processed",
        async (refundId, gatewayRefundId, status) =>
          await admin.rpc("record_refund_submission", {
            p_refund_id: refundId,
            p_razorpay_refund_id: gatewayRefundId,
            p_status: status,
          }),
      );
      if (!result.ok) console.error("demo refund completion deferred", r.refund_id, result.error);
      results.push(result);
      continue;
    }
    const { data: submissionState, error: submissionStateError } = await admin
      .from("refunds")
      .select("razorpay_refund_id, gateway_retry_key")
      .eq("id", r.refund_id)
      .maybeSingle();
    if (submissionStateError || !submissionState) {
      results.push({
        refund_id: r.refund_id,
        ok: false,
        action: "deferred",
        error: submissionStateError?.message ?? "refund submission state unavailable",
      });
      continue;
    }
    let response: { id: string; status?: string };
    try {
      // The key changes only after an explicit terminal failure; ambiguous retries reuse it.
      const request = refundRequest({ ...r, ...submissionState });
      response = await razorpay<{ id: string; status?: string }>(
        request.path,
        request.body,
        request.headers,
      );
      if (!response.id) throw new Error("no refund id in response");
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      console.error("refund attempt failed", r.refund_id, message);
      const failed = await admin.rpc("fail_refund", { p_refund_id: r.refund_id, p_error: message });
      if (failed.error) console.error("fail_refund", failed.error);
      results.push({ refund_id: r.refund_id, ok: false, action: "deferred", error: message });
      continue;
    }
    const result = await recordRefundSubmission(
      r.refund_id,
      response.id,
      response.status,
      async (refundId, gatewayRefundId, status) =>
        await admin.rpc("record_refund_submission", {
          p_refund_id: refundId,
          p_razorpay_refund_id: gatewayRefundId,
          p_status: status,
        }),
    );
    if (!result.ok) {
      console.error(
        "refund submission deferred",
        r.refund_id,
        result.gateway_status ?? result.error ?? "gateway status is not terminal",
      );
    }
    results.push(result);
  }

  return json({
    links_cancelled: linksCancelled,
    stale_checked: staleResults.length,
    stale_results: staleResults,
    processed: results.length,
    results,
  });
});
