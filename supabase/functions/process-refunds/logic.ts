export interface StaleRefund {
  refund_id: string;
  payment_id: string;
  booking_id: string | null;
  razorpay_payment_id: string;
  amount: number;
  is_full: boolean;
  attempts: number;
  razorpay_refund_id?: string | null;
  gateway_retry_key?: string | null;
}

export interface RazorpayRefund {
  id: string;
  status?: string;
  notes?: Record<string, string>;
}

export interface RefundRpcResult {
  error: { message: string } | null;
}

export interface RefundWorkerRows<T> {
  data: T[] | null;
  error: { message: string } | null;
}

export interface RefundSubmissionState {
  razorpay_refund_id: string | null;
  gateway_retry_key: string | null;
}

export interface RefundWorkerPorts {
  claimStaleRefunds: () => Promise<RefundWorkerRows<StaleRefund>>;
  loadSubmissionState: (
    refundId: string,
  ) => Promise<{ data: RefundSubmissionState | null; error: { message: string } | null }>;
  getRefunds: (paymentId: string) => Promise<RazorpayRefund[]>;
  recordGatewayStatus: (
    refundId: string,
    gatewayRefundId: string,
    status: "processed" | "failed",
  ) => Promise<RefundRpcResult>;
  requeueStaleRefund: (refundId: string) => Promise<RefundRpcResult>;
  claimDueRefunds: () => Promise<RefundWorkerRows<StaleRefund>>;
  submitRefund: (
    request: ReturnType<typeof refundRequest>,
  ) => Promise<{ id: string; status?: string }>;
  recordSubmission: (
    refundId: string,
    gatewayRefundId: string,
    status: string | null,
  ) => Promise<RefundRpcResult>;
  failRefund: (refundId: string, error: string) => Promise<RefundRpcResult>;
  logStaleRefundDeferred: (result: RefundResolution) => void;
}

export type RefundResolution = {
  refund_id: string;
  ok: boolean;
  action: "completed" | "failed" | "requeued" | "deferred";
  gateway_status?: string;
  error?: string;
};

export type StaleRefundResult = RefundResolution;

export function isDemoRefund(refund: Pick<StaleRefund, "razorpay_payment_id">): boolean {
  return refund.razorpay_payment_id.startsWith("pay_demo_");
}

export function refundRequest(refund: StaleRefund) {
  const submissionKey = refund.gateway_retry_key ?? refund.refund_id;
  return {
    path: `/payments/${refund.razorpay_payment_id}/refund`,
    body: {
      amount: refund.amount,
      speed: "normal" as const,
      receipt: refund.refund_id.slice(0, 40),
      notes: {
        refund_id: refund.refund_id,
        payment_id: refund.payment_id,
        booking_id: refund.booking_id,
        ...(refund.gateway_retry_key ? { refund_submission_key: submissionKey } : {}),
      },
    },
    headers: { "X-Refund-Idempotency": submissionKey },
  };
}

function terminalAction(status: string | null | undefined): "completed" | "failed" | "deferred" {
  return status === "processed" ? "completed" : status === "failed" ? "failed" : "deferred";
}

