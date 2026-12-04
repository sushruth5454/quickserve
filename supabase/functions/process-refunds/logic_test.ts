import { assertEquals } from "jsr:@std/assert@1";
import {
  isDemoRefund,
  processRefundWorkerCycle,
  reconcileStaleRefund,
  recordRefundSubmission,
  refundRequest,
  type RazorpayRefund,
  type RefundWorkerPorts,
  type StaleRefund,
} from "./logic.ts";

const row = (overrides: Partial<StaleRefund> = {}): StaleRefund => ({
  refund_id: "refund-1",
  payment_id: "payment-1",
  booking_id: "booking-1",
  razorpay_payment_id: "pay-1",
  amount: 12500,
  is_full: true,
  attempts: 1,
  ...overrides,
});

Deno.test("refund request builder preserves the payment amount and idempotency metadata", () => {
  assertEquals(refundRequest(row({
    refund_id: "refund-123",
    booking_id: null,
    amount: 12500,
    razorpay_payment_id: "pay-1",
  })), {
    path: "/payments/pay-1/refund",
    body: {
      amount: 12500,
      speed: "normal",
      receipt: "refund-123",
      notes: { refund_id: "refund-123", payment_id: "payment-1", booking_id: null },
    },
    headers: { "X-Refund-Idempotency": "refund-123" },
  });
  assertEquals(refundRequest(row({ refund_id: "r".repeat(48) })).body.receipt, "r".repeat(40));
});

Deno.test("submission idempotency stays stable for ambiguous retries and rotates after terminal failure", () => {
  const firstAttempt = refundRequest(row({ gateway_retry_key: null, attempts: 1 }));
  const ambiguousRetry = refundRequest(row({ gateway_retry_key: null, attempts: 4 }));
  const explicitFailureRetry = refundRequest(row({
    gateway_retry_key: "retry-key-2",
    attempts: 2,
  }));

  assertEquals(firstAttempt.headers["X-Refund-Idempotency"], "refund-1");
  assertEquals(ambiguousRetry.headers["X-Refund-Idempotency"], "refund-1");
  assertEquals(explicitFailureRetry.headers["X-Refund-Idempotency"], "retry-key-2");
  assertEquals(explicitFailureRetry.body.notes.refund_submission_key, "retry-key-2");
});

Deno.test("demo refund detection matches only demo payment references", () => {
  assertEquals(isDemoRefund(row({ razorpay_payment_id: "pay_demo_123" })), true);
  assertEquals(isDemoRefund(row({ razorpay_payment_id: "pay_123" })), false);
});

Deno.test("stale refund is completed only when the matching gateway status is processed", async () => {
  const recorded: [string, string, string][] = [];
  const requeued: string[] = [];
  const result = await reconcileStaleRefund(
    row(),
    async (paymentId) => {
      assertEquals(paymentId, "pay-1");
      return [{ id: "rfnd-1", status: "processed", notes: { refund_id: "refund-1" } }];
    },
    async (refundId, gatewayId, status) => {
      recorded.push([refundId, gatewayId, status]);
      return { error: null };
    },
    async (refundId) => {
      requeued.push(refundId);
      return { error: null };
    },
  );
  assertEquals(result, {
    refund_id: "refund-1",
    ok: true,
    action: "completed",
    gateway_status: "processed",
  });
  assertEquals(recorded, [["refund-1", "rfnd-1", "processed"]]);
  assertEquals(requeued, []);
});

Deno.test("stale pending, unknown, and missing gateway statuses are deferred without a resend", async () => {
  for (const gatewayRefund of [
    { id: "rfnd-pending", status: "pending", notes: { refund_id: "refund-1" } },
    { id: "rfnd-unknown", status: "unexpected", notes: { refund_id: "refund-1" } },
    { id: "rfnd-missing-status", notes: { refund_id: "refund-1" } },
  ]) {
    let statusCalls = 0;
    let requeueCalls = 0;
    const result = await reconcileStaleRefund(
      row(),
      async () => [gatewayRefund],
      async () => {
        statusCalls++;
        return { error: null };
      },
      async () => {
        requeueCalls++;
        return { error: null };
      },
    );
    assertEquals(result.action, "deferred");
    assertEquals(result.ok, false);
    assertEquals(statusCalls, 0);
    assertEquals(requeueCalls, 0);
  }
});

