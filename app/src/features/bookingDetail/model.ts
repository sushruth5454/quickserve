import { getRuntimeBrandName } from '../../branding/runtimeBrandName';
import { formatINR } from '../../lib/money';
import type { BookingArchetype, BookingStatus, Payment, PaymentSchedule } from '../../lib/types';

export interface BookingHeroCopy {
  title: string;
  subtitle?: string;
}

export function fmt(iso: string) {
  return new Date(iso).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}

export function shouldShowPaymentRow(payment: Payment): boolean {
  return payment.status !== 'failed'
    || (!payment.cancel_link_pending && payment.funding_source !== 'coins');
}

export function paymentRowLabel(
  payment: Payment,
  schedules: Pick<PaymentSchedule, 'payment_id' | 'label'>[],
): string {
  const scheduleLabel = schedules.find((schedule) => schedule.payment_id === payment.id)?.label;
  const label = payment.purpose === 'visit_fee' ? 'Visit fee'
    : payment.purpose === 'platform_fee' ? 'Platform fee'
      : payment.purpose === 'advance' ? 'Advance'
        : payment.purpose === 'milestone' ? scheduleLabel ?? 'Milestone payment'
          : payment.purpose === 'final' ? scheduleLabel ?? 'Final payment'
            : payment.purpose === 'balance' ? 'Balance payment'
              : payment.purpose === 'fixed' || payment.purpose === 'package' ? 'Package payment'
                : payment.purpose === 'addon' ? 'Add-on payment'
                  : payment.purpose === 'session' ? 'Session payment'
                    : 'Job payment';
  return payment.funding_source === 'coins' ? `${label} · Seva Coins` : label;
}

export function paymentRefundPresentation(payment: Payment): {
  amountPaise: number;
  status: string;
  at: string | null;
}[] {
  const processedAmountPaise = (payment.refunds ?? [])
    .filter((refund) => refund.status === 'refunded')
    .reduce((sum, refund) => sum + refund.amount, 0);
  const statusLabels = {
    pending: 'queued',
    processing: 'processing',
    refunded: processedAmountPaise >= payment.amount ? 'fully processed' : 'partially processed',
    failed: 'failed',
  } as const;
  return (payment.refunds ?? []).map((refund) => ({
    amountPaise: refund.amount,
    status: statusLabels[refund.status],
    at: refund.processed_at ?? refund.created_at ?? null,
  }));
}

