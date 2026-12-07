import { activityReceiptLabel, formatReceipt, shouldShowPaymentReceipt } from '../formatReceipt';
import type { PaymentReceipt } from '../../../lib/apiTypes';
import type { ResolvedBrandIdentity } from '../../../branding/identity';

const brandOnIdentity = {
  displayName: 'Oorva',
  source: 'bundled',
} satisfies Pick<ResolvedBrandIdentity, 'displayName' | 'source'>;

const brandOffIdentity = {
  displayName: 'QuickServe',
  source: 'legacy',
} satisfies Pick<ResolvedBrandIdentity, 'displayName' | 'source'>;

const receipt: PaymentReceipt = {
  id: 'receipt-id',
  receipt_no: 'NR-2026-000456',
  payment_id: 'payment-id',
  booking_id: 'booking-id',
  issued_at: '2026-11-19T15:00:00.000Z',
  snapshot: {
    receipt_no: 'NR-2026-000456',
    issued_at: '2026-11-19T15:00:00.000Z',
    status: 'Paid',
    booking_ref: 'QS-1A2B3C4D',
    category: 'AC repair',
    provider_display_name: 'Ravi K.',
    customer_name: 'Customer',
    customer_locality: 'Pune',
    items: [
      { description: 'AC repair', kind: 'other', qty: 1, unit_price: 215000, amount: 215000 },
    ],
    subtotal: 215000,
    platform_fee: 2900,
    tax_lines: [],
    coins_discount: 5000,
    total: 212900,
    prior_payments: [
      { amount: 19900, purpose: 'visit_fee', method: 'Online payment', gateway_ref: 'pay_prior', paid_at: '2026-11-19T14:00:00.000Z' },
    ],
    this_payment: { amount: 193000, method: 'Online payment', gateway_ref: 'pay_current', paid_at: '2026-11-19T15:00:00.000Z' },
    balance_due: 0,
    refunds: [],
    dispute_link: '/booking/booking-id',
    tax_invoice_url: null,
  },
  current_payment_status: 'paid',
  current_refunds: [],
  current_payment_is_demo: false,
  read_at: '2026-11-20T10:00:00.000Z',
};

function check(condition: boolean, label: string, actual: unknown) {
  if (!condition) throw new Error(`${label}; actual=${JSON.stringify(actual)}`);
}

