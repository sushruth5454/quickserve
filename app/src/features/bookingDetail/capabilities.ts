import type { Booking, BookingStatus } from '../../lib/types';

export type BookingViewerRole = 'customer' | 'provider_owner' | 'manager' | 'staff' | 'admin';
export type NoShowParty = 'customer' | 'provider';

export interface BookingUiCapabilities {
  booking_id: string;
  status: BookingStatus;
  viewer_role: BookingViewerRole;
  actual_party: NoShowParty | null;
  server_now: string;
  can_report_no_show: boolean;
  report_party: NoShowParty | null;
  no_show_opens_at: string | null;
  no_show_reason: string | null;
  can_manage_quotes: boolean;
  manage_quotes_reason: string | null;
  can_respond_to_quote: boolean;
  respond_to_quote_reason: string | null;
  can_cancel: boolean;
  cancel_reason: string | null;
  can_cancel_delivery: boolean;
  can_provider_cancel: boolean;
  provider_cancel_reason: string | null;
  can_start_trip: boolean;
  start_trip_reason: string | null;
  can_verify_start: boolean;
  verify_start_reason: string | null;
  can_verify_completion: boolean;
  verify_completion_reason: string | null;
  can_confirm_completion: boolean;
  confirm_completion_reason: string | null;
  can_request_completion: boolean;
  request_completion_reason: string | null;
  start_opens_at: string | null;
  start_window_open: boolean;
  start_window_reason: string | null;
  can_begin_delivery: boolean;
  begin_delivery_reason: string | null;
  can_submit_delivery: boolean;
  submit_delivery_reason: string | null;
  can_accept_delivery: boolean;
  accept_delivery_reason: string | null;
  delivery_review_deadline_at: string | null;
  can_request_revision: boolean;
  revision_reason: string | null;
  can_report_payment_default: boolean;
  payment_default_reason: string | null;
  can_dispute: boolean;
  dispute_reason: string | null;
  closed_dispute_deadline_at: string | null;
  can_review: boolean;
  review_reason: string | null;
  review_id: string | null;
  closure_reason: string | null;
  can_pay_due: boolean;
  pay_due_reason: string | null;
  can_pay_pending_quote: boolean;
  pay_pending_quote_reason: string | null;
  payable_quote_id: string | null;
}

export type ReviewAction = 'leave' | 'view';

export function reviewActionFor(
  capabilities: Pick<BookingUiCapabilities, 'can_review' | 'review_id'>,
): ReviewAction | null {
  if (capabilities.review_id) return 'view';
  return capabilities.can_review ? 'leave' : null;
}

export function reviewReadOnlyExplanation(reason: string | null): string {
  switch (reason) {
    case 'customer_required':
      return 'Only the booking customer can leave a review.';
    case 'already_reviewed':
      return 'A review has already been submitted for this booking.';
    case 'booking_not_complete':
      return 'Reviews are available after a booking is completed or closed.';
    case 'booking_not_paid_in_app':
      return 'This booking does not currently meet the requirements for an in-app review.';
    case 'capability_read_unavailable':
      return 'Review eligibility is temporarily unavailable. Refresh to try again.';
    default:
      return 'A review is not available for this booking.';
  }
}

const ROLES = new Set<BookingViewerRole>(['customer', 'provider_owner', 'manager', 'staff', 'admin']);
const STATUSES = new Set<BookingStatus>([
  'pending_payment', 'confirmed', 'requested', 'accepted', 'en_route', 'inspecting',
  'quote_sent', 'awaiting_payment', 'in_progress', 'delivery_pending',
  'completion_requested', 'completed', 'closed', 'closed_no_work', 'declined',
  'expired', 'cancelled', 'disputed', 'refunded',
]);

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('The server returned no booking capability data.');
  }
  return value as Record<string, unknown>;
}

function boolean(value: Record<string, unknown>, key: string): boolean {
  return value[key] === true;
}

function nullableString(value: Record<string, unknown>, key: string): string | null {
  return typeof value[key] === 'string' ? value[key] as string : null;
}