Deno.test("stale failed gateway status is recorded as failed, never as completed", async () => {
  const recorded: [string, string, string][] = [];
  const requeued: string[] = [];
  const result = await reconcileStaleRefund(
    row(),
    async () => [{ id: "rfnd-failed", status: "failed", notes: { refund_id: "refund-1" } }],
    async (refundId, gatewayId, status) => {
      recorded.push([refundId, gatewayId, status]);
      return { error: null };
    },
    async (refundId) => {
      requeued.push(refundId);
      return { error: null };
    },
  );
  assertEquals(result, { refund_id: "refund-1", ok: true, action: "failed", gateway_status: "failed" });
  assertEquals(recorded, [["refund-1", "rfnd-failed", "failed"]]);
  assertEquals(requeued, []);
});

Deno.test("stale reconciliation ignores a prior failed submission after the retry key rotates", async () => {
  let statusCalls = 0;
  const requeued: string[] = [];
  const result = await reconcileStaleRefund(
    row({ gateway_retry_key: "retry-key-2" }),
    async () => [{
      id: "rfnd-old",
      status: "failed",
      notes: { refund_id: "refund-1" },
    }],
    async () => {
      statusCalls++;
      return { error: null };
    },
    async (refundId) => {
      requeued.push(refundId);
      return { error: null };
    },
  );
  assertEquals(result, { refund_id: "refund-1", ok: true, action: "requeued" });
  assertEquals(statusCalls, 0);
  assertEquals(requeued, ["refund-1"]);
});

Deno.test("stale admin retry can replay a prior failed gateway entry after clearing its retry key", async () => {
  const recorded: [string, string, string][] = [];
  const result = await reconcileStaleRefund(
    row({ gateway_retry_key: null, razorpay_refund_id: null }),
    async () => [{
      id: "rfnd-fifth-attempt",
      status: "failed",
      notes: { refund_id: "refund-1", refund_submission_key: "prior-retry-key" },
    }],
    async (refundId, gatewayId, status) => {
      recorded.push([refundId, gatewayId, status]);
      return { error: null };
    },
    async () => ({ error: null }),
  );
  assertEquals(result, {
    refund_id: "refund-1",
    ok: true,
    action: "failed",
    gateway_status: "failed",
  });
  assertEquals(recorded, [["refund-1", "rfnd-fifth-attempt", "failed"]]);
});

Deno.test("stale reconciliation prefers the currently recorded gateway refund id", async () => {
  let statusCalls: [string, string, string][] = [];
  const result = await reconcileStaleRefund(
    row({
      gateway_retry_key: "retry-key-2",
      razorpay_refund_id: "rfnd-current",
    }),
    async (): Promise<RazorpayRefund[]> => [
      { id: "rfnd-old", status: "failed", notes: { refund_id: "refund-1" } },
      {
        id: "rfnd-current",
        status: "pending",
        notes: { refund_id: "refund-1", refund_submission_key: "retry-key-2" },
      },
    ],
    async (refundId, gatewayId, status) => {
      statusCalls.push([refundId, gatewayId, status]);
      return { error: null };
    },
    async () => ({ error: null }),
  );
  assertEquals(result, {
    refund_id: "refund-1",
    ok: false,
    action: "deferred",
    gateway_status: "pending",
  });
  assertEquals(statusCalls, []);
});

Deno.test("fresh gateway submission with missing status is saved and deferred", async () => {
  const submissions: [string, string, string | null][] = [];
  const result = await recordRefundSubmission(
    "refund-1",
    "rfnd-fresh",
    null,
    async (refundId, gatewayId, status) => {
      submissions.push([refundId, gatewayId, status]);
      return { error: null };
    },
  );
  assertEquals(result, { refund_id: "refund-1", ok: false, action: "deferred" });
  assertEquals(submissions, [["refund-1", "rfnd-fresh", null]]);
});

Deno.test("fresh processed submission is routed once through the submission recorder", async () => {
  const submissions: [string, string, string | null][] = [];
  const result = await recordRefundSubmission(
    "refund-1",
    "rfnd-fresh",
    "processed",
    async (refundId, gatewayId, status) => {
      submissions.push([refundId, gatewayId, status]);
      return { error: null };
    },
  );
  assertEquals(result, {
    refund_id: "refund-1",
    ok: true,
    action: "completed",
    gateway_status: "processed",
  });
  assertEquals(submissions, [["refund-1", "rfnd-fresh", "processed"]]);
});