async function applyRpc(
  refundId: string,
  action: RefundResolution["action"],
  invoke: () => Promise<RefundRpcResult>,
  gatewayStatus?: string | null,
): Promise<RefundResolution> {
  const statusFields = gatewayStatus ? { gateway_status: gatewayStatus } : {};
  try {
    const result = await invoke();
    return result.error
      ? {
        refund_id: refundId,
        ok: false,
        action: "deferred",
        ...statusFields,
        error: result.error.message,
      }
      : { refund_id: refundId, ok: action !== "deferred", action, ...statusFields };
  } catch (error) {
    return {
      refund_id: refundId,
      ok: false,
      action: "deferred",
      ...statusFields,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function recordRefundSubmission(
  refundId: string,
  gatewayRefundId: string,
  gatewayStatus: string | null | undefined,
  recordSubmission: (
    refundId: string,
    gatewayRefundId: string,
    gatewayStatus: string | null,
  ) => Promise<RefundRpcResult>,
): Promise<RefundResolution> {
  const status = gatewayStatus ?? null;
  return await applyRpc(
    refundId,
    terminalAction(status),
    () => recordSubmission(refundId, gatewayRefundId, status),
    status,
  );
}

export async function reconcileStaleRefund(
  refund: StaleRefund,
  getRefunds: (paymentId: string) => Promise<RazorpayRefund[]>,
  recordStatus: (
    refundId: string,
    gatewayRefundId: string,
    status: "processed" | "failed",
  ) => Promise<RefundRpcResult>,
  requeue: (refundId: string) => Promise<RefundRpcResult>,
): Promise<StaleRefundResult> {
  if (isDemoRefund(refund)) {
    return await applyRpc(
      refund.refund_id,
      "completed",
      () => recordStatus(
        refund.refund_id,
        `rfnd_demo_${refund.refund_id.slice(0, 20)}`,
        "processed",
      ),
      "processed",
    );
  }

  let refunds: RazorpayRefund[];
  try {
    refunds = await getRefunds(refund.razorpay_payment_id);
  } catch (error) {
    return {
      refund_id: refund.refund_id,
      ok: false,
      action: "deferred",
      error: error instanceof Error ? error.message : String(error),
    };
  }

  const match = refund.razorpay_refund_id
    ? refunds.find((candidate) => candidate.id === refund.razorpay_refund_id)
    : refunds.find((candidate) =>
      candidate.notes?.refund_id === refund.refund_id
      && (!refund.gateway_retry_key
        || candidate.notes?.refund_submission_key === refund.gateway_retry_key)
    );
  if (match) {
    const action = terminalAction(match.status);
    if (action === "deferred") {
      return {
        refund_id: refund.refund_id,
        ok: false,
        action: "deferred",
        ...(match.status ? { gateway_status: match.status } : {}),
      };
    }
    return await applyRpc(
      refund.refund_id,
      action,
      () => recordStatus(refund.refund_id, match.id, match.status as "processed" | "failed"),
      match.status,
    );
  }

  return await applyRpc(
    refund.refund_id,
    "requeued",
    () => requeue(refund.refund_id),
  );
}

export interface RefundWorkerCycleResult {
  error?: string;
  stale_results: RefundResolution[];
  results: RefundResolution[];
}

export async function processRefundWorkerCycle(
  ports: RefundWorkerPorts,
): Promise<RefundWorkerCycleResult> {
  const { data: stale, error: staleError } = await ports.claimStaleRefunds();
  if (staleError) {
    return { error: staleError.message, stale_results: [], results: [] };
  }

  const staleResults: RefundResolution[] = [];
  for (const refund of (stale ?? [])) {
    const { data: submissionState, error } = await ports.loadSubmissionState(refund.refund_id);
    if (error || !submissionState) {
      const result: RefundResolution = {
        refund_id: refund.refund_id,
        ok: false,
        action: "deferred",
        error: error?.message ?? "refund submission state unavailable",
      };
      ports.logStaleRefundDeferred(result);
      staleResults.push(result);
      continue;
    }

    const result = await reconcileStaleRefund(
      { ...refund, ...submissionState },
      ports.getRefunds,
      ports.recordGatewayStatus,
      ports.requeueStaleRefund,
    );
    if (!result.ok) ports.logStaleRefundDeferred(result);
    staleResults.push(result);
  }

  const { data: due, error: dueError } = await ports.claimDueRefunds();
  if (dueError) {
    return {
      error: dueError.message,
      stale_results: staleResults,
      results: [],
    };
  }

  const results: RefundResolution[] = [];
  for (const refund of (due ?? [])) {
    if (isDemoRefund(refund)) {
      results.push(await recordRefundSubmission(
        refund.refund_id,
        `rfnd_demo_${refund.refund_id.slice(0, 20)}`,
        "processed",
        ports.recordSubmission,
      ));
      continue;
    }

    const { data: submissionState, error } = await ports.loadSubmissionState(refund.refund_id);
    if (error || !submissionState) {
      results.push({
        refund_id: refund.refund_id,
        ok: false,
        action: "deferred",
        error: error?.message ?? "refund submission state unavailable",
      });
      continue;
    }

    let response: { id: string; status?: string };
    try {
      const request = refundRequest({ ...refund, ...submissionState });
      response = await ports.submitRefund(request);
      if (!response.id) throw new Error("no refund id in response");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error("refund attempt failed", refund.refund_id, message);
      const failed = await ports.failRefund(refund.refund_id, message);
      if (failed.error) console.error("fail_refund", failed.error);
      results.push({ refund_id: refund.refund_id, ok: false, action: "deferred", error: message });
      continue;
    }

    results.push(await recordRefundSubmission(
      refund.refund_id,
      response.id,
      response.status,
      ports.recordSubmission,
    ));
  }

  return { stale_results: staleResults, results };
}