export function parseBookingUiCapabilities(raw: unknown): BookingUiCapabilities {
  const row = record(Array.isArray(raw) ? raw[0] : raw);
  const role = row.viewer_role;
  const status = row.status;
  const actualParty = row.actual_party;
  const reportParty = row.report_party;
  if (
    typeof row.booking_id !== 'string'
    || typeof row.server_now !== 'string'
    || typeof role !== 'string'
    || !ROLES.has(role as BookingViewerRole)
    || typeof status !== 'string'
    || !STATUSES.has(status as BookingStatus)
    || (actualParty !== null && actualParty !== 'customer' && actualParty !== 'provider')
    || (reportParty !== null && reportParty !== 'customer' && reportParty !== 'provider')
  ) {
    throw new Error('The server returned invalid booking capability data.');
  }

  return {
    booking_id: row.booking_id,
    status: status as BookingStatus,
    viewer_role: role as BookingViewerRole,
    actual_party: actualParty as NoShowParty | null,
    server_now: row.server_now,
    can_report_no_show: boolean(row, 'can_report_no_show'),
    report_party: reportParty as NoShowParty | null,
    no_show_opens_at: nullableString(row, 'no_show_opens_at'),
    no_show_reason: nullableString(row, 'no_show_reason'),
    can_manage_quotes: boolean(row, 'can_manage_quotes'),
    manage_quotes_reason: nullableString(row, 'manage_quotes_reason'),
    can_respond_to_quote: boolean(row, 'can_respond_to_quote'),
    respond_to_quote_reason: nullableString(row, 'respond_to_quote_reason'),
    can_cancel: boolean(row, 'can_cancel'),
    cancel_reason: nullableString(row, 'cancel_reason'),
    can_cancel_delivery: boolean(row, 'can_cancel_delivery'),
    can_provider_cancel: boolean(row, 'can_provider_cancel'),
    provider_cancel_reason: nullableString(row, 'provider_cancel_reason'),
    can_start_trip: boolean(row, 'can_start_trip'),
    start_trip_reason: nullableString(row, 'start_trip_reason'),
    can_verify_start: boolean(row, 'can_verify_start'),
    verify_start_reason: nullableString(row, 'verify_start_reason'),
    can_verify_completion: boolean(row, 'can_verify_completion'),
    verify_completion_reason: nullableString(row, 'verify_completion_reason'),
    can_confirm_completion: boolean(row, 'can_confirm_completion'),
    confirm_completion_reason: nullableString(row, 'confirm_completion_reason'),
    can_request_completion: boolean(row, 'can_request_completion'),
    request_completion_reason: nullableString(row, 'request_completion_reason'),
    start_opens_at: nullableString(row, 'start_opens_at'),
    start_window_open: boolean(row, 'start_window_open'),
    start_window_reason: nullableString(row, 'start_window_reason'),
    can_begin_delivery: boolean(row, 'can_begin_delivery'),
    begin_delivery_reason: nullableString(row, 'begin_delivery_reason'),
    can_submit_delivery: boolean(row, 'can_submit_delivery'),
    submit_delivery_reason: nullableString(row, 'submit_delivery_reason'),
    can_accept_delivery: boolean(row, 'can_accept_delivery'),
    accept_delivery_reason: nullableString(row, 'accept_delivery_reason'),
    delivery_review_deadline_at: nullableString(row, 'delivery_review_deadline_at'),
    can_request_revision: boolean(row, 'can_request_revision'),
    revision_reason: nullableString(row, 'revision_reason'),
    can_report_payment_default: boolean(row, 'can_report_payment_default'),
    payment_default_reason: nullableString(row, 'payment_default_reason'),
    can_dispute: boolean(row, 'can_dispute'),
    dispute_reason: nullableString(row, 'dispute_reason'),
    closed_dispute_deadline_at: nullableString(row, 'closed_dispute_deadline_at'),
    can_review: boolean(row, 'can_review'),
    review_reason: nullableString(row, 'review_reason'),
    review_id: nullableString(row, 'review_id'),
    closure_reason: nullableString(row, 'closure_reason'),
    can_pay_due: boolean(row, 'can_pay_due'),
    pay_due_reason: nullableString(row, 'pay_due_reason'),
    can_pay_pending_quote: boolean(row, 'can_pay_pending_quote'),
    pay_pending_quote_reason: nullableString(row, 'pay_pending_quote_reason'),
    payable_quote_id: nullableString(row, 'payable_quote_id'),
  };
}