Deno.test("missing gateway refund is reset to pending for an idempotent retry", async () => {
  const requeued: string[] = [];
  const result = await reconcileStaleRefund(
    row(),
    async () => [],
    async () => ({ error: null }),
    async (refundId) => {
      requeued.push(refundId);
      return { error: null };
    },
  );
  assertEquals(result, { refund_id: "refund-1", ok: true, action: "requeued" });
  assertEquals(requeued, ["refund-1"]);
});

Deno.test("Razorpay lookup failure leaves the refund processing for a later poll", async () => {
  const writes: string[] = [];
  const result = await reconcileStaleRefund(
    row(),
    async () => {
      throw new Error("gateway unavailable");
    },
    async () => {
      writes.push("complete");
      return { error: null };
    },
    async () => {
      writes.push("requeue");
      return { error: null };
    },
  );
  assertEquals(result, {
    refund_id: "refund-1",
    ok: false,
    action: "deferred",
    error: "gateway unavailable",
  });
  assertEquals(writes, []);
});

Deno.test("refund-state RPC failure is deferred without crashing the reconciliation pass", async () => {
  const result = await reconcileStaleRefund(
    row(),
    async () => [{ id: "rfnd-1", status: "processed", notes: { refund_id: "refund-1" } }],
    async () => {
      throw new Error("database unavailable");
    },
    async () => ({ error: null }),
  );
  assertEquals(result, {
    refund_id: "refund-1",
    ok: false,
    action: "deferred",
    gateway_status: "processed",
    error: "database unavailable",
  });
});

Deno.test("demo refund completes without a gateway lookup", async () => {
  let gatewayLookups = 0;
  const recorded: [string, string, string][] = [];
  const result = await reconcileStaleRefund(
    row({ razorpay_payment_id: "pay_demo_123" }),
    async () => {
      gatewayLookups++;
      return [];
    },
    async (refundId, gatewayId, status) => {
      recorded.push([refundId, gatewayId, status]);
      return { error: null };
    },
    async () => ({ error: null }),
  );
  assertEquals(result, {
    refund_id: "refund-1",
    ok: true,
    action: "completed",
    gateway_status: "processed",
  });
  assertEquals(recorded, [["refund-1", "rfnd_demo_refund-1", "processed"]]);
  assertEquals(gatewayLookups, 0);
});