export function heroCopy(p: {
  status: BookingStatus;
  archetype: BookingArchetype;
  isCustomer: boolean;
  viewerRole?: 'customer' | 'provider_owner' | 'manager' | 'staff' | 'admin';
  first: string;
  visitFee: number;
  startCode: string | null;
  endCode: string | null;
  changeOrderOpen: boolean;
  cancelledReason: string | null;
  defaultStatusLabel: string;
  deliveryReview?: boolean;
  deliveryReviewDeadlineAt?: string | null;
  closureReason?: string | null;
  startWindowOpen?: boolean;
  startWindowReason?: string | null;
  startOpensAt?: string | null;
  serverNow?: string;
  brandName?: string;
}): BookingHeroCopy {
  const { first } = p;
  const refundLine = 'No further work is scheduled. Check Payments below for charges and any refund.';
  if (p.viewerRole && !['customer', 'provider_owner'].includes(p.viewerRole)) {
    return { title: p.defaultStatusLabel, subtitle: 'Read-only booking view. Contact the booking owner for actions.' };
  }
  if (p.isCustomer) {
    switch (p.status) {
      case 'pending_payment':
        if (p.archetype === 'proposal') return { title: 'Pay the advance to confirm', subtitle: `Your hold keeps ${first} reserved for 30 minutes. Pay the booking advance and platform fee below.` };
        if (p.archetype === 'fixed') return { title: 'Pay to confirm your booking', subtitle: `Pay the package price to send the booking to ${first}. See Payments for any later refund outcome.` };
        if (p.archetype === 'time_based') return { title: 'Pay to confirm your session', subtitle: `Pay for the session to send it to ${first}. See Payments for any later refund outcome.` };
        return { title: 'Pay the visit fee to send your request', subtitle: `${first} is notified as soon as the ${formatINR(p.visitFee)} visit fee is paid. It's adjusted in your final bill.` };
      case 'confirmed':
        if (p.archetype === 'proposal') return { title: 'Booking confirmed', subtitle: p.startCode ? `Share code ${p.startCode} with ${first} when the work starts.` : `Share your start code with ${first} when the work starts.` };
        return { title: 'Booking confirmed', subtitle: `${first} has your booking. Any remaining milestones are in the payment timeline.` };
      case 'delivery_pending':
        return { title: `Waiting for ${first}'s delivery`, subtitle: 'Review the delivery when it arrives. The final milestone is due on delivery.' };
      case 'requested':
        return {
          title: `Waiting for ${first} to accept`,
          subtitle: 'Your provider has been notified. Check Payments for the recorded payment and refund outcome.',
        };
      case 'accepted':
        return { title: `${first} accepted your booking`, subtitle: p.startCode ? `Share code ${p.startCode} when ${first} arrives.` : `Share your start code when ${first} arrives.` };
      case 'en_route':
        return { title: `${first} is on the way`, subtitle: p.startCode ? `Share code ${p.startCode} when they arrive.` : 'Keep your start code ready.' };
      case 'inspecting':
        return { title: `${first} is inspecting the problem`, subtitle: "You'll get an itemised quote to approve before any work starts." };
      case 'quote_sent':
        return { title: `${first} sent a quote — review & approve`, subtitle: 'Nothing more is charged until you approve.' };
      case 'awaiting_payment':
        return { title: 'Pay the balance to start work', subtitle: 'Review the payment details below before continuing.' };
      case 'in_progress':
        return p.changeOrderOpen
          ? { title: `${first} sent a change order`, subtitle: 'Review the extra work below. Declining keeps the approved scope.' }
          : { title: 'Work in progress', subtitle: 'Check Payments below for current payment details.' };
      case 'completion_requested':
        if (p.archetype === 'proposal' && p.deliveryReview) {
          const deadline = p.deliveryReviewDeadlineAt
            ? ` Review by ${new Date(p.deliveryReviewDeadlineAt).toLocaleString('en-IN')}.`
            : '';
          return {
            title: 'Review the delivery',
            subtitle: `Open the delivered work below, pay any outstanding milestone, then accept.${deadline}`,
          };
        }
        return { title: `${first} marked the job done`, subtitle: 'Check the work, then share your completion code if everything is right.' };
      case 'completed':
      case 'closed':
        return { title: 'Job completed', subtitle: `Thanks for booking with ${p.brandName ?? getRuntimeBrandName()}.` };
      case 'closed_no_work':
        return p.closureReason === 'quote_declined'
          ? { title: 'Quote declined — no further work', subtitle: 'Check Payments below for the inspection charge and any refund.' }
          : p.closureReason === 'quote_payment_timeout'
            ? { title: 'Quote expired — no further work', subtitle: 'The payment window expired. Check Payments below for charges and any refund.' }
            : { title: 'Closed — no work done', subtitle: 'Check Payments below for charges and any refund.' };
      case 'declined':
        return { title: `${first} couldn't take this job`, subtitle: refundLine };
      case 'expired':
        return { title: 'Request expired', subtitle: refundLine };
      case 'cancelled':
        return { title: 'Booking cancelled', subtitle: p.cancelledReason ?? 'See Payments below for any refund.' };
      case 'disputed':
        return { title: 'Support is reviewing your report', subtitle: 'Payment to the pro is paused until it is resolved.' };
      case 'refunded':
        return { title: 'Refund arranged', subtitle: 'Check Payments below for the refund status.' };
    }
  }

  switch (p.status) {
    case 'confirmed':
      if (p.archetype === 'proposal') {
        if (p.startWindowReason === 'payment_due') {
          return { title: 'Booking confirmed', subtitle: 'Pay the due milestone before starting work.' };
        }
        if (p.startWindowOpen === false && p.startOpensAt && p.serverNow
          && Date.parse(p.startOpensAt) > Date.parse(p.serverNow)) {
          return {
            title: 'Booking confirmed',
            subtitle: `The start-code window opens ${new Date(p.startOpensAt).toLocaleString('en-IN')}.`,
          };
        }
        if (p.startWindowOpen === false) {
          return { title: 'Booking confirmed', subtitle: 'The start-code window is not open. Refresh booking details before starting.' };
        }
        return { title: 'Booking confirmed', subtitle: `When work starts, ask ${first} for the start code.` };
      }
      return { title: p.defaultStatusLabel };
    case 'delivery_pending':
      return { title: 'Prepare the deliverables', subtitle: `Submit the delivery links so ${first} can review them.` };
    case 'requested':
      return { title: `New request from ${first}`, subtitle: 'Accept or decline from your Jobs tab within 15 minutes.' };
    case 'accepted':
      if (p.archetype === 'time_based' && p.startWindowOpen === false) {
        if (p.startWindowReason === 'payment_due') {
          return { title: 'Session accepted', subtitle: 'Pay the due session obligation before starting.' };
        }
        if (p.startOpensAt && p.serverNow && Date.parse(p.startOpensAt) > Date.parse(p.serverNow)) {
          return {
            title: 'Session accepted',
            subtitle: `The start-code window opens ${new Date(p.startOpensAt).toLocaleString('en-IN')}.`,
          };
        }
        return { title: 'Session accepted', subtitle: 'The start-code window is not open. Refresh booking details before starting.' };
      }
      return { title: `Head to ${first}'s address`, subtitle: 'Tap Start trip when you leave.' };
    case 'en_route':
      return { title: 'Arrived? Enter the start code', subtitle: `Ask ${first} for the 4-digit start code.` };
    case 'inspecting':
      return { title: 'Inspect and send a quote', subtitle: 'List labour, parts and other charges. The customer approves and pays before work starts.' };
    case 'quote_sent':
      return { title: 'Quote sent — waiting for approval', subtitle: 'Sending a new quote replaces the open one.' };
    case 'awaiting_payment':
      return { title: 'Quote approved', subtitle: `Waiting for ${first}'s payment before work starts.` };
    case 'in_progress':
      return p.changeOrderOpen
        ? { title: 'Work in progress', subtitle: `A change order is waiting for ${first}'s approval.` }
        : { title: 'Work in progress', subtitle: 'Mark the job done when you finish.' };
    case 'completion_requested':
      if (p.archetype === 'proposal' && p.deliveryReview) {
        return {
          title: 'Delivery sent',
          subtitle: 'Waiting for the customer to review and pay the final milestone.',
        };
      }
      return { title: 'Enter the completion code', subtitle: `Ask ${first} for the completion code.` };
    case 'completed':
    case 'closed':
      return { title: 'Job complete', subtitle: 'Check Payments below for the current payment and payout status.' };
    case 'disputed':
      return { title: 'Customer raised a dispute', subtitle: 'Your payout is on hold until support resolves it.' };
    case 'refunded':
      return { title: 'Refund arranged', subtitle: 'Check Payments below for the refund status.' };
    case 'cancelled':
      return { title: 'Booking cancelled', subtitle: p.cancelledReason ?? undefined };
    case 'closed_no_work':
      return p.closureReason === 'quote_payment_timeout'
        ? { title: 'Quote expired — no further work', subtitle: 'The payment window expired. Check Payments for the final outcome.' }
        : p.closureReason === 'quote_declined'
          ? { title: 'Quote declined — no further work', subtitle: 'Check Payments for the final outcome.' }
          : { title: p.defaultStatusLabel, subtitle: 'Check Payments for the final outcome.' };
    case 'declined':
    case 'expired':
      return { title: p.defaultStatusLabel, subtitle: 'No further work is scheduled. Check Payments for the final outcome.' };
    default:
      return { title: p.defaultStatusLabel };
  }
}

export function canReportProposalPaymentDefault(
  schedules: Pick<PaymentSchedule, 'status' | 'due_at' | 'reminded_at'>[],
  bookingStatus: BookingStatus,
  deliveryStatus: string | null | undefined,
  nowMs = Date.now(),
): boolean {
  if (!['confirmed', 'in_progress', 'completion_requested'].includes(bookingStatus)) return false;
  if (bookingStatus === 'completion_requested' && deliveryStatus !== 'submitted') return false;
  const graceCutoff = nowMs - 48 * 60 * 60 * 1000;
  return schedules.some((schedule) => {
    if (schedule.status !== 'due' || !schedule.reminded_at || !schedule.due_at) return false;
    const dueAt = Date.parse(schedule.due_at);
    return Number.isFinite(dueAt) && dueAt <= graceCutoff;
  });
}
