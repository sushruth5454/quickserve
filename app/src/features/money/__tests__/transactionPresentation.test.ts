import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  canRetryPayout,
  payoutAttentionScrollTarget,
  presentMoneyTransaction,
  statementTotalsOrder,
  type AdminPaymentProjection,
} from '../transactionPresentation';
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

describe('MN12 screen interaction regressions', () => {
  const ui: {
    flags: Record<string, boolean>;
    userId: string;
    data: unknown;
    key: string;
    scroll: jest.Mock;
    reload: jest.Mock;
    retry: jest.Mock;
  } = {
    flags: {}, userId: 'user-a', data: null, key: '',
    scroll: jest.fn(), reload: jest.fn(), retry: jest.fn(),
  };
  let React: typeof import('react');
  let createRoot: (container: Element) => { render: (node: import('react').ReactNode) => void; unmount: () => void };
  let act: (callback: () => void | Promise<void>) => Promise<void>;
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;
  let ProviderScreen: import('react').ComponentType;
  let BookingsScreen: import('react').ComponentType;
  let PayoutsScreen: import('react').ComponentType;
  let ReceiptScreen: import('react').ComponentType;

  beforeAll(() => {
    React = require('react') as typeof import('react');
    jest.doMock('react-native', () => {
      const View = ({ children, onLayout }: any) => {
        React.useLayoutEffect(() => {
          onLayout?.({ nativeEvent: { layout: { y: 20 } } });
        }, [onLayout]);
        return React.createElement('div', null, children);
      };
      return {
        View,
        ScrollView: 'div',
        Linking: { openURL: jest.fn() },
        Pressable: ({ children, onPress, accessibilityLabel }: any) =>
          React.createElement('button', { type: 'button', onClick: onPress, 'aria-label': accessibilityLabel }, children),
      };
    });
    jest.doMock('expo-router', () => ({
      router: { push: jest.fn(), back: jest.fn() },
      useRouter: () => ({ push: jest.fn() }),
      useLocalSearchParams: () => ({ paymentId: 'payment-1' }),
    }));
    jest.doMock('@expo/vector-icons', () => ({ Ionicons: 'span' }));
    jest.doMock('../../../components/ui', () => {
      const Button = ({ title, onPress, disabled }: any) =>
        React.createElement('button', { type: 'button', onClick: onPress, disabled }, title);
      return {
        Badge: ({ label }: any) => React.createElement('span', null, label),
        Button,
        Card: ({ children, onPress, accessibilityLabel }: any) => onPress
          ? React.createElement('button', { type: 'button', onClick: onPress, 'aria-label': accessibilityLabel }, children)
          : React.createElement('article', null, children),
        Divider: () => React.createElement('hr'),
        EmptyState: ({ title, message, actionLabel, onAction, secondaryLabel, onSecondary }: any) =>
          React.createElement('section', null, title, message,
            actionLabel && onAction ? React.createElement(Button, { title: actionLabel, onPress: onAction }) : null,
            secondaryLabel && onSecondary ? React.createElement(Button, { title: secondaryLabel, onPress: onSecondary }) : null),
        ErrorState: ({ message }: any) => React.createElement('section', null, message),
        Header: ({ title }: any) => React.createElement('header', null, title),
        InlineAlert: ({ message }: any) => message ? React.createElement('div', { role: 'alert' }, message) : null,
        Input: ({ label, value, onChangeText }: any) =>
          React.createElement('button', {
            type: 'button', 'data-input': label,
            onClick: () => onChangeText(label === 'Search' ? 'needle' : 'retry reason'),
          }, `${label}:${value}`),
        Screen: ({ children, scrollRef }: any) => {
          if (scrollRef) scrollRef.current = { scrollTo: ui.scroll };
          return React.createElement('main', null, children);
        },
        SegmentedControl: ({ options, onChange }: any) =>
          React.createElement('div', null, options.map((option: any) =>
            React.createElement(Button, { key: option.value, title: option.label, onPress: () => onChange(option.value) }))),
        Skeleton: () => React.createElement('span'),
        SkeletonCard: () => React.createElement('span'),
        Text: ({ children }: any) => React.createElement('span', null, children),
        useToast: () => jest.fn(),
      };
    });
    jest.doMock('../../../components/Money', () => ({
      HeroAmount: ({ paise }: any) => React.createElement('span', null, String(paise)),
    }));
    jest.doMock('../../../components/money/TransactionCard', () => ({
      TransactionCard: ({ transaction }: any) =>
        React.createElement('article', null,
          transaction.title, transaction.amountText, transaction.statusLabel,
          ...transaction.qualifiers,
          ...transaction.breakdownRows.map((row: any) => `${row.label}: ${row.value}`),
          ...transaction.metadataRows.map((row: any) => `${row.label}: ${row.value}`)),
    }));
    jest.doMock('../../../lib/api', () => ({
      getCommissionTerms: jest.fn(), getMyProvider: jest.fn(), listMyPayouts: jest.fn(), getReceipt: jest.fn(),
    }));
    jest.doMock('../../../lib/adminApi', () => ({
      listBookings: jest.fn(), listProblemPayouts: jest.fn(), retryPayout: (...args: unknown[]) => ui.retry(...args),
    }));
    jest.doMock('../../../lib/auth', () => ({
      useAuth: () => ({ userId: ui.userId, activeRole: 'provider' }),
    }));
    jest.doMock('../../../lib/featureFlags', () => ({
      useAppFeatureFlags: () => ({ isOn: (key: string) => isFeatureOn(ui.flags, key) }),
    }));
    jest.doMock('../../../lib/haptics', () => ({ haptics: { select: jest.fn() } }));
    jest.doMock('../../../lib/schedule', () => ({
      bookingRef: (id: string) => id, scheduleLabel: (date: string) => date,
    }));
    jest.doMock('../../../branding/useBrandIdentity', () => ({
      useBrandIdentity: () => ({ displayName: 'Oorva', source: ui.flags.oorva_brand ? 'bundled' : 'legacy' }),
    }));
    jest.doMock('../../../theme', () => ({
      useTheme: () => ({
        spacing: { xs: 4, sm: 8, md: 12, lg: 16 },
        radii: { sm: 4, lg: 12 },
        colors: { border: 'border', primary: 'primary', primarySoft: 'primarySoft', surfaceAlt: 'surfaceAlt' },
      }),
    }));
    jest.doMock('../useMoneyReadback', () => ({
      useMoneyReadback: ({ key }: { key: string }) => {
        ui.key = key;
        return {
          data: ui.data, hasData: true, error: null, lastSuccessfulAt: 1,
          refreshing: false, reload: ui.reload,
        };
      },
    }));

    const dom = new (require('jsdom').JSDOM)('<!doctype html><html><body></body></html>');
    Object.defineProperty(globalThis, 'window', { configurable: true, value: dom.window });
    Object.defineProperty(globalThis, 'document', { configurable: true, value: dom.window.document });
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.window.navigator });
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    createRoot = (require('react-dom/client') as { createRoot: typeof createRoot }).createRoot;
    act = (require('react') as { act: typeof act }).act;
    ProviderScreen = require('../../moneyScreens/ProviderEarningsScreen').default;
    BookingsScreen = require('../../moneyScreens/AdminBookingsScreen').default;
    PayoutsScreen = require('../../moneyScreens/AdminPayoutsScreen').default;
    ReceiptScreen = require('../../moneyScreens/ReceiptDetailScreen').default;
  });

  beforeEach(() => {
    ui.flags = {};
    ui.userId = 'user-a';
    ui.data = null;
    ui.key = '';
    ui.scroll.mockReset();
    ui.reload.mockReset().mockResolvedValue(undefined);
    ui.retry.mockReset();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(() => root.unmount());
    container.remove();
  });

  async function render(component: import('react').ComponentType) {
    await act(async () => { root.render(React.createElement(component)); await Promise.resolve(); });
  }

  async function click(button: Element | undefined | null) {
    expect(button).toBeTruthy();
    await act(async () => { (button as HTMLButtonElement).click(); await Promise.resolve(); });
  }

  function buttonNamed(label: string, parent: ParentNode = container): Element | undefined {
    return [...parent.querySelectorAll('button')].find((button) => button.textContent === label);
  }

  it('MN-PROVIDER-ATTENTION-SCROLL links each ON summary to an affected measured row, not a retry', async () => {
    ui.flags = { oorva_brand: true, oorva_provider_ux: true };
    const payout = (id: string, status: 'failed' | 'frozen') => ({
      id, status, booking_id: `booking-${id}`, sports_booking_id: null,
      amount: 12500, gross: 15000, commission: 2000, gst_on_commission: 500,
      release_after: '2026-03-04T05:06:07Z', created_at: '2026-03-04T05:06:07Z', transferred_at: null,
    });
    ui.data = { payouts: [payout('held', 'frozen'), payout('failed', 'failed')], provider: null };
    await render(ProviderScreen);
    const buttons = [...container.querySelectorAll('button')];
    await click(buttons.find((button) => button.getAttribute('aria-label')?.startsWith('On hold · dispute')));
    await click(buttons.find((button) => button.getAttribute('aria-label')?.startsWith('Payment problem')));
    expect(ui.scroll.mock.calls).toEqual([
      [{ y: 48, animated: true }], [{ y: 48, animated: true }],
    ]);
    expect(container.textContent).not.toContain('Retry payout');
    ui.flags.oorva_brand = false;
    await render(ProviderScreen);
    expect([...container.querySelectorAll('button')].some((button) =>
      button.getAttribute('aria-label')?.includes('View affected payouts'))).toBe(false);
  });

  it('MN-PAYOUT-SHARED-MODEL renders the same current payout truth in ON and legacy layouts', async () => {
    const payout = {
      id: 'payout-full-id', status: 'partially_reversed', booking_id: 'booking-full-id', sports_booking_id: null,
      amount: 12550, gross: 20000, commission: 3000, gst_on_commission: 450, reversed_amount: 2000,
      release_after: '2026-03-04T05:06:07Z', created_at: '2026-03-04T05:06:07Z',
      transferred_at: '2026-03-05T05:06:07Z', razorpay_transfer_id: 'transfer-full-id', utr: 'utr-full-id',
    };
    ui.flags = { oorva_brand: true, oorva_provider_ux: true };
    ui.data = { payouts: [payout], provider: null };
    await render(ProviderScreen);
    const onText = container.textContent ?? '';
    expect(onText).toContain('₹125.50');
    expect(onText).toContain('Partly reversed');
    expect(onText).toContain('Provider bill: ₹200');
    expect(onText).toContain('Commission: ₹30');
    expect(onText).toContain('GST on commission: ₹4.50');
    expect(onText).toContain('Recorded transfer reversals (not deducted again): ₹20');
    expect(onText).toContain('Prior transfer recorded at');
    expect(onText).toContain('transfer-full-id');
    expect(onText).toContain('utr-full-id');

    for (const flags of [
      { oorva_brand: false, oorva_provider_ux: true },
      { oorva_brand: true, oorva_provider_ux: false },
    ]) {
      ui.flags = flags;
      await render(ProviderScreen);
      const legacyRow = [...container.querySelectorAll('button')].find((button) =>
        button.getAttribute('aria-label')?.includes('booking-full-id'));
      expect(legacyRow).toBeTruthy();
      expect(legacyRow?.getAttribute('aria-label')).toContain('₹125.50');
      expect(legacyRow?.textContent).toContain('Partly reversed');
      expect(legacyRow?.textContent).toContain('Billed ₹200 · Commission −₹30 · GST −₹4.50');
      expect(legacyRow?.textContent).toContain('Net payout ₹125.50');
      expect(legacyRow?.textContent).toContain('Prior transfer recorded at');
      expect(legacyRow?.textContent).toContain('transfer-full-id');
      expect(legacyRow?.textContent).toContain('utr-full-id');
    }
    expect(providerEarningsSource.match(/const transaction = presentProviderPayout\(p\)/g)).toHaveLength(2);
  });

  it('MN-BOOKING-CLEAR-FILTER resets search and status and offers a same-key retry', async () => {
    ui.flags = { oorva_brand: true, oorva_admin_money_ux: true };
    ui.data = [];
    await render(BookingsScreen);
    await click(container.querySelector('[data-input="Search"]'));
    await click(buttonNamed('Disputes'));
    expect(ui.key).toContain(':disputed:needle');
    await click(buttonNamed('Clear filters'));
    expect(ui.key).toContain(':all:');
    expect(ui.key).not.toContain('needle');
    await click(buttonNamed('Retry search'));
    expect(ui.reload).toHaveBeenCalledTimes(1);
    ui.flags.oorva_brand = false;
    await render(BookingsScreen);
    expect(buttonNamed('Clear filters')).toBeUndefined();
  });

  it('MN-PAYOUT-ROW-ERROR keeps validation and server errors on the affected eligible card', async () => {
    ui.flags = { oorva_brand: true, oorva_admin_money_ux: true };
    const payout = (id: string, transferStatus: string) => ({
      id, status: 'failed', provider_name: id, booking_id: `booking-${id}`, sports_booking_id: null,
      amount: 9000, gross: 10000, commission: 1000,
      transfers: [{ id: `transfer-${id}`, status: transferStatus, amount: 9000, attempts: 1,
        booking_id: `booking-${id}`, sports_booking_id: null, pack_purchase_id: null,
        rail: null, gateway_status: null, processing_started_at: null, last_error: null }],
    });
    ui.data = [payout('first', 'failed'), payout('second', 'failed'), payout('processing', 'processing')];
    ui.retry.mockRejectedValue(new Error('server capacity changed'));
    await render(PayoutsScreen);
    const card = (id: string) => [...container.querySelectorAll('article')].find((node) =>
      node.textContent?.includes(`Payout ${id} ·`));
    expect(card('first')).toBeTruthy();
    expect(card('second')).toBeTruthy();
    expect(card('processing')).toBeTruthy();
    await click(buttonNamed('Retry payout', card('first')));
    expect(card('first')?.textContent).toContain('A note is required');
    expect(card('second')?.textContent).not.toContain('A note is required');
    expect(ui.retry).not.toHaveBeenCalled();
    await click(card('first')?.querySelector('[data-input="Retry note (required)"]'));
    await click(buttonNamed('Retry payout', card('first')));
    expect(ui.retry).toHaveBeenCalledWith('first', 'retry reason');
    expect(card('first')?.textContent).toContain('server capacity changed');
    expect(card('second')?.textContent).not.toContain('server capacity changed');
    expect(buttonNamed('Retry payout', card('processing'))).toBeUndefined();
    ui.userId = 'user-b';
    await render(PayoutsScreen);
    expect(container.textContent).not.toContain('server capacity changed');
  });

  it('MN-ADMIN-BANK-UNCERTAINTY keeps transfer diagnostics without implying bank confirmation', async () => {
    ui.flags = { oorva_brand: true, oorva_admin_money_ux: true };
    ui.data = [{
      id: 'payout-full-id', status: 'failed', provider_name: 'Provider', booking_id: 'booking-full-id',
      sports_booking_id: null, amount: 9000, gross: 10000, commission: 1000,
      transfers: [
        { id: 'transfer-recorded-full-id', status: 'transferred', amount: 5000, attempts: 1,
          booking_id: 'booking-full-id', sports_booking_id: null, pack_purchase_id: null,
          rail: 'route', gateway_status: 'processed', processing_started_at: null, last_error: null },
        { id: 'transfer-processing-full-id', status: 'processing', amount: 4000, attempts: 1,
          booking_id: 'booking-full-id', sports_booking_id: null, pack_purchase_id: null,
          rail: 'route', gateway_status: 'pending', processing_started_at: null, last_error: null },
      ],
    }];
    for (const flags of [
      { oorva_brand: true, oorva_admin_money_ux: true },
      { oorva_brand: false, oorva_admin_money_ux: true },
    ]) {
      ui.flags = flags;
      await render(PayoutsScreen);
      const text = container.textContent ?? '';
      expect(text).toContain('Transfer recorded / offset');
      expect(text).toContain('transfer-recorded-full-id');
      expect(text).toContain('transfer-processing-full-id');
      expect(text).toContain('Gateway processed');
      expect(text).toContain('Bank confirmation is not available here.');
      expect(text).not.toMatch(/paid to bank/i);
      expect(buttonNamed('Retry payout')).toBeUndefined();
    }
    expect(ui.retry).not.toHaveBeenCalled();
  });

  it('MN-PAYOUT-ROW-ERROR discards a late retry failure after the actor changes', async () => {
    ui.flags = { oorva_brand: true, oorva_admin_money_ux: true };
    ui.data = [{
      id: 'first', status: 'failed', provider_name: 'first', booking_id: 'booking-first', sports_booking_id: null,
      amount: 9000, gross: 10000, commission: 1000,
      transfers: [{ id: 'transfer-first', status: 'failed', amount: 9000, attempts: 1,
        booking_id: 'booking-first', sports_booking_id: null, pack_purchase_id: null,
        rail: null, gateway_status: null, processing_started_at: null, last_error: null }],
    }];
    let rejectRetry: ((error: Error) => void) | undefined;
    ui.retry.mockImplementation(() => new Promise((_, reject) => { rejectRetry = reject; }));
    await render(PayoutsScreen);
    await click(container.querySelector('[data-input="Retry note (required)"]'));
    await click(buttonNamed('Retry payout'));
    expect(ui.retry).toHaveBeenCalledWith('first', 'retry reason');
    ui.userId = 'user-b';
    await render(PayoutsScreen);
    expect(rejectRetry).toBeDefined();
    await act(async () => { rejectRetry!(new Error('stale actor error')); await Promise.resolve(); });
    expect(container.textContent).not.toContain('stale actor error');
    expect(ui.reload).not.toHaveBeenCalled();
  });

  it('MN-RECEIPT-DISCLOSURE-ORDER keeps current status before disclosures and preserves receipt data', async () => {
    ui.flags = { oorva_brand: true, oorva_booking_ux: true, payment_receipts: true };
    const receipt = {
      id: 'receipt-id', receipt_no: 'NR-original-123', payment_id: 'payment-1', booking_id: 'booking-1',
      issued_at: '2026-03-04T05:06:07Z', current_payment_status: 'refund_pending', current_refunds: [],
      current_payment_is_demo: false, read_at: '2026-03-05T05:06:07Z',
      snapshot: {
        receipt_no: 'NR-original-123', issued_at: '2026-03-04T05:06:07Z', status: 'Paid',
        booking_ref: 'QS-original', category: 'Service', provider_display_name: 'Provider',
        customer_name: 'Customer', customer_locality: null, items: [], subtotal: 10000,
        platform_fee: 0, tax_lines: [], coins_discount: 0, total: 10000, prior_payments: [],
        this_payment: { amount: 10000, method: 'Online', gateway_ref: 'pay-original', paid_at: '2026-03-04T05:06:07Z' },
        balance_due: 0, refunds: [], dispute_link: '/booking/booking-1', tax_invoice_url: null,
      },
    };
    const before = JSON.stringify(receipt.snapshot);
    ui.data = receipt;
    await render(ReceiptScreen);
    const text = container.textContent ?? '';
    expect(text.indexOf('Current payment status')).toBeGreaterThan(-1);
    expect(text.indexOf('Current payment status')).toBeLessThan(text.indexOf('not a tax invoice'));
    expect(text).toContain('NR-original-123');
    expect(text).toContain('pay-original');
    expect(text).toContain('Not issued');
    expect(JSON.stringify(receipt.snapshot)).toBe(before);
    ui.flags.oorva_brand = false;
    await render(ReceiptScreen);
    expect(container.textContent).toContain('Receipt no: NR-original-123');
    ui.flags.payment_receipts = false;
    await render(ReceiptScreen);
    expect(container.textContent).toContain('Receipt unavailable');
    expect(container.textContent).not.toContain('Current payment status');
  });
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

    it('MN-PROVIDER-ATTENTION-SCROLL selects the affected row and measured content position', () => {
      const payouts = [
        { id: 'pending', status: 'pending' as const },
        { id: 'held', status: 'frozen' as const },
        { id: 'failed', status: 'failed' as const },
      ];
      const layout = {
        historyY: 500,
        groups: { first: 80, second: 220 },
        rows: { held: { group: 'first', y: 30 }, failed: { group: 'second', y: 70 } },
      };
      expect(payoutAttentionScrollTarget(payouts, 'frozen', layout, 10)).toEqual({ id: 'held', y: 600 });
      expect(payoutAttentionScrollTarget(payouts, 'failed', layout, 10)).toEqual({ id: 'failed', y: 780 });
      expect(payoutAttentionScrollTarget(payouts, 'failed', { ...layout, rows: {} }, 10)).toBeNull();
      expect(payoutAttentionScrollTarget([], 'frozen', layout, 10)).toBeNull();
      expect(providerEarningsSource).toContain("scrollToAttention('frozen')");
      expect(providerEarningsSource).toContain("scrollToAttention('failed')");
      expect(providerEarningsSource).toContain('moneyLayoutEnabled && payouts?.some');
    });

    it('MN-PAYOUT-RETRY-GUARDS requires a failed parent and failed transfer, never processing alone', () => {
      expect(canRetryPayout({ status: 'failed', transfers: [{ status: 'failed' }] })).toBe(true);
      expect(canRetryPayout({ status: 'failed', transfers: [{ status: 'processing' }] })).toBe(false);
      expect(canRetryPayout({ status: 'processing', transfers: [{ status: 'failed' }] })).toBe(false);
      expect(canRetryPayout({ status: 'failed', transfers: [] })).toBe(false);
      expect(adminPayoutsSource).toContain('!canRetryPayout(payout)');
      expect(adminPayoutsSource).toContain('actions.error?.payoutId === payout.id');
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