Deno.test("MN-REFUND-SUBMIT-PENDING: two worker cycles post once and keep the refund processing", async () => {
  for (const gatewayStatus of ["pending", "unexpected", undefined]) {
    const refund = row({ amount: 12500, is_full: false });
    const databaseRefund: {
      status: "pending" | "processing" | "refunded" | "failed";
      paymentStatus: "paid" | "refund_processing" | "refund_pending" | "refunded";
      paymentAmountPaise: number;
      refundAmountPaise: number;
      attempts: number;
      nextAttemptAt: number | null;
      processingStartedAt: number | null;
      gatewayRefundId: string | null;
      gatewayRetryKey: string | null;
    } = {
      status: "pending" as "pending" | "processing" | "refunded" | "failed",
      paymentStatus: "paid",
      paymentAmountPaise: 20000,
      refundAmountPaise: 12500,
      attempts: 0,
      nextAttemptAt: null as number | null,
      processingStartedAt: null as number | null,
      gatewayRefundId: null as string | null,
      gatewayRetryKey: null as string | null,
    };
    const gatewayRefundsByPayment = new Map<string, RazorpayRefund[]>();
    let nowMs = 0;
    let postCalls = 0;
    const submittedPaymentIds: string[] = [];
    const lookupPaymentIds: string[] = [];
    const staleLogMessages: string[] = [];
    let dueClaimCount = 0;
    let dueRowsClaimed = 0;
    let staleRowsClaimed = 0;
    let submissionWrites = 0;
    let terminalStatusCallbacks = 0;
    let completionCallbacks = 0;
    let notificationWrites = 0;
    let staleRequeues = 0;
    let failRefundCalls = 0;

    const worker: RefundWorkerPorts = {
      claimStaleRefunds: async () => {
        const stale = databaseRefund.status === "processing"
          && databaseRefund.processingStartedAt !== null
          && databaseRefund.processingStartedAt <= nowMs - 30 * 60 * 1000
          && (databaseRefund.nextAttemptAt === null || databaseRefund.nextAttemptAt <= nowMs);
        if (!stale) return { data: [], error: null };
        databaseRefund.nextAttemptAt = nowMs + 30 * 60 * 1000;
        staleRowsClaimed++;
        return { data: [refund], error: null };
      },
      loadSubmissionState: async () => ({
        data: {
          razorpay_refund_id: databaseRefund.gatewayRefundId,
          gateway_retry_key: databaseRefund.gatewayRetryKey,
        },
        error: null,
      }),
      getRefunds: async (paymentId) => {
        lookupPaymentIds.push(paymentId);
        return gatewayRefundsByPayment.get(paymentId) ?? [];
      },
      recordGatewayStatus: async (_refundId, _gatewayId, status) => {
        terminalStatusCallbacks++;
        if (status === "processed") {
          databaseRefund.status = "refunded";
          databaseRefund.paymentStatus = "refunded";
          completionCallbacks++;
          notificationWrites++;
        }
        return { error: null };
      },
      requeueStaleRefund: async () => {
        staleRequeues++;
        if (
          databaseRefund.status === "processing"
          && databaseRefund.nextAttemptAt !== null
          && databaseRefund.nextAttemptAt > nowMs
        ) {
          databaseRefund.status = "pending";
          databaseRefund.nextAttemptAt = nowMs;
          databaseRefund.processingStartedAt = null;
          if (databaseRefund.paymentStatus === "refund_processing") {
            databaseRefund.paymentStatus = "refund_pending";
          }
        }
        return { error: null };
      },
      claimDueRefunds: async () => {
        dueClaimCount++;
        if (
          databaseRefund.status !== "pending"
          || (databaseRefund.nextAttemptAt !== null && databaseRefund.nextAttemptAt > nowMs)
        ) return { data: [], error: null };
        databaseRefund.status = "processing";
        databaseRefund.processingStartedAt = nowMs;
        databaseRefund.nextAttemptAt = null;
        dueRowsClaimed++;
        return { data: [refund], error: null };
      },
      submitRefund: async (request) => {
        postCalls++;
        const paymentId = request.path.split("/")[2];
        submittedPaymentIds.push(paymentId);
        assertEquals(paymentId, refund.razorpay_payment_id);
        assertEquals(request.body.amount, 12500);
        assertEquals(
          request.headers["X-Refund-Idempotency"],
          databaseRefund.gatewayRetryKey ?? refund.refund_id,
        );

        const externalGatewayRefund: RazorpayRefund = {
          id: "rfnd-pending",
          ...(gatewayStatus ? { status: gatewayStatus } : {}),
          notes: { refund_id: refund.refund_id },
        };
        gatewayRefundsByPayment.set(paymentId, [externalGatewayRefund]);
        return { id: externalGatewayRefund.id, ...(gatewayStatus ? { status: gatewayStatus } : {}) };
      },
      recordSubmission: async (_refundId, gatewayId, status) => {
        submissionWrites++;
        databaseRefund.gatewayRefundId = gatewayId;
        if (status === "processed") {
          databaseRefund.status = "refunded";
          databaseRefund.paymentStatus = "refunded";
          completionCallbacks++;
          notificationWrites++;
        } else if (status === "failed") {
          databaseRefund.attempts++;
          if (databaseRefund.attempts >= 5) {
            databaseRefund.status = "failed";
          } else {
            databaseRefund.status = "pending";
            databaseRefund.nextAttemptAt = nowMs
              + 5 * 2 ** (databaseRefund.attempts - 1) * 60 * 1000;
            databaseRefund.gatewayRefundId = null;
            databaseRefund.gatewayRetryKey = `retry-${databaseRefund.attempts}`;
          }
          databaseRefund.processingStartedAt = null;
          if (databaseRefund.paymentStatus === "refund_processing") {
            databaseRefund.paymentStatus = "refund_pending";
          }
        }
        return { error: null };
      },
      failRefund: async (_refundId, message) => {
        failRefundCalls++;
        if (databaseRefund.status === "processing") {
          databaseRefund.attempts++;
          databaseRefund.status = databaseRefund.attempts >= 5 ? "failed" : "pending";
          databaseRefund.nextAttemptAt = nowMs
            + 5 * 2 ** (databaseRefund.attempts - 1) * 60 * 1000;
          databaseRefund.processingStartedAt = null;
          if (databaseRefund.paymentStatus === "refund_processing") {
            databaseRefund.paymentStatus = "refund_pending";
          }
          assertEquals(message.length > 0, true);
        }
        return { error: null };
      },
      logStaleRefundDeferred: (result) => {
        staleLogMessages.push(`${result.refund_id}:${result.error ?? result.gateway_status ?? ""}`);
      },
    };

    const firstCycle = await processRefundWorkerCycle(worker);
    nowMs += 31 * 60 * 1000;
    const secondCycle = await processRefundWorkerCycle(worker);

    assertEquals(firstCycle.results.map((result) => result.action), ["deferred"]);
    assertEquals(secondCycle.stale_results.map((result) => result.action), ["deferred"]);
    assertEquals(secondCycle.results, []);
    assertEquals(postCalls, 1);
    assertEquals(submittedPaymentIds, [refund.razorpay_payment_id]);
    assertEquals(lookupPaymentIds, [refund.razorpay_payment_id]);
    assertEquals(dueClaimCount, 2);
    assertEquals(dueRowsClaimed, 1);
    assertEquals(staleRowsClaimed, 1);
    assertEquals(submissionWrites, 1);
    assertEquals(terminalStatusCallbacks, 0);
    assertEquals(completionCallbacks, 0);
    assertEquals(notificationWrites, 0);
    assertEquals(staleRequeues, 0);
    assertEquals(failRefundCalls, 0);
    assertEquals(staleLogMessages.length, 1);
    assertEquals(databaseRefund, {
      status: "processing",
      paymentStatus: "paid",
      paymentAmountPaise: 20000,
      refundAmountPaise: 12500,
      attempts: 0,
      nextAttemptAt: nowMs + 30 * 60 * 1000,
      processingStartedAt: 0,
      gatewayRefundId: "rfnd-pending",
      gatewayRetryKey: null,
    });
  }
});