export type DeliveryFooterAction = 'accept' | 'pay' | 'none';

export function selectDeliveryFooterAction(
  capabilities: BookingUiCapabilities,
  dueNow: number,
  scheduleUnavailable: boolean,
): DeliveryFooterAction {
  if (capabilities.viewer_role !== 'customer') return 'none';
  if (capabilities.can_accept_delivery) return 'accept';
  if (capabilities.can_pay_due && dueNow > 0 && !scheduleUnavailable) return 'pay';
  return 'none';
}

export function demoBookingUiCapabilities(
  booking: Booking,
  userId: string,
  businessRole: 'owner' | 'manager' | 'staff' | null,
): BookingUiCapabilities {
  const isCustomer = booking.customer_id === userId;
  const role: BookingViewerRole = isCustomer
    ? 'customer'
    : businessRole === 'owner' || booking.provider_id === userId
      ? 'provider_owner'
      : businessRole ?? 'staff';
  const owner = role === 'provider_owner';
  const customer = role === 'customer';
  const active = ['pending_payment', 'requested', 'accepted', 'confirmed', 'en_route', 'inspecting',
    'quote_sent', 'awaiting_payment', 'in_progress'].includes(booking.status);
  return {
    booking_id: booking.id,
    status: booking.status,
    viewer_role: role,
    actual_party: customer ? 'customer' : owner ? 'provider' : null,
    server_now: new Date().toISOString(),
    can_report_no_show: false,
    report_party: null,
    no_show_opens_at: null,
    no_show_reason: 'Demo no-show reporting is unavailable.',
    can_manage_quotes: (owner || role === 'manager')
      && ['inspecting', 'quote_sent', 'in_progress'].includes(booking.status),
    manage_quotes_reason: null,
    can_respond_to_quote: customer && ['quote_sent', 'in_progress'].includes(booking.status),
    respond_to_quote_reason: null,
    can_cancel: customer && active,
    cancel_reason: null,
    can_cancel_delivery: false,
    can_provider_cancel: owner
      && ['requested', 'accepted', 'confirmed', 'en_route', 'inspecting', 'quote_sent', 'awaiting_payment'].includes(booking.status),
    provider_cancel_reason: null,
    can_start_trip: owner && booking.status === 'accepted' && booking.archetype !== 'time_based',
    start_trip_reason: null,
    can_verify_start: owner && (
      booking.status === 'en_route'
      || (booking.status === 'accepted' && booking.archetype === 'time_based')
      || (booking.status === 'confirmed' && booking.archetype === 'proposal')
    ),
    verify_start_reason: null,
    can_verify_completion: owner && booking.status === 'completion_requested',
    verify_completion_reason: null,
    can_confirm_completion: customer && booking.status === 'completion_requested',
    confirm_completion_reason: null,
    can_request_completion: owner && booking.status === 'in_progress'
      && (booking.archetype !== 'proposal' || booking.delivery_status === 'not_applicable'),
    request_completion_reason: null,
    start_opens_at: booking.scheduled_at,
    start_window_open: true,
    start_window_reason: null,
    can_begin_delivery: owner
      && booking.archetype === 'proposal'
      && booking.status === 'in_progress'
      && booking.delivery_status === 'pending',
    begin_delivery_reason: null,
    can_submit_delivery: owner
      && booking.archetype === 'proposal'
      && booking.status === 'delivery_pending',
    submit_delivery_reason: null,
    can_accept_delivery: customer
      && booking.archetype === 'proposal'
      && booking.status === 'completion_requested'
      && booking.delivery_status === 'submitted',
    accept_delivery_reason: null,
    delivery_review_deadline_at: null,
    can_request_revision: customer
      && booking.archetype === 'proposal'
      && booking.status === 'completion_requested'
      && booking.delivery_status === 'submitted',
    revision_reason: null,
    can_report_payment_default: false,
    payment_default_reason: null,
    can_dispute: customer && ['in_progress', 'delivery_pending', 'completion_requested', 'completed', 'closed'].includes(booking.status),
    dispute_reason: null,
    closed_dispute_deadline_at: null,
    can_review: customer && ['completed', 'closed'].includes(booking.status),
    review_reason: null,
    review_id: null,
    closure_reason: null,
    can_pay_due: customer && ['pending_payment', 'awaiting_payment', 'in_progress', 'completion_requested'].includes(booking.status),
    pay_due_reason: null,
    can_pay_pending_quote: customer && ['awaiting_payment', 'in_progress'].includes(booking.status),
    pay_pending_quote_reason: null,
    payable_quote_id: null,
  };
}

