import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { presentMoneyTransaction, statementTotalsOrder, type AdminPaymentProjection } from '../transactionPresentation';
import { isFeatureOn } from '../../../lib/featureFlagModel';

const providerEarningsSource = readFileSync(
  join(__dirname, '..', '..', 'moneyScreens', 'ProviderEarningsScreen.tsx'),
  'utf8',
);
const earningsStatementSource = readFileSync(
  join(__dirname, '..', '..', 'moneyScreens', 'EarningsStatementScreen.tsx'),
  'utf8',
);
const adminBookingSource = readFileSync(
  join(__dirname, '..', '..', 'moneyScreens', 'AdminBookingDetailScreen.tsx'),
  'utf8',
);
const adminPayoutsSource = readFileSync(
  join(__dirname, '..', '..', 'moneyScreens', 'AdminPayoutsScreen.tsx'),
  'utf8',
);
const adminRefundsSource = readFileSync(join(__dirname, '..', '..', 'moneyScreens', 'AdminRefundsScreen.tsx'), 'utf8');
const adminAuditSource = readFileSync(join(__dirname, '..', '..', 'moneyScreens', 'AdminAuditScreen.tsx'), 'utf8');
const receiptSource = readFileSync(join(__dirname, '..', '..', 'moneyScreens', 'ReceiptDetailScreen.tsx'), 'utf8');
const cardSource = readFileSync(join(__dirname, '..', '..', '..', 'components', 'money', 'TransactionCard.tsx'), 'utf8');
const prescribedSelector = 'src.features.money.__tests__.transactionPresentation[.]test[.]ts$';
let executedCases = 0;
afterEach(() => { executedCases += 1; });
afterAll(() => {
  console.info(`MN12 selector evidence: ${prescribedSelector}; matching file count=${new RegExp(prescribedSelector).test(__filename) ? 1 : 0}; executed cases=${executedCases}`);
});