Deno.test("MN-REFUND-SUBMIT-PROCESSED: fresh processed response resolves once with no next-cycle post", async () => {
  const refund = row({ amount: 20000, is_full: true });
  let nowMs = 100;
  const databaseRefund = {
    status: "pending" as "pending" | "processing" | "refunded" | "failed",
    paymentStatus: "refund_pending" as "refund_pending" | "refund_processing" | "refunded",
    paymentAmountPaise: 20000,
    refundAmountPaise: 20000,
    refundRows: 1,
    attempts: 0,
    nextAttemptAt: null as number | null,
    gatewayRefundId: null as string | null,
    processingStartedAt: null as number | null,
  };
  const returnedGatewayId = "rfnd-mn01-processed";
  let postCalls = 0;
  let gatewayLookups = 0;
  let dueRowsClaimed = 0;
  let submissionCallbacks = 0;
  let processedCallbacks = 0;
  let processedEvents = 0;
  let completionNotifications = 0;
  let statusRpcCallbacks = 0;
  let failRefundCalls = 0;
  const submittedRequests: {
    paymentId: string;
    amount: number;
    refundId: string;
    paymentNote: string;
    idempotencyKey: string;
  }[] = [];

  const worker: RefundWorkerPorts = {
    claimStaleRefunds: async () => ({ data: [], error: null }),
    loadSubmissionState: async () => ({
      data: {
        razorpay_refund_id: databaseRefund.gatewayRefundId,
        gateway_retry_key: null,
      },
      error: null,
    }),
    getRefunds: async () => {
      gatewayLookups++;
      return [];
    },
    recordGatewayStatus: async () => {
      statusRpcCallbacks++;
      return { error: null };
    },
    requeueStaleRefund: async () => ({ error: null }),
    claimDueRefunds: async () => {
      if (
        databaseRefund.status !== "pending"
        || (databaseRefund.nextAttemptAt !== null && databaseRefund.nextAttemptAt > nowMs)
      ) return { data: [], error: null };
      databaseRefund.status = "processing";
      databaseRefund.paymentStatus = "refund_processing";
      databaseRefund.processingStartedAt = nowMs;
      databaseRefund.nextAttemptAt = null;
      dueRowsClaimed++;
      return { data: [refund], error: null };
    },
    submitRefund: async (request) => {
      postCalls++;
      const paymentId = request.path.split("/")[2];
      submittedRequests.push({
        paymentId,
        amount: request.body.amount,
        refundId: request.body.notes.refund_id,
        paymentNote: request.body.notes.payment_id,
        idempotencyKey: request.headers["X-Refund-Idempotency"],
      });
      assertEquals(databaseRefund.status, "processing");
      assertEquals(databaseRefund.paymentStatus, "refund_processing");
      assertEquals(request.body.notes.payment_id, refund.payment_id);
      assertEquals(request.headers["X-Refund-Idempotency"], refund.refund_id);
      assertEquals(processedCallbacks, 0);
      assertEquals(processedEvents, 0);
      assertEquals(completionNotifications, 0);
      return { id: returnedGatewayId, status: "processed" };
    },
    recordSubmission: async (refundId, gatewayRefundId, status) => {
      submissionCallbacks++;
      assertEquals(refundId, refund.refund_id);
      assertEquals(gatewayRefundId, returnedGatewayId);
      assertEquals(status, "processed");
      if (databaseRefund.status !== "processing") {
        return { error: { message: "refund is not claimed for processing" } };
      }
      databaseRefund.gatewayRefundId = gatewayRefundId;
      databaseRefund.status = "refunded";
      databaseRefund.paymentStatus = "refunded";
      databaseRefund.nextAttemptAt = null;
      processedCallbacks++;
      processedEvents++;
      completionNotifications++;
      return { error: null };
    },
    failRefund: async (_refundId, message) => {
      failRefundCalls++;
      if (databaseRefund.status === "processing") {
        databaseRefund.attempts++;
        databaseRefund.status = databaseRefund.attempts >= 5 ? "failed" : "pending";
        databaseRefund.nextAttemptAt = nowMs
          + 5 * 2 ** (databaseRefund.attempts - 1) * 60 * 1000;
        databaseRefund.processingStartedAt = null;
        if (databaseRefund.paymentStatus === "refund_processing") {
          databaseRefund.paymentStatus = "refund_pending";
        }
        assertEquals(message.length > 0, true);
      }
      return { error: null };
    },
    logStaleRefundDeferred: () => undefined,
  };

  const firstCycle = await processRefundWorkerCycle(worker);
  const nextCycle = await processRefundWorkerCycle(worker);

  assertEquals(firstCycle.results.map((result) => result.action), ["completed"]);
  assertEquals(nextCycle.stale_results, []);
  assertEquals(nextCycle.results, []);
  assertEquals(dueRowsClaimed, 1);
  assertEquals(postCalls, 1);
  assertEquals(gatewayLookups, 0);
  assertEquals(submittedRequests, [{
    paymentId: refund.razorpay_payment_id,
    amount: 20000,
    refundId: refund.refund_id,
    paymentNote: refund.payment_id,
    idempotencyKey: refund.refund_id,
  }]);
  assertEquals(submissionCallbacks, 1);
  assertEquals(processedCallbacks, 1);
  assertEquals(statusRpcCallbacks, 0);
  assertEquals(processedEvents, 1);
  assertEquals(completionNotifications, 1);
  assertEquals(failRefundCalls, 0);
  assertEquals(databaseRefund, {
    status: "refunded",
    paymentStatus: "refunded",
    paymentAmountPaise: 20000,
    refundAmountPaise: 20000,
    refundRows: 1,
    attempts: 0,
    nextAttemptAt: null,
    gatewayRefundId: returnedGatewayId,
    processingStartedAt: nowMs,
  });
});