describe('customer non-tax payment receipt formatting', () => {
  it('formats the receipt and exact integer-paise amounts without presenting it as a tax invoice', () => {
    const formatted = formatReceipt(receipt);

    check(
      formatted.receiptNumber === 'NR-2026-000456'
        && formatted.total === '₹2,129'
        && formatted.paidNow === '₹1,930'
        && formatted.statusAtIssue === 'Paid'
        && formatted.balanceDueAtIssue === '₹0'
        && formatted.taxInvoiceLabel === 'Not issued'
        && formatted.items[0]?.description === 'AC repair'
        && formatted.items[0]?.amount === '₹2,150'
        && formatted.priorPayments[0]?.amount === '₹199',
      'formats the original receipt amounts and non-tax disclaimer',
      formatted,
    );
  });

  it('MN-RECEIPT-BRAND-ISSUER changes approved display chrome only and preserves original evidence', () => {
    const originalSnapshot = JSON.stringify(receipt.snapshot);
    const branded = formatReceipt(receipt, brandOnIdentity);
    const legacy = formatReceipt(receipt, brandOffIdentity);

    check(
      branded.displayBrandName === 'Oorva'
        && legacy.displayBrandName === 'Nearo'
        && branded.receiptNumber === legacy.receiptNumber
        && branded.receiptNumber === 'NR-2026-000456'
        && branded.issuedAt === legacy.issuedAt
        && branded.issuedAt !== null
        && branded.bookingRef === legacy.bookingRef
        && branded.bookingRef === 'QS-1A2B3C4D'
        && branded.providerDisplayName === legacy.providerDisplayName
        && branded.providerDisplayName === 'Ravi K.'
        && branded.customerName === legacy.customerName
        && branded.customerName === 'Customer'
        && branded.customerLocality === 'Pune'
        && branded.total === legacy.total
        && branded.total === '₹2,129'
        && branded.paidNow === legacy.paidNow
        && branded.paidNow === '₹1,930'
        && branded.items[0]?.amount === legacy.items[0]?.amount
        && branded.items[0]?.amount === '₹2,150'
        && branded.priorPayments[0]?.amount === legacy.priorPayments[0]?.amount
        && branded.priorPayments[0]?.amount === '₹199'
        && branded.priorPayments[0]?.gatewayRef === 'pay_prior'
        && branded.priorPayments[0]?.gatewayRef === legacy.priorPayments[0]?.gatewayRef
        && branded.paidNowGatewayRef === legacy.paidNowGatewayRef
        && branded.paidNowGatewayRef === 'pay_current'
        && branded.taxLines.length === 0
        && branded.taxInvoiceLabel === 'Not issued'
        && branded.taxInvoiceUrl === null
        && !('issuer' in branded)
        && JSON.stringify(receipt.snapshot) === originalSnapshot,
      'uses the approved brand only in chrome without changing historical receipt or issuer evidence',
      { branded, legacy, originalSnapshot, receipt },
    );
  });

  it('MN-RECEIPT-REFUNDED-LINK keeps captured refund states but hides non-captured, coin and OFF links', () => {
    const capturedStates = ['paid', 'refund_pending', 'refund_processing', 'refunded'] as const;
    const capturedResults = capturedStates.map((status) =>
      shouldShowPaymentReceipt(true, { status, funding_source: 'customer' }));
    const unavailableResults = [
      shouldShowPaymentReceipt(false, { status: 'paid', funding_source: 'customer' }),
      shouldShowPaymentReceipt(true, { status: 'created', funding_source: 'customer' }),
      shouldShowPaymentReceipt(true, { status: 'failed', funding_source: 'customer' }),
      shouldShowPaymentReceipt(true, { status: 'refunded', funding_source: 'coins' }),
    ];
    const activityLabels = [activityReceiptLabel(true, false), activityReceiptLabel(true, true)];

    check(capturedResults.every(Boolean), 'retains receipt links for captured payment and refund states', {
      capturedStates,
      capturedResults,
    });
    check(unavailableResults.every((visible) => !visible), 'hides receipt links when OFF or not customer-captured', {
      unavailableResults,
    });
    check(
      JSON.stringify(activityLabels) === JSON.stringify(['Details', 'Receipt']),
      'preserves existing activity receipt labels',
      activityLabels,
    );
  });

  it('MN-RECEIPT-POST-ISSUE-REFUND keeps the immutable issue snapshot separate from the current refund overlay', () => {
    const originalSnapshot = JSON.stringify(receipt.snapshot);
    const refundedReceipt: PaymentReceipt = {
      ...receipt,
      current_payment_status: 'refund_pending',
      current_refunds: [{
        id: 'refund-current',
        payment_id: receipt.payment_id,
        amount: 2500,
        status: 'pending',
        created_at: '2026-11-20T11:00:00.000Z',
        processed_at: null,
      }],
      current_payment_is_demo: true,
      read_at: '2026-11-20T11:05:00.000Z',
    };
    const formatted = formatReceipt(refundedReceipt, brandOnIdentity);
    const legacyFormatted = formatReceipt(refundedReceipt, brandOffIdentity);

    check(
      JSON.stringify(refundedReceipt.snapshot) === originalSnapshot
        && formatted.displayBrandName === 'Oorva'
        && legacyFormatted.displayBrandName === 'Nearo'
        && formatted.receiptNumber === 'NR-2026-000456'
        && formatted.issuedAt === legacyFormatted.issuedAt
        && formatted.statusAtIssue === 'Paid'
        && formatted.refundsAtIssue.length === 0
        && formatted.paidNowGatewayRef === legacyFormatted.paidNowGatewayRef
        && formatted.balanceDueAtIssue === '₹0',
      'keeps receipt identity and balance explicitly historical after a later refund',
      { originalSnapshot, receipt: refundedReceipt, formatted, legacyFormatted },
    );
    check(
      formatted.currentPaymentStatus === 'Refund pending'
        && formatted.currentRefunds.length === 1
        && formatted.currentRefunds[0]?.amount === '₹25'
        && formatted.currentRefunds[0]?.status === 'pending'
        && legacyFormatted.currentPaymentStatus === formatted.currentPaymentStatus
        && JSON.stringify(legacyFormatted.currentRefunds) === JSON.stringify(formatted.currentRefunds)
        && formatted.isDemoPayment
        && formatted.readAt !== null,
      'formats the current refund overlay and actual demo provenance separately',
      { formatted, legacyFormatted },
    );
  });

  it('shows a labelled adjustment only when the stored total differs from the receipt lines', () => {
    const adjusted = formatReceipt({
      ...receipt,
      snapshot: { ...receipt.snapshot, total: 187900, total_adjustment: 3000 },
    });
    const reconciled = formatReceipt({
      ...receipt,
      snapshot: { ...receipt.snapshot, total: 187900, total_adjustment: 0 },
    });

    check(
      adjusted.totalAdjustment === '₹30' && adjusted.total === '₹1,879',
      'labels a non-zero total adjustment',
      adjusted,
    );
    check(
      reconciled.totalAdjustment === null,
      'omits the adjustment row when the receipt already reconciles',
      reconciled,
    );
  });

  it('shows the recorded correction as its own labelled total', () => {
    const corrected = formatReceipt({
      ...receipt,
      snapshot: { ...receipt.snapshot, total: 184900 },
      correction: {
        receipt_id: 'r1',
        original_total: 184900,
        corrected_total: 187900,
        delta: 3000,
        reason: 'Total did not include the 30 rupee adjustment',
        created_at: '2026-12-08T10:00:00Z',
      },
    } as PaymentReceipt);

    check(
      corrected.correction?.originalTotal === '₹1,849'
        && corrected.correction?.correctedTotal === '₹1,879'
        && corrected.correction?.delta === '+₹30'
        && corrected.total === '₹1,849',
      'shows the correction beside the untouched original total',
      corrected,
    );
  });
});
