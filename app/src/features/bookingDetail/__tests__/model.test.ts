import { canReportProposalPaymentDefault, fmt, heroCopy, paymentRefundPresentation, paymentRowLabel, shouldShowPaymentRow } from '../model';
import type { Payment, PaymentSchedule } from '../../../lib/types';
import { canManageServiceQuotes, canPayPendingQuoteWithoutSchedule, getQuoteApprovalMode, getQuoteEditorMode } from '../../../lib/fixedBooking';
import {
  selectDeliveryFooterAction,
  unavailableBookingUiCapabilities,
  type BookingUiCapabilities,
} from '../capabilities';

jest.mock('../../../lib/supabase', () => ({ supabase: {} }));

describe('payment row presentation', () => {
  const payment = (overrides: Partial<Payment> = {}): Payment => ({
    id: 'payment-1',
    booking_id: 'booking-1',
    quote_id: null,
    purpose: 'milestone',
    amount: 12500,
    status: 'paid',
    funding_source: 'customer',
    cancel_link_pending: false,
    schedule_id: 'schedule-1',
    created_at: '2026-11-18T10:00:00.000Z',
    paid_at: '2026-11-18T10:01:00.000Z',
    ...overrides,
  });

  it('labels payment purposes and uses the matching schedule label for milestones', () => {
    const schedules = [{
      id: 'schedule-1',
      payment_id: 'payment-1',
      label: 'Final milestone',
    }] as PaymentSchedule[];

    expect(paymentRowLabel(payment({ purpose: 'platform_fee' }), [])).toBe('Platform fee');
    expect(paymentRowLabel(payment({ purpose: 'advance' }), [])).toBe('Advance');
    expect(paymentRowLabel(payment(), schedules)).toBe('Final milestone');
  });

  it('hides only abandoned-link and coins-funded failed payments', () => {
    expect(shouldShowPaymentRow(payment({ status: 'failed', cancel_link_pending: true }))).toBe(false);
    expect(shouldShowPaymentRow(payment({ status: 'failed', funding_source: 'coins' }))).toBe(false);
    expect(shouldShowPaymentRow(payment({ status: 'failed', cancel_link_pending: false }))).toBe(true);
    expect(shouldShowPaymentRow(payment({ status: 'paid', funding_source: 'coins' }))).toBe(true);
  });

  it('labels queued, processing and partially processed refund evidence in exact paise', () => {
    expect(paymentRefundPresentation(payment({
      amount: 20000,
      refunds: [
        { amount: 12500, status: 'refunded', created_at: '2026-11-18T12:00:00.000Z', processed_at: '2026-11-19T13:14:00.000Z' },
        { amount: 2500, status: 'pending', created_at: '2026-11-18T12:01:00.000Z', processed_at: null },
        { amount: 5000, status: 'processing', created_at: '2026-11-18T12:02:00.000Z', processed_at: null },
      ],
    }))).toEqual([
      { amountPaise: 12500, status: 'partially processed', at: '2026-11-19T13:14:00.000Z' },
      { amountPaise: 2500, status: 'queued', at: '2026-11-18T12:01:00.000Z' },
      { amountPaise: 5000, status: 'processing', at: '2026-11-18T12:02:00.000Z' },
    ]);
  });

  it('labels processed refund children fully processed only when they cover the payment', () => {
    expect(paymentRefundPresentation(payment({
      amount: 20000,
      refunds: [
        { amount: 12500, status: 'refunded' },
        { amount: 7500, status: 'refunded' },
      ],
    })).map((refund) => refund.status)).toEqual(['fully processed', 'fully processed']);
  });
});

const baseInput = {
  archetype: 'inspect_quote' as const,
  isCustomer: true,
  first: 'Asha',
  visitFee: 12900,
  startCode: null,
  endCode: null,
  changeOrderOpen: false,
  cancelledReason: null,
  defaultStatusLabel: 'Booking status',
};