Deno.test("stale refund failures are logged before a later due-claim error returns", async () => {
  const refund = row({ razorpay_refund_id: "rfnd-lookup-failed" });
  const events: string[] = [];
  const ports: RefundWorkerPorts = {
    claimStaleRefunds: async () => ({ data: [refund], error: null }),
    loadSubmissionState: async () => ({
      data: { razorpay_refund_id: "rfnd-lookup-failed", gateway_retry_key: null },
      error: null,
    }),
    getRefunds: async () => {
      throw new Error("gateway lookup failed");
    },
    recordGatewayStatus: async () => ({ error: null }),
    requeueStaleRefund: async () => ({ error: null }),
    claimDueRefunds: async () => {
      events.push("due-claim");
      return { data: null, error: { message: "due claim failed" } };
    },
    submitRefund: async () => ({ id: "unused" }),
    recordSubmission: async () => ({ error: null }),
    failRefund: async () => ({ error: null }),
    logStaleRefundDeferred: (result) => {
      events.push(`stale-log:${result.error}`);
    },
  };

  const result = await processRefundWorkerCycle(ports);
  assertEquals(result.error, "due claim failed");
  assertEquals(result.stale_results[0]?.action, "deferred");
  assertEquals(events, ["stale-log:gateway lookup failed", "due-claim"]);
});