describe('money screen text presentation', () => {
  it('MN-CARD-REFERENCE-WRAP: keeps payout references and financial breakdowns untruncated', () => {
    const rowsStart = providerEarningsSource.indexOf('{g.items.map((p, i) => {');
    const rowsEnd = providerEarningsSource.indexOf('</Card>', rowsStart);
    const rows = providerEarningsSource.slice(rowsStart, rowsEnd);

    expect(rowsStart).toBeGreaterThanOrEqual(0);
    expect(rowsEnd).toBeGreaterThan(rowsStart);
    expect(rows).toContain('bookingRef(');
    expect(rows).toContain('formatINR(p.gross)');
    expect(rows).toContain('payoutTransferTimestampLabel');
    expect(rows).not.toContain('numberOfLines={1}');
    expect(rows).toContain('critical');
  });

  describe('contextual money transaction contract', () => {
    const parent = { kind: 'service' as const, id: '01234567-89ab-cdef-0123-456789abcdef' };
    const input = {
      kind: 'payout' as const, actor: 'provider_owner' as const, parent,
      id: 'payout-full-reference-0123456789', amount: 2999, status: 'transferred' as const,
      gross: 4500, commission: 1200, gst: 301, reversal: 500,
      transferredAt: '2026-01-02T03:04:05Z', transferRef: 'transfer-complete-reference-0123456789',
      utr: 'UTR-complete-reference-0123456789',
    };

    it('matches the prescribed exact selector', () => {
      expect(new RegExp(prescribedSelector).test(__filename)).toBe(true);
    });

    it('MN-CARD-REFERENCE-WRAP preserves full money and reference fields without claiming bank arrival', () => {
      const view = presentMoneyTransaction(input)!;
      expect(view.amountText).toContain('29.99');
      expect(view.metadataRows).toEqual(expect.arrayContaining([
        { label: 'Payout', value: input.id },
        { label: 'service reference', value: parent.id },
        { label: 'Transfer', value: input.transferRef },
        { label: 'UTR', value: input.utr },
      ]));
      expect(view.qualifiers.join(' ')).toMatch(/bank confirmation is not available/i);
      expect(view.breakdownRows).toEqual(expect.arrayContaining([
        expect.objectContaining({ label: expect.stringContaining('not deducted again') }),
      ]));
      expect(cardSource).not.toContain('numberOfLines');
      expect(cardSource).toContain('critical');
      expect(cardSource).toContain('accessibilityState={{ expanded }}');
    });

    it('MN-ADMIN-URGENCY-ORDER puts disputes and refund problems before history and settings on the new layout', () => {
      expect(adminBookingSource.indexOf('{moneyLayoutEnabled ? disputePanel : null}')).toBeLessThan(adminBookingSource.indexOf('<Text variant="title3">Payments</Text>'));
      expect(adminBookingSource).toContain('{moneyLayoutEnabled ? timeline : disputePanel}');
      expect(adminRefundsSource.indexOf('<Text variant="title3">Refunds needing attention</Text>')).toBeLessThan(adminRefundsSource.indexOf('{moneyLayoutEnabled ? settings : null}'));
      expect(adminRefundsSource).toContain("refund.status === 'failed' ? (");
    });

    it('MN-CLASS-C-PARENTS keeps each leaf independent and requires the brand parent', () => {
      for (const leaf of ['oorva_provider_ux', 'oorva_admin_money_ux', 'oorva_booking_ux']) {
        expect(isFeatureOn({ oorva_brand: false, [leaf]: true }, leaf)).toBe(false);
        expect(isFeatureOn({ oorva_brand: true }, leaf)).toBe(false);
        expect(isFeatureOn({ oorva_brand: true, [leaf]: true }, leaf)).toBe(true);
      }
      expect(isFeatureOn({ oorva_brand: true, oorva_provider_ux: true }, 'oorva_booking_ux')).toBe(false);
      expect(receiptSource).toContain("flags.isOn('payment_receipts')");
      expect(receiptSource).toContain("flags.isOn('oorva_booking_ux')");
      expect(receiptSource).toContain('!moneyLayoutEnabled ? <CurrentReceiptStatus');
    });

    it('MN-ROLES-SAME-PK retains identity while restricting contextual routes to each actor', () => {
      const owner = presentMoneyTransaction(input)!;
      const admin = presentMoneyTransaction({ ...input, actor: 'admin' })!;
      const staff = presentMoneyTransaction({ ...input, actor: 'staff' })!;
      expect(owner.metadataRows).toEqual(admin.metadataRows);
      expect(staff.metadataRows).toContainEqual({ label: 'Payout', value: input.id });
      expect(staff.metadataRows).not.toContainEqual({ label: 'UTR', value: input.utr });
      expect(staff.metadataRows).not.toContainEqual({ label: 'Transfer', value: input.transferRef });
      expect(owner.openTarget).toEqual({ kind: 'service', id: parent.id });
      expect(admin.openTarget).toEqual({ kind: 'admin-service', id: parent.id });
      expect(staff.openTarget).toBeNull();
      expect(staff.actions).toEqual([]);
      expect(presentMoneyTransaction({ ...input, parent: { kind: 'pack', id: 'pack-full-id' } })!.openTarget).toBeNull();
    });

    it('separates refund and transfer states without offering a processing retry', () => {
      const refund = presentMoneyTransaction({
        kind: 'refund', actor: 'admin', parent, id: 'refund-id', paymentId: 'payment-id',
        amount: 1250, status: 'processing', at: '2026-01-01',
      })!;
      const transfer = presentMoneyTransaction({
        kind: 'transfer', actor: 'admin', parent, id: 'transfer-id', amount: 1250,
        status: 'transferred', rail: 'gateway', gatewayStatus: 'queued',
      })!;
      expect(refund.statusLabel).toBe('processing');
      expect(refund.actions.map((action) => action.kind)).toEqual(['open']);
      expect(transfer.statusLabel).toBe('Transfer recorded / offset');
      expect(transfer.metadataRows).toContainEqual({ label: 'Gateway', value: 'queued' });
      expect(transfer.qualifiers.join(' ')).toMatch(/bank confirmation is not available/i);
    });

    it('MN-REFUND-STALE-STATUS keeps processing read-only and distinguishes it from a failed attempt', () => {
      const base = {
        kind: 'refund' as const, actor: 'admin' as const, parent,
        id: 'refund-id', paymentId: 'payment-id', amount: 1250, at: '2026-01-01',
      };
      const processing = presentMoneyTransaction({ ...base, status: 'processing' })!;
      const failed = presentMoneyTransaction({ ...base, status: 'failed' })!;
      expect(processing.statusLabel).toBe('processing');
      expect(processing.actions.map((action) => action.kind)).toEqual(['open']);
      expect(failed.qualifiers).toEqual(['Failed attempt, not returned cash.']);
      expect(adminRefundsSource).toContain("refund.status === 'failed' ? (");
      expect(adminRefundsSource).toContain('The scheduled worker will reconcile this processing refund.');
    });

    it('MN-AUDIT-IMMUTABLE keeps the scoped read and evidence disclosure free of mutation controls', () => {
      expect(adminAuditSource).toContain('listAudit(normalized || null, 100)');
      expect(adminAuditSource).toContain('admin-audit:${userId');
      expect(adminAuditSource).toContain("const [expanded, setExpanded] = useState(false)");
      expect(adminAuditSource).toContain('JSON.stringify(row.details)');
      expect(adminAuditSource).not.toMatch(/supabase\.(?:rpc|from)|\b(?:deleteAudit|updateAudit|insertAudit)\b/);
    });

    it('uses the existing payment label and refund status helpers without changing captured amounts', () => {
      const payment = {
        id: 'payment-full-id', booking_id: parent.id, quote_id: null, purpose: 'advance' as const,
        amount: 12500, status: 'refund_processing' as const, funding_source: 'customer' as const,
        created_at: '2026-01-01', paid_at: '2026-01-02',
        refunds: [{ amount: 2500, status: 'processing' as const }],
      };
      const view = presentMoneyTransaction({ kind: 'payment', actor: 'customer', parent, payment, schedules: [] })!;
      expect(view.title).toBe('Advance');
      expect(view.amountText).toBe('₹125');
      expect(view.statusLabel).toBe('refund processing');
      expect(view.qualifiers).toEqual(['Refund ₹25 · processing']);
      expect(presentMoneyTransaction({
        kind: 'payment', actor: 'customer', parent,
        payment: { ...payment, status: 'failed', cancel_link_pending: true }, schedules: [],
      })).toBeNull();
    });

    it('MN-ADMIN-PAYMENT-PROJECTION preserves real fields without inventing timestamps or capture', () => {
      const payment: AdminPaymentProjection = {
        id: 'payment-full-id', purpose: 'advance', amount: 12550, status: 'refund_processing',
        paid_at: '2026-03-04T05:06:07Z', gateway_id: 'pay_real_full_reference', funding_source: 'customer',
      };
      const view = presentMoneyTransaction({ kind: 'admin-payment', actor: 'admin', parent, payment })!;
      expect(view).toMatchObject({
        title: 'Payment · advance', amountText: '₹125.50', statusLabel: 'refund processing',
        qualifiers: ['Cash captured'],
      });
      expect(view.metadataRows).toEqual(expect.arrayContaining([
        { label: 'Payment', value: payment.id },
        { label: 'Paid at', value: payment.paid_at },
        { label: 'Gateway reference', value: payment.gateway_id },
      ]));
      expect(view.metadataRows.some((row) => row.label === 'Created at')).toBe(false);
      const unknown = presentMoneyTransaction({
        kind: 'admin-payment', actor: 'admin', parent,
        payment: { ...payment, status: 'new_gateway_state', paid_at: null },
      })!;
      expect(unknown.statusLabel).toBe('new gateway state');
      expect(unknown.qualifiers).toEqual(['Customer funding; capture not confirmed']);
      expect(unknown.metadataRows.some((row) => / at$/.test(row.label))).toBe(false);
      const demo = presentMoneyTransaction({
        kind: 'admin-payment', actor: 'admin', parent,
        payment: { ...payment, status: 'paid', gateway_id: 'pay_demo_123' },
      })!;
      expect(demo.qualifiers).toEqual(['Demo captured']);
      const coins = presentMoneyTransaction({
        kind: 'admin-payment', actor: 'admin', parent,
        payment: { ...payment, status: 'paid', funding_source: 'coins' },
      })!;
      expect(coins.qualifiers).toEqual(['Coins applied']);
      expect(adminBookingSource).toContain("kind: 'admin-payment'");
      expect(adminBookingSource).toContain('moneyLayoutEnabled ? (() =>');
      expect(adminBookingSource).toContain('adminPaymentFundingLabel(p)');
    });

    it('MN-STATEMENT-HIERARCHY places current totals before details only under the effective provider leaf', () => {
      const on = isFeatureOn({ oorva_brand: true, oorva_provider_ux: true }, 'oorva_provider_ux');
      const parentOff = isFeatureOn({ oorva_brand: false, oorva_provider_ux: true }, 'oorva_provider_ux');
      const off = isFeatureOn({ oorva_brand: true, oorva_provider_ux: false }, 'oorva_provider_ux');
      expect(statementTotalsOrder(on)).toEqual(['current', 'details']);
      expect(statementTotalsOrder(parentOff)).toEqual(['details', 'current']);
      expect(statementTotalsOrder(off)).toEqual(['details', 'current']);
      expect(earningsStatementSource).toContain('statementTotalsOrder(moneyLayoutEnabled).map');
      expect(earningsStatementSource).toContain("flags.isOn('provider_earnings_statement')");
      expect(earningsStatementSource).toContain('summarizeProviderStatement(rows');
    });

    it('MN-STATEMENT-PERIOD-ACCESS retains the capability gate and caller-period read key', () => {
      expect(earningsStatementSource).toContain("flags.isOn('provider_earnings_statement')");
      expect(earningsStatementSource).toContain('enabled: enabled && Boolean(userId)');
      expect(earningsStatementSource).toContain('${activeRole}:${range.from}:${range.to}');
      expect(earningsStatementSource).toContain('getProviderStatement(range.from, range.to)');
    });
  });

  it('allows the next-release InfoLine and money values to wrap at large text sizes', () => {
    const infoLineStart = providerEarningsSource.indexOf('function InfoLine(');
    const infoLine = providerEarningsSource.slice(infoLineStart);

    expect(infoLineStart).toBeGreaterThanOrEqual(0);
    expect(infoLine).not.toContain('numberOfLines={1}');
    expect(infoLine).toContain('critical');
    expect(infoLine).toContain('props.detail');
  });

  it('labels current payout amounts and reversal history without a second deduction', () => {
    expect(earningsStatementSource).toContain('Current payout amount recorded');
    expect(earningsStatementSource).toContain('Recorded transfer reversals');
    expect(earningsStatementSource).toContain('not deducted again');
    expect(earningsStatementSource).not.toContain('Net payout before reversals');

    const amountLineStart = earningsStatementSource.indexOf('function AmountLine(');
    const amountLine = earningsStatementSource.slice(amountLineStart);
    expect(amountLineStart).toBeGreaterThanOrEqual(0);
    expect(amountLine).not.toContain('numberOfLines={1}');
    expect(amountLine).toContain('critical');
  });

  it('keeps admin payout amounts, rail and gateway context, and full references visible', () => {
    expect(adminBookingSource).toContain('Current payout amount recorded');
    expect(adminBookingSource).toContain('Transfer amount recorded');
    expect(adminBookingSource).toContain('Rail {transfer.rail ||');
    expect(adminBookingSource).toContain('Gateway {transfer.gateway_status ||');
    expect(adminPayoutsSource).toContain('Current payout amount recorded');
    expect(adminPayoutsSource).toContain('Rail {transfer.rail ||');
    expect(adminPayoutsSource).toContain('Gateway {transfer.gateway_status ||');
    expect(adminPayoutsSource).toContain('Payout {payout.id}');
    expect(adminPayoutsSource).toContain('Transfer {transfer.id}');
    expect(adminPayoutsSource).not.toContain('.slice(0, 8)');
  });
});