describe('booking detail hero copy', () => {
  it('describes a refunded parent as arranged and directs the customer to Payments', () => {
    const copy = heroCopy({ ...baseInput, status: 'refunded' });
    expect(copy.title).toBe('Refund arranged');
    expect(copy.subtitle).toContain('Payments');
    expect(copy.subtitle).not.toMatch(/returned|has been refunded/i);
    expect(heroCopy({ ...baseInput, status: 'completed' }).title).not.toBe('Refund arranged');
  });

  it('keeps the existing visit-fee payment instructions', () => {
    expect(heroCopy({ ...baseInput, status: 'pending_payment' })).toEqual({
      title: 'Pay the visit fee to send your request',
      subtitle: "Asha is notified as soon as the ₹129 visit fee is paid. It's adjusted in your final bill.",
    });
  });

  it('shows the provider delivery instructions for proposal bookings', () => {
    expect(
      heroCopy({
        ...baseInput,
        status: 'delivery_pending',
        archetype: 'proposal',
        isCustomer: false,
      }),
    ).toEqual({
      title: 'Prepare the deliverables',
      subtitle: 'Submit the delivery links so Asha can review them.',
    });
  });

  it('uses the server-projected delivery deadline without promising a fixed period', () => {
    const deadline = '2026-11-30T12:00:00.000Z';
    expect(
      heroCopy({
        ...baseInput,
        status: 'completion_requested',
        archetype: 'proposal',
        deliveryReview: true,
        deliveryReviewDeadlineAt: deadline,
      }),
    ).toEqual({
      title: 'Review the delivery',
      subtitle: `Open the delivered work below, pay any outstanding milestone, then accept. Review by ${new Date(deadline).toLocaleString('en-IN')}.`,
    });
  });

  it('uses delivery review copy for the provider without asking for a completion code', () => {
    expect(
      heroCopy({
        ...baseInput,
        status: 'completion_requested',
        archetype: 'proposal',
        isCustomer: false,
        deliveryReview: true,
      }),
    ).toEqual({
      title: 'Delivery sent',
      subtitle: 'Waiting for the customer to review and pay the final milestone.',
    });
  });

  it('preserves the regular customer completion-code copy outside proposal delivery', () => {
    expect(
      heroCopy({
        ...baseInput,
        status: 'completion_requested',
        deliveryReview: false,
      }),
    ).toEqual({
      title: 'Asha marked the job done',
      subtitle: 'Check the work, then share your completion code if everything is right.',
    });
  });

  it('preserves the regular provider completion-code copy outside proposal delivery', () => {
    expect(
      heroCopy({
        ...baseInput,
        status: 'completion_requested',
        isCustomer: false,
        deliveryReview: false,
      }),
    ).toEqual({
      title: 'Enter the completion code',
      subtitle: 'Ask Asha for the completion code.',
    });
  });

  it('uses closure history to distinguish quote timeout from customer rejection', () => {
    expect(heroCopy({ ...baseInput, status: 'closed_no_work', closureReason: 'quote_payment_timeout' })).toEqual({
      title: 'Quote expired — no further work',
      subtitle: 'The payment window expired. Check Payments below for charges and any refund.',
    });
    expect(heroCopy({ ...baseInput, status: 'closed_no_work', closureReason: 'quote_declined' })).toEqual({
      title: 'Quote declined — no further work',
      subtitle: 'Check Payments below for the inspection charge and any refund.',
    });
  });

  it('keeps staff and administrators read-only without owner action copy', () => {
    expect(heroCopy({ ...baseInput, status: 'accepted', isCustomer: false, viewerRole: 'staff', defaultStatusLabel: 'Accepted' })).toEqual({
      title: 'Accepted',
      subtitle: 'Read-only booking view. Contact the booking owner for actions.',
    });
  });

  it('uses the existing status label when the provider copy has no special case', () => {
    expect(
      heroCopy({
        ...baseInput,
        status: 'confirmed',
        archetype: 'fixed',
        isCustomer: false,
      }),
    ).toEqual({ title: 'Booking status' });
  });

  describe('booking detail date formatting', () => {
    it('keeps the existing locale and date parts', () => {
      const format = jest.spyOn(Date.prototype, 'toLocaleString').mockReturnValue('formatted');

      try {
        expect(fmt('2026-01-02T03:04:00.000Z')).toBe('formatted');
        expect(format).toHaveBeenCalledWith('en-IN', {
          weekday: 'short',
          day: 'numeric',
          month: 'short',
          hour: 'numeric',
          minute: '2-digit',
        });
      } finally {
        format.mockRestore();
      }
    });
  });

  describe('delivery footer capability selection', () => {
    const capability = (overrides: Partial<BookingUiCapabilities> = {}): BookingUiCapabilities => ({
      viewer_role: 'customer',
      can_accept_delivery: false,
      can_pay_due: false,
      ...overrides,
    } as unknown as BookingUiCapabilities);

    it('offers payment, not acceptance, while the server reports an unpaid prerequisite', () => {
      expect(selectDeliveryFooterAction(
        capability({ can_accept_delivery: false, can_pay_due: true }),
        2500,
        false,
      )).toBe('pay');
    });

    it('requires server acceptance permission and keeps wrong actors read-only', () => {
      expect(selectDeliveryFooterAction(capability({ can_accept_delivery: true }), 0, false)).toBe('accept');
      expect(selectDeliveryFooterAction(
        capability({ viewer_role: 'staff', can_accept_delivery: true, can_pay_due: true }),
        2500,
        false,
      )).toBe('none');
    });
  });

  describe('capability read outage fallback', () => {
    it('keeps customer payment and cancellation reachable while withholding server-only actions', () => {
      const booking = {
        id: 'booking-1',
        customer_id: 'customer-1',
        provider_id: 'provider-1',
        status: 'awaiting_payment',
        archetype: 'inspect_quote',
        booking_origin: 'marketplace',
        approved_quote_id: 'quote-1',
      } as never;
      const state = unavailableBookingUiCapabilities(booking, 'customer-1');

      expect(state).toMatchObject({
        viewer_role: 'customer',
        can_cancel: true,
        can_pay_due: true,
        can_pay_pending_quote: true,
        payable_quote_id: 'quote-1',
        can_report_no_show: false,
        can_manage_quotes: false,
        can_accept_delivery: false,
      });
    });
  });

  it('preserves a supplied cancellation reason for customers', () => {
    expect(
      heroCopy({
        ...baseInput,
        status: 'cancelled',
        cancelledReason: 'Provider unavailable',
      }),
    ).toEqual({
      title: 'Booking cancelled',
      subtitle: 'Provider unavailable',
    });
  });

  describe('proposal payment-default eligibility', () => {
    const now = Date.parse('2026-11-19T12:00:00.000Z');

    it('requires an unpaid due milestone that was reminded at least 48 hours ago', () => {
      const due = {
        status: 'due' as const,
        due_at: new Date(now - 49 * 60 * 60 * 1000).toISOString(),
        reminded_at: new Date(now - 49 * 60 * 60 * 1000).toISOString(),
      };
      const early = {
        ...due,
        due_at: new Date(now - 47 * 60 * 60 * 1000).toISOString(),
        reminded_at: new Date(now - 47 * 60 * 60 * 1000).toISOString(),
      };

      expect(canReportProposalPaymentDefault([due], 'completion_requested', 'submitted', now)).toBe(true);
      expect(canReportProposalPaymentDefault([early], 'completion_requested', 'submitted', now)).toBe(false);
      expect(canReportProposalPaymentDefault([due], 'completion_requested', 'not_applicable', now)).toBe(false);
      expect(canReportProposalPaymentDefault([{ ...due, reminded_at: null }], 'completion_requested', 'submitted', now)).toBe(false);
      expect(canReportProposalPaymentDefault([{ ...due, status: 'paid' }], 'completion_requested', 'submitted', now)).toBe(false);
      expect(canReportProposalPaymentDefault([due], 'in_progress', 'pending', now)).toBe(true);
    });
  });

  describe('family-specific quote actions', () => {
    it('familySpecificQuoteActions keeps itemized, package and BYO paths separate', () => {
      const basePackage = {
        id: 'package-base',
        status: 'approved' as const,
        is_change_order: false,
        quote_type: 'package' as const,
      };
      const fixedAddon = {
        id: 'package-addon',
        status: 'sent' as const,
        is_change_order: true,
        quote_type: 'package' as const,
      };
      const itemized = {
        id: 'inspect-quote',
        status: 'sent' as const,
        is_change_order: true,
        quote_type: 'itemized' as const,
      };
      const fixedBooking = {
        archetype: 'fixed' as const,
        booking_origin: 'marketplace' as const,
        status: 'in_progress' as const,
        approved_quote_id: basePackage.id,
      };
      const zeroHintBooking = { ...fixedBooking, changeOrder: '0' };
      const oneHintBooking = { ...fixedBooking, changeOrder: '1' };
      const results = {
        fixedEditor: getQuoteEditorMode(fixedBooking, [basePackage]),
        zeroHintEditor: getQuoteEditorMode(zeroHintBooking, [basePackage]),
        oneHintEditor: getQuoteEditorMode(oneHintBooking, [basePackage]),
        fixedApproval: getQuoteApprovalMode(fixedBooking, fixedAddon),
        fixedEditorWithPendingAddon: getQuoteEditorMode(fixedBooking, [
          basePackage,
          { ...fixedAddon, status: 'approved_pending_payment' },
        ]),
        ownerCanSend: canManageServiceQuotes('owner'),
        managerCanSend: canManageServiceQuotes('manager'),
        staffCannotSend: canManageServiceQuotes('staff'),
        customerCannotSend: canManageServiceQuotes('customer'),
        byoRetryAfterPaidUnrelatedSchedule: canPayPendingQuoteWithoutSchedule(
          { archetype: 'fixed', booking_origin: 'byo' },
          'pending-quote',
          [{ quote_id: 'accepted-package', status: 'paid' }],
        ),
        byoUsesScheduleWhenPendingQuoteObligationIsDue: canPayPendingQuoteWithoutSchedule(
          { archetype: 'fixed', booking_origin: 'byo' },
          'pending-quote',
          [{ quote_id: 'pending-quote', status: 'due' }],
        ),
        marketplaceFixedDoesNotFallbackToGenericPayment: canPayPendingQuoteWithoutSchedule(
          { archetype: 'fixed', booking_origin: 'marketplace' },
          'pending-quote',
          [{ quote_id: 'accepted-package', status: 'paid' }],
        ),
        inspectApproval: getQuoteApprovalMode({
          ...fixedBooking,
          archetype: 'inspect_quote',
          status: 'in_progress',
        }, itemized),
        byoEditor: getQuoteEditorMode({
          ...fixedBooking,
          booking_origin: 'byo',
        }, [{ ...basePackage, quote_type: 'itemized' }]),
        byoInitialEditor: getQuoteEditorMode({
          ...fixedBooking,
          booking_origin: 'byo',
          status: 'quote_sent',
          approved_quote_id: null,
        }, [itemized]),
        proposalEditor: getQuoteEditorMode({
          ...fixedBooking,
          archetype: 'proposal',
        }, [basePackage]),
        marketplaceFixedItemized: getQuoteApprovalMode(fixedBooking, itemized),
      };

      expect(results).toEqual({
        fixedEditor: 'fixed_addons',
        zeroHintEditor: 'fixed_addons',
        oneHintEditor: 'fixed_addons',
        fixedApproval: 'fixed_addons',
        fixedEditorWithPendingAddon: null,
        ownerCanSend: true,
        managerCanSend: true,
        staffCannotSend: false,
        customerCannotSend: false,
        byoRetryAfterPaidUnrelatedSchedule: true,
        byoUsesScheduleWhenPendingQuoteObligationIsDue: false,
        marketplaceFixedDoesNotFallbackToGenericPayment: false,
        inspectApproval: 'itemized',
        byoEditor: 'itemized',
        byoInitialEditor: 'itemized',
        proposalEditor: null,
        marketplaceFixedItemized: null,
      });
    });
  });
});