export function unavailableBookingUiCapabilities(
  booking: Booking,
  userId: string,
  canRespondToQuote = false,
): BookingUiCapabilities {
  const isCustomer = booking.customer_id === userId;
  const isProviderOwner = booking.provider_id === userId;
  const base = demoBookingUiCapabilities(booking, userId, null);
  const deliveryDueAt = (booking as Booking & { delivery_due_at?: string | null }).delivery_due_at;
  const canCancelDelivery = isCustomer
    && booking.archetype === 'proposal'
    && booking.status === 'delivery_pending'
    && !!deliveryDueAt
    && Date.now() > Date.parse(deliveryDueAt) + 48 * 60 * 60 * 1000;
  const customerCanCancel = isCustomer && (
    ['pending_payment', 'requested', 'accepted', 'confirmed', 'en_route',
      'inspecting', 'quote_sent', 'awaiting_payment', 'in_progress',
      'completion_requested'].includes(booking.status)
    || canCancelDelivery
  );
  const customerCanPay = isCustomer
    && ['pending_payment', 'awaiting_payment', 'in_progress', 'completion_requested'].includes(booking.status);
  const pendingQuoteCanPay = isCustomer
    && ['awaiting_payment', 'in_progress'].includes(booking.status)
    && !!booking.approved_quote_id;

  return {
    ...base,
    actual_party: isCustomer ? 'customer' : isProviderOwner ? 'provider' : null,
    can_report_no_show: false,
    report_party: null,
    no_show_opens_at: null,
    no_show_reason: 'capability_read_unavailable',
    can_manage_quotes: false,
    manage_quotes_reason: 'capability_read_unavailable',
    can_respond_to_quote: isCustomer && canRespondToQuote,
    respond_to_quote_reason: isCustomer && canRespondToQuote ? null : 'capability_read_unavailable',
    can_cancel: customerCanCancel,
    cancel_reason: customerCanCancel ? null : 'capability_read_unavailable',
    can_cancel_delivery: canCancelDelivery,
    can_provider_cancel: false,
    provider_cancel_reason: 'capability_read_unavailable',
    can_start_trip: false,
    start_trip_reason: 'capability_read_unavailable',
    can_verify_start: false,
    verify_start_reason: 'capability_read_unavailable',
    can_verify_completion: false,
    verify_completion_reason: 'capability_read_unavailable',
    can_confirm_completion: false,
    confirm_completion_reason: 'capability_read_unavailable',
    can_request_completion: false,
    request_completion_reason: 'capability_read_unavailable',
    start_opens_at: null,
    start_window_open: false,
    start_window_reason: 'capability_read_unavailable',
    can_begin_delivery: false,
    begin_delivery_reason: 'capability_read_unavailable',
    can_submit_delivery: false,
    submit_delivery_reason: 'capability_read_unavailable',
    can_accept_delivery: false,
    accept_delivery_reason: 'capability_read_unavailable',
    delivery_review_deadline_at: null,
    can_request_revision: false,
    revision_reason: 'capability_read_unavailable',
    can_report_payment_default: false,
    payment_default_reason: 'capability_read_unavailable',
    can_dispute: isCustomer
      && ['in_progress', 'delivery_pending', 'completion_requested', 'completed', 'closed'].includes(booking.status),
    dispute_reason: 'capability_read_unavailable',
    closed_dispute_deadline_at: null,
    can_review: false,
    review_reason: 'capability_read_unavailable',
    review_id: null,
    can_pay_due: customerCanPay,
    pay_due_reason: customerCanPay ? null : 'capability_read_unavailable',
    can_pay_pending_quote: pendingQuoteCanPay,
    pay_pending_quote_reason: pendingQuoteCanPay ? null : 'capability_read_unavailable',
    payable_quote_id: pendingQuoteCanPay ? booking.approved_quote_id : null,
  };
}
